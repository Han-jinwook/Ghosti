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
  const [hoveredSpeedMode, setHoveredSpeedMode] = useState<'silent' | 'turbo' | null>(null);
  const [passportChipMode, setPassportChipMode] = useState<PassportRegMode | null>(null);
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
        } | null;
        if (cancelled || !res?.ok) return;
        const CLOUD_VOL_RE = /(mybox|마이박스|google\s*drive|gdrive|onedrive|dropbox|icloud|pcloud|mega|box\.com|네이버|클라우드)/i;
        const usbList: string[] = [];
        const cloudList: string[] = [];
        if (Array.isArray(res.removableDrives)) {
          for (const u of res.removableDrives) {
            const drv = String(u?.drive || '').trim().toUpperCase().replace(/[\\/]+$/, '');
            if (!/^[A-Z]:$/.test(drv)) continue;
            const label = String(u?.label || '').trim();
            if (CLOUD_VOL_RE.test(label)) {
              const cleanName = label
                .replace(new RegExp(`^${drv}\\s*`, 'i'), '')
                .replace(/^[(\s]+|[)\s]+$/g, '')
                .trim();
              cloudList.push(cleanName ? `${drv} ${cleanName}` : drv);
            } else {
              usbList.push(drv);
            }
          }
        }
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

  // [귀신검색창('search-bar') 전용 1줄 슬림 진행 바]:
  // 1) 인덱싱 100% 완료(평상시)에는 높이 0px(완전 숨김)으로 검색창을 깔끔하게 유지합니다.
  // 2) 인덱싱 진행 중(1~99%)일 때만 검색창 바로 아래 1줄 슬림 바로 진행률·건수·안심 안내를 표시합니다.
  if (variant === 'search-bar') {
    if (!isIndexingInProgress) {
      return null;
    }

    return (
      <div
        className={`w-full rounded-lg border border-teal-200/80 bg-teal-50/70 text-slate-700 px-3 py-1.5 flex flex-col gap-1.5 ${className}`}
      >
        {isIndexingInProgress && (() => {
          const previewMode = hoveredSpeedMode ?? (isTurbo ? 'turbo' : 'silent');
          const speedDescText =
            previewMode === 'turbo'
              ? '여유 자원을 활용해 빠르게 분석합니다 (발열·과부하 방지 CPU 최대 50% 제한)'
              : '다른 작업 방해·팬 소음 없이 천천히 분석합니다 (CPU 15% 이하 유지)';
          return (
            <div className="flex flex-col gap-1 w-full">
              <div className="flex items-end justify-between gap-3 w-full min-h-[38px] flex-nowrap">
                <div className="flex items-center gap-1.5 text-[12px] min-w-0 flex-1 overflow-hidden whitespace-nowrap pb-0.5">
                  <span className="font-semibold text-teal-800 shrink-0 tabular-nums">
                    {includeLocalDocs
                      ? '⏳ 사진·동영상·문서 분석 중'
                      : '⏳ 사진·동영상 얼굴·장면 분석 중'}{' '}
                    ({effectivePct}% ·{' '}
                    {effectiveDone.toLocaleString('ko-KR')}/{effectiveTotal.toLocaleString('ko-KR')}건)
                  </span>
                  {guard.thermalOrBatteryPaused && guard.pauseReason && (
                    <span className="text-amber-700 font-medium truncate hidden md:inline">
                      · {guard.pauseReason}
                    </span>
                  )}
                </div>

                <div className="flex flex-col items-end gap-0.5 shrink-0">
                  <span className="text-[11px] font-medium text-teal-800/85 text-right whitespace-nowrap leading-tight hidden sm:inline">
                    {speedDescText}
                  </span>
                  <div
                    role="group"
                    aria-label="정리 속도 선택"
                    onMouseLeave={() => setHoveredSpeedMode(null)}
                    className="inline-flex items-center rounded-md bg-white/90 border border-teal-200 p-0.5 shrink-0"
                  >
                    <button
                      type="button"
                      aria-pressed={!isTurbo}
                      onMouseEnter={() => setHoveredSpeedMode('silent')}
                      onFocus={() => setHoveredSpeedMode('silent')}
                      onBlur={() => setHoveredSpeedMode(null)}
                      onClick={() => silentIndexingBrake.setSpeedMode('silent')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                        !isTurbo
                          ? 'bg-teal-700 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      조용한 정리
                    </button>
                    <button
                      type="button"
                      aria-pressed={isTurbo}
                      onMouseEnter={() => setHoveredSpeedMode('turbo')}
                      onFocus={() => setHoveredSpeedMode('turbo')}
                      onBlur={() => setHoveredSpeedMode(null)}
                      onClick={() => silentIndexingBrake.setSpeedMode('turbo')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                        isTurbo
                          ? 'bg-teal-700 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      빠른 정리
                    </button>
                  </div>
                </div>
              </div>

            <div className="w-full h-1 rounded-full bg-teal-200/70 overflow-hidden">
              <div
                className="h-full rounded-full bg-teal-600 transition-all duration-300"
                style={{ width: `${effectivePct}%` }}
              />
            </div>

            <div className="flex items-center gap-1.5 min-h-[17px] text-[11px] text-slate-600 flex-nowrap overflow-hidden whitespace-nowrap">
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
                    if (drv && !existingCloudDriveLetters.has(drv)) {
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
        })()}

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
              <span className="font-medium text-slate-700">
                {isTurbo ? '빠른 정리 중' : '조용한 정리 중'}
              </span>
              <span className="text-slate-400 ml-1">
                {isTurbo
                  ? '(여유 자원을 더 써서 빠르게 정리 · 과열 방지)'
                  : '(다른 작업 방해·소음 없이 천천히 정리)'}
              </span>
            </span>
          )}
        </div>

        <div
          role="group"
          aria-label="정리 속도 선택"
          className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200 p-0.5 shrink-0"
        >
          <button
            type="button"
            aria-pressed={!isTurbo}
            title="조용한 정리: 다른 작업 중 버벅임·팬 소음 없이 천천히 정리합니다 (기본 · CPU 15% 이하)"
            onClick={() => silentIndexingBrake.setSpeedMode('silent')}
            className={`px-2 py-0.5 rounded text-[11.5px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
              !isTurbo
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            조용한 정리
          </button>
          <button
            type="button"
            aria-pressed={isTurbo}
            title="빠른 정리: 컴퓨터 여유 자원을 더 사용해 빠르게 정리합니다 (과열·버벅임 보호 최대 50% 유지)"
            onClick={() => silentIndexingBrake.setSpeedMode('turbo')}
            className={`px-2 py-0.5 rounded text-[11.5px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
              isTurbo
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            빠른 정리
          </button>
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
