import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Cpu,
  HardDrive,
  FileSearch,
  Activity,
  Volume2,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Copy,
} from 'lucide-react';
import {
  type MonsterChatMessage,
  type MonsterLiteracyLevel,
  type DigitalHealthCheckRecord,
  formatBytes,
  executeMissingFileRecovery,
  openMissingFileOrRecycleBinLocation,
  executeMonsterCleanupApproval,
  executeRestorePointRollback,
  fetchRestorePointsWithPrecheck,
  executeDeepUninstallApproval,
  executeBootCarePreviewApproval,
  fetchDefenderGuardState,
  fetchStartupManagerPayload,
  toggleStartupProgramItem,
  openStartupProgramLocation,
  submitExternalMonsterChatQuery,
  confirmTrackedStudioTicketFeedback,
  executeApprovedStudioSupportSubmit,
  executeStudioSupportTicketRevision,
} from '../services/monsterChatRouter';
import { useSaySeeStore } from '../store/useSaySeeStore';
import {
  submitStudioSupportTicket,
  buildStudioSupportJumpUrl,
} from '../services/merlin-hub-sdk/Support/blackbox';
import {
  speakWithHyunsuOrSunhi,
  triggerUserFavoriteAiLiveVoiceBatonTouch,
} from '../services/voiceSearchAndAiBatonEngine';
import { isMobileVoiceEnvironment } from '../services/setupMonsterTts';
import { shareMobileFileToKakaoOneTap } from '../services/ghostiMobileCareBridge';
import {
  saveWeeklyCareSchedule,
  loadWeeklyCareSchedule,
  formatScheduleLabelKo,
  recordCareCompletionTimestamp,
} from '../services/weeklyCareAndPlaceholderEngine';
import {
  executeRealOsAction,
  buildSetupDiagnosisPlan,
  launchRealOsTopmostOverlay,
} from '../services/setupMonsterEngine';
import {
  classifyCareItemBucket,
  executeAgentCareBatchCard,
  type CareNormalizedBucketId,
} from '../services/ghostCareAgentEngine';

interface MonsterCardProps {
  message: MonsterChatMessage;
  literacyLevel: MonsterLiteracyLevel;
  onChangeLiteracyLevel: (lvl: MonsterLiteracyLevel) => void;
  onUpdateMessage: (updated: MonsterChatMessage) => void;
  onHealthRecordAdded: (record: DigitalHealthCheckRecord) => void;
  onJumpToSearch: (keyword: string) => void;
  onToast?: (msg: string) => void;
}

export const MonsterInteractiveCardView: React.FC<MonsterCardProps> = ({
  message,
  onUpdateMessage,
  onJumpToSearch,
  onToast,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedDetails, setExpandedDetails] = useState(false);
  const [copiedSpec, setCopiedSpec] = useState(false);
  const [showAllRestorePoints, setShowAllRestorePoints] = useState(false);
  const [restoreFilterText, setRestoreFilterText] = useState('');
  const [extraSupportKind, setExtraSupportKind] = useState<'CLAIM' | 'AS_BUG' | 'IDEA'>('IDEA');
  const [extraSupportText, setExtraSupportText] = useState('');
  const [extraSupportSending, setExtraSupportSending] = useState(false);
  const [customScanPath, setCustomScanPath] = useState('');
  const [appFilterQuery, setAppFilterQuery] = useState('');
  const [activeCareBucket, setActiveCareBucket] = useState<CareNormalizedBucketId | null>(null);
  const [expandedStartupIds, setExpandedStartupIds] = useState<Set<string>>(() => new Set());
  const [missingStartupIds, setMissingStartupIds] = useState<Set<string>>(() => new Set());
  const [verifiedStartupIds, setVerifiedStartupIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (message.cardKind !== 'DEFENDER_GUARD_CARD' || !message.defenderGuardPayload?.scanRunning) {
      return;
    }
    let cancelled = false;
    const timer = window.setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const st = await fetchDefenderGuardState('defender_scan_status');
      if (cancelled || !st.raw) return;
      const stillRunning = Boolean(st.raw.running);
      if (!stillRunning) {
        window.clearInterval(timer);
        const refreshed = await fetchDefenderGuardState('defender_status');
        if (cancelled) return;
        const doneText = String(st.raw.resultSummaryKo || refreshed.payload?.lastScanResultKo || '바이러스 검사가 완료되었습니다.');
        onUpdateMessage({
          ...message,
          defenderGuardPayload: {
            ...(refreshed.payload || message.defenderGuardPayload!),
            scanRunning: false,
            lastScanResultKo: doneText,
            lastActionNoteKo: doneText,
          },
        });
        onToast?.(doneText.replace(/\*\*/g, ''));
      }
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [message, onUpdateMessage, onToast]);

  return (
    <div className="mt-2.5 space-y-2.5 text-slate-900">
      {/* 1) 검색 이동 카드 */}
      {message.cardKind === 'SEARCH_ROUTING' && message.searchKeyword && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <FileSearch className="w-4 h-4 text-slate-500" />
              <span>검색어: &ldquo;{message.searchKeyword}&rdquo;</span>
            </div>
            <button
              type="button"
              onClick={() => onJumpToSearch(message.searchKeyword!)}
              className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              귀신검색에서 열기
            </button>
          </div>
        </div>
      )}

      {/* 1-B) 모바일 운전·이동 중 원탭 카카오톡 파일 보내기 카드 */}
      {message.cardKind === 'MOBILE_KAKAO_ONE_TAP_SHARE' && message.mobileKakaoSharePayload && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-3 text-[13px]">
          <div className="flex items-center gap-3 min-w-0">
            {message.mobileKakaoSharePayload.dataUrl && (
              <img
                src={message.mobileKakaoSharePayload.dataUrl}
                alt={message.mobileKakaoSharePayload.fileName}
                className="w-12 h-12 rounded-lg object-cover border border-amber-200 shrink-0 bg-white"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-0.5 rounded bg-white border border-amber-200 text-amber-900 text-[11px] font-semibold">
                  {message.mobileKakaoSharePayload.deviceSourceLabel || '내 스마트폰 파일'}
                </span>
                {message.mobileKakaoSharePayload.recipientHint && (
                  <span className="text-[11.5px] text-slate-600 font-medium">
                    추천 대화방: &lsquo;{message.mobileKakaoSharePayload.recipientHint}&rsquo;
                  </span>
                )}
              </div>
              <p className="text-[13.5px] font-bold text-slate-900 truncate mt-1">
                {message.mobileKakaoSharePayload.fileName}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busyId === `${message.id}_kakao`}
            onClick={async () => {
              const payload = message.mobileKakaoSharePayload;
              if (!payload) return;
              setBusyId(`${message.id}_kakao`);
              try {
                const res = await shareMobileFileToKakaoOneTap(payload);
                if (res.ok) {
                  onUpdateMessage({
                    ...message,
                    mobileKakaoSharePayload: {
                      ...payload,
                      sharedCount: (payload.sharedCount || 0) + 1,
                    },
                  });
                  onToast?.(
                    `[${res.fileName}] 카카오톡 전송 화면을 열었습니다. 보낼 대화방만 선택해 주세요.`
                  );
                } else if (res.error !== 'CANCELED') {
                  onToast?.('파일 전송 창을 열지 못했습니다. 다시 한 번 눌러 주세요.');
                }
              } finally {
                setBusyId(null);
              }
            }}
            className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#FEE500] hover:bg-[#FDD800] active:scale-[0.99] text-[#191919] text-[14.5px] font-bold flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer disabled:opacity-60"
          >
            <span>💬</span>
            <span>
              {busyId === `${message.id}_kakao`
                ? '카카오톡 여는 중...'
                : '카카오톡으로 바로 보내기'}
            </span>
          </button>
        </div>
      )}

      {/* 2) 삭제·미저장 파일 미리보기 및 복원 카드 */}
      {message.cardKind === 'MISSING_FILE_EXONERATION' && message.missingFilePayload && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-[13px] overflow-hidden break-words [overflow-wrap:anywhere]">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-800 text-[12px] font-semibold">
                찾은 파일 미리보기
              </span>
              <span className="text-[12px] text-slate-500">
                {message.missingFilePayload.deletedAtOrSavedAt}
              </span>
            </div>
            <p className="text-[12.5px] text-slate-600 leading-snug">
              복원 전에 파일 이름과 원래 위치, 보관 상태를 확인할 수 있습니다.
            </p>
          </div>

          <div className="rounded-lg bg-white border border-slate-200 p-3 text-[12.5px] text-slate-700 space-y-1">
            {message.missingFilePayload.fiveLinePreview.map((line, i) => (
              <div key={i} className="whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
                {line}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {isMobileVoiceEnvironment() && (
                <button
                  type="button"
                  onClick={() =>
                    void speakWithHyunsuOrSunhi(
                      message.missingFilePayload!.fiveLinePreview.join('. '),
                      'sunhi_doc_reader'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  음성으로 듣기
                </button>
              )}

              {message.missingFilePayload.currentLocation && (
                <button
                  type="button"
                  onClick={async () => {
                    const targetPath =
                      message.missingFilePayload!.restoredPath ||
                      message.missingFilePayload!.currentLocation;
                    const isInRecycleBin =
                      !message.missingFilePayload!.restored &&
                      targetPath.toLowerCase().includes('$recycle.bin');
                    const res = await openMissingFileOrRecycleBinLocation(
                      targetPath,
                      isInRecycleBin
                    );
                    if (res.ok) {
                      onToast?.(
                        isInRecycleBin
                          ? '휴지통 폴더를 열었습니다.'
                          : `[${message.missingFilePayload!.fileName}] 위치 폴더를 열었습니다.`
                      );
                    } else {
                      onToast?.('내 컴퓨터 연결 상태를 확인해 주세요.');
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer"
                >
                  폴더 열기
                </button>
              )}

              {!message.missingFilePayload.restored && (
                <button
                  type="button"
                  disabled={busyId === 'missing_restore' || busyId === 'missing_restore_all'}
                  onClick={async () => {
                    setBusyId('missing_restore');
                    const res = await executeMissingFileRecovery(
                      message.missingFilePayload!,
                      '원위치 복원 버튼 클릭'
                    );
                    setBusyId(null);
                    onUpdateMessage({
                      ...message,
                      missingFilePayload: {
                        ...message.missingFilePayload!,
                        restored: res.ok,
                        restoredPath: res.restoredPath,
                        currentLocation:
                          res.restoredPath || message.missingFilePayload!.currentLocation,
                        createdRestoreId: res.restoreId,
                        approvedTypedText: '원위치 복원 버튼 클릭',
                        restoreError: res.ok ? undefined : res.message,
                      },
                      healthRecordIssued: res.healthRecord || message.healthRecordIssued,
                    });
                    onToast?.(res.message);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                >
                  {busyId === 'missing_restore' ? '복원 중...' : '원위치로 복원'}
                </button>
              )}

              {!message.missingFilePayload.restored &&
                (() => {
                  const qPhotos = useSaySeeStore
                    .getState()
                    .photos.filter((p) => p.quarantined && !/^(IMG_2025|PET_2025|TRV_2025|DOC_2025|MEMO_2025|Screenshot_2025|BLUR_2025)/.test(p.name));
                  if (qPhotos.length <= 1) return null;
                  return (
                    <button
                      type="button"
                      disabled={busyId === 'missing_restore' || busyId === 'missing_restore_all'}
                      onClick={async () => {
                        setBusyId('missing_restore_all');
                        try {
                          await useSaySeeStore
                            .getState()
                            .restoreFromQuarantine(qPhotos.map((p) => p.id));
                          onUpdateMessage({
                            ...message,
                            missingFilePayload: {
                              ...message.missingFilePayload!,
                              restored: true,
                              approvedTypedText: `정리한 사진 전체 복원 (${qPhotos.length}장)`,
                              restoreError: undefined,
                            },
                          });
                          onToast?.(`정리 보관함(휴지통)에 있던 사진 ${qPhotos.length}장을 한꺼번에 원래 위치로 복원했습니다.`);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-semibold cursor-pointer"
                    >
                      {busyId === 'missing_restore_all'
                        ? '전체 복원 중...'
                        : `정리한 사진 전체 복원 (${qPhotos.length}장)`}
                    </button>
                  );
                })()}
            </div>

            {message.missingFilePayload.restored && (
              <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[12px] font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                복원 완료
                {message.missingFilePayload.createdRestoreId
                  ? ` (${message.missingFilePayload.createdRestoreId})`
                  : ''}
              </span>
            )}
          </div>
          {message.missingFilePayload.restoreError && (
            <div className="text-[12px] font-medium text-rose-600">{message.missingFilePayload.restoreError}</div>
          )}
        </div>
      )}

      {/* 3) 폴더·설치파일 정리 미리보기 카드 */}
      {message.cardKind === 'CLEANUP_PREVIEW_GATE' && message.cleanupPreview && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-[13px] overflow-hidden break-words [overflow-wrap:anywhere]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-bold text-slate-900">
              {message.cleanupPreview.summaryTitle}
            </span>
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11.5px] font-semibold text-slate-700">
              {message.cleanupPreview.reclaimSizeLabel}
            </span>
          </div>

          <p className="text-[12.5px] text-slate-600 leading-relaxed">
            {message.cleanupPreview.previewDescriptionKo}
          </p>

          <div className="grid grid-cols-2 gap-2 text-center text-[12px]">
            <div className="rounded-lg bg-white border border-slate-200 p-2.5">
              <div className="text-slate-500">이동 대상</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {message.cleanupPreview.moveCount}건
              </div>
            </div>
            <div className="rounded-lg bg-white border border-slate-200 p-2.5">
              <div className="text-slate-500">전체 크기</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {formatBytes(message.cleanupPreview.totalBytes)}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setExpandedDetails((v) => !v)}
              className="w-full py-2 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[12px] font-medium text-slate-700 flex items-center justify-between gap-2 cursor-pointer text-left"
            >
              <span>정리 대상 파일 목록 ({message.cleanupPreview.sampleFiles.length}건)</span>
              <span className="shrink-0 text-slate-400">{expandedDetails ? '접기' : '펼치기'}</span>
            </button>
            {expandedDetails && (
              <div className="rounded-lg bg-white border border-slate-200 p-3 text-[12px] text-slate-700 space-y-1 max-h-52 overflow-y-auto">
                {message.cleanupPreview.sampleFiles.map((f, idx) => (
                  <div key={idx} className="flex items-start gap-1.5 break-words [overflow-wrap:anywhere]">
                    <span className="text-slate-400 shrink-0">·</span>
                    <span>{f}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {message.cleanupPreview.executionError && (
            <div className="text-[12px] font-medium text-rose-600">{message.cleanupPreview.executionError}</div>
          )}

          <div className="pt-1">
            {message.cleanupPreview.approved ? (
              <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[12.5px] font-semibold flex items-center justify-between gap-2 flex-wrap">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {message.cleanupPreview.undone
                    ? `원래 위치로 되돌리기 완료 (${message.cleanupPreview.createdRestoreId || '#1'})`
                    : `정리 완료 (${message.cleanupPreview.createdRestoreId || '#1'})`}
                </span>
                {!message.cleanupPreview.undone && (
                  <button
                    type="button"
                    disabled={busyId === 'cleanup_undo'}
                    onClick={async () => {
                      const rid = message.cleanupPreview?.createdRestoreId || '#1';
                      setBusyId('cleanup_undo');
                      const res = await executeRestorePointRollback(rid, '원래대로 되돌려줘');
                      setBusyId(null);
                      if (res.ok && message.cleanupPreview) {
                        onUpdateMessage({
                          ...message,
                          cleanupPreview: {
                            ...message.cleanupPreview,
                            undone: true,
                            executionError: undefined,
                          },
                        });
                      } else if (!res.ok && message.cleanupPreview) {
                        onUpdateMessage({
                          ...message,
                          cleanupPreview: {
                            ...message.cleanupPreview,
                            executionError: res.message,
                          },
                        });
                      }
                      onToast?.(res.message);
                    }}
                    className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 border border-emerald-300 text-emerald-900 text-[11.5px] font-medium cursor-pointer"
                  >
                    {busyId === 'cleanup_undo' ? '복원 중...' : '원래대로 되돌리기'}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[12px] text-slate-500">
                  확인 후 버튼을 누르거나 &ldquo;응 진행해&rdquo;라고 입력해 주세요.
                </span>
                <button
                  type="button"
                  disabled={busyId === 'cleanup_approve'}
                  onClick={async () => {
                    if (!message.cleanupPreview) return;
                    setBusyId('cleanup_approve');
                    const res = await executeMonsterCleanupApproval(
                      message.cleanupPreview,
                      '응, 안전 정리해줘 (버튼 승인)'
                    );
                    setBusyId(null);
                    onUpdateMessage({
                      ...message,
                      cleanupPreview: {
                        ...message.cleanupPreview,
                        approved: res.ok,
                        approvedTypedText: '응, 안전 정리해줘',
                        createdRestoreId: res.restoreId,
                        executionError: res.ok ? undefined : res.message,
                        undone: false,
                      },
                      healthRecordIssued: res.healthRecord || message.healthRecordIssued,
                    });
                    onToast?.(res.message);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-semibold cursor-pointer shrink-0"
                >
                  {busyId === 'cleanup_approve' ? '정리 중...' : '✅ 응, 안전 정리해줘'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4) 바탕화면 바로가기 생성 카드 */}
      {message.cardKind === 'DESKTOP_SHORTCUT_GATE' && message.shortcutPreview && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
          <span className="text-[12.5px] font-bold text-slate-900">
            바탕화면 바로가기 만들기
          </span>
          <div className="rounded-lg bg-white border border-slate-200 p-2.5 text-xs space-y-1">
            <div className="text-slate-800 font-semibold">
              이름: {message.shortcutPreview.shortcutFileName}
            </div>
            <div className="text-slate-500 text-[11px] break-all">
              주소: {message.shortcutPreview.targetUrl}
            </div>
          </div>
          {message.shortcutPreview.executionError && (
            <div className="text-[11.5px] font-medium text-rose-600">{message.shortcutPreview.executionError}</div>
          )}
          <div>
            {message.shortcutPreview.approved ? (
              <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                바탕화면에 생성되었습니다 ({message.shortcutPreview.createdRestoreId})
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs text-slate-500">
                  확인 후 생성 버튼을 눌러 주세요.
                </span>
                <button
                  type="button"
                  disabled={busyId === 'shortcut_approve'}
                  onClick={async () => {
                    setBusyId('shortcut_approve');
                    await submitExternalMonsterChatQuery('응 진행해', message.sourceTab || 'trash');
                    setBusyId(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                >
                  {busyId === 'shortcut_approve' ? '생성 중...' : '바로가기 생성'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5) 복원 기록 목록 카드 */}
      {message.cardKind === 'RESTORE_POINTS_LIST' && message.restorePoints && (() => {
        const rawRestorePts = Array.isArray(message.restorePoints) ? message.restorePoints : [];
        const q = restoreFilterText.trim().toLowerCase();
        const filteredPts = q
          ? rawRestorePts.filter(
              (pt) =>
                String(pt?.restoreId || '').toLowerCase().includes(q) ||
                String(pt?.summary || '').toLowerCase().includes(q) ||
                String(pt?.createdAt || '').toLowerCase().includes(q)
            )
          : rawRestorePts;
        const visiblePts = showAllRestorePoints || q ? filteredPts : filteredPts.slice(0, 3);
        const hiddenCount = Math.max(0, filteredPts.length - visiblePts.length);

        return (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-[13px] overflow-hidden break-words [overflow-wrap:anywhere]">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-bold text-slate-900">복원 기록 ({rawRestorePts.length}건)</span>
              <span className="text-[11.5px] text-slate-500">
                버튼을 누르거나 &ldquo;1번 복원해줘&rdquo;라고 입력
              </span>
            </div>

            {message.restorePoints.length > 4 && (
              <input
                type="text"
                value={restoreFilterText}
                onChange={(e) => setRestoreFilterText(e.target.value)}
                placeholder="번호(#12), 날짜, 작업명으로 검색..."
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[12.5px] text-slate-900 placeholder-slate-400 focus:outline-none focus:border-slate-600"
              />
            )}

            <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
              {visiblePts.map((pt) => (
                <div
                  key={pt.restoreId}
                  className="rounded-lg bg-white border border-slate-200 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[13px] font-semibold text-slate-900 break-words [overflow-wrap:anywhere]">
                      [{pt.restoreId}] {pt.summary}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium">
                      {pt.statusBadge.replace(/[🟢🟡🔴✅\s]+/gu, '').trim() || pt.statusBadge}
                    </span>
                  </div>
                  <p className="text-[12px] text-slate-600 leading-snug">{pt.precheckGuideMessage}</p>
                  <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                    <span className="text-[11.5px] text-slate-400">{pt.createdAt}</span>
                    {pt.rolledBack ? (
                      <span className="text-[12px] font-semibold text-emerald-700 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        복원 완료
                      </span>
                    ) : pt.integrityStatus === 'UNRESTORABLE' || pt.restorableItems === 0 ? (
                      <span className="text-[12px] text-slate-400">
                        복원 대상 없음
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === `rb-${pt.restoreId}`}
                        onClick={async () => {
                          setBusyId(`rb-${pt.restoreId}`);
                          const typed = `${pt.restoreId.replace('#', '')}번 복원해줘`;
                          const res = await executeRestorePointRollback(pt.restoreId, typed);
                          const refreshed = await fetchRestorePointsWithPrecheck();
                          setBusyId(null);
                          if (refreshed.points.length > 0) {
                            onUpdateMessage({
                              ...message,
                              restorePoints: refreshed.points,
                            });
                          } else if (res.ok) {
                            onUpdateMessage({
                              ...message,
                              restorePoints: message.restorePoints?.map((item) =>
                                item.restoreId === pt.restoreId
                                  ? {
                                      ...item,
                                      rolledBack: true,
                                      rollbackTypedText: typed,
                                      integrityStatus: 'FULL_RESTORABLE',
                                      statusBadge: '원위치 복원 완료',
                                      precheckGuideMessage:
                                        '원래 위치로 복원된 기록입니다.',
                                    }
                                  : item
                              ),
                            });
                          }
                          onToast?.(res.message);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                      >
                        {busyId === `rb-${pt.restoreId}` ? '복원 중...' : '원래대로 되돌리기'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {filteredPts.length > 3 && !q && (
              <button
                type="button"
                onClick={() => setShowAllRestorePoints((v) => !v)}
                className="w-full py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[12px] font-medium text-slate-700 cursor-pointer"
              >
                {showAllRestorePoints
                  ? '최근 3건만 보기'
                  : `이전 기록 더 보기 (+${hiddenCount}건)`}
              </button>
            )}
          </div>
        );
      })()}

      {/* 6) 내 PC 사양 요약 카드 */}
      {message.cardKind === 'PC_SPEC_CONSULTATION' && message.pcSpecPayload && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-[13px] overflow-hidden break-words [overflow-wrap:anywhere]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-slate-900">
              <Cpu className="w-4 h-4 text-slate-500 shrink-0" />
              내 PC 하드웨어 요약
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  const p = message.pcSpecPayload!;
                  const copyText = [
                    `CPU: ${p.cpuModel || '확인 불가'}`,
                    `메모리(RAM): ${p.ramTotalGb !== null ? `${p.ramTotalGb}GB` : '확인 불가'}`,
                    `그래픽(GPU): ${p.gpuModel || '확인 불가'}`,
                    `여유 공간: ${p.diskFreeGb !== null ? `${p.diskFreeGb}GB` : '확인 불가'}`,
                  ].join(' / ');
                  if (navigator.clipboard?.writeText) {
                    void navigator.clipboard.writeText(copyText);
                  }
                  setCopiedSpec(true);
                  window.setTimeout(() => setCopiedSpec(false), 2000);
                }}
                className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-semibold cursor-pointer transition"
              >
                {copiedSpec ? '✅ 사양 복사됨' : '📋 내 PC 사양 복사'}
              </button>
              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[11.5px] font-semibold">
                {message.pcSpecPayload.verdictBadge}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
            <div className="rounded-lg bg-white border border-slate-200 p-2.5">
              <div className="text-slate-500">
                CPU {typeof message.pcSpecPayload.cpuLoadPercent === 'number' ? `(${message.pcSpecPayload.cpuLoadPercent}%)` : ''}
              </div>
              <div className="font-semibold text-slate-900 whitespace-normal break-words leading-snug mt-0.5">
                {message.pcSpecPayload.cpuModel}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-slate-200 p-2.5">
              <div className="text-slate-500">메모리 (RAM)</div>
              <div className="font-semibold text-slate-900 whitespace-normal break-words leading-snug mt-0.5">
                {message.pcSpecPayload.ramTotalGb ?? '확인 불가'}
                {message.pcSpecPayload.ramTotalGb !== null ? 'GB' : ''}
                {message.pcSpecPayload.ramUsedPercent !== null ? ` (${message.pcSpecPayload.ramUsedPercent}%)` : ''}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-slate-200 p-2.5">
              <div className="text-slate-500">그래픽 (GPU)</div>
              <div className="font-semibold text-slate-900 whitespace-normal break-words leading-snug mt-0.5">
                {message.pcSpecPayload.gpuModel}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-slate-200 p-2.5">
              <div className="text-slate-500">여유 공간</div>
              <div className="font-semibold text-slate-900 flex items-center gap-1 whitespace-normal break-words leading-snug mt-0.5">
                <HardDrive className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>{message.pcSpecPayload.diskFreeGb !== null ? `${message.pcSpecPayload.diskFreeGb} GB` : '확인 불가'}</span>
              </div>
            </div>
          </div>

          {message.pcSpecPayload.bloatwareCleanSummary && (
            <div className="rounded-lg bg-white border border-slate-200 p-2.5 text-[12.5px] text-slate-700 whitespace-normal break-words">
              {message.pcSpecPayload.bloatwareCleanSummary}
            </div>
          )}

          {(message.pcSpecPayload.detectedBloatwareLabels?.length || 0) > 0 && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setExpandedDetails((v) => !v)}
                className="w-full py-2 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[12px] font-medium text-slate-700 flex items-center justify-between gap-2 cursor-pointer text-left"
              >
                <span>감지된 상주 모듈 목록 ({message.pcSpecPayload.detectedBloatwareLabels!.length}종)</span>
                <span className="shrink-0 text-slate-400">{expandedDetails ? '접기' : '펼치기'}</span>
              </button>
              {expandedDetails && (
                <div className="rounded-lg bg-white border border-slate-200 p-3 text-[12px] text-slate-700 space-y-1 max-h-52 overflow-y-auto">
                  {message.pcSpecPayload.detectedBloatwareLabels!.map((lbl, idx) => (
                    <div key={idx} className="flex items-start gap-1.5 break-words [overflow-wrap:anywhere]">
                      <span className="text-slate-400 shrink-0">·</span>
                      <span>{lbl}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="pt-1 space-y-2">
            {message.pcSpecPayload.bloatwareCleaned ? (
              <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[12.5px] font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                정리 완료 ({message.pcSpecPayload.createdRestoreId || '#1'})
              </div>
            ) : (
              ((message.pcSpecPayload.detectedBloatwareLabels?.length || 0) > 0 ||
                (message.pcSpecPayload.cpuLoadPercent ?? 0) >= 50) && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[12px] text-slate-500">
                    불필요 상주 항목을 절전·정리할까요?
                  </span>
                  <button
                    type="button"
                    disabled={busyId === 'spec_approve'}
                    onClick={async () => {
                      setBusyId('spec_approve');
                      await submitExternalMonsterChatQuery('응 진행해', message.sourceTab || 'trash');
                      setBusyId(null);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-semibold cursor-pointer shrink-0"
                  >
                    {busyId === 'spec_approve' ? '정리 중...' : '불필요 항목 정리'}
                  </button>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* 6-B) 기기 수리 진단 카드 */}
      {message.cardKind === 'DEVICE_REPAIR_GATE' && message.deviceRepairPayload && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-[13px] overflow-hidden break-words [overflow-wrap:anywhere]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[11.5px] font-semibold">
              진단 및 조치 안내
            </span>
            <span className="text-[12px] font-semibold text-slate-600">
              {message.deviceRepairPayload.badgeText}
            </span>
          </div>

          <div className="text-[13.5px] font-bold text-slate-900 whitespace-normal break-words leading-snug">
            {message.deviceRepairPayload.title}
          </div>
          <p className="text-[12.5px] text-slate-600 leading-relaxed whitespace-normal break-words">
            {message.deviceRepairPayload.rootCause}
          </p>

          {message.deviceRepairPayload.detailGroups && message.deviceRepairPayload.detailGroups.length > 0 && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setExpandedDetails((v) => !v)}
                className="w-full py-2 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[12px] font-medium text-slate-700 flex items-center justify-between gap-2 cursor-pointer text-left"
              >
                <span>
                  상세 항목 {expandedDetails ? '접기' : '펼치기'} (
                  {message.deviceRepairPayload.detailGroups.map((g) => g.groupTitle).join(' · ')})
                </span>
                <span className="shrink-0 text-slate-400">{expandedDetails ? '접기' : '펼치기'}</span>
              </button>
              {expandedDetails && (
                <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-2.5 max-h-60 overflow-y-auto text-[12px]">
                  {message.deviceRepairPayload.detailGroups.map((grp, gIdx) => (
                    <div key={gIdx} className="space-y-1">
                      <div className="font-semibold text-slate-900">{grp.groupTitle}</div>
                      <div className="space-y-0.5">
                        {grp.items.map((item, iIdx) => (
                          <div
                            key={iIdx}
                            className="flex items-start gap-1.5 text-slate-600 break-words [overflow-wrap:anywhere] leading-snug"
                          >
                            <span className="text-slate-400 shrink-0">·</span>
                            <span>{item}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {message.deviceRepairPayload.executed && (
            <div className="rounded-lg bg-white border border-slate-200 p-2.5 text-[12.5px] text-slate-700 font-medium whitespace-normal break-words">
              {message.deviceRepairPayload.undone
                ? '이전 설정으로 원상복구했습니다.'
                : message.deviceRepairPayload.completionMessage || '조치 및 백업을 완료했습니다.'}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {message.deviceRepairPayload.executed && !message.deviceRepairPayload.undone ? (
              <>
                <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[12px] font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  완료 ({message.deviceRepairPayload.createdRestoreId || '#1'})
                </span>
                <button
                  type="button"
                  disabled={busyId === 'repair_undo'}
                  onClick={async () => {
                    setBusyId('repair_undo');
                    await submitExternalMonsterChatQuery('방금 한 거 되돌려줘', message.sourceTab || 'trash');
                    setBusyId(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer"
                >
                  {busyId === 'repair_undo' ? '복원 중...' : '이전 상태로 되돌리기'}
                </button>
              </>
            ) : (
              <div className="w-full flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[12px] text-slate-500">
                  승인 시에만 실행되며 언제든 복원할 수 있습니다.
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyId === 'repair_approve'}
                    onClick={async () => {
                      setBusyId('repair_approve');
                      await submitExternalMonsterChatQuery('응 진행해', message.sourceTab || 'trash');
                      setBusyId(null);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-semibold cursor-pointer shrink-0"
                  >
                    {busyId === 'repair_approve' ? '진행 중...' : '진행하기'}
                  </button>
                  {message.deviceRepairPayload.hasOverlayGuide && (
                    <button
                      type="button"
                      onClick={async () => {
                        const plan = buildSetupDiagnosisPlan(
                          'pc',
                          message.deviceRepairPayload!.symptomQuery,
                          message.deviceRepairPayload!.presetId
                        );
                        if (plan.overlaySteps && plan.overlaySteps.length > 0) {
                          useSaySeeStore.getState().openSetupOverlayGuide(plan);
                        } else {
                          const fallbackPlan = buildSetupDiagnosisPlan(
                            'pc',
                            message.deviceRepairPayload!.symptomQuery,
                            'pc_excel_overlay'
                          );
                          useSaySeeStore.getState().openSetupOverlayGuide({
                            ...fallbackPlan,
                            title: `${message.deviceRepairPayload!.symptomQuery} 화면 위치 안내`,
                          });
                        }
                        await launchRealOsTopmostOverlay({
                          x: 420,
                          y: 180,
                          text: `👆 [${message.deviceRepairPayload!.symptomQuery}] 여기를 클릭해 설정을 확인하세요.`,
                          durationSec: 10,
                        });
                        onToast?.('화면 위에 위치 안내(👆)를 표시했습니다.');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer flex items-center gap-1"
                    >
                      <span>👆</span>
                      <span>화면 위치 안내</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 8) 작업 완료 기록 요약 카드 (구조화 도표 카드가 있는 경우 중복 생략) */}
      {message.healthRecordIssued && message.cardKind !== 'SECURITY_SLEEP_RESULT_CARD' && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-900">
              작업 기록 저장됨
            </span>
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[11px] font-semibold">
              {message.healthRecordIssued.reclaimedSizeLabel}
            </span>
          </div>
          <div className="text-xs text-slate-700 font-medium">
            {message.healthRecordIssued.title}
          </div>
          <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
            <div className="text-[11px] text-slate-600 leading-relaxed whitespace-pre-line">
              {String(message.healthRecordIssued.speedUpSummary || '')
                .replace(/🔥\s*/g, '')
                .replace(/\*\*/g, '')
                .replace(/`/g, '')}{' '}
              (복원 번호: {message.healthRecordIssued.restoreId})
            </div>
            <button
              type="button"
              onClick={async () => {
                const rec = message.healthRecordIssued;
                if (!rec) return;
                const cardSummary = [
                  '[귀신같이] 내 PC 정리 결과 요약',
                  `- 항목: ${rec.title}`,
                  `- 결과: ${rec.reclaimedSizeLabel} (${rec.speedUpSummary})`,
                  `- 복원 번호: ${rec.restoreId}`,
                ].join('\n');
                try {
                  await navigator.clipboard?.writeText(cardSummary);
                } catch {
                  /* ignore */
                }
                onToast?.('정리 결과 요약이 클립보드에 복사되었습니다.');
              }}
              className="px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-600 cursor-pointer shrink-0"
            >
              결과 복사
            </button>
          </div>
        </div>
      )}

      {/* 9) 기능 · 요금 안내 카드 */}
      {message.cardKind === 'GHOSTI_INFO_DESK' && message.infoDeskPayload && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[11px] font-semibold inline-block">
            {message.infoDeskPayload.topicBadge}
          </span>
          <div className="text-xs font-bold text-slate-900">
            {message.infoDeskPayload.title}
          </div>
          <ul className="space-y-1.5 text-[12px] text-slate-700 leading-relaxed">
            {message.infoDeskPayload.bulletPoints.map((pt, idx) => (
              <li key={idx} className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
                {pt}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {message.infoDeskPayload.actionButtons.map((btn, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  const st = useSaySeeStore.getState();
                  if (btn.actionType === 'OPEN_PRICING_MODAL') {
                    st.setShowProModal(true);
                  } else if (
                    btn.actionType === 'OPEN_ONBOARDING_TAB1' ||
                    btn.actionType === 'OPEN_ONBOARDING_TAB2' ||
                    btn.actionType === 'OPEN_ONBOARDING_TAB3'
                  ) {
                    if (st.isStoreAppMode) {
                      onJumpToSearch('');
                    } else if (st.layout === 'mobile') {
                      window.dispatchEvent(new CustomEvent('ghosti_navigate_showroom'));
                    } else {
                      const targetTab =
                        btn.actionType === 'OPEN_ONBOARDING_TAB3'
                          ? 'tab3_share_pro'
                          : 'tab1_find_care';
                      window.dispatchEvent(
                        new CustomEvent('ghosti_open_onboarding_tab', { detail: { tab: targetTab } })
                      );
                    }
                  } else if (btn.actionType === 'JUMP_SEARCH') {
                    onJumpToSearch('');
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-semibold cursor-pointer"
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 10) 앱 설정 변경 결과 카드 */}
      {message.cardKind === 'APP_SETTINGS_CONTROL' && message.appSettingsPayload && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-semibold text-slate-700">
              {message.appSettingsPayload.badgeText}
            </span>
            <span className="text-[11.5px] font-semibold text-slate-800">
              {message.appSettingsPayload.appliedValueLabel}
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {message.appSettingsPayload.summaryText}
          </p>
          {message.appSettingsPayload.isBlockedByFilter && (
            <button
              type="button"
              onClick={() => useSaySeeStore.getState().setShowProModal(true)}
              className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-semibold cursor-pointer"
            >
              요금제 안내 보기
            </button>
          )}
        </div>
      )}

      {/* 11-B) 고난도 문서 분석·추론 전용 0원 외부 AI 클립보드 바통터치 카드 (유저 클릭 시에만 복사+열기) */}
      {message.cardKind === 'EXTERNAL_AI_DOC_BATON' && message.externalAiDocBatonPayload && (() => {
        const bp = message.externalAiDocBatonPayload;
        const openExternalAi = async (service: 'chatgpt' | 'gemini') => {
          const targetUrl = service === 'chatgpt' ? 'https://chatgpt.com/' : 'https://gemini.google.com/app';
          const res = await triggerUserFavoriteAiLiveVoiceBatonTouch({
            docTitle: bp.docTitle,
            docText: bp.docText,
            userQuestion: bp.userQuestion,
            openWindow: true,
          });
          if (!res.ok && !res.blockedByPrivacyGuard) {
            try {
              window.open(targetUrl, '_blank', 'noopener,noreferrer');
            } catch {}
          }
          onToast?.(
            res.blockedByPrivacyGuard
              ? '보안 보호 가드로 민감 문서는 외부 AI로 전송할 수 없습니다.'
              : `문서 내용과 질문을 클립보드에 복사했습니다! 열린 ${service === 'chatgpt' ? 'ChatGPT' : 'Gemini'} 창에 바로 붙여넣기 하세요.`
          );
        };
        return (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[11px] font-semibold">
                단골 AI 바통터치 (0원)
              </span>
              <span className="text-[11px] text-indigo-700 font-medium truncate">
                대상: {bp.docTitle}
              </span>
            </div>
            <div className="text-[11.5px] text-slate-700 leading-relaxed">
              버튼을 누르실 때만 찾은 문서 내용과 질문을 클립보드에 복사해 외부 AI 창을 엽니다. (자동 전송 없음)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => void openExternalAi('chatgpt')}
                className="py-2 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11.5px] font-semibold cursor-pointer"
              >
                🤖 ChatGPT 복사·열기
              </button>
              <button
                type="button"
                onClick={() => void openExternalAi('gemini')}
                className="py-2 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11.5px] font-semibold cursor-pointer"
              >
                ✨ Gemini 복사·열기
              </button>
            </div>
          </div>
        );
      })()}

      {/* 11) 고객 문의 · 오류 접수 제안 / 완료 / 수정 / 스튜디오 답변 피드백 카드 */}
      {message.cardKind === 'STUDIO_SUPPORT_PROXY' && message.studioSupportPayload && (() => {
        const p = message.studioSupportPayload;
        const isProposal = p.phase === 'PROPOSAL';
        const isFeedbackReply = p.phase === 'FEEDBACK_REPLY' || Boolean(p.isFeedbackLoopNotice);
        const isSubmitted = Boolean(p.submittedOk && p.ticketId);
        const targetSupportUrl = isSubmitted
          ? p.studioJumpUrl
          : 'https://studio.sundreamer.app/support?app=Ghosti';
        const authEmail = useSaySeeStore.getState().merlinAuth?.email || '';
        const isLoggedInNow = Boolean(authEmail && authEmail.includes('@'));

        return (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              className={`px-2 py-0.5 rounded text-white text-[11px] font-semibold ${
                isProposal
                  ? 'bg-indigo-600'
                  : isFeedbackReply
                  ? 'bg-emerald-600'
                  : isSubmitted
                  ? 'bg-teal-600'
                  : 'bg-amber-600'
              }`}
            >
              {p.badgeLabel}
            </span>
            {isProposal ? (
              <span className="text-[11px] text-slate-500">
                {isLoggedInNow ? `접수 계정: ${authEmail}` : '로그인 후 내 계정으로 접수'}
              </span>
            ) : isSubmitted ? (
              <span className="text-[11px] text-slate-500">
                접수번호 #{p.ticketId} · {p.userEmail}
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-amber-700">
                전송 실패 · 직접 접수 필요
              </span>
            )}
          </div>

          <div className="rounded-lg bg-white border border-slate-200 p-2.5 text-xs text-slate-700 space-y-1.5">
            {p.summaryTitle ? (
              <>
                <div className="text-[11px] text-slate-400 font-medium">
                  {isProposal
                    ? '고스티가 정리한 접수 초안 (접수 전 확인)'
                    : isFeedbackReply
                    ? '접수 건명'
                    : isSubmitted
                    ? '스튜디오에 등록된 내용'
                    : '전달 시도 내용'}
                </div>
                <div className="font-semibold text-slate-900">{p.summaryTitle}</div>
                {Array.isArray(p.summaryLines) && p.summaryLines.length > 0 && (
                  <ul className="space-y-0.5 text-[11.5px] text-slate-600 list-disc pl-4">
                    {p.summaryLines.map((line, idx) => (
                      <li key={idx}>{line}</li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <div className="text-[11px] text-slate-400 font-medium">
                  {isProposal ? '접수 초안' : isSubmitted ? '접수 내용' : '전달 시도 내용'}
                </div>
                <div className="font-medium text-slate-900">{p.userComment}</div>
              </>
            )}
            {p.studioReply && (
              <div className="mt-2 pt-2 border-t border-emerald-100 rounded-md bg-emerald-50/70 p-2.5 space-y-1">
                <div className="text-[11px] font-semibold text-emerald-700">
                  스튜디오 답글 (이메일로도 안내됩니다)
                </div>
                <div className="text-[12px] text-slate-800 whitespace-pre-line">{p.studioReply}</div>
              </div>
            )}
          </div>

          {/* 1단계: 접수 제안 — 무조건 등록하지 않고 유저가 버그/오류 vs 아이디어 제안 선택 후 승인 */}
          {isProposal ? (
            isLoggedInNow ? (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={extraSupportSending}
                    onClick={async () => {
                      setExtraSupportSending(true);
                      const nextPayload = await executeApprovedStudioSupportSubmit({
                        ticketKind: 'AS_BUG',
                        summaryTitle: p.summaryTitle || p.userComment.slice(0, 42),
                        summaryLines: p.summaryLines || [p.userComment],
                        cleanedDescription: p.cleanedDescription,
                        rawInput: p.userComment,
                      });
                      setExtraSupportSending(false);
                      onUpdateMessage({ ...message, studioSupportPayload: nextPayload });
                      if (nextPayload.submittedOk) {
                        onToast?.(`버그·오류 접수 완료 (#${nextPayload.ticketId})! 링크에서 확인하실 수 있어요.`);
                      } else {
                        onToast?.('접수 전송에 실패했습니다. 아래 버튼으로 직접 접수해 주세요.');
                      }
                    }}
                    className="py-2 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-[11.5px] font-semibold cursor-pointer"
                  >
                    {extraSupportSending ? '접수 중...' : '🐛 버그·오류로 접수'}
                  </button>
                  <button
                    type="button"
                    disabled={extraSupportSending}
                    onClick={async () => {
                      setExtraSupportSending(true);
                      const nextPayload = await executeApprovedStudioSupportSubmit({
                        ticketKind: 'IDEA',
                        summaryTitle: p.summaryTitle || p.userComment.slice(0, 42),
                        summaryLines: p.summaryLines || [p.userComment],
                        cleanedDescription: p.cleanedDescription,
                        rawInput: p.userComment,
                      });
                      setExtraSupportSending(false);
                      onUpdateMessage({ ...message, studioSupportPayload: nextPayload });
                      if (nextPayload.submittedOk) {
                        onToast?.(`아이디어 제안 접수 완료 (#${nextPayload.ticketId})! 링크에서 확인하실 수 있어요.`);
                      } else {
                        onToast?.('접수 전송에 실패했습니다. 아래 버튼으로 직접 접수해 주세요.');
                      }
                    }}
                    className="py-2 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11.5px] font-semibold cursor-pointer"
                  >
                    {extraSupportSending ? '접수 중...' : '💡 아이디어 제안 접수'}
                  </button>
                </div>
                <div className="text-[11px] text-slate-500">
                  내용을 고치고 싶으시면 채팅창에 수정할 내용을 말씀해 주세요. 접수 후에도 언제든 수정할 수 있어요.
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  try {
                    window.dispatchEvent(new CustomEvent('openLoginModal'));
                  } catch {}
                }}
                className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                🔐 로그인하고 내 이메일 계정으로 접수하기
              </button>
            )
          ) : (
            <>
              <a
                href={targetSupportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`w-full py-2 px-3 rounded-lg text-white text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  isSubmitted ? 'bg-teal-600 hover:bg-teal-700' : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>
                  {isFeedbackReply
                    ? '스튜디오 게시물·답글 링크 바로 보기'
                    : isSubmitted
                    ? '접수된 게시물 링크 확인하기'
                    : '스튜디오 고객센터에서 직접 접수하기'}
                </span>
              </a>

              {isFeedbackReply && p.ticketId && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      confirmTrackedStudioTicketFeedback(p.ticketId!);
                      onUpdateMessage({
                        ...message,
                        studioSupportPayload: {
                          ...p,
                          badgeLabel: '해결 확인 완료',
                          phase: 'SUBMITTED',
                          isFeedbackLoopNotice: false,
                        },
                      });
                      onToast?.('확인 피드백 감사합니다! 잘 해결되셔서 다행이에요.');
                    }}
                    className="py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-semibold cursor-pointer"
                  >
                    잘 해결됐어요 👍
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExtraSupportKind('AS_BUG');
                      setExtraSupportText(`#${p.ticketId} 추가 확인 필요: `);
                      onToast?.('아래 입력칸에 남은 불편을 적어 수정 반영해 주세요.');
                    }}
                    className="py-1.5 px-2.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11.5px] font-semibold cursor-pointer"
                  >
                    아직 불편이 남아 있어요
                  </button>
                </div>
              )}

              {/* 접수 완료 후 기존 게시물(#ticketId) 내용 수정(PATCH) */}
              {isSubmitted && p.ticketId && p.ticketId !== 'MY-INQUIRY' && (
                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-500 font-medium">✏️ 접수 내용 수정 (#{p.ticketId}):</span>
                    {(
                      [
                        { id: 'AS_BUG' as const, label: '버그·오류' },
                        { id: 'IDEA' as const, label: '아이디어 제안' },
                      ]
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setExtraSupportKind(tab.id)}
                        className={`px-2 py-0.5 rounded font-medium whitespace-nowrap cursor-pointer ${
                          extraSupportKind === tab.id
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-600 border border-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap sm:flex-nowrap gap-1.5">
                    <input
                      type="text"
                      value={extraSupportText}
                      onChange={(e) => setExtraSupportText(e.target.value)}
                      placeholder="고치거나 추가할 내용을 입력해 주세요..."
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-[12px] text-slate-900 outline-none focus:border-slate-600"
                    />
                    <button
                      type="button"
                      disabled={extraSupportSending || !extraSupportText.trim()}
                      onClick={async () => {
                        const val = extraSupportText.trim();
                        if (!val) return;
                        setExtraSupportSending(true);
                        const revised = await executeStudioSupportTicketRevision({
                          ticketId: p.ticketId!,
                          ticketKind: extraSupportKind,
                          revisedText: val,
                          prevTitle: p.summaryTitle || p.userComment,
                        });
                        setExtraSupportSending(false);
                        if (!revised.submittedOk) {
                          onToast?.('게시물 수정 반영에 실패했습니다. 위 링크에서 직접 확인해 주세요.');
                          return;
                        }
                        setExtraSupportText('');
                        onUpdateMessage({ ...message, studioSupportPayload: revised });
                        onToast?.(`접수번호 #${p.ticketId} 내용이 수정 반영되었습니다!`);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-[11.5px] font-semibold cursor-pointer shrink-0"
                    >
                      {extraSupportSending ? '수정 중...' : '수정 반영'}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        );
      })()}

      {/* 11-B) 정기 점검 브리핑 카드 */}
      {message.cardKind === 'WEEKLY_CARE_BRIEFING' && message.proactiveCareBriefing && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-800 text-[11px] font-semibold">
              {message.proactiveCareBriefing.badgeLabel}
            </span>
            <span className="text-[11px] text-slate-500">
              {formatScheduleLabelKo(loadWeeklyCareSchedule())}
            </span>
          </div>

          <div className="rounded-lg bg-white border border-slate-200 p-2.5 text-xs text-slate-700 space-y-1 leading-relaxed">
            <div className="font-semibold text-slate-900">
              {message.proactiveCareBriefing.headlineLine1}
            </div>
            <div className="text-slate-600">
              {message.proactiveCareBriefing.schedulePromptLine2}
            </div>
          </div>

          {message.proactiveCareBriefing.executed ? (
            <div className="px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>
                  실제 정리 완료 및 정기 손보기 예약 ({message.proactiveCareBriefing.createdRestoreId || '완료'})
                </span>
              </div>
              {message.proactiveCareBriefing.approvedTypedText && (
                <div className="text-[11.5px] text-emerald-800/95 leading-relaxed whitespace-pre-line pl-5.5">
                  {message.proactiveCareBriefing.approvedTypedText}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={busyId === 'weekly_care_exec'}
                onClick={async () => {
                  const st = useSaySeeStore.getState();
                  const isMobileCareMode =
                    st.isStoreAppMode ||
                    st.layout === 'mobile' ||
                    (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));
                  if (isMobileCareMode) {
                    recordCareCompletionTimestamp();
                    saveWeeklyCareSchedule({ enabled: true });
                    onUpdateMessage({
                      ...message,
                      followUpSuggestions: [],
                      proactiveCareBriefing: {
                        ...message.proactiveCareBriefing!,
                        executed: true,
                        scheduleConfirmed: true,
                        approvedTypedText: '사진 정리 탭을 열어드리고 정기 손보기 알림을 켰습니다.',
                        createdRestoreId: '모바일 정리',
                      },
                    });
                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(new CustomEvent('ghosti_focus_photo_care_tab', { detail: { tab: 'auto' } }));
                      if (/Android/i.test(navigator.userAgent || '')) {
                        window.dispatchEvent(new CustomEvent('ghosti_trigger_mobile_cleaner_scan'));
                      }
                    }
                    onToast?.('사진 정리 탭을 열어드리고 정기 손보기를 켰습니다.');
                    return;
                  }
                  setBusyId('weekly_care_exec');
                  const osRes = await executeRealOsAction(
                    'boot_lag_clean_bloatware',
                    '정기 청소 및 예약 승인'
                  );
                  setBusyId(null);
                  const isActuallyOk = Boolean(osRes?.ok);
                  const realDetailText = [osRes?.summary, osRes?.detail]
                    .map((v) => String(v || '').trim())
                    .filter(Boolean)
                    .join('\n');
                  if (!isActuallyOk) {
                    onToast?.(
                      realDetailText ||
                        '현재 바로 정리할 상주 보안프로그램이 없거나 관리자 권한 승인이 취소되어 실행되지 않았습니다.'
                    );
                    return;
                  }
                  const restoreId = String((osRes as any).restoreId || '').trim() || '정리 완료';
                  recordCareCompletionTimestamp(message.proactiveCareBriefing?.ramUsedPercent ?? undefined);
                  saveWeeklyCareSchedule({ enabled: true });
                  onUpdateMessage({
                    ...message,
                    followUpSuggestions: [],
                    proactiveCareBriefing: {
                      ...message.proactiveCareBriefing!,
                      executed: true,
                      scheduleConfirmed: true,
                      approvedTypedText:
                        realDetailText ||
                        '상주 보안프로그램 및 백그라운드 절전 정리를 실제로 실행했습니다.',
                      createdRestoreId: restoreId,
                    },
                  });
                  onToast?.(
                    String(osRes?.summary || '').trim() ||
                      '상주 보안프로그램 정리를 실제로 완료하고 정기 손보기를 켰습니다.'
                  );
                }}
                className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {busyId === 'weekly_care_exec'
                  ? '실제 PC 상주 앱 정리 실행 중...'
                  : '지금 정리하고 정기 손보기 켜기'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 11-B2) 심층 프로그램 제거 카드 */}
      {message.cardKind === 'DEEP_UNINSTALL_GATE' && message.deepUninstallPayload && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-bold text-slate-900 text-[13px]">
              {message.deepUninstallPayload.targetAppLabel} 제거 점검
            </span>
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-medium text-slate-600">
              {message.deepUninstallPayload.summaryBadge}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white border border-slate-200 p-2 flex sm:block items-center justify-between">
              <div className="text-[11px] text-slate-500">실행 중 프로세스</div>
              <div className="text-sm font-bold text-slate-900">
                {message.deepUninstallPayload.runningProcessCount}개
              </div>
            </div>
            <div className="rounded-lg bg-white border border-slate-200 p-2 flex sm:block items-center justify-between">
              <div className="text-[11px] text-slate-500">서비스 · 작업 스케줄</div>
              <div className="text-sm font-bold text-slate-900">
                {message.deepUninstallPayload.serviceAndTaskCount}개
              </div>
            </div>
            <div className="rounded-lg bg-white border border-slate-200 p-2 flex sm:block items-center justify-between">
              <div className="text-[11px] text-slate-500">잔여 폴더 용량</div>
              <div className="text-sm font-bold text-slate-900">
                {message.deepUninstallPayload.totalResidualMb}MB
              </div>
            </div>
          </div>

          {((message.deepUninstallPayload.sampleProcesses || []).length > 0 ||
            (message.deepUninstallPayload.sampleServicesAndTasks || []).length > 0 ||
            (message.deepUninstallPayload.sampleFolders || []).length > 0) && (
            <div className="rounded-lg bg-white border border-slate-200 p-2.5 text-[11.5px] text-slate-700 space-y-1.5">
              <div className="font-semibold text-slate-800">감지된 프로세스 · 서비스 · 잔여 폴더</div>
              {[
                ...(message.deepUninstallPayload.sampleProcesses || []),
                ...(message.deepUninstallPayload.sampleServicesAndTasks || []),
              ]
                .slice(0, 6)
                .map((item, idx) => (
                  <div key={`proc-${idx}`} className="flex items-center gap-1.5">
                    <span className="text-slate-400">·</span>
                    <span className="font-mono break-all">{String(item ?? '')}</span>
                  </div>
                ))}

              {message.deepUninstallPayload.residualFolderItems &&
              message.deepUninstallPayload.residualFolderItems.length > 0 ? (
                <div className="pt-1.5 space-y-1 border-t border-slate-100">
                  <div className="text-[11px] font-semibold text-slate-700">
                    휴지통으로 이동할 잔여 폴더 선택 (해제 시 유지):
                  </div>
                  {message.deepUninstallPayload.residualFolderItems.map((fItem, fIdx) => {
                    const selectedList =
                      message.deepUninstallPayload?.selectedFolderPaths ??
                      message.deepUninstallPayload?.residualFolderItems?.map((x) => x.path) ??
                      [];
                    const isChecked = selectedList.includes(fItem.path);
                    return (
                      <label
                        key={`${fItem.path}_${fIdx}`}
                        className="flex items-center gap-2 cursor-pointer select-none"
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={Boolean(message.deepUninstallPayload?.executed)}
                          onChange={(e) => {
                            if (!message.deepUninstallPayload) return;
                            const nextSel = e.target.checked
                              ? Array.from(new Set([...selectedList, fItem.path]))
                              : selectedList.filter((p) => p !== fItem.path);
                            onUpdateMessage({
                              ...message,
                              deepUninstallPayload: {
                                ...message.deepUninstallPayload,
                                selectedFolderPaths: nextSel,
                              },
                            });
                          }}
                          className="accent-slate-900 rounded cursor-pointer"
                        />
                        <span className="font-mono break-all text-slate-700">
                          {String(fItem.path || '')} ({Number(fItem.sizeMb ?? 0)}MB)
                        </span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                (message.deepUninstallPayload.sampleFolders || []).slice(0, 6).map((item, idx) => (
                  <div key={`dir-${idx}`} className="flex items-center gap-1.5">
                    <span className="text-slate-400">·</span>
                    <span className="font-mono break-all">{String(item ?? '')}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {message.deepUninstallPayload.executionError && !message.deepUninstallPayload.executed && (
            <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs whitespace-pre-line">
              {message.deepUninstallPayload.executionError}
            </div>
          )}

          {message.deepUninstallPayload.executed ? (
            <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold space-y-1">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                제거 완료 (잔여 폴더는 시스템 휴지통으로 이동됨)
              </div>
              {message.deepUninstallPayload.executionReportKo && (
                <div className="text-[12px] text-slate-700 font-normal leading-relaxed whitespace-pre-line pt-1.5 border-t border-emerald-200/70 mt-1">
                  {String(message.deepUninstallPayload.executionReportKo)
                    .replace(/🔥\s*/g, '')
                    .replace(/\*\*/g, '')
                    .replace(/`/g, '')
                    .trim()}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11.5px] text-slate-500">
                {busyId === 'deep_uninstall_exec'
                  ? '화면에 뜬 Windows 승인·공식 제거창에서 [예/제거]를 눌러주세요. 창을 마치면 자동으로 다음 단계로 넘어갑니다.'
                  : '잔여 폴더는 영구 삭제하지 않고 시스템 휴지통으로 이동합니다.'}
              </span>
              <button
                type="button"
                disabled={busyId === 'deep_uninstall_exec'}
                onClick={async () => {
                  if (!message.deepUninstallPayload) return;
                  setBusyId('deep_uninstall_exec');
                  const res = await executeDeepUninstallApproval(
                    message.deepUninstallPayload,
                    '심층 제거 실행 (버튼 승인)'
                  );
                  setBusyId(null);
                  if (!res.ok) {
                    onUpdateMessage({
                      ...message,
                      deepUninstallPayload: {
                        ...message.deepUninstallPayload,
                        executionError: res.reportKo,
                      },
                    });
                    onToast?.(res.reportKo);
                    return;
                  }
                  onUpdateMessage({
                    ...message,
                    deepUninstallPayload: {
                      ...message.deepUninstallPayload,
                      executed: true,
                      executionError: undefined,
                      approvedTypedText: '심층 제거 실행',
                      snapshotFile: res.snapshotFile,
                      executionReportKo: res.reportKo,
                    },
                    healthRecordIssued: res.healthRecord || message.healthRecordIssued,
                  });
                  onToast?.('제거가 완료되었으며 잔여 폴더는 휴지통으로 이동했습니다.');
                }}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                {busyId === 'deep_uninstall_exec' ? '제거 중...' : '제거 실행'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 11-B3) 부팅·보안모듈 정리 승인 카드 */}
      {message.cardKind === 'BOOT_CARE_PREVIEW_GATE' && message.bootCarePreviewPayload && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-[12.5px]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-bold text-slate-900">
              {message.bootCarePreviewPayload.mode === 'SCHEDULE_REBOOT'
                ? `새벽 ${message.bootCarePreviewPayload.scheduleTime} 자동 재부팅 예약`
                : '미사용 보안모듈 · 자동실행 정리 미리보기'}
            </span>
            <span className="text-[11px] text-slate-500">업무용 필수 보안 제외</span>
          </div>

          <div className="rounded-lg bg-white border border-slate-200 p-2.5 text-xs text-slate-700 space-y-1.5 whitespace-pre-line">
            <div>{message.bootCarePreviewPayload.uptimeSummaryKo}</div>
            {message.bootCarePreviewPayload.mode === 'CLEAN_BLOATWARE' && (
              <div className="pt-1 border-t border-slate-100 text-[11.5px] text-slate-600">
                {(message.bootCarePreviewPayload.detectedPlugins || []).length > 0 ? (
                  <>
                    감지된 미사용 보안 모듈 ({(message.bootCarePreviewPayload.detectedPlugins || []).length}종):{' '}
                    <span className="text-slate-900 font-mono">
                      {(message.bootCarePreviewPayload.detectedPlugins || []).slice(0, 6).join(', ')}
                    </span>
                  </>
                ) : (
                  <span>현재 실행 중인 미사용 보안 모듈이 없습니다.</span>
                )}
              </div>
            )}
          </div>

          {message.bootCarePreviewPayload.executionError && !message.bootCarePreviewPayload.approved && (
            <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              {message.bootCarePreviewPayload.executionError}
            </div>
          )}

          {message.bootCarePreviewPayload.approved ? (
            <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {message.bootCarePreviewPayload.undone
                    ? `원래 설정으로 되돌리기 완료 (${message.bootCarePreviewPayload.createdRestoreId || '#1'})`
                    : `정리 완료${
                        message.bootCarePreviewPayload.createdRestoreId
                          ? ` (${message.bootCarePreviewPayload.createdRestoreId})`
                          : ''
                      }`}
                </span>
                {message.bootCarePreviewPayload.mode === 'CLEAN_BLOATWARE' &&
                  !message.bootCarePreviewPayload.undone && (
                    <button
                      type="button"
                      disabled={busyId === 'boot_care_undo'}
                      onClick={async () => {
                        const rid = message.bootCarePreviewPayload?.createdRestoreId || 'LATEST';
                        setBusyId('boot_care_undo');
                        const res = await executeRestorePointRollback(rid, '원래대로 되돌려줘');
                        setBusyId(null);
                        if (res.ok && message.bootCarePreviewPayload) {
                          onUpdateMessage({
                            ...message,
                            bootCarePreviewPayload: {
                              ...message.bootCarePreviewPayload,
                              undone: true,
                              executionSummaryKo: res.message,
                            },
                          });
                        }
                        onToast?.(res.message);
                      }}
                      className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 border border-emerald-300 text-emerald-900 text-[11.5px] font-medium cursor-pointer"
                    >
                      {busyId === 'boot_care_undo' ? '복원 중...' : '원래대로 되돌리기'}
                    </button>
                  )}
              </div>
              {message.bootCarePreviewPayload.executionSummaryKo && (
                <div className="text-[11.5px] text-slate-700 font-normal whitespace-pre-line">
                  {message.bootCarePreviewPayload.executionSummaryKo}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className="text-[11.5px] text-slate-500">
                확인 후 버튼을 누르거나 &ldquo;응 진행해&rdquo;라고 입력해 주세요.
              </span>
              <button
                type="button"
                disabled={busyId === 'boot_care_approve'}
                onClick={async () => {
                  if (!message.bootCarePreviewPayload) return;
                  setBusyId('boot_care_approve');
                  const res = await executeBootCarePreviewApproval(
                    message.bootCarePreviewPayload,
                    '응, 안전 정리해줘 (버튼 승인)'
                  );
                  setBusyId(null);
                  onUpdateMessage({
                    ...message,
                    bootCarePreviewPayload: {
                      ...message.bootCarePreviewPayload,
                      approved: res.ok,
                      approvedTypedText: '응, 안전 정리해줘',
                      createdRestoreId: res.restoreId,
                      executionSummaryKo: res.ok ? res.summaryKo : undefined,
                      executionError: res.ok ? undefined : res.summaryKo,
                      undone: false,
                    },
                    healthRecordIssued: res.healthRecord || message.healthRecordIssued,
                  });
                  onToast?.(res.summaryKo);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                {busyId === 'boot_care_approve'
                  ? '진행 중...'
                  : message.bootCarePreviewPayload.mode === 'SCHEDULE_REBOOT'
                  ? `새벽 ${message.bootCarePreviewPayload.scheduleTime} 예약`
                  : '✅ 응, 안전 정리해줘'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 11-B3b) 은행·관공서 보안앱 절전 현황 도표 카드 (반복 없는 심플 1회 정리) */}
      {message.cardKind === 'SECURITY_SLEEP_RESULT_CARD' && message.securitySleepPayload && (() => {
        const sp = message.securitySleepPayload;
        return (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold text-slate-900 text-[13.5px]">
                  은행·관공서 보안앱 절전 현황
                </span>
                <span className="px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold">
                  절전 중 {sp.sleepingModules.length}종
                </span>
                {sp.reclaimedMb > 0 && sp.stoppedCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                    메모리 약 {sp.reclaimedMb}MB 확보
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('ghosti_toss_to_monster_chat', {
                      detail: { query: '절전해 둔 보안프로그램 다시 깨워줘' },
                    })
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-teal-50 border border-teal-300 text-teal-800 text-[11.5px] font-semibold transition cursor-pointer shrink-0"
              >
                보안앱 다시 깨우기
              </button>
            </div>

            {sp.sleepingModules.length > 0 || sp.selfDefenseModules.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {sp.sleepingModules.map((mod, idx) => (
                  <div
                    key={`sleep-${idx}`}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
                  >
                    <div className="min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-2">
                      <span className="font-semibold text-slate-900 text-[12.5px] truncate">
                        {mod.name}
                      </span>
                      <span className="text-[11.5px] text-slate-500 truncate">{mod.role}</span>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
                      절전 중
                    </span>
                  </div>
                ))}
                {sp.selfDefenseModules.map((mod, idx) => (
                  <div
                    key={`selfdef-${idx}`}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 bg-amber-50/35"
                  >
                    <div className="min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-2">
                      <span className="font-semibold text-slate-900 text-[12.5px] truncate">
                        {mod.name}
                      </span>
                      <span className="text-[11.5px] text-amber-800/90 truncate">
                        커널 자가보호 상주 · 미사용 시 정식 제거 권장
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('ghosti_toss_to_monster_chat', {
                            detail: { query: `${mod.name} 삭제해줘` },
                          })
                        )
                      }
                      className="px-2.5 py-0.5 rounded-full bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 text-[11px] font-semibold cursor-pointer shrink-0"
                    >
                      완전 삭제
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-4 py-4 text-[12.5px] text-slate-600">
                현재 실행 중인 절전 대상 은행·관공서 보안프로그램이 없습니다.
              </div>
            )}
            {sp.sleepingModules.length > 0 && (
              <div className="px-4 py-2 bg-slate-50/80 border-t border-slate-100 text-[11.5px] text-slate-600 break-keep">
                ⚡ 자동 절전·기상 켜짐 · 은행·관공서 접속 시 1초 자동 기상, <strong className="text-slate-800">모든 은행·관공서 창을 닫은 뒤 15분 후 자동 재절전</strong>됩니다.
              </div>
            )}
          </div>
        );
      })()}

      {/* 11-B4) Windows 기본 백신 점검 카드 */}
      {message.cardKind === 'DEFENDER_GUARD_CARD' && message.defenderGuardPayload && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-bold text-slate-900 text-[13px]">
              Windows 기본 백신 · 보안 상태
            </span>
            <span className="text-[11px] text-slate-500">
              업데이트: {message.defenderGuardPayload.signatureUpdatedAt || '최신'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white border border-slate-200 p-2">
              <div className="text-[10.5px] text-slate-500">실시간 감시</div>
              <div className={`text-xs font-bold mt-0.5 ${message.defenderGuardPayload.realTimeProtection ? 'text-emerald-700' : 'text-amber-700'}`}>
                {message.defenderGuardPayload.realTimeProtection ? '켜짐' : '확인 필요'}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-slate-200 p-2">
              <div className="text-[10.5px] text-slate-500">방화벽</div>
              <div className={`text-xs font-bold mt-0.5 ${message.defenderGuardPayload.firewallEnabled ? 'text-emerald-700' : 'text-amber-700'}`}>
                {message.defenderGuardPayload.firewallEnabled ? '켜짐' : '확인 필요'}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-slate-200 p-2">
              <div className="text-[10.5px] text-slate-500">랜섬웨어 보호</div>
              <div className="text-xs font-bold text-slate-800 mt-0.5">
                {message.defenderGuardPayload.ransomwareShieldEnabled ? '켜짐' : '설정 가능'}
              </div>
            </div>
          </div>

          {message.defenderGuardPayload.scanRunning && (
            <div className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium flex items-center gap-2">
              <Activity className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
              <span>바이러스 검사를 진행하고 있습니다...</span>
            </div>
          )}

          {!message.defenderGuardPayload.scanRunning && message.defenderGuardPayload.lastScanResultKo && (
            <div className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 whitespace-pre-line">
              {message.defenderGuardPayload.lastScanResultKo.replace(/\*\*/g, '')}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={message.defenderGuardPayload.scanRunning || busyId === 'def_quick'}
              onClick={async () => {
                setBusyId('def_quick');
                const r = await fetchDefenderGuardState('defender_quick_scan');
                setBusyId(null);
                if (r.payload) {
                  onUpdateMessage({ ...message, defenderGuardPayload: r.payload });
                }
                onToast?.(r.summaryKo.replace(/\*\*/g, ''));
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold cursor-pointer"
            >
              빠른 검사
            </button>

            <button
              type="button"
              disabled={busyId === 'def_sig'}
              onClick={async () => {
                setBusyId('def_sig');
                const r = await fetchDefenderGuardState('defender_update_signature');
                setBusyId(null);
                if (r.payload) {
                  onUpdateMessage({
                    ...message,
                    defenderGuardPayload: {
                      ...r.payload,
                      lastScanResultKo: r.summaryKo,
                    },
                  });
                }
                onToast?.(r.summaryKo.replace(/\*\*/g, ''));
              }}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              {busyId === 'def_sig' ? '업데이트 중...' : '보안 DB 업데이트'}
            </button>

            {(message.defenderGuardPayload.removableDrives || []).map((usb) => (
              <button
                key={usb.drive}
                type="button"
                disabled={message.defenderGuardPayload?.scanRunning || busyId === `usb_${usb.drive}`}
                onClick={async () => {
                  setBusyId(`usb_${usb.drive}`);
                  const r = await fetchDefenderGuardState('defender_custom_scan', usb.drive);
                  setBusyId(null);
                  if (r.payload) {
                    onUpdateMessage({ ...message, defenderGuardPayload: r.payload });
                  }
                  onToast?.(r.summaryKo.replace(/\*\*/g, ''));
                }}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium cursor-pointer"
              >
                {usb.label} 검사
              </button>
            ))}

            <button
              type="button"
              onClick={async () => {
                const r = await fetchDefenderGuardState('defender_open_ransomware_shield');
                onToast?.(r.summaryKo);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              랜섬웨어 폴더 보호
            </button>

            <button
              type="button"
              onClick={async () => {
                const r = await fetchDefenderGuardState('defender_open_quarantine_history');
                onToast?.(r.summaryKo);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              격리함 · 기록
            </button>

            {!message.defenderGuardPayload.realTimeProtection && (
              <button
                type="button"
                onClick={async () => {
                  const r = await fetchDefenderGuardState('defender_open_threat_settings');
                  onToast?.(r.summaryKo);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
              >
                실시간 감시 켜기
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200">
            <input
              type="text"
              value={customScanPath}
              onChange={(e) => setCustomScanPath(e.target.value)}
              placeholder="검사할 폴더 경로 (예: D:\Downloads)"
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-[11.5px] text-slate-900 placeholder:text-slate-400"
            />
            <button
              type="button"
              disabled={!customScanPath.trim() || message.defenderGuardPayload.scanRunning || busyId === 'def_custom'}
              onClick={async () => {
                const p = customScanPath.trim();
                if (!p) return;
                setBusyId('def_custom');
                const r = await fetchDefenderGuardState('defender_custom_scan', p);
                setBusyId(null);
                if (r.payload) {
                  onUpdateMessage({ ...message, defenderGuardPayload: r.payload });
                }
                onToast?.(r.summaryKo.replace(/\*\*/g, ''));
              }}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium shrink-0 cursor-pointer disabled:opacity-40"
            >
              지정 폴더 검사
            </button>
          </div>
        </div>
      )}

      {/* 11-B5) 시작프로그램 관리 카드 (Windows 11 설정 · CleanMyMac 표준 미니멀 리스트 + 아이콘 토글 UX) */}
      {message.cardKind === 'STARTUP_MANAGER_CARD' && message.startupManagerPayload && (() => {
        const items = message.startupManagerPayload.items;
        const enabledCnt = items.filter((x) => x.enabled).length;
        const disabledCnt = items.filter((x) => !x.enabled).length;

        const formatStartupDisplay = (rawName: string, rawCmd: string) => {
          let title = (rawName || '').trim();
          if (/^GoogleChromeAutoLaunch_[0-9A-Fa-f]+$/i.test(title)) {
            title = 'Google Chrome (자동 실행)';
          } else if (/^MicrosoftEdgeAutoLaunch_[0-9A-Fa-f]+$/i.test(title)) {
            title = 'Microsoft Edge (자동 실행)';
          } else if (/^BraveSoftwareAutoLaunch_[0-9A-Fa-f]+$/i.test(title)) {
            title = 'Brave 브라우저 (자동 실행)';
          } else {
            title = title.replace(/_[0-9A-Fa-f]{12,}$/, '');
          }

          // 따옴표 및 실행 인자(--no-startup-window 등)를 분리해 깔끔한 실행파일명과 폴더 경로 추출
          const quotedMatch = (rawCmd || '').match(/^"([^"]+)"/);
          const barePathMatch = (rawCmd || '').match(/^([A-Za-z]:\\.+?\.(?:exe|bat|cmd|vbs|lnk))(?:\s|$)/i)
            || (rawCmd || '').match(/^([^\s"]+\.(?:exe|bat|cmd|vbs|lnk))/i);
          const cleanPath = (quotedMatch?.[1] || barePathMatch?.[1] || rawCmd || '').trim();
          const hasFolderPath = /^[A-Za-z]:[\\/]/.test(cleanPath) && /[\\/]/.test(cleanPath);
          const folderDir = hasFolderPath ? cleanPath.replace(/[\\/][^\\/]+$/, '') : '';
          const exeName = cleanPath.split(/[\\/]/).pop() || cleanPath;
          const probe = `${title} ${exeName} ${cleanPath}`.toLowerCase();

          let summary = '윈도우가 켜질 때 함께 자동 실행되는 등록 프로그램';
          if (/chrome/.test(probe)) summary = '웹 브라우저를 빠르게 열기 위한 크롬 백그라운드 자동 시작';
          else if (/msedge|edge/.test(probe)) summary = '웹 브라우저를 빠르게 열기 위한 엣지 백그라운드 자동 시작';
          else if (/kakaotalk/.test(probe)) summary = '컴퓨터를 켜면 카카오톡이 바로 열리도록 도와주는 자동 시작';
          else if (/mybox|ndrive/.test(probe)) summary = '네이버 MYBOX 클라우드 폴더를 내 컴퓨터와 자동 연결하는 도우미';
          else if (/googledrive/.test(probe)) summary = '구글 드라이브 폴더를 내 컴퓨터와 실시간 동기화하는 도우미';
          else if (/onedrive/.test(probe)) summary = '마이크로소프트 원드라이브 클라우드 폴더 자동 동기화 도우미';
          else if (/dropbox/.test(probe)) summary = '드롭박스 클라우드 폴더를 내 컴퓨터와 자동 연결하는 도우미';
          else if (/adobe|acrobat|collabsync/.test(probe)) summary = '어도비 PDF 문서 동기화 및 업데이트 확인 도우미';
          else if (/figma/.test(probe)) summary = '피그마 디자인 작업 시 내 컴퓨터 글꼴을 연결해 주는 보조 도구';
          else if (/startccc|allistart|clistart|ati\.ace|radeon|amd/.test(probe)) summary = 'AMD 그래픽카드 화면·해상도 설정을 불러오는 자동 시작 도구';
          else if (/nvidia|nvbackend|nvcontainer/.test(probe)) summary = 'NVIDIA 그래픽카드 화면 설정 및 보조 기능 자동 시작 도구';
          else if (/igfx|intel/.test(probe)) summary = '인텔 내장 그래픽 화면·소리 보조 설정 자동 시작 도구';
          else if (/realtek|rtkaud|ravcpl/.test(probe)) summary = '스피커·마이크 소리 연결을 도와주는 오디오 제어 도구';
          else if (/seagull|ssdal/.test(probe)) summary = '바코드·라벨 프린터 연결을 대기하는 드라이버 보조 도구';
          else if (/ahnlab|v3lite|v3clinic/.test(probe)) summary = '안랩 V3 실시간 보안 점검 및 바이러스 감시 프로그램';
          else if (/alyac|estsoft|alupdate/.test(probe)) summary = '이스트소프트 알약·알툴즈 자동 업데이트 및 보안 보조 도구';
          else if (/hancom|hncupdate/.test(probe)) summary = '한컴오피스(한글) 자동 업데이트 확인 도우미';
          else if (/crossex|touchen|delfino|veraport|anysign|iniline|astx|nprotect/.test(probe)) summary = '은행·관공서 홈페이지 이용 시 설치된 키보드·인증 보안 프로그램';
          else if (/steam/.test(probe)) summary = '스팀 게임 런처를 컴퓨터 시작 시 자동으로 여는 항목';
          else if (/discord/.test(probe)) summary = '디스코드 음성·채팅 메신저를 부팅 시 자동으로 여는 항목';
          else if (/slack/.test(probe)) summary = '슬랙 업무용 메신저를 컴퓨터 시작 시 자동으로 여는 항목';
          else if (/notion/.test(probe)) summary = '노션 앱을 컴퓨터 시작 시 빠르게 열도록 준비하는 항목';
          else if (/zoom/.test(probe)) summary = '줌 화상회의 앱을 컴퓨터 시작 시 자동 대기시키는 항목';
          else if (/teams/.test(probe)) summary = '마이크로소프트 팀즈 메신저를 부팅 시 자동으로 여는 항목';
          else if (/logi|lghub/.test(probe)) summary = '로지텍 마우스·키보드 버튼 설정을 적용하는 도우미';
          else if (/merlin|z_core|ghosti/.test(probe)) summary = '귀신같이 내 컴퓨터 정리·보호를 담당하는 필수 연결 엔진';
          else if (/sensetalk|senstalk/.test(probe)) summary = '센스톡 메시지 전송을 도와주는 내 컴퓨터 연결 엔진';
          else if (/tailscale/.test(probe)) summary = '외부 기기와 안전하게 연결해 주는 보안 네트워크 도구';

          return {
            title: title || exeName || '시작프로그램',
            summary,
            cleanPath,
            hasFolderPath,
            folderDir,
            exeName,
          };
        };

        return (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="font-bold text-slate-900 text-[13px]">
              부팅 시작프로그램 관리 ({items.length}개)
            </div>
            <span className="text-[11px] font-medium text-slate-500 shrink-0">
              켜짐 {enabledCnt}개 · 꺼둠 {disabledCnt}개
            </span>
          </div>

          {message.startupManagerPayload.lastToggleNoteKo && (
            <div
              className={`px-2.5 py-1.5 rounded-lg border text-[11.5px] leading-snug ${
                message.startupManagerPayload.lastToggleOk === false
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              {message.startupManagerPayload.lastToggleNoteKo}
            </div>
          )}

          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
            {items.map((stItem) => {
              const isBusyRow = busyId === `st_${stItem.id}`;
              const isOpeningRow = busyId === `st_open_${stItem.id}`;
              const isCmdExpanded = expandedStartupIds.has(stItem.id);
              const isMissingFile = stItem.fileExists === false || missingStartupIds.has(stItem.id);
              const isVerifiedExists = stItem.fileExists === true || verifiedStartupIds.has(stItem.id);
              const {
                title: dispTitle,
                summary: dispSummary,
                cleanPath,
                hasFolderPath,
                folderDir,
                exeName,
              } = formatStartupDisplay(stItem.name, stItem.resolvedPath || stItem.command);

              const effectiveSummary = isMissingFile
                ? '이미 삭제된 프로그램의 남은 시작 흔적 (현재 PC에 실제 파일 없음)'
                : dispSummary;
              const hoverFullSentence = effectiveSummary
                ? `${dispTitle} — ${effectiveSummary}`
                : dispTitle;

              const toggleCmdExpand = () => {
                setExpandedStartupIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(stItem.id)) next.delete(stItem.id);
                  else next.add(stItem.id);
                  return next;
                });
              };
              const shortLoc = !stItem.enabled
                ? '꺼둠'
                : stItem.requiresAdmin
                ? '공용'
                : '내 계정';
              return (
              <div
                key={stItem.id}
                className="rounded-lg bg-white border border-slate-200 px-3 py-2 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={cleanPath ? toggleCmdExpand : undefined}
                    title={hoverFullSentence}
                    className="min-w-0 flex-1 text-left group cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className="font-semibold text-[12.5px] text-slate-900 break-words leading-snug group-hover:text-teal-800 transition-colors">
                        {dispTitle}
                      </span>
                      {isMissingFile && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold shrink-0">
                          삭제된 앱 흔적 · 파일 없음
                        </span>
                      )}
                      {cleanPath && (
                        <span className="text-slate-400 group-hover:text-slate-600 shrink-0">
                          {isCmdExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded font-medium shrink-0 ${
                          !stItem.enabled
                            ? 'bg-slate-100 text-slate-500'
                            : stItem.requiresAdmin
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-sky-50 text-sky-700'
                        }`}
                      >
                        {shortLoc}
                      </span>
                      {effectiveSummary && (
                        <span
                          title={effectiveSummary}
                          className={`text-[11px] truncate ${
                            isMissingFile ? 'text-amber-700 font-medium' : 'text-slate-500'
                          }`}
                        >
                          {effectiveSummary}
                        </span>
                      )}
                    </div>
                  </button>

                  {isMissingFile ? (
                    <span className="px-2 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-semibold shrink-0">
                      삭제됨 (실행 불가)
                    </span>
                  ) : stItem.isProtected ? (
                    <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-500 text-[10.5px] font-medium shrink-0">
                      필수 보호
                    </span>
                  ) : (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={stItem.enabled}
                      disabled={isBusyRow}
                      title={
                        stItem.requiresAdmin
                          ? '공용 항목입니다. 변경 시 윈도우 관리자 허용 창이 뜰 수 있습니다.'
                          : stItem.enabled
                          ? '클릭하여 부팅 시 자동 실행 끄기'
                          : '클릭하여 부팅 시 자동 실행 켜기'
                      }
                      onClick={async () => {
                        setBusyId(`st_${stItem.id}`);
                        const targetEnable = !stItem.enabled;
                        const res = await toggleStartupProgramItem(stItem.id, targetEnable);
                        const fresh = await fetchStartupManagerPayload();
                        setBusyId(null);

                        const prevItems = message.startupManagerPayload!.items;
                        let nextItems = prevItems;
                        if (fresh.payload?.items && fresh.payload.items.length > 0) {
                          const freshById = new Map(fresh.payload.items.map((x) => [x.id.toLowerCase(), x]));
                          const preserved = prevItems
                            .map((old) => freshById.get(old.id.toLowerCase()))
                            .filter((x): x is NonNullable<typeof x> => Boolean(x));
                          const preservedIds = new Set(preserved.map((x) => x.id.toLowerCase()));
                          const added = fresh.payload.items.filter((x) => !preservedIds.has(x.id.toLowerCase()));
                          nextItems = [...preserved, ...added];
                        } else if (res.ok) {
                          nextItems = prevItems.map((it) =>
                            it.id === stItem.id
                              ? {
                                  ...it,
                                  enabled: targetEnable,
                                  locationLabel: targetEnable ? it.locationLabel : '꺼둠 · 다시 켜기 가능',
                                }
                              : it
                          );
                        }

                        const nextEn = nextItems.filter((x) => x.enabled).length;
                        const nextDis = nextItems.filter((x) => !x.enabled).length;
                        const updatedText = message.text.replace(
                          /\(켜짐\s*\d+개\s*·\s*꺼둠\s*\d+개\)/,
                          `(켜짐 ${nextEn}개 · 꺼둠 ${nextDis}개)`
                        );

                        onUpdateMessage({
                          ...message,
                          text: updatedText,
                          startupManagerPayload: {
                            items: nextItems,
                            lastToggleNoteKo: res.message,
                            lastToggleOk: res.ok,
                          },
                        });
                        onToast?.(res.message);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer border transition-colors disabled:opacity-60 ${
                        stItem.enabled
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 transition-colors ${
                          stItem.enabled ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <span>{isBusyRow ? '변경 중' : stItem.enabled ? '켜짐' : '꺼짐'}</span>
                    </button>
                  )}
                </div>

                {isCmdExpanded && cleanPath && (
                  <div className="pt-1.5 border-t border-slate-100 text-[11px] text-slate-600 space-y-1.5 leading-relaxed">
                    {dispTitle !== stItem.name && (
                      <div className="text-[10.5px] text-slate-500 break-all">등록 이름: {stItem.name}</div>
                    )}

                    {isMissingFile ? (
                      <div className="rounded-md bg-amber-50 border border-amber-200 px-2.5 py-2 text-amber-900 space-y-1">
                        <div className="font-semibold text-[11px] break-keep">
                          현재 내 컴퓨터에서 이미 삭제된 프로그램입니다 (옛 시작 등록 흔적)
                        </div>
                        <div className="text-[10.5px] text-amber-800 break-keep leading-snug">
                          예전에 프로그램을 지울 때 윈도우 시작 목록에만 이름과 옛날 주소가 남은 상태라 실제 폴더·파일이 없습니다. 우측 스위치를 [꺼짐]으로 두시면 부팅 시 아무것도 실행되지 않아 안전합니다.
                        </div>
                        <div className="font-mono text-[10px] text-amber-700/80 break-all pt-0.5">
                          남아 있던 옛 주소: {cleanPath}
                        </div>
                      </div>
                    ) : hasFolderPath ? (
                      <>
                        <div className="space-y-0.5">
                          <div className="font-mono text-[10.5px] break-all text-slate-700">
                            폴더 주소: {folderDir}
                          </div>
                          <div className="font-mono text-[10.5px] break-all text-slate-500">
                            실행 파일: {exeName}
                            {isVerifiedExists && (
                              <span className="ml-1.5 font-sans text-[10px] text-emerald-700 font-semibold">
                                (실제 파일 확인됨)
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            disabled={isOpeningRow}
                            onClick={async () => {
                              setBusyId(`st_open_${stItem.id}`);
                              const openRes = await openStartupProgramLocation(cleanPath);
                              setBusyId(null);
                              if (openRes.ok) {
                                setVerifiedStartupIds((prev) => {
                                  const next = new Set(prev);
                                  next.add(stItem.id);
                                  return next;
                                });
                                onToast?.(openRes.messageKo);
                              } else if (openRes.missingFile) {
                                setMissingStartupIds((prev) => {
                                  const next = new Set(prev);
                                  next.add(stItem.id);
                                  return next;
                                });
                                onToast?.(openRes.messageKo);
                              } else {
                                onToast?.(openRes.messageKo);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 font-semibold text-[10.5px] cursor-pointer transition-colors disabled:opacity-60"
                          >
                            <FolderOpen className="w-3 h-3 shrink-0" />
                            <span>{isOpeningRow ? '확인 중...' : '실제 폴더 열기'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(folderDir);
                                onToast?.('폴더 주소를 복사했어요. 탐색기 주소창에 붙여넣어 이동할 수 있습니다.');
                              } catch {
                                onToast?.(`폴더 주소: ${folderDir}`);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 font-medium text-[10.5px] cursor-pointer transition-colors"
                          >
                            <Copy className="w-3 h-3 shrink-0" />
                            <span>폴더 주소 복사</span>
                          </button>
                        </div>
                        <div className="text-[10px] text-slate-400 break-keep">
                          ※ 내 컴퓨터에서 실제 실행 파일 존재가 확인된 시작프로그램만 표시됩니다.
                        </div>
                      </>
                    ) : (
                      <div className="space-y-0.5 text-[10.5px]">
                        <div className="font-mono break-all text-slate-700">실행 명령: {cleanPath}</div>
                        <div className="text-slate-500 break-keep">
                          별도 폴더 주소 없이 윈도우 기본 시스템 경로에서 실행되는 드라이버·보조 항목입니다.
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        </div>
        );
      })()}

      {/* 11-B6) 설치된 프로그램 목록 카드 */}
      {message.cardKind === 'INSTALLED_APPS_CARD' && message.installedAppsPayload && (() => {
        const rawAppItems = Array.isArray(message.installedAppsPayload.items)
          ? message.installedAppsPayload.items
          : [];
        const qApp = appFilterQuery.trim().toLowerCase();
        const filteredApps = qApp
          ? rawAppItems.filter(
              (a) =>
                String(a?.name || '').toLowerCase().includes(qApp) ||
                String(a?.publisher || '').toLowerCase().includes(qApp)
            )
          : rawAppItems;
        return (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-xs">
            <div className="font-bold text-slate-900 text-[13px]">
              설치된 프로그램 목록 ({message.installedAppsPayload.totalCount ?? rawAppItems.length}개)
            </div>

            <input
              type="text"
              value={appFilterQuery}
              onChange={(e) => setAppFilterQuery(e.target.value)}
              placeholder="프로그램 이름 검색..."
              className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400"
            />

            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {filteredApps.slice(0, 40).map((app, appIdx) => (
                <div
                  key={`${String(app?.name || 'app')}_${appIdx}`}
                  className="rounded-lg bg-white border border-slate-200 px-2.5 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-semibold text-slate-900 break-words leading-snug">
                      {app.name}{' '}
                      {app.sizeMb > 0 && (
                        <span className="text-[10.5px] text-slate-500 font-normal">
                          ({app.sizeMb >= 1024 ? `${(app.sizeMb / 1024).toFixed(1)}GB` : `${app.sizeMb}MB`})
                        </span>
                      )}
                    </div>
                    {app.plainRoleKo && (
                      <div className="text-[11px] text-slate-700 leading-snug">
                        💡 {app.plainRoleKo}
                      </div>
                    )}
                    <div className="text-[10.5px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                      {app.lastUsedLabelKo ? (
                        <span className="font-medium text-slate-700">🕒 {app.lastUsedLabelKo}</span>
                      ) : null}
                      <span>
                        {app.publisher || '제조사 미표기'}
                        {app.installDate ? ` · 설치일 ${app.installDate}` : ''}
                      </span>
                    </div>
                  </div>
                  {app.isProtected ? (
                    <span className="px-2 py-1 rounded bg-slate-100 text-slate-500 text-[10.5px] font-medium shrink-0">
                      보호됨
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        void submitExternalMonsterChatQuery(
                          `${app.name} 완전히 삭제해줘`,
                          message.sourceTab || 'trash'
                        );
                      }}
                      className="px-2.5 py-1 rounded-md bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-rose-700 text-[11px] font-medium shrink-0 cursor-pointer"
                    >
                      제거 점검
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* 11-B7) [제미니 에이전트 자유 문답 + 다중 취사선택 PC 정리 카드 (2026-11-24 합의 5대 기둥)] */}
      {message.cardKind === 'AGENT_CARE_BATCH_CARD' && message.agentCareCardPayload && (() => {
        const card = message.agentCareCardPayload;
        const safeItems = Array.isArray(card.items) ? card.items : [];
        // 이미 실행된 구형 카드(executed=true, executedIds 미기록)의 경우 당시 selectedIds만 완료 처리하고 나머지 미체크 항목은 추가 선택 가능하게 유지
        const executedIdList = Array.isArray(card.executedIds)
          ? card.executedIds
          : card.executed && Array.isArray(card.selectedIds)
          ? card.selectedIds
          : [];
        const executedSet = new Set(executedIdList);
        const activeSelectedIds =
          card.executed && !card.executedIds ? [] : Array.isArray(card.selectedIds) ? card.selectedIds : [];
        const selectedSet = new Set(activeSelectedIds.filter((id) => !executedSet.has(id)));
        const selectedItemsList = safeItems.filter(
          (it) => it && selectedSet.has(it.id) && !it.isProtected && !executedSet.has(it.id)
        );
        const selectedCount = selectedItemsList.length;
        const selectedTotalMb = Math.round(
          selectedItemsList.reduce((acc, it) => acc + (Number(it.sizeMb) || 0), 0)
        );
        const allSelectedAreFileOrCache =
          selectedItemsList.length > 0 &&
          selectedItemsList.every((it) => {
            const c = String(it.cat || '');
            return (
              c.startsWith('DESKTOP_') ||
              c === 'SAFE_CACHE' ||
              c === 'USER_FOLDER' ||
              c === 'APP_DATA_HOG' ||
              c === 'USER_LARGE_ITEM'
            );
          });
        const allSelectedAreRats =
          selectedItemsList.length > 0 &&
          selectedItemsList.every((it) => Boolean(it.ratKind) || it.actionType === 'SECURITY_SLEEP');
        const allSelectedAreApps =
          selectedItemsList.length > 0 &&
          !allSelectedAreFileOrCache &&
          !allSelectedAreRats &&
          selectedItemsList.every((it) => {
            const c = String(it.cat || '');
            return (
              !it.ratKind &&
              !c.startsWith('DESKTOP_') &&
              c !== 'SAFE_CACHE' &&
              c !== 'USER_FOLDER' &&
              c !== 'APP_DATA_HOG' &&
              c !== 'USER_LARGE_ITEM' &&
              it.actionType !== 'SECURITY_SLEEP'
            );
          });
        const toggleItem = (id: string) => {
          if (executedSet.has(id)) return;
          const next = new Set(selectedSet);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          onUpdateMessage({
            ...message,
            agentCareCardPayload: {
              ...card,
              executedIds: executedIdList,
              selectedIds: Array.from(next),
            },
          });
        };
        const setMoveDrive = (drv: string) => {
          onUpdateMessage({
            ...message,
            agentCareCardPayload: {
              ...card,
              moveDestinationDrive: drv,
            },
          });
        };
        const hasFourGrid = Boolean(card.fourBucketSummaries && card.fourBucketSummaries.length === 4);
        const currentBucket: CareNormalizedBucketId | null = hasFourGrid
          ? activeCareBucket === null || (activeCareBucket as string) === 'NONE'
            ? null
            : activeCareBucket
          : null;
        const visibleItems = hasFourGrid
          ? currentBucket
            ? safeItems.filter((it) => classifyCareItemBucket(it) === currentBucket)
            : []
          : safeItems;
        const canOfferMoveDrive =
          Boolean(card.availableMoveDrives && card.availableMoveDrives.length > 0) &&
          (card.action === 'disk_hog_clean' ||
            card.action === 'desktop_batch_action' ||
            (hasFourGrid && (currentBucket === 'STORAGE' || currentBucket === 'DESKTOP')));

        const renderMoveDriveSwitch = () =>
          canOfferMoveDrive && card.availableMoveDrives ? (
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[11px] text-slate-600 font-medium">처리 방식:</span>
              <button
                type="button"
                onClick={() => setMoveDrive('')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                  !card.moveDestinationDrive
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                {card.items.every((it) => it.cat === 'SAFE_CACHE' || it.cat === 'DESKTOP_HIBERFIL')
                  ? '🧹 순수 캐시 즉시 비우기 (휴지통 오염 없음)'
                  : '🗑️ Windows 휴지통으로 안전 이동'}
              </button>
              {card.availableMoveDrives.map((dv) => (
                <button
                  key={dv.drive}
                  type="button"
                  onClick={() => setMoveDrive(dv.drive)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                    card.moveDestinationDrive === dv.drive
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  📦 {dv.drive}\귀신비서_보관함 으로 안전 이사 ({dv.freeGb}GB 여유)
                </button>
              ))}
            </div>
          ) : null;

        const renderCareItemsList = (targetItems: typeof card.items) => {
          if (targetItems.length === 0) return null;
          const selectableVisible = targetItems.filter((it) => !it.isProtected && !executedSet.has(it.id));
          const visibleSelectedCnt = selectableVisible.filter((it) => selectedSet.has(it.id)).length;
          const allVisibleChecked =
            selectableVisible.length > 0 && visibleSelectedCnt === selectableVisible.length;
          const safeRecommendVisible = selectableVisible.filter(
            (it) =>
              it.safetyBadge === 'SAFE_CLEAN' ||
              it.safetyBadge === 'DANGER_DELETE' ||
              it.safetyBadge === 'SAFE_DELETE'
          );
          const hasMixedSafetyItems =
            selectableVisible.some(
              (it) => it.safetyBadge === 'USER_CHECK' || it.safetyBadge === 'SLEEP_RECOMMEND'
            ) ||
            (visibleSelectedCnt > 0 && visibleSelectedCnt < selectableVisible.length);

          const handleSelectAllVisible = () => {
            const next = new Set(selectedSet);
            for (const it of selectableVisible) next.add(it.id);
            onUpdateMessage({
              ...message,
              agentCareCardPayload: {
                ...card,
                executedIds: executedIdList,
                selectedIds: Array.from(next),
              },
            });
          };

          const handleClearAllVisible = () => {
            const next = new Set(selectedSet);
            for (const it of selectableVisible) next.delete(it.id);
            onUpdateMessage({
              ...message,
              agentCareCardPayload: {
                ...card,
                executedIds: executedIdList,
                selectedIds: Array.from(next),
              },
            });
          };

          const handleSelectSafeOnlyVisible = () => {
            const next = new Set(selectedSet);
            for (const it of selectableVisible) next.delete(it.id);
            for (const it of safeRecommendVisible) next.add(it.id);
            onUpdateMessage({
              ...message,
              agentCareCardPayload: {
                ...card,
                executedIds: executedIdList,
                selectedIds: Array.from(next),
              },
            });
          };

          return (
            <div className="space-y-1.5">
              {selectableVisible.length > 0 && (
                <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold text-slate-800 whitespace-nowrap">
                      현재 목록 {selectableVisible.length}건 중{' '}
                      <strong className="text-teal-700">{visibleSelectedCnt}건</strong> 선택됨
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={handleSelectAllVisible}
                        disabled={allVisibleChecked}
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                          allVisibleChecked
                            ? 'bg-teal-50 border-teal-200 text-teal-800'
                            : 'bg-white hover:bg-teal-50 border-slate-300 hover:border-teal-300 text-slate-700 hover:text-teal-800'
                        }`}
                      >
                        전체 선택
                      </button>
                      <button
                        type="button"
                        onClick={handleClearAllVisible}
                        disabled={visibleSelectedCnt === 0}
                        className="px-2 py-0.5 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-default"
                      >
                        전체 해제
                      </button>
                      {safeRecommendVisible.length > 0 &&
                        safeRecommendVisible.length < selectableVisible.length && (
                          <button
                            type="button"
                            onClick={handleSelectSafeOnlyVisible}
                            className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-semibold transition-colors cursor-pointer"
                          >
                            안전 추천만 ({safeRecommendVisible.length}건)
                          </button>
                        )}
                    </div>
                  </div>
                  {hasMixedSafetyItems && (
                    <div className="text-[10.5px] text-slate-500 leading-snug break-keep">
                      안심 기준: 지워도 안전한 임시파일·광고앱만 기본 체크해 두고, 내 개인 파일·설치 앱(🔎 확인 후 선택)은 실수 방지를 위해 비워 두었어요.
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5 max-h-64 overflow-y-auto overflow-x-hidden pr-1">
                {targetItems.map((it) => {
                  const isItemExecuted = executedSet.has(it.id);
                  const checked = selectedSet.has(it.id) && !it.isProtected && !isItemExecuted;
                  const openablePath = String(it.path || '').trim();
                  const badgeStyle =
                    it.safetyBadge === 'DANGER_DELETE'
                      ? 'bg-rose-100 text-rose-800 border-rose-200'
                      : it.safetyBadge === 'SAFE_DELETE'
                      ? 'bg-orange-50 text-orange-800 border-orange-200'
                      : it.safetyBadge === 'SAFE_CLEAN'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : it.safetyBadge === 'SLEEP_RECOMMEND'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200';
                  return (
                    <div
                      key={it.id}
                      className={`rounded-lg border px-2.5 py-2 transition-colors ${
                        it.isProtected
                          ? 'bg-slate-100 border-slate-200 opacity-75'
                          : isItemExecuted
                          ? 'bg-emerald-50/40 border-emerald-200 opacity-70'
                          : checked
                          ? 'bg-white border-teal-300'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          disabled={Boolean(isItemExecuted || it.isProtected)}
                          checked={isItemExecuted || checked}
                          onChange={() => toggleItem(it.id)}
                          className="mt-0.5 accent-teal-600 cursor-pointer shrink-0 disabled:cursor-default"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-semibold text-slate-900 flex items-center justify-between gap-1.5 flex-wrap">
                            <span
                              onClick={() => !isItemExecuted && !it.isProtected && toggleItem(it.id)}
                              className={`break-keep [overflow-wrap:break-word] ${
                                isItemExecuted || it.isProtected ? '' : 'cursor-pointer'
                              }`}
                            >
                              <span className="text-teal-700 font-mono mr-1">#{it.no}</span>
                              {it.name}
                            </span>
                            <div className="flex items-center gap-1 flex-wrap">
                              {isItemExecuted ? (
                                <span className="px-1.5 py-0.5 rounded border bg-emerald-50 border-emerald-200 text-emerald-800 text-[10px] font-semibold whitespace-nowrap">
                                  ✅ 정리 완료
                                </span>
                              ) : it.safetyBadgeLabel ? (
                                openablePath ? (
                                  <button
                                    type="button"
                                    title="클릭하면 실제 폴더·파일 위치를 바로 열어 내용을 확인할 수 있습니다"
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      const resOpen = await openStartupProgramLocation(openablePath);
                                      onToast?.(
                                        resOpen.ok
                                          ? `'${it.name}' 위치를 파일 탐색기에서 열었습니다. 내용을 확인한 뒤 체크해 주세요!`
                                          : resOpen.messageKo
                                      );
                                    }}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap cursor-pointer hover:ring-1 hover:ring-teal-400 transition-all ${badgeStyle}`}
                                  >
                                    <FolderOpen className="w-2.5 h-2.5 shrink-0" />
                                    <span>{it.safetyBadgeLabel} (열기)</span>
                                  </button>
                                ) : it.safetyBadge === 'USER_CHECK' ? (
                                  <button
                                    type="button"
                                    title="클릭하면 이 항목이 무엇인지 귀신비서가 바로 설명해 드립니다"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void submitExternalMonsterChatQuery(
                                        `#${it.no}번 ${it.name} 이게 뭐 하는 프로그램이야? 지워도 돼?`,
                                        message.sourceTab || 'trash'
                                      );
                                    }}
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap cursor-pointer hover:ring-1 hover:ring-teal-400 transition-all ${badgeStyle}`}
                                  >
                                    {it.safetyBadgeLabel}
                                  </button>
                                ) : (
                                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${badgeStyle}`}>
                                    {it.safetyBadgeLabel}
                                  </span>
                                )
                              ) : null}
                              {it.sizeMb > 0 && (
                                <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                                  {it.sizeMb >= 1024 ? `${(it.sizeMb / 1024).toFixed(2)}GB` : `${it.sizeMb}MB`}
                                </span>
                              )}
                              {!isItemExecuted && !it.isProtected && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const askPrompt =
                                      it.cat === 'POWER_PLAN' || card.action === 'desktop_power_boost'
                                        ? `#${it.no}번 ${it.name} 이게 뭔가요? 자세히 설명해줘`
                                        : `#${it.no}번 ${it.name} 이게 뭐 하는 프로그램이야? 지워도 돼?`;
                                    void submitExternalMonsterChatQuery(
                                      askPrompt,
                                      message.sourceTab || 'trash'
                                    );
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-[10px] text-slate-600 hover:text-teal-800 font-medium whitespace-nowrap cursor-pointer"
                                >
                                  이게 뭐예요?
                                </button>
                              )}
                            </div>
                          </div>
                          {(it.plainRoleKo || it.lastUsedLabelKo) && (
                            <div className="flex items-center gap-1.5 flex-wrap text-[10.5px]">
                              {it.plainRoleKo && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                                  📌 용도: {it.plainRoleKo}
                                </span>
                              )}
                              {it.lastUsedLabelKo && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                                  🕒 {it.lastUsedLabelKo}
                                </span>
                              )}
                            </div>
                          )}
                          {it.plainExplainKo ? (
                            <div className="text-[11px] text-slate-700 leading-snug break-words">
                              💡 {it.plainExplainKo}
                            </div>
                          ) : it.detailKo ? (
                            <div className="text-[11px] text-slate-500 leading-snug break-words">{it.detailKo}</div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        };

        return (
          <div className="rounded-xl border border-teal-200 bg-slate-50 p-3.5 space-y-2.5 text-xs overflow-hidden shadow-xs break-keep">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="font-bold text-slate-900 text-[13px] break-keep">{String(card.title || '')}</div>
              <span className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 text-[10.5px] font-semibold break-keep">
                <span>🕰️ 1초 되돌리기 보장 · {String(card.badgeText || '')}</span>
              </span>
            </div>

            {card.excludedNames && card.excludedNames.length > 0 && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11.5px] text-emerald-900 font-medium break-keep">
                🟢 보존 확정(제외됨): {card.excludedNames.join(', ')}
              </div>
            )}

            {/* 🏆 『PC 손보기 4 + 1 정규 카테고리』 제자리 아코디언 성적표 (선택한 칸 바로 아래에 세부 내역 펼침 · 나머지 칸은 아래로 이동) */}
            {hasFourGrid ? (
              <div className="flex flex-col gap-2">
                {card.fourBucketSummaries!.map((bk) => {
                  const isOpen = currentBucket === bk.bucketId;
                  const bucketItems = isOpen ? visibleItems : [];
                  const bucketSelCnt = safeItems.filter(
                    (it) =>
                      it &&
                      classifyCareItemBucket(it) === bk.bucketId &&
                      selectedSet.has(it.id) &&
                      !it.isProtected
                  ).length;
                  const toneChip =
                    bk.statusTone === 'ALERT'
                      ? 'bg-rose-100 text-rose-800 border-rose-200'
                      : bk.statusTone === 'WARN'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200';
                  return (
                    <div
                      key={bk.bucketId}
                      className={`rounded-xl border transition-all overflow-hidden break-keep ${
                        isOpen
                          ? 'bg-white border-teal-500 ring-2 ring-teal-500/20 shadow-xs'
                          : 'bg-white/95 hover:bg-white border-slate-200 hover:border-teal-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(ev) => {
                          const targetEl = ev.currentTarget.parentElement;
                          const willOpen = !isOpen;
                          setActiveCareBucket(willOpen ? bk.bucketId : ('NONE' as any));
                          if (willOpen && targetEl) {
                            window.setTimeout(() => {
                              targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                            }, 40);
                          }
                        }}
                        className="w-full text-left p-2.5 cursor-pointer break-keep"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                          <span className="font-bold text-[12.5px] text-slate-900 whitespace-nowrap">
                            <span className="text-teal-700 mr-1">{bk.stepNo}</span>
                            {bk.titleKo}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap shrink-0 ${toneChip}`}>
                            {card.executed && bucketSelCnt > 0 ? '🟢 정리 완료' : bk.statusBadgeKo}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-slate-700 leading-snug break-keep">
                          {bk.headlineMetricKo}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] text-slate-500">
                          <span className="break-keep">
                            {bk.subtitleKo}
                            {bucketSelCnt > 0 && !card.executed ? (
                              <strong className="ml-1 text-teal-700 whitespace-nowrap">· 선택 {bucketSelCnt}건</strong>
                            ) : null}
                          </span>
                          <span className="font-semibold text-teal-700 whitespace-nowrap shrink-0 ml-auto">
                            {isOpen ? '접기 ▲' : `상세(${bk.itemCount}) ▾`}
                          </span>
                        </div>
                      </button>

                      {isOpen && (
                        <div className="border-t border-teal-100 bg-slate-50/85 p-2.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                            <div className="font-bold text-[11.5px] text-teal-900 break-keep">
                              ▼ [{bk.stepNo} {bk.titleKo}] 세부 내역 ({bucketItems.length}건)
                            </div>
                            {bk.bucketId === 'SPEED' && !card.executed && (
                              <button
                                type="button"
                                onClick={() =>
                                  void submitExternalMonsterChatQuery('시작프로그램 목록 보여줘', message.sourceTab || 'trash')
                                }
                                className="px-2 py-0.5 rounded bg-white hover:bg-teal-50 border border-slate-200 text-[10.5px] font-semibold text-teal-700 cursor-pointer"
                              >
                                ⚙️ 시작프로그램 개별 스위치 열기
                              </button>
                            )}
                            {bk.bucketId === 'SECURITY' && !card.executed && (
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void submitExternalMonsterChatQuery('안 지우고 잠재우기', message.sourceTab || 'trash')
                                  }
                                  className="px-2 py-0.5 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[10.5px] font-semibold text-amber-900 cursor-pointer"
                                >
                                  🌙 안 지우고 잠재우기
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void submitExternalMonsterChatQuery('안 쓰는 보안앱 완전 삭제', message.sourceTab || 'trash')
                                  }
                                  className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[10.5px] font-semibold text-rose-800 cursor-pointer"
                                >
                                  🗑️ 안 쓰는 보안앱 완전 삭제
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void submitExternalMonsterChatQuery('윈도우 순정 백신 검사해줘', message.sourceTab || 'trash')
                                  }
                                  className="px-2 py-0.5 rounded bg-white hover:bg-teal-50 border border-slate-200 text-[10.5px] font-semibold text-teal-700 cursor-pointer"
                                >
                                  🛡️ 순정 백신 상태·검사
                                </button>
                              </div>
                            )}
                          </div>

                          {bk.bucketId === 'DESKTOP' && (card.photoCleanupCandidateCount || 0) > 0 && bucketItems.length > 0 && (
                            <div className="rounded-lg bg-teal-50/70 border border-teal-200 px-2.5 py-1.5 text-[11px] text-teal-900">
                              📸 왼쪽 사진 정리 탭에도 중복·흔들린·스크린샷 후보 <strong>{card.photoCleanupCandidateCount}장</strong>이 준비되어 있어요!
                            </div>
                          )}

                          {bucketItems.length === 0 ? (
                            <div className="rounded-lg bg-white border border-slate-200 p-2.5 text-[11.5px] text-slate-600">
                              {bk.bucketId === 'DESKTOP' && (card.photoCleanupCandidateCount || 0) > 0
                                ? `바탕화면은 깔끔하며, 왼쪽 사진 정리 탭에 정리 후보 사진 ${card.photoCleanupCandidateCount}장이 준비되어 있어요!`
                                : '이 영역은 현재 특별히 손볼 항목 없이 깨끗하고 쾌적한 상태입니다! 👍'}
                            </div>
                          ) : (
                            <>
                              {renderCareItemsList(bucketItems)}
                              {renderMoveDriveSwitch()}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                {card.summaryLines && Array.isArray(card.summaryLines) && card.summaryLines.length > 0 && (
                  <div className="rounded-lg bg-white border border-slate-200 p-2.5 space-y-1 text-[11.5px] text-slate-700 break-keep">
                    {card.summaryLines.map((ln, i) => {
                      const safeLn = String(ln ?? '');
                      const dynamicLine =
                        i === 0 && card.mode === 'CONFIRM_BATCH' && safeLn.startsWith('🔴')
                          ? `🔴 정리 실행 예정: ${selectedCount}건${
                              selectedTotalMb > 0
                                ? ` (약 ${
                                    selectedTotalMb >= 1024
                                      ? `${(selectedTotalMb / 1024).toFixed(2)}GB`
                                      : `${selectedTotalMb}MB`
                                  })`
                                : ''
                            }`
                          : safeLn;
                      return (
                        <div key={i} className="leading-snug break-keep">
                          {dynamicLine}
                        </div>
                      );
                    })}
                  </div>
                )}
                {renderCareItemsList(visibleItems)}
                {renderMoveDriveSwitch()}
              </>
            )}

            {(card.executed || Boolean(card.executionReportKo)) && (() => {
              const rawReportText = String(card.executionReportKo || '선택한 항목의 정리가 완료되었습니다.');
              const reportText = rawReportText.replace(/\*\*/g, '');
              const isWarnReport = !card.executed || reportText.startsWith('⚠️') || reportText.startsWith('ℹ️');
              const showEmptyRecycleBtn = card.action !== 'hidden_rats_apply' || reportText.includes('휴지통');
              return (
                <div className="space-y-2">
                  <div
                    className={`rounded-lg p-2.5 text-[11.5px] whitespace-pre-line leading-relaxed border ${
                      isWarnReport
                        ? 'bg-amber-50 border-amber-200 text-amber-950'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    }`}
                  >
                    {reportText}
                  </div>
                  {card.executed && (
                    <div className="flex flex-wrap gap-1.5">
                      {showEmptyRecycleBtn && (
                        <button
                          type="button"
                          onClick={() => void submitExternalMonsterChatQuery('휴지통 비워줘', message.sourceTab || 'trash')}
                          className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-semibold cursor-pointer"
                        >
                          🗑️ 휴지통 비워서 C: 용량 확정하기
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void submitExternalMonsterChatQuery('최근 [복원 기록] 보여줘', message.sourceTab || 'trash')}
                        className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11.5px] font-medium cursor-pointer"
                      >
                        ↩️ 복원 기록 확인
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {(!card.executed || selectedCount > 0) && (
              <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-200">
                <span className="text-[11px] text-slate-500">
                  {card.currentFreeGb !== undefined && card.projectedFreeAfterEmptyGb !== undefined
                    ? `현재 C: ${card.currentFreeGb}GB ➔ 정리·비우기 후 약 ${card.projectedFreeAfterEmptyGb}GB`
                    : '영구 삭제 0% · Windows 기본 휴지통 안전 보관'}
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {!card.executed && card.isDesktop && card.isHighPerformance === false && (
                    <button
                      type="button"
                      onClick={() => void submitExternalMonsterChatQuery('데스크톱 전원 옵션 고성능으로 바꿔줘', message.sourceTab || 'trash')}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-semibold cursor-pointer"
                    >
                      ⚡ 고성능 전원 전환
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === 'agent_batch_exec' || (selectedCount === 0 && card.action !== 'desktop_system_icon_toggle' && card.action !== 'desktop_power_boost')}
                    onClick={async () => {
                      const runningIds = Array.from(selectedSet);
                      const payloadForRun = { ...card, selectedIds: runningIds };
                      setBusyId('agent_batch_exec');
                      const res = await executeAgentCareBatchCard(payloadForRun, '원클릭 체크박스 최종 확인 실행');
                      setBusyId(null);
                      const nextExecIds = res.ok
                        ? Array.from(new Set([...executedIdList, ...runningIds]))
                        : executedIdList;
                      onUpdateMessage({
                        ...message,
                        agentCareCardPayload: {
                          ...card,
                          executed: res.ok || Boolean(card.executed),
                          executedIds: nextExecIds,
                          selectedIds: res.ok ? [] : runningIds,
                          executionReportKo: res.reportKo,
                          currentFreeGb: res.currentFreeGb ?? card.currentFreeGb,
                          projectedFreeAfterEmptyGb: res.projectedFreeAfterEmptyGb ?? card.projectedFreeAfterEmptyGb,
                        },
                      });
                      onToast?.(res.ok ? '선택한 항목을 안전하게 정리했습니다!' : '정리 결과를 확인해 주세요.');
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-[12px] font-bold cursor-pointer shrink-0"
                  >
                    {(() => {
                      const sizeLabel =
                        selectedTotalMb > 0
                          ? ` (${selectedTotalMb >= 1024 ? `${(selectedTotalMb / 1024).toFixed(1)}GB` : `${selectedTotalMb}MB`})`
                          : '';
                      if (busyId === 'agent_batch_exec') return '안전 정리 실행 중...';
                      if (card.action === 'desktop_power_boost' && selectedCount === 0) return '⚡ 고성능 전원 즉시 전환';
                      if (card.action === 'desktop_system_icon_toggle' && selectedCount === 0) return '✨ 시스템 아이콘 안전 숨김';
                      if (selectedCount === 0) {
                        return currentBucket === 'DESKTOP' || currentBucket === 'STORAGE' || card.action === 'desktop_batch_action' || card.action === 'disk_hog_clean'
                          ? '🗑️ 정리할 파일·폴더를 선택해 주세요'
                          : '✅ 정리할 항목을 선택해 주세요';
                      }
                      if (card.moveDestinationDrive && allSelectedAreFileOrCache) {
                        return `📦 ${selectedCount}건 ${card.moveDestinationDrive} 보관함으로 안전 이사${sizeLabel}`;
                      }
                      if (allSelectedAreFileOrCache) {
                        const allSelectedArePureCache = selectedItemsList.every(
                          (it) => it.cat === 'SAFE_CACHE' || it.cat === 'DESKTOP_HIBERFIL'
                        );
                        if (allSelectedArePureCache) {
                          return `🧹 ${selectedCount}건 안전 캐시 즉시 비우기${sizeLabel} (휴지통 오염 없음)`;
                        }
                        return `🗑️ ${selectedCount}건 ${card.executed ? '추가 삭제·정리' : '삭제·정리 실행'}${sizeLabel} (휴지통 이동)`;
                      }
                      if (allSelectedAreApps) {
                        return `🧹 ${selectedCount}건 선택 프로그램 삭제·정리${sizeLabel}`;
                      }
                      if (allSelectedAreRats) {
                        return `✅ ${selectedCount}건 자동실행·백그라운드 정리 (1초 원복 보장)`;
                      }
                      return `✅ ${selectedCount}건 ${card.executed ? '추가 정리 실행' : '선택 항목 정리 실행'}${sizeLabel} (휴지통·복원 보장)`;
                    })()}
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 11-C) 모바일 음성 사전 동의 카드 */}
      {isMobileVoiceEnvironment() && message.voiceConsentPromptKo && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[12px] font-medium text-slate-700 flex items-center gap-1.5">
            <Volume2 className="w-4 h-4 text-slate-500 shrink-0" />
            <span>
              {message.voiceConsentApproved
                ? '음성 안내를 재생했습니다.'
                : '음성으로도 함께 안내해 드릴까요?'}
            </span>
          </span>
          {!message.voiceConsentApproved && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void speakWithHyunsuOrSunhi(message.voiceConsentPromptKo!, 'hyunsu_briefing');
                  onUpdateMessage({
                    ...message,
                    voiceConsentApproved: true,
                  });
                }}
                className="px-2.5 py-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-semibold cursor-pointer"
              >
                음성으로 듣기
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateMessage({
                    ...message,
                    voiceConsentPromptKo: undefined,
                  })
                }
                className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11.5px] font-medium cursor-pointer"
              >
                글로 보기
              </button>
            </div>
          )}
        </div>
      )}

      {/* 12) 활용 팁 */}
      {message.shortformTip && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="space-y-0.5">
            <div className="text-[11.5px] font-semibold text-slate-900">
              {message.shortformTip.title} ({message.shortformTip.durationLabel})
            </div>
            <div className="text-xs text-slate-600">{message.shortformTip.summaryText}</div>
          </div>
          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[11px] font-medium">
            활용 팁
          </span>
        </div>
      )}
    </div>
  );
};

export const PersonalHealthCheckHistoryDrawer: React.FC<{
  records: DigitalHealthCheckRecord[];
  onClose: () => void;
  onRollbackRestoreId?: (restoreId: string) => void;
}> = ({ records, onClose }) => {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-md text-slate-900">
      <div className="flex items-start sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-sm font-bold text-slate-900 break-keep">
            점검 및 복원 기록함
          </h4>
          <p className="text-[11.5px] text-slate-500 break-keep">
            승인 및 복원한 작업 내역이 기기에 보관됩니다.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium shrink-0 whitespace-nowrap cursor-pointer"
        >
          닫기
        </button>
      </div>

      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
        {records.map((rec) => (
          <div
            key={rec.recordId}
            className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-3 flex-wrap"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[11px] font-semibold">
                  {rec.category}
                </span>
                <span className="text-xs font-bold text-slate-900">{rec.title}</span>
                <span className="text-[11px] text-slate-600">({rec.reclaimedSizeLabel})</span>
              </div>
              <div className="text-[11.5px] text-slate-600">{rec.speedUpSummary}</div>
              <div className="text-[10.5px] text-slate-400">
                {rec.issuedAt} {rec.restoreId ? `· 복원 번호 ${rec.restoreId}` : ''}
              </div>
            </div>
            {rec.restoreId && (
              <span className="px-2 py-1 rounded bg-white border border-slate-200 text-slate-600 text-[11px]">
                &ldquo;{rec.restoreId} 되돌려줘&rdquo; 입력 시 복원
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
