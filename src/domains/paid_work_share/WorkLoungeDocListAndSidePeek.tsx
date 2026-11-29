import React, { useState } from 'react';
import type { PhotoItem, PricingPlanId } from '../../types/saysee';
import { GhostLabelerActionButton } from '../../components/GhostLabelerActionButton';
import { GhostPhotoOcrTeleportModal } from '../../components/GhostPhotoOcrTeleportModal';
import { getZCoreUrl } from '../../services/zCoreBridge';
import {
  cacheWorkRoomPreviewLocally,
  deleteWorkFileShared,
  downloadWorkFileOriginalWithMeta,
  getActiveHostTunnelSession,
  readCachedMyWorkRoomMeta,
  type WorkDeletedTombstoneMap,
  type WorkFileDownloadProgressInfo,
  type WorkLoungeDocDto,
} from '../../services/workRoomSyncService';

export interface WorkLoungeDocListAndSidePeekProps {
  isSidePeekOpen: boolean;
  setIsSidePeekOpen: React.Dispatch<React.SetStateAction<boolean>>;
  viewMode: 'semantic' | 'explorer';
  selectedFolderId?: string;
  selectedFolderLabel?: string;
  isInitialDocsLoading?: boolean;
  filteredDocs: WorkLoungeDocDto[];
  selectedDoc: WorkLoungeDocDto | null;
  setSelectedDocId: React.Dispatch<React.SetStateAction<string>>;
  isZCoreConnected: boolean;
  isMobileOrStore: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleOpenSDriveExplorer: () => Promise<void>;
  openZCoreConnectModal: () => void;
  searchQuery: string;
  activeWorkRoomId: string;
  inviteMeta: { inviteToken?: string };
  myRoomRole: 'host' | 'editor' | 'viewer';
  actorNickname: string;
  merlinAuthEmail?: string;
  inFlightDeletesRef: React.MutableRefObject<Set<string>>;
  mergeAndPersistTombstones: (incoming: WorkDeletedTombstoneMap) => void;
  remoteDocsRef: React.MutableRefObject<WorkLoungeDocDto[]>;
  localDocsRef: React.MutableRefObject<WorkLoungeDocDto[]>;
  setRemoteDocs: React.Dispatch<React.SetStateAction<WorkLoungeDocDto[]>>;
  setLocalDocs: React.Dispatch<React.SetStateAction<WorkLoungeDocDto[]>>;
  setLastDeletedUndoItem: React.Dispatch<React.SetStateAction<{ doc: WorkLoungeDocDto; deletedAt: string } | null>>;
  realtimeRef: React.RefObject<{ broadcastFileDeleted: (relPath: string, deletedAt: string) => void } | null>;
  showToast: (msg: string) => void;
  docActionNotice: string | null;
  setDocActionNotice: React.Dispatch<React.SetStateAction<string | null>>;
  isStoreAppMode: boolean;
  isWorkPaidActive: boolean;
  activatePricingPlan: (planId: PricingPlanId) => void;
  setShowProModal: (show: boolean) => void;
}

export const WorkLoungeDocListAndSidePeek: React.FC<WorkLoungeDocListAndSidePeekProps> = ({
  isSidePeekOpen,
  setIsSidePeekOpen,
  viewMode,
  selectedFolderId = 'all',
  selectedFolderLabel,
  isInitialDocsLoading = false,
  filteredDocs,
  selectedDoc,
  setSelectedDocId,
  isZCoreConnected,
  isMobileOrStore,
  fileInputRef,
  handleOpenSDriveExplorer,
  openZCoreConnectModal,
  searchQuery,
  activeWorkRoomId,
  inviteMeta,
  myRoomRole,
  actorNickname,
  merlinAuthEmail,
  inFlightDeletesRef,
  mergeAndPersistTombstones,
  remoteDocsRef,
  localDocsRef,
  setRemoteDocs,
  setLocalDocs,
  setLastDeletedUndoItem,
  realtimeRef,
  showToast,
  docActionNotice,
  setDocActionNotice,
  isStoreAppMode,
  isWorkPaidActive,
  activatePricingPlan,
  setShowProModal,
}) => {
  const merlinAuth = { email: merlinAuthEmail };
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<WorkFileDownloadProgressInfo | null>(null);
  const [ocrModalPhoto, setOcrModalPhoto] = useState<PhotoItem | null>(null);
  const [lastDownloadedShareFile, setLastDownloadedShareFile] = useState<{
    docId: string;
    fileName: string;
    file: File;
  } | null>(null);

  const handleDownloadSelectedDoc = async (doc: WorkLoungeDocDto) => {
    setDownloadingDocId(doc.id);
    setLastDownloadedShareFile(null);
    setDownloadProgress({
      percent: 5,
      loadedBytes: 0,
      totalBytes: doc.byteSize || 0,
      loadedLabel: '0.0 KB',
      totalLabel: doc.sizeLabel || '계산 중',
    });
    setDocActionNotice(`⏳ '${doc.fileName}' 파일 다운로드 중입니다... 잠시만 기다려 주세요.`);
    try {
      const dlRes = await downloadWorkFileOriginalWithMeta(doc, {
        roomId: activeWorkRoomId,
        inviteToken: inviteMeta.inviteToken,
        onProgress: (info) => {
          setDownloadProgress(info);
        },
      });
      if (dlRes.ok) {
        if (dlRes.sharedFile) {
          setLastDownloadedShareFile({
            docId: doc.id,
            fileName: doc.fileName,
            file: dlRes.sharedFile,
          });
        }
        const completeMsg = `✅ '${doc.fileName}' (${dlRes.sizeLabel}) 다운로드 완료 (100%)!\n📂 저장 위치: ${dlRes.saveLocationLabel}`;
        setDocActionNotice(completeMsg);
        showToast(`✅ '${doc.fileName}' 다운로드 완료! (${dlRes.saveLocationLabel})`);
      } else {
        setDownloadProgress(null);
        setDocActionNotice(
          `원본 파일을 받으려면 대장 PC(업무 서버) 직통 연결 또는 로컬 PC 엔진 연결이 필요합니다.`
        );
      }
    } finally {
      setDownloadingDocId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      <div className={`${isSidePeekOpen ? 'xl:col-span-7' : 'xl:col-span-12'} flex flex-col transition-all`}>
        <div className="rounded-2xl bg-white border border-slate-300 shadow-sm overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-1.5 text-[12px] text-slate-600 font-medium">
            <span className="break-keep">
              {selectedFolderId !== 'all'
                ? `폴더별 보기 · ${selectedFolderLabel || selectedFolderId}`
                : viewMode === 'explorer'
                ? '전체 폴더 통합 보기'
                : '본문·표 내용 검색 · 전체 폴더'}{' '}
              ({filteredDocs.length}건) · 항목을 선택하면{' '}
              <span className="xl:hidden">아래에 미리보기가 열립니다</span>
              <span className="hidden xl:inline">우측에 미리보기가 열립니다</span>
            </span>
            {isSidePeekOpen && (
              <button
                type="button"
                onClick={() => setIsSidePeekOpen(false)}
                className="text-slate-500 hover:text-slate-900 text-[11.5px] font-medium shrink-0 cursor-pointer"
              >
                <span className="xl:hidden">미리보기 닫기 ✕</span>
                <span className="hidden xl:inline">우측 미리보기 닫기 ✕</span>
              </button>
            )}
          </div>

          {filteredDocs.length === 0 ? (
            isInitialDocsLoading && !searchQuery.trim() ? (
              <div className="px-5 py-10 text-center flex flex-col items-center gap-2.5">
                <span className="inline-block w-5 h-5 rounded-full border-2 border-teal-600 border-t-transparent animate-spin" />
                <p className="text-[14px] text-slate-800 font-semibold break-keep">
                  공유 업무 폴더(S:)의 문서 목록을 불러오고 있습니다...
                </p>
              </div>
            ) : (
            <div className="px-5 py-10 text-center flex flex-col items-center gap-2.5">
              <p className="text-[14.5px] text-slate-900 font-semibold break-keep">
                등록된 공용 업무 문서가 없습니다
              </p>
              <p className="text-[12.5px] text-slate-500 break-keep max-w-lg leading-relaxed">
                공용 폴더(S: 드라이브)에 업무 문서나 현장 사진을 넣거나 파일 추가 버튼으로 업로드하면 목록에 표시되며, 본문 내용으로 바로 검색할 수 있습니다.
              </p>
              <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2">
                {isZCoreConnected ? (
                  <>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-medium cursor-pointer transition-colors"
                    >
                      S: 드라이브에 파일 추가
                    </button>
                    {!isMobileOrStore && (
                      <button
                        type="button"
                        onClick={() => void handleOpenSDriveExplorer()}
                        className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12.5px] font-medium cursor-pointer transition-colors"
                      >
                        윈도우 탐색기 폴더 열기
                      </button>
                    )}
                  </>
                ) : !isMobileOrStore ? (
                  <button
                    type="button"
                    onClick={openZCoreConnectModal}
                    className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-medium cursor-pointer transition-colors"
                  >
                    PC 엔진 연결 및 S: 드라이브 설정
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-medium cursor-pointer transition-colors"
                  >
                    현장 사진 · 업무 파일 추가
                  </button>
                )}
              </div>
            </div>
            )
          ) : (
            <div className="flex flex-col divide-y divide-slate-100">
              {filteredDocs.map((doc) => {
                const isSelected = isSidePeekOpen && selectedDoc && doc.id === selectedDoc.id;
                const cleanSummary = doc.summaryTitle.replace(/\[.*?\]\s*/g, '').trim();
                const showDistinctSummary =
                  Boolean(cleanSummary) &&
                  cleanSummary.toLowerCase() !== doc.fileName.trim().toLowerCase();
                return (
                  <div
                    key={doc.id}
                    onClick={() => {
                      if (isSelected) {
                        setIsSidePeekOpen(false);
                      } else {
                        setSelectedDocId(doc.id);
                        setIsSidePeekOpen(true);
                      }
                    }}
                    className={`px-3 sm:px-4 py-3 flex flex-col gap-1.5 cursor-pointer transition-colors ${
                      isSelected ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto sm:flex-1">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[10.5px] font-semibold shrink-0">
                          {doc.ext}
                        </span>
                        <span className="text-[13.5px] text-slate-900 font-medium truncate">
                          {doc.fileName}
                        </span>
                        {showDistinctSummary && (
                          <span className="hidden md:inline text-[12px] text-slate-500 truncate">
                            · {cleanSummary}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-2 min-w-0 max-w-full w-full sm:w-auto">
                        <span
                          data-testid="work-doc-folder-path-badge"
                          className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded bg-teal-50 border border-teal-200/80 text-teal-800 text-[10.5px] sm:text-[11px] font-semibold font-mono max-w-[46vw] sm:max-w-full truncate"
                        >
                          {doc.folderPath}
                        </span>
                        <span className="text-[11px] sm:text-[11.5px] text-slate-500 whitespace-nowrap">
                          {doc.sizeLabel} · {doc.updatedAt}
                        </span>
                        {doc.lockedBy ? (
                          <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] sm:text-[11px] font-medium whitespace-nowrap shrink-0 ml-auto sm:ml-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                            {doc.lockedBy}님 열람 중
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-[10.5px] sm:text-[11px] font-medium whitespace-nowrap shrink-0 ml-auto sm:ml-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                            편집 가능
                          </span>
                        )}
                      </div>
                    </div>

                    {searchQuery.trim() && (
                      <div className="pl-11 text-[12px] text-slate-600 truncate">
                        {doc.matchedSnippet}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {isSidePeekOpen && selectedDoc && (
        <div className="xl:col-span-5 p-4 md:p-5 rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-3.5 xl:sticky xl:top-16">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium shrink-0">
                문서 미리보기
              </span>
              <span className="text-[11.5px] text-slate-500">
                {selectedDoc.author} · {selectedDoc.updatedAt}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsSidePeekOpen(false)}
              className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 text-[11.5px] font-medium shrink-0 cursor-pointer"
            >
              ✕ 닫기
            </button>
          </div>

          <div className="flex flex-col gap-1 min-w-0">
            <span className="text-[11.5px] text-slate-500 font-mono break-all">
              {selectedDoc.folderPath}\{selectedDoc.fileName}
            </span>
            <h3 className="text-[16px] text-slate-900 font-semibold leading-snug">
              {selectedDoc.summaryTitle.replace(/\[.*?\]\s*/g, '')}
            </h3>
          </div>

          {selectedDoc.lockedBy ? (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-col gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-[12.5px] text-amber-900 font-semibold">
                  현재 {selectedDoc.lockedBy}님이 사용 중입니다 (읽기 모드)
                </span>
                <span className="text-[11.5px] text-amber-800/80">
                  덮어쓰기 충돌을 방지하기 위해 읽기 모드로 열립니다.
                </span>
              </div>
              <button
                type="button"
                disabled={downloadingDocId === selectedDoc.id}
                onClick={() => void handleDownloadSelectedDoc(selectedDoc)}
                className="w-full py-1.5 px-3 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-65 text-white text-[12px] font-medium cursor-pointer text-center transition-colors"
              >
                {downloadingDocId === selectedDoc.id
                  ? `⏳ 다운로드 중... ${downloadProgress?.percent ?? 0}%`
                  : '읽기 모드로 열기'}
              </button>
            </div>
          ) : (
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-[12px] text-slate-700 font-medium">
                현재 편집 중인 팀원이 없어 바로 열람 및 수정이 가능합니다
              </span>
            </div>
          )}

          {selectedDoc.isImage && selectedDoc.imageBase64 && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-slate-700 font-medium">
                  이미지 미리보기
                </span>
                <span className="text-[11px] text-slate-500">
                  {selectedDoc.ext} · {selectedDoc.sizeLabel}
                </span>
              </div>
              <div className="w-full flex items-center justify-center p-2 rounded-lg bg-white border border-slate-200 overflow-hidden">
                <img
                  src={selectedDoc.imageBase64}
                  alt={selectedDoc.fileName}
                  className="max-h-64 object-contain rounded"
                />
              </div>
            </div>
          )}

          {selectedDoc.tableHeaders.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] text-slate-700 font-semibold">
                표 요약
              </span>
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200">
                      {selectedDoc.tableHeaders.map((h, hIdx) => (
                        <th
                          key={`${h}-${hIdx}`}
                          className="px-2.5 py-2 text-[11.5px] text-slate-700 font-semibold whitespace-nowrap"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedDoc.tableRows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-2.5 py-1.5 text-[12px] text-slate-800"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col gap-1 max-h-56 overflow-y-auto">
            <span className="text-[11.5px] text-slate-600 font-semibold">
              본문 내용
            </span>
            <p className="text-[12.5px] text-slate-800 whitespace-pre-line leading-relaxed">
              {selectedDoc.fullTextPreview}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(() => {
              const gMatch = (
                `${selectedDoc.fullTextPreview || ''}\n${selectedDoc.matchedSnippet || ''}`
              ).match(/https:\/\/(?:docs|drive)\.google\.com\/[^\s"'<>]+/);
              const isGoogleDocExt =
                ['GSHEET', 'GDOC', 'GSLIDES'].includes((selectedDoc.ext || '').toUpperCase()) ||
                /\.(gsheet|gdoc|gslides)$/i.test(selectedDoc.fileName || '');
              const gHref = gMatch
                ? gMatch[0]
                : isGoogleDocExt
                ? `https://drive.google.com/drive/search?q=${encodeURIComponent(
                    (selectedDoc.fileName || '').replace(/\.[^.]+$/, '')
                  )}`
                : '';
              if (!gHref) return null;
              return (
                <a
                  href={gHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="work-open-google-doc-web-btn"
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[12px] font-medium cursor-pointer transition-colors"
                >
                  Google 문서·시트 웹에서 열기 ↗
                </a>
              );
            })()}
            <button
              type="button"
              disabled={downloadingDocId === selectedDoc.id}
              onClick={() => void handleDownloadSelectedDoc(selectedDoc)}
              className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-65 text-white text-[12px] font-medium cursor-pointer transition-colors"
            >
              {downloadingDocId === selectedDoc.id
                ? `⏳ 다운로드 중... ${downloadProgress?.percent ?? 0}%`
                : '원본 파일 다운로드'}
            </button>

            {/* 귀신 라벨링 버튼 (업무 공유 S: 및 폴백 드라이브·지정 업무 폴더 소속 파일은 팀원 전원 무료) */}
            <GhostLabelerActionButton
              variant="doc"
              doc={{
                id: selectedDoc.id,
                fileName: selectedDoc.fileName,
                path: `${(selectedDoc.folderPath || 'S:\\').replace(/[\\/]+$/, '')}\\${selectedDoc.fileName}`,
                ext: selectedDoc.ext,
                title: selectedDoc.summaryTitle || selectedDoc.fileName,
                categoryBadge: selectedDoc.ext,
                extractedText: selectedDoc.fullTextPreview || selectedDoc.matchedSnippet || '',
                keywords: [],
                date: selectedDoc.updatedAt || selectedDoc.fileMtimeIso || '',
                sizeKB: Math.round(selectedDoc.byteSize / 1024),
                deviceSource: 'S: 업무 공유 드라이브',
              }}
            />

            {/* 사진·표 글자 추출 OCR 버튼 (Pro 전용 게이트 모달 직결) */}
            {Boolean(selectedDoc.isImage || /\.(png|jpe?g|webp|bmp|gif)$/i.test(selectedDoc.fileName)) && (
              <button
                type="button"
                onClick={() => {
                  const activeEp = getActiveHostTunnelSession();
                  const resolvedImgUrl =
                    selectedDoc.imageBase64 ||
                    (isZCoreConnected
                      ? getZCoreUrl(`/__work/download?relPath=${encodeURIComponent(selectedDoc.relPath)}`)
                      : activeEp?.tunnelUrl
                      ? `${activeEp.tunnelUrl}/__work/download?relPath=${encodeURIComponent(selectedDoc.relPath)}${
                          activeEp.accessKey ? `&workKey=${encodeURIComponent(activeEp.accessKey)}` : ''
                        }`
                      : '');
                  const fullWorkPath = `${(selectedDoc.folderPath || 'S:\\').replace(/[\\/]+$/, '')}\\${selectedDoc.fileName}`;
                  setOcrModalPhoto({
                    id: selectedDoc.id,
                    name: selectedDoc.fileName,
                    fullPath: fullWorkPath,
                    size: selectedDoc.byteSize,
                    date: selectedDoc.updatedAt || selectedDoc.fileMtimeIso || '',
                    mtimeMs: Date.now(),
                    thumbUrl: resolvedImgUrl,
                    fullUrl: resolvedImgUrl,
                    tags: [],
                  });
                }}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[12px] font-medium cursor-pointer transition-colors"
              >
                📝 사진·표 OCR
              </button>
            )}

            {myRoomRole !== 'viewer' && (
              <button
                type="button"
                onClick={async () => {
                  const targetDoc = selectedDoc;
                  const targetRel = targetDoc.relPath;
                  const targetName = targetDoc.fileName;
                  const nowIso = new Date().toISOString();
                  inFlightDeletesRef.current.add(targetRel);
                  try {
                    mergeAndPersistTombstones({
                      [targetRel.toLowerCase()]: {
                        relPath: targetRel,
                        deletedAt: nowIso,
                        deletedBy: actorNickname,
                      },
                    });
                    const nextRemote = remoteDocsRef.current.filter((d) => d.relPath !== targetRel);
                    const nextLocal = localDocsRef.current.filter((d) => d.relPath !== targetRel);
                    localDocsRef.current = nextLocal;
                    setRemoteDocs(nextRemote);
                    setLocalDocs(nextLocal);
                    setLastDeletedUndoItem({ doc: targetDoc, deletedAt: nowIso });
                    if (activeWorkRoomId) {
                      void cacheWorkRoomPreviewLocally(
                        activeWorkRoomId,
                        nextRemote,
                        merlinAuth?.email || undefined
                      );
                    }
                    realtimeRef.current?.broadcastFileDeleted(targetRel, nowIso);
                    const delRes = await deleteWorkFileShared({
                      roomId:
                        activeWorkRoomId ||
                        readCachedMyWorkRoomMeta(merlinAuth?.email || undefined)?.roomId ||
                        '',
                      relPath: targetRel,
                      actorNickname,
                      deletedAt: nowIso,
                    });
                    if (delRes.deletedTombstones) {
                      mergeAndPersistTombstones(delRes.deletedTombstones);
                    }
                    if (!delRes.ok) {
                      showToast(
                        delRes.message ||
                          `'${targetName}' 파일을 휴지통으로 옮기지 못해 원래 상태로 유지했습니다.`
                      );
                    } else {
                      showToast(
                        `'${targetName}' 파일이 휴지통으로 이동되었습니다. 상단 실행 취소 버튼으로 되돌릴 수 있습니다.`
                      );
                    }
                  } finally {
                    inFlightDeletesRef.current.delete(targetRel);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-[12px] font-medium cursor-pointer transition-colors"
              >
                휴지통으로 이동
              </button>
            )}
          </div>

          {(downloadingDocId === selectedDoc.id || docActionNotice) && (
            <div
              data-testid="work-doc-download-status-box"
              className={`p-3 rounded-lg border text-[12px] flex flex-col gap-2 ${
                downloadingDocId === selectedDoc.id
                  ? 'bg-teal-50/80 border-teal-200 text-teal-950'
                  : docActionNotice?.startsWith('✅')
                  ? 'bg-emerald-50/90 border-emerald-200 text-emerald-950'
                  : 'bg-slate-100 border-slate-200 text-slate-800'
              }`}
            >
              {downloadingDocId === selectedDoc.id && downloadProgress && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[11.5px] font-semibold text-teal-800">
                    <span>
                      ⏳ 다운로드 현황: {downloadProgress.percent}% ({downloadProgress.loadedLabel} /{' '}
                      {downloadProgress.totalLabel})
                    </span>
                    <span>수신 중...</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-teal-100 overflow-hidden">
                    <div
                      className="h-full bg-teal-600 transition-all duration-150"
                      style={{ width: `${Math.max(6, downloadProgress.percent)}%` }}
                    />
                  </div>
                </div>
              )}

              {docActionNotice && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="whitespace-pre-line leading-relaxed font-medium">
                    {docActionNotice}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isMobileOrStore &&
                      lastDownloadedShareFile &&
                      lastDownloadedShareFile.docId === selectedDoc.id &&
                      typeof navigator !== 'undefined' &&
                      typeof navigator.share === 'function' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.share({
                                files: [lastDownloadedShareFile.file],
                                title: lastDownloadedShareFile.fileName,
                              });
                            } catch {
                              /* 사용자가 공유 시트를 닫은 경우 무시 */
                            }
                          }}
                          className="text-[11px] text-emerald-800 hover:text-emerald-950 font-semibold px-2.5 py-1 rounded bg-white border border-emerald-300 cursor-pointer"
                        >
                          📂 파일 열기 · 다른 폴더 저장
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => {
                        setDocActionNotice(null);
                        setDownloadProgress(null);
                      }}
                      className="text-[11px] text-slate-600 hover:text-slate-900 font-medium px-2 py-0.5 rounded bg-white border border-slate-200 cursor-pointer"
                    >
                      닫기
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
            <span className="text-[11.5px] text-slate-500">
              크기: {selectedDoc.sizeLabel} · 위치: {selectedDoc.folderPath} · 등록: {selectedDoc.author}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {!isStoreAppMode && !isWorkPaidActive && (
                <>
                  <button
                    type="button"
                    onClick={() => activatePricingPlan('work_soho_9900')}
                    className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-medium cursor-pointer transition-colors"
                  >
                    소호(~5인) 월 9,900원 구독
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowProModal(true)}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11.5px] font-medium cursor-pointer transition-colors"
                  >
                    요금제 안내
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {ocrModalPhoto && (
        <GhostPhotoOcrTeleportModal
          photo={ocrModalPhoto}
          onClose={() => setOcrModalPhoto(null)}
        />
      )}
    </div>
  );
};
