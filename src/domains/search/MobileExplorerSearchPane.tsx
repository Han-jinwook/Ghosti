import React, { useMemo, useState, useRef } from 'react';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import type { LocalDocumentFile, PhotoItem, VideoSceneItem } from '../../types/saysee';
import {
  loadRecentSearches,
  pushRecentSearch,
} from '../../services/recentSearchHistory';
import {
  getPhotoAutoRotationStyle,
  usePhotoAutoRotationVersion,
} from '../../services/ai/photoOrientationStore';
import {
  buildDocPreviewSnippet,
  maskSensitiveDocText,
} from '../../components/PricingModal';
import {
  shareMobileFileToKakaoOneTap,
} from '../../services/ghostiMobileCareBridge';
import {
  loadMobileImportedDocBinaryBase64,
} from '../../services/mobileDocumentImportService';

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

interface MobileExplorerSearchPaneProps {
  onImportDocsClick: () => void;
  importingMobileDocs: boolean;
}

export const MobileExplorerSearchPane: React.FC<MobileExplorerSearchPaneProps> = ({
  onImportDocsClick,
  importingMobileDocs,
}) => {
  usePhotoAutoRotationVersion();
  const {
    photos,
    localDocuments,
    videoSceneItems,
    activeQuery,
    hasExecutedUserSearch,
    searchResults,
    matchedLocalDocs,
    matchedVideoScenes,
    runTextQuery,
    setSelectedPhoto,
    setSelectedVideoModal,
    setSelectedDocModal,
    mobileGalleryScanning,
  } = useSaySeeStore();

  const [category, setCategory] = useState<ExplorerCategory>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('latest');
  // 탐색기 진입 시 스토어 내부 라벨('전체 갤러리 사진 (0장)', '최근 서류 1건 통합 (...)' 등)이 박히지 않도록 항상 빈 검색창으로 시작
  const [inputText, setInputText] = useState<string>('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [selectedFolderKey, setSelectedFolderKey] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string>('');
  const toastTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (msg: string) => {
    setActionToast(msg);
    useSaySeeStore.setState({ lastQuarantineToast: msg });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setActionToast(''), 3200);
  };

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

  const executeSearch = (rawTerm: string) => {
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
    void runTextQuery(clean);
  };

  // 현재 검색어 기준 후보 풀 계산 (검색 전에는 전체 자산, 검색 후에는 엔진 매칭 결과 + 텍스트 필터)
  const basePhotos = useMemo<PhotoItem[]>(() => {
    const list = isUserSearching
      ? searchResults.map((r) => r.photo)
      : photos;
    return list.filter((p) => {
      const isPc = isPcSourcePath(p.fullPath, p.id);
      if (sourceFilter === 'pc' && !isPc) return false;
      if (sourceFilter === 'phone' && isPc) return false;
      return true;
    });
  }, [isUserSearching, searchResults, photos, sourceFilter]);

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
    } else {
      arr.sort((a, b) => parseDateMs(b.date, b.mtimeMs) - parseDateMs(a.date, a.mtimeMs));
    }
    return arr;
  }, [basePhotos, sortMode]);

  const sortedVideos = useMemo(() => {
    const arr = [...baseVideos];
    if (sortMode === 'name') {
      arr.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ko'));
    } else {
      arr.sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
    }
    return arr;
  }, [baseVideos, sortMode]);

  const sortedDocs = useMemo(() => {
    const arr = [...baseDocs];
    if (sortMode === 'name') {
      arr.sort((a, b) => (a.title || a.fileName).localeCompare(b.title || b.fileName, 'ko'));
    } else {
      arr.sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
    }
    return arr;
  }, [baseDocs, sortMode]);

  // 전체 자산 기준 폴더 트리 버킷 생성 (검색어가 있으면 폴더명/경로 일치 폴더 필터링)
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

    for (const p of photos) {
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
  }, [photos, videoSceneItems, localDocuments, sourceFilter, qLower, sortMode]);

  const activeFolder = useMemo(
    () => (selectedFolderKey ? folderBuckets.find((f) => f.id === selectedFolderKey) || null : null),
    [selectedFolderKey, folderBuckets]
  );

  const totalAllCount = sortedPhotos.length + sortedVideos.length + sortedDocs.length;

  const renderDocRow = (doc: LocalDocumentFile) => {
    const isPc = isPcSourcePath(doc.path, doc.id, doc.deviceSource);
    const snippet = buildDocPreviewSnippet(
      maskSensitiveDocText(doc.extractedText || ''),
      activeCleanQuery,
      110,
      doc.matchedQueryTokens
    );
    return (
      <article
        key={doc.id}
        onClick={() => setSelectedDocModal(doc)}
        className="p-3 rounded-xl bg-white border border-slate-200 hover:border-teal-400 transition-colors flex flex-col gap-1.5 cursor-pointer"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold shrink-0">
              {(doc.ext || 'DOC').toUpperCase()}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 text-[10px] font-semibold shrink-0">
              {isPc ? '💻 PC' : '📱 폰'}
            </span>
            <h4 className="text-[13px] font-bold text-slate-900 truncate m-0">
              {doc.title || doc.fileName}
            </h4>
          </div>
          <span className="text-[10.5px] text-slate-400 shrink-0">{doc.date}</span>
        </div>
        {snippet && (
          <p className="text-[11.5px] text-slate-600 line-clamp-2 leading-relaxed m-0">
            {snippet}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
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
              className="px-2 py-1 rounded-md bg-[#FEE500] text-[#191919] text-[10.5px] font-bold cursor-pointer"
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
              className="px-2 py-1 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-medium cursor-pointer"
            >
              본문 복사
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void openOriginalDoc(doc);
              }}
              className="px-2 py-1 rounded-md bg-teal-600 text-white text-[10.5px] font-bold cursor-pointer"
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
    return (
      <article
        key={vid.id}
        onClick={() => setSelectedVideoModal(vid, vid.matchedSeekSec)}
        className="p-2.5 rounded-xl bg-white border border-slate-200 hover:border-teal-400 transition-colors flex items-center gap-3 cursor-pointer"
      >
        <div
          data-keep-dark="true"
          className="relative w-24 h-16 rounded-lg overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center"
        >
          {vid.thumbUrl ? (
            <img
              src={vid.thumbUrl}
              alt={vid.title}
              loading="lazy"
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-zinc-400 text-lg">🎬</span>
          )}
          <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-white text-[9.5px] font-semibold tabular-nums">
            {vid.durationText}
          </span>
        </div>
        <div className="min-w-0 flex-1 flex flex-col gap-1">
          <div className="flex items-center gap-1.5">
            <span className="px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 text-[10px] font-semibold shrink-0">
              {isPc ? '💻 PC' : '📱 폰'}
            </span>
            {vid.hasScreenOcrText && (
              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 text-[10px] font-semibold shrink-0">
                글자 포함
              </span>
            )}
          </div>
          <h4 className="text-[13px] font-bold text-slate-900 truncate m-0">
            {vid.title || vid.videoFileName}
          </h4>
          <span className="text-[11px] text-slate-500 truncate">
            {vid.locationKo || vid.date}
          </span>
        </div>
      </article>
    );
  };

  const renderPhotoGrid = (items: PhotoItem[]) => (
    <div className="grid grid-cols-3 gap-1.5">
      {items.map((p) => {
        const isPc = isPcSourcePath(p.fullPath, p.id);
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => setSelectedPhoto(p, null)}
            className="relative aspect-square rounded-lg overflow-hidden bg-slate-100 border border-slate-200 cursor-pointer p-0 text-left"
          >
            <img
              src={p.thumbUrl}
              alt={p.name}
              loading="lazy"
              style={getPhotoAutoRotationStyle(p, 'cover')}
              className="w-full h-full object-cover"
            />
            <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-black/65 text-white text-[9px] font-semibold">
              {isPc ? 'PC' : '폰'}
            </span>
            <span className="absolute inset-x-0 bottom-0 px-1.5 py-0.5 bg-gradient-to-t from-black/75 to-transparent text-white text-[9.5px] truncate">
              {(p.date || '').split(' ')[0]}
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <section
      id="ghosti-mobile-explorer"
      className="flex flex-col gap-3 w-full"
    >
      {/* 1. 마이박스/구글드라이브형 상단 통합 검색바 */}
      <div className="p-3 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col gap-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executeSearch(inputText);
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative flex-1 min-w-0">
            <input
              ref={inputRef}
              type="text"
              value={inputText}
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
              placeholder="사진·동영상·문서·폴더명 바로 검색"
              className="w-full pl-3 pr-8 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-teal-500 focus:bg-white text-[13.5px] text-slate-900 outline-none"
            />
            {inputText && (
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => executeSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-200/80 text-slate-600 text-[12px] font-bold flex items-center justify-center cursor-pointer"
              >
                ×
              </button>
            )}
          </div>
          <button
            type="submit"
            className="px-3.5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[13px] font-bold shrink-0 cursor-pointer"
          >
            검색
          </button>
        </form>

        {/* 최근 검색어 5개 슬림 바 (검색창이 비어 있을 때만 노출) */}
        {!inputText.trim() && recentSearches.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
            <span className="text-[11px] font-bold text-slate-500 shrink-0">⏱️ 최근</span>
            {recentSearches.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => executeSearch(term)}
                className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-teal-50 text-slate-700 text-[11.5px] font-medium shrink-0 cursor-pointer"
              >
                {term}
              </button>
            ))}
          </div>
        )}

        {/* 2. 5대 카테고리 탭: [전체] [사진] [동영상] [문서] [폴더] */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: '전체', count: totalAllCount },
              { id: 'photo', label: '사진', count: sortedPhotos.length },
              { id: 'video', label: '동영상', count: sortedVideos.length },
              { id: 'doc', label: '문서', count: sortedDocs.length },
              { id: 'folder', label: '폴더', count: folderBuckets.length },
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
                className={`px-3 py-1.5 rounded-lg text-[12px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-teal-600 text-white shadow-xs'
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

        {/* 3. 출처 필터([전체/내 폰/내 PC]) + 정렬([최신순/이름순]) + 문서 불러오기 */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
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
                className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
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
            <button
              type="button"
              onClick={() => setSortMode((prev) => (prev === 'latest' ? 'name' : 'latest'))}
              className="px-2 py-1 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
            >
              {sortMode === 'latest' ? '↓ 최신순' : '↓ 이름순'}
            </button>
            <button
              type="button"
              disabled={importingMobileDocs}
              onClick={onImportDocsClick}
              className="px-2 py-1 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              {importingMobileDocs ? '불러오는 중...' : '📂 문서 추가'}
            </button>
          </div>
        </div>
      </div>

      {/* 4. 탐색기 본문 */}
      {activeFolder ? (
        /* 폴더 내부 드릴다운 뷰 */
        <div className="flex flex-col gap-3">
          <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedFolderKey(null)}
                className="px-2 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11.5px] font-bold shrink-0 cursor-pointer"
              >
                ← 폴더 목록
              </button>
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-slate-900 truncate m-0">
                  📁 {activeFolder.name}
                </p>
                <p className="text-[10.5px] text-slate-500 truncate m-0">
                  {activeFolder.parentPath} · 총 {activeFolder.totalCount}개
                </p>
              </div>
            </div>
          </div>

          {activeFolder.photos.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-[12.5px] font-bold text-slate-700 m-0 px-0.5">
                사진 ({activeFolder.photos.length})
              </h3>
              {renderPhotoGrid(activeFolder.photos.slice(0, 60))}
            </div>
          )}

          {activeFolder.videos.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-[12.5px] font-bold text-slate-700 m-0 px-0.5">
                동영상 ({activeFolder.videos.length})
              </h3>
              <div className="flex flex-col gap-2">
                {activeFolder.videos.map(renderVideoRow)}
              </div>
            </div>
          )}

          {activeFolder.docs.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-[12.5px] font-bold text-slate-700 m-0 px-0.5">
                문서 ({activeFolder.docs.length})
              </h3>
              <div className="flex flex-col gap-2">
                {activeFolder.docs.map(renderDocRow)}
              </div>
            </div>
          )}
        </div>
      ) : category === 'folder' ? (
        /* [폴더] 탭 목록 */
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
                className="w-full p-3 rounded-xl bg-white border border-slate-200 hover:border-teal-400 flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-[20px] shrink-0">
                    📁
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13.5px] font-bold text-slate-900 truncate">
                        {folder.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold shrink-0">
                        {folder.source === 'pc' ? '💻 PC' : '📱 폰'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate m-0 mt-0.5">
                      {folder.parentPath}
                    </p>
                  </div>
                </div>
                <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11.5px] font-bold shrink-0">
                  {folder.totalCount}개 ›
                </span>
              </button>
            ))}
          </div>
        )
      ) : category === 'photo' ? (
        sortedPhotos.length === 0 ? (
          <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-[13px] text-slate-500">
            {mobileGalleryScanning
              ? '사진을 불러오는 중입니다...'
              : activeCleanQuery
              ? `“${activeCleanQuery}”와 일치하는 사진이 없습니다.`
              : '표시할 사진이 없습니다.'}
          </div>
        ) : (
          renderPhotoGrid(sortedPhotos.slice(0, 120))
        )
      ) : category === 'video' ? (
        sortedVideos.length === 0 ? (
          <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-[13px] text-slate-500">
            {activeCleanQuery
              ? `“${activeCleanQuery}”와 일치하는 동영상이 없습니다.`
              : '표시할 동영상이 없습니다.'}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {sortedVideos.map(renderVideoRow)}
          </div>
        )
      ) : category === 'doc' ? (
        sortedDocs.length === 0 ? (
          <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col items-center gap-2.5 text-center">
            <p className="text-[13px] text-slate-600 m-0">
              {activeCleanQuery
                ? `“${activeCleanQuery}”와 일치하는 문서가 없습니다.`
                : '내 폰 문서를 불러오면 PDF·한글·엑셀·워드 본문까지 바로 검색할 수 있어요.'}
            </p>
            <button
              type="button"
              onClick={onImportDocsClick}
              className="px-3.5 py-2 rounded-xl bg-teal-600 text-white text-[12.5px] font-bold cursor-pointer"
            >
              📂 내 폰 문서 불러오기
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {sortedDocs.map(renderDocRow)}
          </div>
        )
      ) : (
        /* [전체] 마이박스·구글드라이브 통합 탐색기 홈 */
        <div className="flex flex-col gap-4">
          {folderBuckets.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-[13px] font-bold text-slate-900 m-0">
                  📁 폴더 ({folderBuckets.length})
                </h3>
                {folderBuckets.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setCategory('folder')}
                    className="text-[11.5px] font-bold text-teal-700 cursor-pointer"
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
                    className="p-2.5 rounded-xl bg-white border border-slate-200 hover:border-teal-400 flex items-center gap-2 text-left cursor-pointer"
                  >
                    <span className="text-[18px] shrink-0">📁</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-bold text-slate-900 truncate m-0">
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

          {sortedPhotos.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-[13px] font-bold text-slate-900 m-0">
                  🖼️ 사진 ({sortedPhotos.length})
                </h3>
                {sortedPhotos.length > 9 && (
                  <button
                    type="button"
                    onClick={() => setCategory('photo')}
                    className="text-[11.5px] font-bold text-teal-700 cursor-pointer"
                  >
                    전체 보기 ›
                  </button>
                )}
              </div>
              {renderPhotoGrid(sortedPhotos.slice(0, 9))}
            </div>
          )}

          {sortedVideos.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-[13px] font-bold text-slate-900 m-0">
                  🎬 동영상 ({sortedVideos.length})
                </h3>
                {sortedVideos.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setCategory('video')}
                    className="text-[11.5px] font-bold text-teal-700 cursor-pointer"
                  >
                    전체 보기 ›
                  </button>
                )}
              </div>
              <div className="flex flex-col gap-2">
                {sortedVideos.slice(0, 4).map(renderVideoRow)}
              </div>
            </div>
          )}

          {sortedDocs.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-[13px] font-bold text-slate-900 m-0">
                  📄 문서 ({sortedDocs.length})
                </h3>
                {sortedDocs.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setCategory('doc')}
                    className="text-[11.5px] font-bold text-teal-700 cursor-pointer"
                  >
                    전체 보기 ›
                  </button>
                )}
              </div>
              <div className="flex flex-col gap-2">
                {sortedDocs.slice(0, 6).map(renderDocRow)}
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
