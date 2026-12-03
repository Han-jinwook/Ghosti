import React, { useEffect, useMemo, useState } from 'react';
import {
  silentIndexingBrake,
  type SilentIndexingBrakeSnapshot,
} from '../services/silentIndexingBrake';
import { useSaySeeStore } from '../store/useSaySeeStore';
import {
  isSharedPhotoLounge,
  resolveLoungePhotoCorpus,
} from '../store/slices/storeSharedRefs';
import {
  PASSPORT_REG_STATE_EVENT,
  markPassportPrompted,
  openPassportRegistration,
  passportPromptForActivity,
  summarizePassportPending,
  type PassportRegMode,
} from '../services/passportRegistrationFlow';
import { jumpToGhostSecretary } from './GhostSecretaryFirstGuard';
import { zCoreBridge } from '../services/zCoreBridge';
import { executeRealOsAction } from '../services/setupMonsterEngine';
import {
  PC_OPTICAL_AUDIT_EVENT,
  getPcOpticalAuditProgress,
  isPcOpticalAuditInProgress,
} from '../services/mobilePhotoPicker';

interface SilentIndexingStatusBarProps {
  variant?: 'search-bar' | 'lounge-top';
  className?: string;
}

export const SilentIndexingStatusBar: React.FC<SilentIndexingStatusBarProps> = ({
  variant = 'search-bar',
  className = '',
}) => {
  const [snap, setSnap] = useState<SilentIndexingBrakeSnapshot>(() =>
    silentIndexingBrake.getSnapshot()
  );
  const [isZCoreConnected, setIsZCoreConnected] = useState<boolean>(() => zCoreBridge.isConnected);
  const [pcAuditBusy, setPcAuditBusy] = useState<boolean>(() => isPcOpticalAuditInProgress());
  const [pcAuditProg, setPcAuditProg] = useState<{ done: number; total: number }>(() =>
    getPcOpticalAuditProgress()
  );
  const [hoveredSpeedMode, setHoveredSpeedMode] = useState<'silent' | 'turbo' | null>(null);
  const [passportChipMode, setPassportChipMode] = useState<PassportRegMode | null>(null);

  useEffect(() => {
    const syncAudit = () => {
      setPcAuditBusy(isPcOpticalAuditInProgress());
      setPcAuditProg(getPcOpticalAuditProgress());
    };
    window.addEventListener(PC_OPTICAL_AUDIT_EVENT, syncAudit);
    return () => window.removeEventListener(PC_OPTICAL_AUDIT_EVENT, syncAudit);
  }, []);
  useEffect(() => {
    if (variant !== 'search-bar') return;
    const check = () => {
      if (isSharedPhotoLounge(useSaySeeStore.getState().activeLoungeType)) return;
      const mode = passportPromptForActivity();
      if (!mode) return;
      markPassportPrompted();
      setPassportChipMode(mode);
    };
    check();
    window.addEventListener(PASSPORT_REG_STATE_EVENT, check);
    return () => window.removeEventListener(PASSPORT_REG_STATE_EVENT, check);
  }, [variant]);

  const {
    activeLoungeType,
    activeFamilyRoom,
    localDocuments,
    photos,
    sharedRoomHostPhotos,
    sharedRoomAddedPhotos,
    videoSceneItems,
    searchSpace,
    faceClusters,
    initialized,
    initializing,
  } = useSaySeeStore();

  useEffect(() => {
    const unsubBrake = silentIndexingBrake.subscribe(setSnap);
    const unsubZCore = zCoreBridge.subscribe((connected) => setIsZCoreConnected(connected));
    return () => {
      unsubBrake();
      unsubZCore();
    };
  }, []);

  useEffect(() => {
    if (!isZCoreConnected || variant !== 'search-bar') return;
    let cancelled = false;
    void (async () => {
      try {
        const res = (await executeRealOsAction('defender_status')) as {
          ok?: boolean;
          removableDrives?: Array<{ drive?: string; label?: string }>;
          cloudDrives?: Array<{ drive?: string; label?: string }>;
        } | null;
        if (cancelled || !res?.ok) return;
        const CLOUD_VOL_RE = /(mybox|마이박스|google\s*drive|gdrive|onedrive|dropbox|icloud|pcloud|mega|box\.com|네이버|클라우드)/i;
        const usbList: string[] = [];
        const cloudByDrive = new Map<string, string>();
        const registerCloudEntry = (u: { drive?: string; label?: string }) => {
          const drv = String(u?.drive || '').trim().toUpperCase().replace(/[\\/]+$/, '');
          if (!/^[A-Z]:$/.test(drv)) return;
          const label = String(u?.label || '').trim();
          const cleanName = label
            .replace(new RegExp(`^${drv}\\s*`, 'i'), '')
            .replace(/^[(\s]+|[)\s]+$/g, '')
            .trim();
          cloudByDrive.set(drv, cleanName ? `${drv} ${cleanName}` : drv);
        };
        if (Array.isArray(res.removableDrives)) {
          for (const u of res.removableDrives) {
            const drv = String(u?.drive || '').trim().toUpperCase().replace(/[\\/]+$/, '');
            if (!/^[A-Z]:$/.test(drv)) continue;
            const label = String(u?.label || '').trim();
            if (CLOUD_VOL_RE.test(label)) {
              registerCloudEntry(u);
            } else {
              usbList.push(drv);
            }
          }
        }
        if (Array.isArray(res.cloudDrives)) {
          for (const c of res.cloudDrives) {
            registerCloudEntry(c);
          }
        }
        const cloudList = Array.from(cloudByDrive.values()).sort();
        silentIndexingBrake.setDriveClassification(usbList, cloudList);
        try {
          const extRes = await fetch('http://127.0.0.1:5199/__zcore/external-drives', {
            method: 'GET',
            cache: 'no-store',
          });
          if (!cancelled && extRes.ok) {
            const extJson = (await extRes.json()) as { excludedDevFolders?: string[] };
            if (Array.isArray(extJson?.excludedDevFolders)) {
              silentIndexingBrake.setExcludedDevFolders(extJson.excludedDevFolders);
            }
          }
        } catch {
          // ignore
        }
      } catch {
        // Z-코어 조회 실패 시 무시
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isZCoreConnected, variant]);

  const isTurbo = snap.speedMode === 'turbo';
  const guard = snap.hardwareGuard;
  const sharedMode = isSharedPhotoLounge(activeLoungeType);
  const includeLocalDocs = !sharedMode && isZCoreConnected;

  const activePhotos = useMemo(() => {
    const sourcePhotos = resolveLoungePhotoCorpus({
      activeLoungeType,
      activeFamilyRoom,
      photos,
      sharedRoomHostPhotos,
      sharedRoomAddedPhotos,
    });
    return sourcePhotos.filter((p) => !p.quarantined);
  }, [activeLoungeType, activeFamilyRoom, photos, sharedRoomAddedPhotos, sharedRoomHostPhotos]);

  const gallerySceneCount = useMemo(
    () =>
      activePhotos.filter(
        (p) =>
          !p.isVaultDocument &&
          p.trashCategory !== 'blurry' &&
          p.trashCategory !== 'screenshot' &&
          p.trashCategory !== 'memo' &&
          p.trashCategory !== 'duplicate'
      ).length,
    [activePhotos]
  );
  const vaultPhotoCount = useMemo(
    () => (sharedMode ? 0 : activePhotos.filter((p) => p.isVaultDocument).length),
    [sharedMode, activePhotos]
  );
  const totalIndexedDocs = (sharedMode ? 0 : localDocuments.length) + vaultPhotoCount;
  const totalVideoCount = sharedMode ? 0 : videoSceneItems.length;
  const totalReadyCount = gallerySceneCount + totalVideoCount + totalIndexedDocs;

  const showPriorityJumpToast =
    searchSpace !== 'video' &&
    snap.lastPriorityJump &&
    Date.now() - snap.lastPriorityJump.timestamp < 8000;

  const isIndexingInProgress =
    snap.isIndexingActive &&
    snap.archiveProgressPercent >= 1 &&
    snap.archiveProgressPercent < 100;

  const effectivePct = isIndexingInProgress
    ? Math.min(99, Math.max(1, snap.archiveProgressPercent))
    : 100;
  const effectiveTotal = Math.max(
    1,
    snap.archiveTotalCount > 0 ? snap.archiveTotalCount : totalReadyCount
  );
  const effectiveDone = isIndexingInProgress
    ? Math.min(
        effectiveTotal - 1,
        Math.max(1, snap.archiveProcessedCount || Math.round((effectiveTotal * effectivePct) / 100))
      )
    : effectiveTotal;

  // [3단계 분리 상시 상태바 — 단계 전환 중 미소멸 · 완료 후 핵심 결과만 상시 유지]:
  // 1) ① 사진 정리 분석(광학 중복·흐림) · ② AI 검색·장면 분석 · ③ 얼굴 인식 분석 3단계를 분리해 실시간 표시합니다.
  // 2) 단계가 넘어가는 중간에 바가 사라졌다 나타났다 깜빡이지 않고 항상 고정 유지됩니다.
  // 3) 모든 단계가 완료된 후에는 게이지를 접고 핵심 결과(사진·동영상·문서·얼굴 인식키 수)만 깔끔하게 계속 표시합니다.
  if (variant === 'search-bar') {
    const stage1Running = Boolean(!initialized || initializing || pcAuditBusy);
    const stage2Running = Boolean(isIndexingInProgress);
    const registeredFaceCount = Array.isArray(faceClusters)
      ? faceClusters.filter((c) => c && !c.excludedAsPasserby && Boolean(c.registeredName)).length
      : 0;
    const totalFaceClusterCount = Array.isArray(faceClusters)
      ? faceClusters.filter((c) => c && !c.excludedAsPasserby).length
      : 0;
    const stage3Running = Boolean(
      !sharedMode && !stage1Running && stage2Running && activePhotos.length > 0 && totalFaceClusterCount === 0
    );
    const anyStageRunning = stage1Running || stage2Running || stage3Running;

    // 완전 백지(분석 미실행 & 사진·문서·동영상 모두 0건)일 때만 비노출
    if (!anyStageRunning && activePhotos.length === 0 && totalIndexedDocs === 0 && totalVideoCount === 0) {
      return null;
    }

    const stage1Pct =
      pcAuditProg.total > 0
        ? Math.min(99, Math.max(1, Math.round((pcAuditProg.done / pcAuditProg.total) * 100)))
        : 0;

    const activeStageTitle = stage1Running
      ? pcAuditProg.total > 0
        ? `① 사진 정리·중복 분석 중 (${stage1Pct}% · ${pcAuditProg.done.toLocaleString('ko-KR')}/${pcAuditProg.total.toLocaleString('ko-KR')}장)`
        : '① 사진 정리·중복 분석 준비 중...'
      : stage2Running
      ? includeLocalDocs
        ? `② AI 사진·동영상·문서 검색 분석 중 (${effectivePct}% · ${effectiveDone.toLocaleString('ko-KR')}/${effectiveTotal.toLocaleString('ko-KR')}건)`
        : `② AI 사진·동영상 장면 분석 중 (${effectivePct}% · ${effectiveDone.toLocaleString('ko-KR')}/${effectiveTotal.toLocaleString('ko-KR')}건)`
      : '③ 얼굴 인식 분석 중';

    const overallPct = stage1Running
      ? Math.max(4, Math.min(35, Math.round((stage1Pct || 10) * 0.35)))
      : stage2Running
      ? Math.max(35, Math.min(95, 35 + Math.round(effectivePct * 0.6)))
      : stage3Running
      ? 96
      : 100;

    const renderStagePill = (
      stepNum: string,
      label: string,
      state: 'done' | 'active' | 'pending',
      detail?: string
    ) => (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
          state === 'done'
            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
            : state === 'active'
            ? 'bg-teal-600 text-white border border-teal-600'
            : 'bg-white/80 text-slate-400 border border-slate-200'
        }`}
      >
        <span>{stepNum}</span>
        <span>{label}</span>
        <span>{state === 'done' ? '✓' : state === 'active' ? (detail || '진행중') : '대기'}</span>
      </span>
    );

    if (!anyStageRunning) {
      return (
        <div
          className={`w-full rounded-lg border border-slate-200/90 bg-slate-50/90 text-slate-700 px-3 py-2 flex flex-col gap-1 ${className}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] min-w-0">
              <span className="font-bold text-emerald-700 shrink-0">✅ 전체 분석 완료</span>
              <span className="text-slate-300">·</span>
              <span className="font-semibold text-slate-700 tabular-nums">
                📷 사진 {activePhotos.length.toLocaleString('ko-KR')}장
              </span>
              {totalVideoCount > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="font-semibold text-slate-700 tabular-nums">
                    🎬 동영상 {totalVideoCount.toLocaleString('ko-KR')}개
                  </span>
                </>
              )}
              {includeLocalDocs && totalIndexedDocs > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="font-semibold text-slate-700 tabular-nums">
                    📄 문서 {totalIndexedDocs.toLocaleString('ko-KR')}건
                  </span>
                </>
              )}
              {!sharedMode && registeredFaceCount > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="font-semibold text-teal-700 tabular-nums">
                    🪪 얼굴 인식키 {registeredFaceCount}명
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {renderStagePill('①', '사진 정리', 'done')}
              {renderStagePill('②', 'AI 검색', 'done')}
              {!sharedMode && renderStagePill('③', '얼굴 인식', 'done')}
            </div>
          </div>
          {snap.excludedDevFolders.length > 0 && (
            <div className="text-[11px] text-slate-500 truncate leading-tight">
              💻 개발 프로젝트 폴더 {snap.excludedDevFolders.length}개 사진 스캔 자동 제외 (
              {snap.excludedDevFolders.slice(0, 3).join(', ')}
              {snap.excludedDevFolders.length > 3
                ? ` 외 ${snap.excludedDevFolders.length - 3}개`
                : ''}
              )
            </div>
          )}
        </div>
      );
    }

    return (
      <div
        className={`w-full rounded-lg border border-teal-200/80 bg-teal-50/70 text-slate-700 px-3 py-2 flex flex-col gap-1.5 ${className}`}
      >
        <div className="flex flex-col gap-1.5 w-full">
          <div className="flex flex-wrap items-center justify-between gap-2 w-full min-h-[24px]">
            <div className="flex items-center gap-1.5 text-[12px] min-w-0 flex-1 overflow-hidden whitespace-nowrap">
              <span className="font-semibold text-teal-800 shrink-0 tabular-nums">
                ⏳ {activeStageTitle}
              </span>
              {guard.thermalOrBatteryPaused && guard.pauseReason && (
                <span className="text-amber-700 font-medium truncate hidden md:inline">
                  · {guard.pauseReason}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {renderStagePill(
                '①',
                '사진 정리',
                stage1Running ? 'active' : 'done',
                stage1Pct > 0 ? `${stage1Pct}%` : '진행중'
              )}
              {renderStagePill(
                '②',
                'AI 검색',
                stage2Running ? 'active' : stage1Running && activePhotos.length === 0 ? 'pending' : 'done',
                `${effectivePct}%`
              )}
              {!sharedMode &&
                renderStagePill(
                  '③',
                  '얼굴 인식',
                  stage3Running
                    ? 'active'
                    : (stage1Running || stage2Running) && totalFaceClusterCount === 0
                    ? 'pending'
                    : 'done'
                )}
            </div>
          </div>

          <div className="w-full h-1.5 rounded-full bg-teal-200/70 overflow-hidden">
            <div
              className="h-full rounded-full bg-teal-600 transition-all duration-300"
              style={{ width: `${overallPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 min-h-[17px] text-[11px] text-slate-600 flex-nowrap overflow-hidden whitespace-nowrap">
            <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
              <span className="font-semibold text-slate-700 shrink-0 inline-flex items-center gap-1">
                {(() => {
                  const excludedSet = new Set(snap.excludedUsbDrives);
                  const detectedCloudLabels = new Set<string>(snap.cloudDrives);
                  const existingCloudDriveLetters = new Set(
                    snap.cloudDrives
                      .map((c) => c.match(/^([A-Z]:)/i)?.[1]?.toUpperCase() || '')
                      .filter(Boolean)
                  );
                  for (const p of photos) {
                    if (!p.cloudOnly || !p.fullPath) continue;
                    const drv = p.fullPath.trim().match(/^([A-Za-z]:)[\\/]/)?.[1]?.toUpperCase();
                    if (drv && drv !== 'C:' && !existingCloudDriveLetters.has(drv)) {
                      existingCloudDriveLetters.add(drv);
                      detectedCloudLabels.add(drv === 'G:' ? 'G: Google Drive' : drv);
                    }
                  }
                  const visibleEntries = (
                    snap.driveProgress.length > 0
                      ? snap.driveProgress
                      : snap.targetDrives.map((drive) => ({
                          drive,
                          total: 0,
                          done: 0,
                          completed: false,
                        }))
                  ).filter((entry) => !excludedSet.has(entry.drive));
                  const usbLabel =
                    snap.excludedUsbDrives.length > 0
                      ? `USB 제외(${snap.excludedUsbDrives.join(', ')})`
                      : 'USB 제외';
                  const mergedCloudList = Array.from(detectedCloudLabels).sort();
                  const cloudLabel =
                    mergedCloudList.length > 0
                      ? `클라우드(${mergedCloudList.join(', ')})`
                      : '';
                  if (visibleEntries.length === 0) {
                    return `대상 기기 (${usbLabel}${cloudLabel ? ` · ${cloudLabel}` : ''})`;
                  }
                  return (
                    <>
                      <span>대상 드라이브</span>
                      {visibleEntries.map((entry, idx) => {
                        const pct =
                          entry.total > 0
                            ? Math.min(100, Math.round((entry.done / entry.total) * 100))
                            : 0;
                        return (
                          <React.Fragment key={entry.drive}>
                            {idx > 0 && <span className="text-slate-300">·</span>}
                            <span
                              className={
                                entry.completed
                                  ? 'text-emerald-700 font-bold tabular-nums'
                                  : 'text-slate-700 font-semibold tabular-nums'
                              }
                            >
                              {entry.drive}{' '}
                              {entry.completed ? '완료 ✓' : entry.total > 0 ? `${pct}%` : ''}
                            </span>
                          </React.Fragment>
                        );
                      })}
                      {cloudLabel && (
                        <span className="text-sky-700 font-semibold">· {cloudLabel}</span>
                      )}
                      <span className="text-slate-400 font-medium">· {usbLabel}</span>
                    </>
                  );
                })()}
              </span>
              {snap.currentMediaKind && (
                <>
                  <span className="text-slate-300 shrink-0">·</span>
                  <span className="font-semibold text-teal-800 shrink-0">
                    현재 {snap.currentMediaKind === 'video' ? '🎬 동영상' : snap.currentMediaKind === 'doc' ? '📄 문서' : '📷 사진'}
                    {snap.currentTopFolder ? ` (${snap.currentTopFolder})` : ''}
                  </span>
                </>
              )}
              <span className="text-slate-500 truncate hidden md:inline">
                — {includeLocalDocs ? '분석된 파일부터 바로 검색' : '분석된 사진부터 바로 검색'}
              </span>
            </div>
            <span className="text-[11px] font-medium text-teal-800/80 text-right whitespace-nowrap shrink-0 hidden sm:inline">
              PC 사용량에 맞춰 자동 속도 조절 중
            </span>
          </div>
            {snap.excludedDevFolders.length > 0 && (
              <div className="text-[11px] text-slate-500 truncate leading-tight">
                💻 개발 프로젝트 폴더 {snap.excludedDevFolders.length}개 사진 스캔 자동 제외 (
                {snap.excludedDevFolders.slice(0, 3).join(', ')}
                {snap.excludedDevFolders.length > 3
                  ? ` 외 ${snap.excludedDevFolders.length - 3}개`
                  : ''}
                )
              </div>
            )}
        </div>

        {showPriorityJumpToast && snap.lastPriorityJump && (
          <div className="px-2.5 py-1 rounded-md bg-white/90 border border-teal-200 text-[12px] font-medium text-slate-700">
            &ldquo;{snap.lastPriorityJump.query}&rdquo; 관련 파일 {snap.lastPriorityJump.jumpedCount}건을 먼저 반영했습니다.
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`w-full rounded-lg border border-slate-200 bg-white text-slate-700 px-3.5 py-2 flex flex-col gap-1.5 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 w-full">
        <div className="flex flex-wrap items-center gap-1.5 text-[12px] min-w-0">
          <span
            title="내 PC 연결 상태"
            className="inline-flex items-center gap-1.5 font-semibold text-slate-800 shrink-0"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
            <span>내 PC 연결됨</span>
          </span>

          <span className="text-slate-300">·</span>
          <span className="text-slate-600">
            {includeLocalDocs
              ? `전체 ${totalReadyCount.toLocaleString('ko-KR')}개 (사진 ${gallerySceneCount.toLocaleString('ko-KR')} · 동영상 ${totalVideoCount.toLocaleString('ko-KR')} · 문서 ${totalIndexedDocs.toLocaleString('ko-KR')})`
              : `전체 ${totalReadyCount.toLocaleString('ko-KR')}개 (사진 ${gallerySceneCount.toLocaleString('ko-KR')} · 동영상 ${totalVideoCount.toLocaleString('ko-KR')})`}
          </span>

          <span className="text-slate-300">·</span>
          {guard.thermalOrBatteryPaused && guard.pauseReason ? (
            <span className="text-amber-700 font-medium">
              {guard.pauseReason} ({snap.archiveProgressPercent}%)
            </span>
          ) : (
            <span className="text-slate-600">
              <span className="font-medium text-slate-700">자동 속도 조절 중</span>
              <span className="text-slate-400 ml-1">
                (PC 사용량에 맞춰 유휴 시 빠르게 · 작업 시 조용히 정리)
              </span>
            </span>
          )}
        </div>
      </div>

      {showPriorityJumpToast && snap.lastPriorityJump && (
        <div className="px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-[12px] font-medium text-slate-700">
          &ldquo;{snap.lastPriorityJump.query}&rdquo; 관련 파일 {snap.lastPriorityJump.jumpedCount}건을 먼저 반영했습니다.
        </div>
      )}

      {passportChipMode && !sharedMode && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const mode = passportChipMode;
              setPassportChipMode(null);
              openPassportRegistration(mode);
              jumpToGhostSecretary();
            }}
            className="px-2.5 py-1 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-[12px] font-medium cursor-pointer transition-colors"
          >
            시기별 얼굴 인식키 등록
            {(() => {
              const s = summarizePassportPending();
              const n = passportChipMode === 'self' ? s.selfPendingCount : s.familyPendingCount;
              return n > 0 ? ` · ${n}장` : '';
            })()}
          </button>
          <button
            type="button"
            onClick={() => setPassportChipMode(null)}
            aria-label="닫기"
            className="w-6 h-6 rounded-md text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
};
