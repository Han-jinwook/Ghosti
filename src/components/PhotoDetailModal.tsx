import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSaySeeStore } from '../store/useSaySeeStore';
import {
  getPhotoAutoRotationStyle,
  usePhotoAutoRotationVersion,
} from '../services/ai/photoOrientationStore';
import { isMobileOrStoreRuntime, resolveLoungePhotoCorpus } from '../store/slices/storeSharedRefs';
import {
  areValidCameraBurstPair,
  cosineSimilarity,
  isEligibleCameraBurstPhoto,
  stripCollisionKeySuffix,
} from '../services/aiEngine';
import { dispatchGhostCastLiveCommand } from './GhostCastAndLiveSystem';
import {
  pushCrossDeviceClipboardText,
  pushTeleportPhotoToPcVanguard,
  tryMakeCompactThumbDataUrl,
} from '../services/deviceIntegrationService';
import { recognizeDataUrlWithPaddleOcr } from '../services/ai/aiPaddleOcrEngine';
import { copyTextSafeToClipboard, getEffectiveProAccessStatus } from '../services/proFeatureGate';
import {
  getZCoreUrl,
  handleLocalPhotoImgError,
  resolveWorkSDriveDownloadUrl,
  zCoreBridge,
} from '../services/zCoreBridge';
import { fetchSharedPhotoRoomTunnel } from '../services/sharedPhotoRoomSupabase';
import { useCustomFamilyRoomSlots } from '../domains/free_photo_share/customFamilyRoomSlots';
import {
  getRoomOriginalSyncStorageKey,
  getSharedVideoOfflineNotice,
  hasPhotoShareProAccess,
  isMyOwnOrLocalOriginalSharedPhoto,
  isVideoFileName,
  readHostRetainsHidePermission,
  readRoomOriginalSyncEnabled,
  requestPhotoShareProOrPrompt,
  shareOrDownloadThumbnailAsJpg,
  supportsNativeFileShare,
} from '../domains/free_photo_share/loungeRoomPermissions';
import type { PhotoItem } from '../types/saysee';

type ContextTab = 'same-day' | 'similar-visual' | 'drill-down';

export function resolvePhotoPreviewCandidates(
  photo: PhotoItem | null | undefined,
  overrideOriginalUrl?: string
): string[] {
  if (!photo) return [];
  const out: string[] = [];
  const pushUnique = (u: string | undefined | null) => {
    const clean = String(u || '').trim();
    if (clean && !out.includes(clean)) {
      out.push(clean);
    }
  };

  const sDriveDirectUrl = resolveWorkSDriveDownloadUrl(photo.fullPath);
  pushUnique(overrideOriginalUrl);
  pushUnique(sDriveDirectUrl);
  pushUnique(photo.fullUrl);

  const rawFull = String(photo.fullUrl || '').trim();
  const rawThumb = String(photo.thumbUrl || '').trim();
  const isBundledOrDataOrRemote =
    rawFull.startsWith('/sample_photos_301/') ||
    rawFull.startsWith('/poc/') ||
    rawFull.startsWith('/shared_family_host_thumbs/') ||
    rawFull.startsWith('data:') ||
    rawFull.startsWith('blob:') ||
    rawFull.startsWith('https://');

  if (!isBundledOrDataOrRemote && (photo.fullPath || photo.name)) {
    const fileKey = photo.name || photo.id;
    const locParam = photo.quarantined ? '&loc=quarantine' : '';
    const fpParam = photo.fullPath ? `&fp=${encodeURIComponent(photo.fullPath)}` : '';
    const canonicalZCoreFull = getZCoreUrl(
      `/__photos/file?p=${encodeURIComponent(fileKey)}${locParam}${fpParam}`
    );
    pushUnique(canonicalZCoreFull);
    pushUnique(`${canonicalZCoreFull}&_retry=1`);
    // HEIC·CMYK·특수 코덱 및 클라우드 미고정 사진은 Z-코어 JPEG 변환(&thumb=1) 경로로 100% 브라우저 디코딩 보장
    pushUnique(`${canonicalZCoreFull}&thumb=1`);
  }

  pushUnique(rawThumb);
  return out;
}

function getPhotoCaptureSortMs(p: PhotoItem): number {
  const dayStr = String(p.date || '').trim().split(' ')[0];
  const dayMatch = dayStr.match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
  const rawMtime = Number(p.mtimeMs) || 0;

  if (dayMatch) {
    const y = Number(dayMatch[1]);
    const m = Number(dayMatch[2]);
    const d = Number(dayMatch[3]);
    if (rawMtime > 631152000000) {
      const dt = new Date(rawMtime);
      if (
        dt.getFullYear() === y &&
        dt.getMonth() + 1 === m &&
        dt.getDate() === d
      ) {
        return rawMtime;
      }
    }
    const rawBase = p.fullPath ? p.fullPath.split(/[\\/]/).pop() || p.name : p.name;
    const cleanBase = stripCollisionKeySuffix(rawBase);
    const timeMatch = cleanBase.match(
      /(?:19\d{2}|20\d{2})[-._]?(?:0[1-9]|1[0-2])[-._]?(?:0[1-9]|[12]\d|3[01])[-._\s]?([01]\d|2[0-3])([0-5]\d)([0-5]\d)/
    );
    if (timeMatch) {
      return new Date(
        y,
        m - 1,
        d,
        Number(timeMatch[1]),
        Number(timeMatch[2]),
        Number(timeMatch[3])
      ).getTime();
    }
    return new Date(y, m - 1, d, 12, 0, 0).getTime();
  }

  return rawMtime > 0 ? rawMtime : 0;
}

function dedupeByVisualScene(items: PhotoItem[], currentId?: string): PhotoItem[] {
  const out: PhotoItem[] = [];
  const seenKeys = new Set<string>();
  const seenPhysicalPaths = new Set<string>();
  for (const p of items) {
    if (currentId && p.id === currentId) continue;
    const normFp = p.fullPath ? p.fullPath.trim().toLowerCase().replace(/\//g, '\\') : '';
    if (normFp) {
      if (seenPhysicalPaths.has(normFp)) continue;
      seenPhysicalPaths.add(normFp);
    }
    const dayPrefix = (p.date || '').split(' ')[0];
    const key =
      p.clusterId !== undefined
        ? `cluster_${dayPrefix}_${p.clusterId}`
        : p.duplicateGroupId
        ? `dup_${p.duplicateGroupId}`
        : p.dhash && !/^0+$/.test(p.dhash)
        ? `dhash_${p.dhash}`
        : `id_${p.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    out.push(p);
  }
  return out;
}

function isSoloPortraitPhoto(p: PhotoItem): boolean {
  const text = `${p.tags.join(' ')} ${(p.keywordsKo ?? []).join(' ')} ${p.captionKo || ''}`.toLowerCase();
  const hasSoloIndicator =
    text.includes('1명') ||
    text.includes('한 명') ||
    text.includes('한명') ||
    text.includes('혼자') ||
    text.includes('단독') ||
    text.includes('독사진') ||
    text.includes('셀카') ||
    text.includes('프로필');
  const hasGroupIndicator =
    text.includes('단체') ||
    text.includes('모임') ||
    text.includes('대가족') ||
    text.includes('친구들') ||
    text.includes('동료들') ||
    text.includes('어린이들이') ||
    text.includes('식구가');
  return hasSoloIndicator && !hasGroupIndicator;
}

function isNonSmilingPhoto(p: PhotoItem): boolean {
  const cap = (p.captionKo || '').toLowerCase();
  return (
    cap.includes('웃지 않') ||
    cap.includes('무표정') ||
    cap.includes('진지한') ||
    cap.includes('실루엣') ||
    cap.includes('뒷모습')
  );
}

export function matchPhotoQuery(p: PhotoItem, token: string): boolean {
  const t = token.trim().toLowerCase().replace(/^#/, '');
  if (!t) return true;
  if (p.trashCategory === 'blurry' || p.trashCategory === 'screenshot' || p.trashCategory === 'memo') {
    return false;
  }

  const caption = (p.captionKo || '').toLowerCase();
  const tagsStr = p.tags.join(' ').toLowerCase();
  const kwStr = (p.keywordsKo ?? []).join(' ').toLowerCase();
  const ontoStr = (p.ontologyPrimaryTags ?? []).join(' ').toLowerCase();
  const location = (p.locationKo || '').toLowerCase();
  const combined = `${tagsStr} ${kwStr} ${ontoStr} ${caption} ${location}`;

  if (t === '해변' || t === '바다' || t === '바닷가' || t === 'beach' || t === '백사장' || t === '모래사장') {
    return (
      combined.includes('해변') ||
      combined.includes('바다') ||
      combined.includes('바닷가') ||
      combined.includes('백사장') ||
      combined.includes('모래사장') ||
      combined.includes('파도')
    );
  }

  if (t === '웃는' || t === '미소' || t === '웃음' || t === 'smile' || t === '환하게' || t === '해맑게') {
    if (isNonSmilingPhoto(p)) return false;
    return (
      combined.includes('웃는') ||
      combined.includes('웃고') ||
      combined.includes('미소') ||
      combined.includes('웃음') ||
      combined.includes('환하게') ||
      combined.includes('해맑게') ||
      combined.includes('활짝 웃')
    );
  }

  if (t === '단체' || t === '단체사진' || t === '모임' || t === '일행' || t === '여럿') {
    if (isSoloPortraitPhoto(p)) return false;
    return (
      combined.includes('단체') ||
      combined.includes('모임') ||
      combined.includes('친구들') ||
      combined.includes('동료들') ||
      combined.includes('대가족') ||
      combined.includes('식구') ||
      combined.includes('어린이들이') ||
      combined.includes('남매')
    );
  }

  if (t === '오후' || t === '낮' || t === '햇살' || t === '해질녘' || t === '노을' || t === '일몰') {
    if (t === '노을' || t === '일몰' || t === '해질녘') {
      return combined.includes('노을') || combined.includes('일몰') || combined.includes('석양') || combined.includes('해질녘');
    }
    return (
      combined.includes('오후') ||
      combined.includes('햇살') ||
      combined.includes('화창한') ||
      combined.includes('해질녘') ||
      combined.includes('노을') ||
      combined.includes('낮') ||
      combined.includes('야외')
    );
  }

  if (t === '야외' || t === '풍경' || t === '자연' || t === '공원') {
    if (combined.includes('실내') && !combined.includes('야외')) return false;
    if (t === '공원') {
      return combined.includes('공원') || combined.includes('잔디밭') || combined.includes('정원') || combined.includes('들판');
    }
    return (
      combined.includes('야외') ||
      combined.includes('풍경') ||
      combined.includes('공원') ||
      combined.includes('자연') ||
      combined.includes('해변') ||
      combined.includes('산') ||
      combined.includes('호수')
    );
  }

  if (t === '가족') {
    return (
      combined.includes('가족') ||
      combined.includes('부모') ||
      combined.includes('엄마') ||
      combined.includes('아빠') ||
      combined.includes('남매') ||
      combined.includes('식구')
    );
  }

  return combined.includes(t);
}

export const PhotoDetailModal: React.FC = () => {
  usePhotoAutoRotationVersion();
  const {
    selectedPhoto,
    selectedBurstGroup,
    setSelectedPhoto,
    pruneUnreachableLocalPhoto,
    photos,
    searchResults,
    matchedVaultPhotos,
    searchSpace,
    duplicateGroups,
    toggleBookmark,
    openLocalFolder,
    pickBestInBurstPhotos,
    isGuestPreviewMode,
    triggerGuestJoinWall,
    activeLoungeType,
    activeFamilyRoom,
    activeJoinedRoomMeta,
    merlinAuth,
    sharedRoomHostPhotos,
    sharedRoomAddedPhotos,
    sharedRoomSoftDeletedMap,
    softDeleteSharedRoomPhoto24h,
    restoreSharedRoomPhotoFromTrash,
    setDesktopTab,
  } = useSaySeeStore();

  const scopedPhotos = useMemo(() => {
    return resolveLoungePhotoCorpus({
      activeLoungeType,
      activeFamilyRoom,
      photos,
      sharedRoomHostPhotos,
      sharedRoomAddedPhotos,
    });
  }, [activeLoungeType, activeFamilyRoom, photos, sharedRoomAddedPhotos, sharedRoomHostPhotos]);

  const [activeTab, setActiveTab] = useState<ContextTab>('same-day');
  const [drillQuery, setDrillQuery] = useState('');
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [hostOfflineCtaActive, setHostOfflineCtaActive] = useState(false);
  const [resolvedOriginalUrlByPhotoId, setResolvedOriginalUrlByPhotoId] = useState<Record<string, string>>({});
  const [resolvedLocalPathByPhotoId, setResolvedLocalPathByPhotoId] = useState<Record<string, string>>({});
  const [loadingSingleOriginal, setLoadingSingleOriginal] = useState(false);
  const [zCoreRev, setZCoreRev] = useState(0);

  const selectedOverrideUrl = selectedPhoto ? resolvedOriginalUrlByPhotoId[selectedPhoto.id] : undefined;
  const activePreviewKey = selectedPhoto ? `${selectedPhoto.id}__${selectedOverrideUrl || ''}__${zCoreRev}` : '';
  const [previewState, setPreviewState] = useState<{
    key: string;
    stageIdx: number;
    highResLoaded: boolean;
    thumbFailed: boolean;
  }>({ key: '', stageIdx: 0, highResLoaded: false, thumbFailed: false });

  const previewStageIdx = previewState.key === activePreviewKey ? previewState.stageIdx : 0;
  const highResLoaded = previewState.key === activePreviewKey ? previewState.highResLoaded : false;
  const thumbBackdropFailed = previewState.key === activePreviewKey ? previewState.thumbFailed : false;

  const previewCandidates = useMemo(
    () => resolvePhotoPreviewCandidates(selectedPhoto, selectedOverrideUrl),
    [selectedPhoto, selectedOverrideUrl]
  );

  useEffect(() => {
    if (!selectedPhoto || typeof window === 'undefined') return;
    const onZCoreReconnected = () => {
      setZCoreRev((r) => r + 1);
    };
    window.addEventListener('zCoreConnected', onZCoreReconnected);
    return () => window.removeEventListener('zCoreConnected', onZCoreReconnected);
  }, [selectedPhoto]);
  const { getDisplayName: getFamilyRoomDisplayName } = useCustomFamilyRoomSlots();
  const isSharedLounge =
    activeLoungeType === 'family' ||
    activeLoungeType === 'club' ||
    activeLoungeType === 'student';
  const isRemoteShadowPhoto = Boolean(
    selectedPhoto && String(selectedPhoto.id || '').startsWith('shadow-remote-')
  );
  const hasEffectivePro = Boolean(getEffectiveProAccessStatus().isPro);
  const hidePricingForStore = Boolean(useSaySeeStore.getState().isStoreAppMode) || isMobileOrStoreRuntime();
  const isThumbnailOnlySharedPhoto = Boolean(
    isSharedLounge &&
      selectedPhoto &&
      !resolvedOriginalUrlByPhotoId[selectedPhoto.id] &&
      (String(selectedPhoto.fullUrl || '').startsWith('data:image/') ||
        String(selectedPhoto.id || '').startsWith('shared_sb_'))
  );

  const isMyOwnSharedOriginal = Boolean(
    selectedPhoto &&
      isMyOwnOrLocalOriginalSharedPhoto({
        photo: selectedPhoto,
        myEmail: merlinAuth?.email,
        resolvedLocalPath: resolvedLocalPathByPhotoId[selectedPhoto.id],
      })
  );
  const needsProForSharedOriginal = Boolean(
    isSharedLounge && !isMyOwnSharedOriginal && !hasPhotoShareProAccess()
  );

  const resolveSingleSharedOriginal = useCallback(
    async (mode: 'view' | 'save') => {
      if (!selectedPhoto) return;
      if (isGuestPreviewMode) {
        triggerGuestJoinWall('📸 내 폰 사진도 이 방에 올리기');
        return;
      }
      // [SSOT v5.3] 타 멤버가 올린 고화질 원본 저장·불러오기만 👑 귀신 Pro (본인 업로드·로컬 보유 원본은 무료)
      if (
        !isMyOwnSharedOriginal &&
        !requestPhotoShareProOrPrompt(mode === 'save' ? '고화질 원본 저장' : '고화질 원본 불러오기')
      ) {
        return;
      }
      setLoadingSingleOriginal(true);
      try {
        const stateNow = useSaySeeStore.getState();
        const roomId =
          selectedPhoto.sharedRoomId ||
          activeJoinedRoomMeta?.roomId ||
          stateNow.activeSharedRoomId ||
          '';
        const familyLabel = getFamilyRoomDisplayName(activeFamilyRoom).replace(/방$/, '');
        const roomFolderLabel =
          activeJoinedRoomMeta?.roomTitle ||
          (activeLoungeType === 'family'
            ? `${familyLabel}_가족방`
            : activeLoungeType === 'club'
            ? '동호회_모임방'
            : '동창회_추억방');
        const syncScope = roomId || `${activeLoungeType}_${activeFamilyRoom}`;
        let customDir = '';
        try {
          const savedCfg = localStorage.getItem(`ghosti_shared_sync_dir_v1_${syncScope}`);
          if (savedCfg) {
            const parsed = JSON.parse(savedCfg) as { customDir?: string };
            const cd = String(parsed.customDir || '').trim();
            if (cd && !cd.startsWith('내 PC [사진]')) customDir = cd;
          }
        } catch {
          /* ignore */
        }

        const tunnelInfo = roomId
          ? await fetchSharedPhotoRoomTunnel(roomId)
          : { ok: false, tunnelUrl: '', photoTunnelKey: '', hostOnline: false, peers: [] };

        // 1) PC 로컬 엔진(Z-코어) 연결 시: 첫 1장 저장/원본보기 순간부터 전용 방 폴더(Ghosti_Shared_Rooms\<방이름>)를 즉시 생성해 원본 보관!
        if (zCoreBridge.isConnected) {
          const resp = await fetch(getZCoreUrl('/__club/download-originals'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              openExplorer: mode === 'save',
              syncBeforeOpen: true,
              roomLabel: roomFolderLabel,
              customDir,
              tunnelUrl: tunnelInfo.tunnelUrl,
              photoTunnelKey: tunnelInfo.photoTunnelKey,
              peers: tunnelInfo.peers,
              items: [
                {
                  id: selectedPhoto.id,
                  name: selectedPhoto.name,
                  originalName: selectedPhoto.name,
                  originalByteSize: selectedPhoto.size || 0,
                  fullPath: resolvedLocalPathByPhotoId[selectedPhoto.id] || selectedPhoto.fullPath || '',
                  fullUrl: selectedPhoto.fullUrl || '',
                  thumbUrl: selectedPhoto.thumbUrl || '',
                },
              ],
            }),
          });
          if (resp.ok) {
            const data = (await resp.json().catch(() => null)) as {
              ok?: boolean;
              downloadDir?: string;
              pendingHostCount?: number;
              savedFiles?: Array<{ id?: string; savedPath?: string; fileName?: string }>;
            } | null;
            const firstSaved = data?.savedFiles?.[0];
            if (data?.ok && firstSaved?.fileName && firstSaved?.savedPath) {
              const localPreviewUrl = getZCoreUrl(
                `/__photos/file?p=${encodeURIComponent(firstSaved.fileName)}&rev=${Date.now()}`
              );
              setResolvedOriginalUrlByPhotoId((prev) => ({
                ...prev,
                [selectedPhoto.id]: localPreviewUrl,
              }));
              setResolvedLocalPathByPhotoId((prev) => ({
                ...prev,
                [selectedPhoto.id]: firstSaved.savedPath!,
              }));
              setActionNotice(
                mode === 'save'
                  ? `전용 폴더(${data.downloadDir})를 준비하고 고화질 원본 1장을 저장해 열었습니다.`
                  : `전용 폴더(${data.downloadDir})에 고화질 원본을 받아 선명한 화질로 전환했습니다.`
              );
              return;
            }
            if (data?.ok && Number(data.pendingHostCount || 0) > 0) {
              setActionNotice(
                `전용 폴더(${data.downloadDir})를 미리 생성했습니다. 원본을 올린 가족 기기가 연결되면 고화질 원본을 불러올 수 있습니다.`
              );
              return;
            }
          }
        }

        // 2) 모바일/웹(Z-코어 미연결) 환경: 직통 HTTPS 터널에서 해당 1장만 고화질 원본 스트리밍
        const peerCandidates: Array<{ url: string; key: string }> = [];
        if (tunnelInfo.tunnelUrl && tunnelInfo.photoTunnelKey) {
          peerCandidates.push({ url: tunnelInfo.tunnelUrl.replace(/\/+$/, ''), key: tunnelInfo.photoTunnelKey });
        }
        for (const p of tunnelInfo.peers || []) {
          if (p.tunnelUrl && p.photoTunnelKey) {
            const cleanU = p.tunnelUrl.replace(/\/+$/, '');
            if (!peerCandidates.some((x) => x.url === cleanU)) {
              peerCandidates.push({ url: cleanU, key: p.photoTunnelKey });
            }
          }
        }
        for (const cand of peerCandidates) {
          try {
            const isVid = isVideoFileName(selectedPhoto.name);
            const conn = (navigator as unknown as {
              connection?: { effectiveType?: string; downlink?: number; saveData?: boolean };
            }).connection;
            const isLowBandwidth = Boolean(
              conn &&
                (conn.saveData ||
                  conn.effectiveType === 'slow-2g' ||
                  conn.effectiveType === '2g' ||
                  conn.effectiveType === '3g' ||
                  (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 2.5))
            );
            // [SSOT v5.3 4차] 영상 열람 시 저속망이면 360p 로컬 프록시 우선, 일반망은 auto(방장 PC 다중접속 시 자동 360p 폴백)
            // 중앙 서버 영상 업로드 0 바이트 — 오직 방장 로컬 Z-Core 직통 터널 스트리밍만 사용
            const qualityParam = isVid
              ? mode === 'save'
                ? '&quality=original'
                : isLowBandwidth
                  ? '&quality=360p'
                  : '&quality=auto'
              : '';
            const ep = `${cand.url}/__club/original-file?name=${encodeURIComponent(
              selectedPhoto.name
            )}&origSize=${Number(selectedPhoto.size || 0)}&photoKey=${encodeURIComponent(
              cand.key
            )}&inline=1${qualityParam}`;

            if (isVid && mode === 'view') {
              const probe = await fetch(ep, {
                method: 'GET',
                headers: { Range: 'bytes=0-1' },
              });
              if (probe.ok || probe.status === 206) {
                const servedQuality = probe.headers.get('X-Ghosti-Video-Quality') || '';
                setResolvedOriginalUrlByPhotoId((prev) => ({
                  ...prev,
                  [selectedPhoto.id]: ep,
                }));
                setActionNotice(
                  servedQuality === '360p'
                    ? '저속망/다중접속 최적화를 위해 방장 PC 360p 경량 스트리밍으로 바로 재생합니다.'
                    : '방장 PC 직통 스트리밍으로 원본 영상을 바로 재생합니다.'
                );
                return;
              }
              continue;
            }

            const r = await fetch(ep);
            if (r.ok) {
              const blob = await r.blob();
              if (blob.size > 0) {
                const objUrl = URL.createObjectURL(blob);
                setResolvedOriginalUrlByPhotoId((prev) => ({
                  ...prev,
                  [selectedPhoto.id]: objUrl,
                }));
                if (mode === 'save') {
                  const ext = isVid ? '.mp4' : blob.type.includes('png') ? '.png' : '.jpg';
                  const dlName = selectedPhoto.name.replace(/\.webp$/i, ext);
                  const a = document.createElement('a');
                  a.href = objUrl;
                  a.download = dlName;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  setActionNotice(`'${dlName}' 고화질 원본(${(blob.size / 1024 / 1024).toFixed(2)}MB)을 저장했습니다.`);
                } else {
                  setActionNotice('원본 보유 기기에서 고화질 원본을 직접 불러와 선명하게 표시합니다.');
                }
                return;
              }
            }
          } catch {
            /* try next peer */
          }
        }

        if (!isMyOwnSharedOriginal) {
          setHostOfflineCtaActive(true);
        }
        setActionNotice(
          isVideoFileName(selectedPhoto.name)
            ? getSharedVideoOfflineNotice(useSaySeeStore.getState().isStoreAppMode)
            : '현재 원본을 보유한 기기가 오프라인 상태여서 미리보기 화질로 표시됩니다. 원본 기기가 켜지면 고화질 원본을 바로 불러올 수 있습니다.'
        );
      } finally {
        setLoadingSingleOriginal(false);
      }
    },
    [
      selectedPhoto,
      isGuestPreviewMode,
      isMyOwnSharedOriginal,
      triggerGuestJoinWall,
      activeJoinedRoomMeta,
      getFamilyRoomDisplayName,
      activeFamilyRoom,
      activeLoungeType,
      resolvedLocalPathByPhotoId,
    ]
  );
  const isHiddenInLounge = Boolean(
    selectedPhoto && (sharedRoomSoftDeletedMap[selectedPhoto.id] || selectedPhoto.quarantined)
  );
  const currentSharedRoomIdForPerm =
    selectedPhoto?.sharedRoomId ||
    activeJoinedRoomMeta?.roomId ||
    useSaySeeStore.getState().activeSharedRoomId ||
    '';
  const hostRetainsHidePerm = readHostRetainsHidePermission(currentSharedRoomIdForPerm);
  const isMyUploadedPhotoByEmail = Boolean(
    selectedPhoto &&
      merlinAuth?.email &&
      selectedPhoto.sharedUploaderEmail &&
      selectedPhoto.sharedUploaderEmail.toLowerCase() === merlinAuth.email.trim().toLowerCase()
  );
  const sharedUploadedAtMs = selectedPhoto?.sharedAddedAt
    ? Date.parse(selectedPhoto.sharedAddedAt)
    : selectedPhoto?.mtimeMs || 0;
  const isUploadedWithin24h =
    !Number.isFinite(sharedUploadedAtMs) ||
    sharedUploadedAtMs <= 0 ||
    Date.now() - sharedUploadedAtMs <= 24 * 60 * 60 * 1000;
  const isMyUploadExpired24h = Boolean(
    isSharedLounge &&
      activeJoinedRoomMeta &&
      isMyUploadedPhotoByEmail &&
      !isUploadedWithin24h &&
      !isHiddenInLounge
  );
  const canHideOrDeleteInSharedLounge = Boolean(
    isSharedLounge &&
      selectedPhoto &&
      ((!activeJoinedRoomMeta && (hostRetainsHidePerm || isUploadedWithin24h)) ||
        (Boolean(activeJoinedRoomMeta) && isMyUploadedPhotoByEmail && isUploadedWithin24h))
  );

  const photoNavContext = useMemo(() => {
    if (!selectedPhoto) return { list: [] as PhotoItem[], keepGroup: false };
    let rawList: PhotoItem[] = [];
    let keepGroup = false;
    if (
      searchSpace === 'vault' &&
      matchedVaultPhotos.length >= 2 &&
      matchedVaultPhotos.some((it) => it.photo.id === selectedPhoto.id)
    ) {
      rawList = matchedVaultPhotos.map((it) => it.photo).filter((p) => !p.quarantined);
    } else if (
      searchResults.length >= 2 &&
      searchResults.some((it) => it.photo.id === selectedPhoto.id)
    ) {
      rawList = searchResults.map((it) => it.photo).filter((p) => !p.quarantined);
    } else if (
      selectedBurstGroup &&
      selectedBurstGroup.length >= 2 &&
      selectedBurstGroup.some((p) => p.id === selectedPhoto.id)
    ) {
      rawList = selectedBurstGroup.filter((p) => !p.quarantined);
      keepGroup = true;
    } else {
      rawList = scopedPhotos.filter((p) => !p.quarantined);
    }
    const deduped: PhotoItem[] = [];
    const seen = new Set<string>();
    for (const p of rawList) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        deduped.push(p);
      }
    }
    return { list: deduped, keepGroup };
  }, [selectedPhoto, searchSpace, matchedVaultPhotos, searchResults, selectedBurstGroup, scopedPhotos]);

  const photoNavList = photoNavContext.list;
  const currentPhotoIdx = useMemo(() => {
    if (!selectedPhoto || photoNavList.length === 0) return -1;
    return photoNavList.findIndex((p) => p.id === selectedPhoto.id);
  }, [selectedPhoto, photoNavList]);

  const navigateAdjacentPhoto = useCallback(
    (delta: -1 | 1) => {
      if (photoNavList.length < 2 || currentPhotoIdx < 0) return;
      const nextIdx = (currentPhotoIdx + delta + photoNavList.length) % photoNavList.length;
      const nextPhoto = photoNavList[nextIdx];
      if (!nextPhoto) return;
      setActionNotice(null);
      setHostOfflineCtaActive(false);
      setSelectedPhoto(nextPhoto, photoNavContext.keepGroup ? photoNavList : null);
    },
    [photoNavList, currentPhotoIdx, photoNavContext.keepGroup, setSelectedPhoto]
  );

  useEffect(() => {
    if (!selectedPhoto) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      const tag = tgt?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || tgt?.isContentEditable) {
        return;
      }
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        setSelectedPhoto(null);
        return;
      }
      if (e.key === 'ArrowLeft' && !e.altKey && !e.metaKey) {
        e.preventDefault();
        navigateAdjacentPhoto(-1);
        return;
      }
      if (e.key === 'ArrowRight' && !e.altKey && !e.metaKey) {
        e.preventDefault();
        navigateAdjacentPhoto(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedPhoto, navigateAdjacentPhoto, setSelectedPhoto]);

  const resolvedBurstPhotos = useMemo(() => {
    if (!selectedPhoto) return [];
    if (!isEligibleCameraBurstPhoto(selectedPhoto)) {
      return [selectedPhoto];
    }

    let rawCandidates: PhotoItem[] = [];
    if (
      selectedBurstGroup &&
      selectedBurstGroup.length >= 2 &&
      selectedBurstGroup.some((p) => p.id === selectedPhoto.id)
    ) {
      rawCandidates = selectedBurstGroup.filter((p) => !p.quarantined);
    } else if (selectedPhoto.duplicateGroupId) {
      const grp = duplicateGroups.find((g) => g.groupId === selectedPhoto.duplicateGroupId);
      if (grp && grp.photoIds.includes(selectedPhoto.id)) {
        const map = new Map(photos.map((p) => [p.id, p]));
        rawCandidates = grp.photoIds
          .map((id) => map.get(id))
          .filter((p): p is PhotoItem => Boolean(p && !p.quarantined));
      }
    }

    if (rawCandidates.length < 2) {
      return [selectedPhoto];
    }

    const validBurst: PhotoItem[] = [];
    const seenPhys = new Set<string>();
    for (const cand of rawCandidates) {
      if (cand.id !== selectedPhoto.id && !areValidCameraBurstPair(selectedPhoto, cand)) {
        continue;
      }
      const physKey = cand.fullPath
        ? cand.fullPath.trim().toLowerCase().replace(/\//g, '\\')
        : cand.id;
      if (seenPhys.has(physKey)) continue;
      seenPhys.add(physKey);
      validBurst.push(cand);
    }

    if (validBurst.length < 2 || !validBurst.some((p) => p.id === selectedPhoto.id)) {
      return [selectedPhoto];
    }

    return validBurst.sort(
      (a, b) => getPhotoCaptureSortMs(a) - getPhotoCaptureSortMs(b) || a.name.localeCompare(b.name)
    );
  }, [selectedPhoto, selectedBurstGroup, duplicateGroups, photos]);

  const sameDayPhotos = useMemo(() => {
    if (!selectedPhoto) return [];
    const selectedIsCameraPhoto = isEligibleCameraBurstPhoto(selectedPhoto);
    const burstSiblingIds = new Set(resolvedBurstPhotos.map((p) => p.id));
    const selectedFp = selectedPhoto.fullPath
      ? selectedPhoto.fullPath.trim().toLowerCase().replace(/\//g, '\\')
      : '';

    const active = scopedPhotos.filter((p) => {
      if (p.quarantined || p.id === selectedPhoto.id || burstSiblingIds.has(p.id)) return false;
      if (p.trashCategory === 'blurry') return false;
      if (selectedFp && p.fullPath) {
        const fp = p.fullPath.trim().toLowerCase().replace(/\//g, '\\');
        if (fp === selectedFp) return false;
      }
      if (selectedIsCameraPhoto && !isEligibleCameraBurstPhoto(p)) {
        return false;
      }
      return true;
    });

    const dayPrefix = (selectedPhoto.date || '').split(' ')[0];
    const dedupedActive = dedupeByVisualScene(active, selectedPhoto.id).filter(
      (p) =>
        p.clusterId === undefined ||
        p.clusterId !== selectedPhoto.clusterId ||
        (p.date || '').split(' ')[0] !== dayPrefix
    );

    const targetMs = getPhotoCaptureSortMs(selectedPhoto);
    const withSortMs = dedupedActive.map((p) => ({
      photo: p,
      sortMs: getPhotoCaptureSortMs(p),
      day: (p.date || '').split(' ')[0],
    }));

    // 1순위: 같은 날(dayPrefix) 촬영 사진 중 촬영 시각이 가장 가까운 순서
    const sameDay = withSortMs
      .filter((x) => x.day === dayPrefix)
      .sort(
        (a, b) =>
          Math.abs(a.sortMs - targetMs) - Math.abs(b.sortMs - targetMs) ||
          a.sortMs - b.sortMs
      );

    // 2순위: 같은 날 사진이 6장 미만이면 기준 촬영 일시 직전(이전 촬영)과 직후(이후 촬영) 가장 가까운 사진을 균형 선발
    const beforeDays = withSortMs
      .filter((x) => x.day !== dayPrefix && x.sortMs <= targetMs)
      .sort((a, b) => targetMs - a.sortMs - (targetMs - b.sortMs) || b.sortMs - a.sortMs);
    const afterDays = withSortMs
      .filter((x) => x.day !== dayPrefix && x.sortMs > targetMs)
      .sort((a, b) => a.sortMs - targetMs - (b.sortMs - targetMs) || a.sortMs - b.sortMs);

    const MAX_AROUND = 6;
    const picked = sameDay.slice(0, MAX_AROUND);
    let bIdx = 0;
    let aIdx = 0;
    while (picked.length < MAX_AROUND && (bIdx < beforeDays.length || aIdx < afterDays.length)) {
      if (bIdx < beforeDays.length) {
        picked.push(beforeDays[bIdx++]);
      }
      if (picked.length < MAX_AROUND && aIdx < afterDays.length) {
        picked.push(afterDays[aIdx++]);
      }
    }

    // 최종 노출 순서: 과거(이전 촬영) ➔ 기준일 ➔ 이후 촬영 순으로 100% 시간 오름차순 정렬
    picked.sort(
      (a, b) =>
        a.sortMs - b.sortMs ||
        a.day.localeCompare(b.day) ||
        a.photo.name.localeCompare(b.photo.name)
    );
    return picked.map((x) => x.photo);
  }, [selectedPhoto, scopedPhotos, resolvedBurstPhotos]);

  const similarVisualWithScores = useMemo(() => {
    if (!selectedPhoto) return [];
    const active = scopedPhotos.filter(
      (p) =>
        !p.quarantined &&
        p.id !== selectedPhoto.id &&
        p.trashCategory !== 'blurry' &&
        p.trashCategory !== 'screenshot' &&
        p.trashCategory !== 'memo' &&
        (selectedPhoto.clusterId === undefined || p.clusterId !== selectedPhoto.clusterId)
    );
    const deduped = dedupeByVisualScene(active, selectedPhoto.id);
    const primaryTag = selectedPhoto.tags[0] || '';
    const selKwSet = new Set((selectedPhoto.keywordsKo ?? []).map((k) => k.toLowerCase()));

    const scored = deduped.map((p) => {
      let vecSim = 0.68;
      if (selectedPhoto.vec && p.vec && selectedPhoto.vec.length === p.vec.length) {
        vecSim = cosineSimilarity(selectedPhoto.vec, p.vec);
      }
      const pPrimary = p.tags[0] || '';
      const samePrimary = primaryTag && pPrimary === primaryTag ? 0.14 : 0;
      const sharedTags = p.tags.filter((t) => selectedPhoto.tags.includes(t)).length;
      const sharedKws = (p.keywordsKo ?? []).filter((k) => selKwSet.has(k.toLowerCase())).length;

      const totalScore = vecSim + samePrimary + sharedTags * 0.04 + sharedKws * 0.03;
      const pct = Math.min(98, Math.max(82, Math.round(78 + totalScore * 18)));
      return { photo: p, score: totalScore, simPct: pct };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 12);
  }, [selectedPhoto, scopedPhotos]);

  const similarVisualPhotos = useMemo(
    () => similarVisualWithScores.map((s) => s.photo),
    [similarVisualWithScores]
  );

  const drillDownPhotos = useMemo(() => {
    if (!selectedPhoto) return [];
    const active = scopedPhotos.filter(
      (p) =>
        !p.quarantined &&
        p.id !== selectedPhoto.id &&
        p.trashCategory !== 'blurry' &&
        p.trashCategory !== 'screenshot' &&
        p.trashCategory !== 'memo'
    );
    const dedupedActive = dedupeByVisualScene(active, selectedPhoto.id);

    if (!drillQuery.trim()) {
      const base = [
        ...similarVisualPhotos,
        ...sameDayPhotos,
        ...dedupedActive,
      ];
      return dedupeByVisualScene(base, selectedPhoto.id).slice(0, 12);
    }

    const tokens = drillQuery
      .trim()
      .split(/[\s,#·]+/)
      .filter(Boolean);

    const matched = dedupedActive.filter((p) => tokens.every((tk) => matchPhotoQuery(p, tk)));
    return matched.slice(0, 12);
  }, [selectedPhoto, scopedPhotos, sameDayPhotos, similarVisualPhotos, drillQuery]);

  if (!selectedPhoto) return null;

  const dayString = String(selectedPhoto.date || '').split(' ')[0];
  const hasBurstGroup = resolvedBurstPhotos.length >= 2;

  const currentStripPhotos =
    activeTab === 'same-day'
      ? sameDayPhotos
      : activeTab === 'similar-visual'
      ? similarVisualPhotos
      : drillDownPhotos;

  const quickDrillKeywords = ['오후', '해변', '웃는', '야외', '가족'];

  return (
    <div
      onClick={() => setSelectedPhoto(null)}
      className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 pt-safe pb-safe overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-white p-4 sm:p-5 md:p-6 border border-slate-200 shadow-2xl text-slate-900 flex flex-col gap-4 my-auto"
      >
        {/* Top Header */}
        <div className="flex flex-col gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-start justify-between gap-3 min-w-0">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15.5px] sm:text-[17px] text-slate-900 font-bold break-all leading-snug">
                  {selectedPhoto.name}
                </h3>
                {hasBurstGroup && (
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold shrink-0">
                    연사 {resolvedBurstPhotos.length}장
                  </span>
                )}
                {isHiddenInLounge && (
                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold shrink-0">
                    공유방 숨김 (원본 보존)
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-500 mt-1">
                <span>
                  {activeLoungeType === 'personal'
                    ? selectedPhoto.locationKo || '내 기기 보관'
                    : `업로드: ${(selectedPhoto.uploaderLabel || '방장').replace(/^[👑📸\s]+/u, '')}`}
                </span>
                <span>·</span>
                <span>{selectedPhoto.date}</span>
                <span>·</span>
                <span>{(selectedPhoto.size / 1024 / 1024).toFixed(2)} MB</span>
              </div>
              {selectedPhoto.fullPath ? (
                <p className="text-[11.5px] text-slate-500 mt-1 break-all">
                  위치: {selectedPhoto.fullPath}
                </p>
              ) : selectedPhoto.fullUrl?.startsWith('/sample_photos_301/') ||
                selectedPhoto.fullUrl?.startsWith('/poc/') ||
                selectedPhoto.fullUrl?.startsWith('/shared_family_host_thumbs/') ||
                String(selectedPhoto.id || '').startsWith('shared_host_') ? (
                <p className="text-[11.5px] text-slate-400 mt-1">
                  공유방 · 샘플 예시 사진입니다.
                </p>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setSelectedPhoto(null)}
              aria-label="닫기"
              className="w-8 h-8 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 shrink-0 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0 max-w-full">
            {(isSharedLounge || isRemoteShadowPhoto) && (
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    const thumbSrc =
                      resolvedOriginalUrlByPhotoId[selectedPhoto.id] ||
                      selectedPhoto.thumbUrl ||
                      selectedPhoto.fullUrl ||
                      '';
                    const res = await shareOrDownloadThumbnailAsJpg(thumbSrc, selectedPhoto.name);
                    if (res.message) setActionNotice(res.message);
                  })();
                }}
                className="px-3 py-1.5 rounded-lg bg-[#FEE500] hover:bg-[#F5DC00] text-[#191919] border border-amber-300 text-[12px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                title={
                  supportsNativeFileShare()
                    ? 'WebP 썸네일을 경량 JPG로 변환해 카카오톡·메신저에 무료로 낱장 전달합니다'
                    : '이미지를 PC 클립보드에 복사해 카카오톡 대화창에 Ctrl+V로 바로 전송합니다'
                }
              >
                <span>
                  {supportsNativeFileShare() ? '💬 카톡·썸네일 전달' : '📋 카톡 붙여넣기용 복사'}
                </span>
              </button>
            )}

            {isSharedLounge && isThumbnailOnlySharedPhoto && (
              <button
                type="button"
                disabled={loadingSingleOriginal}
                onClick={() => void resolveSingleSharedOriginal('view')}
                className="px-3 py-1.5 rounded-lg bg-[#FFF7ED] hover:bg-[#FFEDD5] border border-[#FDBA74] text-[#9A3412] text-[12px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60"
              >
                <span>
                  {loadingSingleOriginal
                    ? '원본 불러오는 중...'
                    : needsProForSharedOriginal && !useSaySeeStore.getState().isStoreAppMode
                    ? '고화질 원본 보기 (Pro)'
                    : '고화질 원본 보기'}
                </span>
              </button>
            )}

            {isSharedLounge && (isThumbnailOnlySharedPhoto || resolvedOriginalUrlByPhotoId[selectedPhoto.id]) ? (
              <button
                type="button"
                disabled={loadingSingleOriginal}
                onClick={() => void resolveSingleSharedOriginal('save')}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60"
              >
                <span>
                  {loadingSingleOriginal
                    ? '원본 저장 중...'
                    : needsProForSharedOriginal && !useSaySeeStore.getState().isStoreAppMode
                    ? '원본 저장 (Pro)'
                    : '원본 저장'}
                </span>
              </button>
            ) : isRemoteShadowPhoto ? (
              <button
                type="button"
                onClick={() => {
                  if (!hasEffectivePro) {
                    if (hidePricingForStore) {
                      setActionNotice(
                        '고화질 원본 파일은 원본이 저장된 기기에서 확인하거나 [💬 카톡·썸네일 전달]로 선명한 JPG를 바로 공유할 수 있습니다.'
                      );
                    } else {
                      setActionNotice(
                        '타 기기 고화질 원본 끌어오기는 👑 귀신 Pro 전용입니다. (선명한 썸네일 열람·카톡 JPG 전달은 평생 무료!)'
                      );
                      useSaySeeStore.getState().setShowProModal(true);
                    }
                    return;
                  }
                  const rawFull = String(selectedPhoto.fullUrl || '').trim();
                  const hasRealNonThumbUrl =
                    Boolean(rawFull) &&
                    !rawFull.startsWith('data:image/') &&
                    rawFull !== String(selectedPhoto.thumbUrl || '').trim();
                  if (hasRealNonThumbUrl) {
                    const a = document.createElement('a');
                    a.href = rawFull;
                    a.download = selectedPhoto.name || 'ghosti_original.jpg';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setActionNotice(
                      `'${selectedPhoto.name}' 원본(${(selectedPhoto.size / 1024 / 1024).toFixed(2)}MB) 다운로드를 시작했습니다.`
                    );
                    return;
                  }
                  // 섀도우 썸네일만 보유한 원격 사진은 WebP 썸네일을 MB 원본이라 속여 받지 않고,
                  // [3. 내 기기 통합] 고화질 원본 백업(mirror) 동기화로 정직하게 연결
                  const st = useSaySeeStore.getState();
                  st.setPrivateSyncStrategy('mirror');
                  setActionNotice(
                    `'${selectedPhoto.name}' 고화질 원본을 내 기기 백업 폴더로 받아옵니다([3. 내 기기 통합] 원본 백업 실행).`
                  );
                  setSelectedPhoto(null);
                  setDesktopTab('sync');
                  void st.triggerSyncNow();
                }}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>
                  {!hasEffectivePro && !hidePricingForStore ? '원본 저장 (Pro)' : '원본 저장'}
                </span>
              </button>
            ) : (
              <a
                href={isGuestPreviewMode ? '#guest-join-wall' : selectedPhoto.fullUrl}
                download={isGuestPreviewMode ? undefined : selectedPhoto.name}
                onClick={(e) => {
                  if (isGuestPreviewMode) {
                    e.preventDefault();
                    triggerGuestJoinWall('📸 내 폰 사진도 이 방에 올리기');
                    return;
                  }
                  if (
                    isSharedLounge &&
                    !isMyOwnSharedOriginal &&
                    !requestPhotoShareProOrPrompt('고화질 원본 저장')
                  ) {
                    e.preventDefault();
                    return;
                  }
                  setActionNotice(
                    `'${selectedPhoto.name}' 원본(${(selectedPhoto.size / 1024 / 1024).toFixed(2)}MB) 다운로드를 시작했습니다.`
                  );
                }}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>
                  {needsProForSharedOriginal && !useSaySeeStore.getState().isStoreAppMode
                    ? '원본 저장 (Pro)'
                    : '원본 저장'}
                </span>
              </a>
            )}

            {canHideOrDeleteInSharedLounge && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (isHiddenInLounge) {
                      restoreSharedRoomPhotoFromTrash(selectedPhoto.id);
                      setActionNotice(
                        `'${selectedPhoto.name}' 사진의 숨김을 해제해 공유방 앨범으로 복원했습니다.`
                      );
                    } else {
                      softDeleteSharedRoomPhoto24h(
                        selectedPhoto.id,
                        activeJoinedRoomMeta ? 'uploader_24h' : 'host_hide'
                      );
                      setActionNotice(
                        `'${selectedPhoto.name}' 사진을 공유방 목록에서 숨겨 [공유방 휴지통 · 숨긴 사진함]으로 옮겼습니다. [숨긴 사진함 바로가기]에서 언제든 확인하고 숨김 해제할 수 있습니다.`
                      );
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-[12px] font-medium transition-colors cursor-pointer ${
                    isHiddenInLounge
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <span>{isHiddenInLounge ? '숨김 해제' : '목록에서 숨기기'}</span>
                </button>
                {isHiddenInLounge && (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('ghosti_scroll_shared_trash_once', '1');
                      } catch {
                        /* ignore */
                      }
                      setSelectedPhoto(null);
                      setDesktopTab('trash');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-medium transition-colors cursor-pointer"
                  >
                    숨긴 사진함 바로가기
                  </button>
                )}
              </>
            )}

            {isMyUploadExpired24h && (
              <span className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-500 text-[11.5px] font-medium break-keep">
                {hostRetainsHidePerm
                  ? '업로드 후 24시간이 지나 직접 삭제할 수 없습니다 (방장에게 목록 숨김을 요청할 수 있습니다)'
                  : '공유 기록 보호를 위해 업로드 후 24시간 이내에만 올린 분이 직접 삭제할 수 있습니다'}
              </span>
            )}

            <button
              type="button"
              onClick={() =>
                dispatchGhostCastLiveCommand({
                  action: 'OPEN_MONITOR_CAST',
                  photoId: selectedPhoto.id,
                })
              }
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-medium transition-colors cursor-pointer"
            >
              <span>모니터로 보기</span>
            </button>

            <button
              type="button"
              onClick={() => {
                // [SSOT v5.3] 사진·표 OCR 추출 및 PC 텔레포트 전송은 👑 귀신 Pro 전용
                if (!hasEffectivePro) {
                  if (hidePricingForStore) {
                    setActionNotice(
                      '사진 속 글자 추출·PC 전송 기능은 현재 기본 연동 상태에서는 지원되지 않습니다.'
                    );
                  } else {
                    setActionNotice(
                      '사진 속 글자 추출(OCR) 및 PC 전송은 👑 귀신 Pro 전용 기능입니다.'
                    );
                    useSaySeeStore.getState().setShowProModal(true);
                  }
                  return;
                }
                void (async () => {
                  const pieces: string[] = [];
                  let liveOcrText = '';
                  const hasExistingOcr = Boolean(
                    selectedPhoto.captionKo && selectedPhoto.captionKo.includes('OCR:')
                  );
                  if (!hasExistingOcr && zCoreBridge.isConnected) {
                    try {
                      const rawUrl = selectedPhoto.fullUrl || selectedPhoto.thumbUrl || '';
                      let pParam = selectedPhoto.name || '';
                      const qMatch = rawUrl.match(/[?&]p=([^&]+)/);
                      if (qMatch?.[1]) {
                        try {
                          pParam = decodeURIComponent(qMatch[1]);
                        } catch {
                          pParam = qMatch[1];
                        }
                      }
                      const ctrl = new AbortController();
                      const tid = setTimeout(() => ctrl.abort(), 3000);
                      const ocrRes = await fetch(getZCoreUrl('/__photos/ocr'), {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          p: pParam,
                          fullPath: selectedPhoto.fullPath || '',
                        }),
                        signal: ctrl.signal,
                      }).finally(() => clearTimeout(tid));
                      if (ocrRes.ok) {
                        const ocrJson = await ocrRes.json().catch(() => null);
                        if (ocrJson?.ok && ocrJson?.hasText && ocrJson?.fullText) {
                          liveOcrText = String(ocrJson.fullText).trim();
                        }
                      }
                    } catch {
                      /* fallback to metadata below */
                    }
                  } else if (!hasExistingOcr) {
                    const mobileImgUrl = selectedPhoto.fullUrl || selectedPhoto.thumbUrl || '';
                    if (mobileImgUrl) {
                      try {
                        setActionNotice('사진 속 글자를 읽고 내 PC로 보내는 중입니다...');
                        const webOcr = await recognizeDataUrlWithPaddleOcr(mobileImgUrl);
                        if (webOcr?.text && webOcr.text.trim()) {
                          liveOcrText = webOcr.text.trim();
                        }
                      } catch {
                        /* fallback to metadata below */
                      }
                    }
                  }
                  if (liveOcrText) {
                    pieces.push(liveOcrText);
                  } else if (selectedPhoto.captionKo && selectedPhoto.captionKo.trim()) {
                    pieces.push(selectedPhoto.captionKo.trim());
                  }
                  const kw = (selectedPhoto.keywordsKo || []).filter(Boolean);
                  if (kw.length > 0 && !pieces.join(' ').includes(kw[0])) {
                    pieces.push(kw.join(' · '));
                  }
                  const tagText = (selectedPhoto.tags || []).filter(Boolean).join(' · ');
                  if (pieces.length === 0 && tagText) {
                    pieces.push(tagText);
                  }
                  const extracted =
                    pieces.join('\n') ||
                    `${selectedPhoto.name}${selectedPhoto.date ? ` (${selectedPhoto.date})` : ''}`;
                  const chips = Array.from(
                    new Set([...(selectedPhoto.keywordsKo || []), ...(selectedPhoto.tags || [])])
                  ).slice(0, 16);

                  // 1) 로컬 PC(Z-코어 OS 클립보드 + 브라우저 클립보드)에 즉시 복사하여 Ctrl+V 바로 붙여넣기 보장
                  const copiedLocally = await copyTextSafeToClipboard(extracted);
                  const thumbB64 = await tryMakeCompactThumbDataUrl(
                    selectedPhoto.thumbUrl || selectedPhoto.fullUrl
                  ).catch(() => '');

                  // 2) PC Z-코어 연결 시 로컬 선봉대 엔드포인트(/api/teleport/ocr-vanguard)도 직접 무장
                  if (zCoreBridge.isConnected) {
                    try {
                      const ctrl = new AbortController();
                      const tid = setTimeout(() => ctrl.abort(), 2500);
                      await fetch(getZCoreUrl('/api/teleport/ocr-vanguard'), {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          fileName: selectedPhoto.name,
                          ocrText: extracted,
                          summary: selectedPhoto.name,
                          thumbWebpBase64: thumbB64,
                          chips,
                        }),
                        signal: ctrl.signal,
                      }).finally(() => clearTimeout(tid));
                    } catch {
                      /* ignore local vanguard sync error */
                    }
                  }

                  // 3) 모바일 ➔ PC 교차 기기 실시간 릴레이 + 7일 E2EE 통합 클립보드 보관함 동시 전송 (PC 크롬 미실행 시에도 Z-코어가 Ctrl+V 즉시 장전)
                  pushTeleportPhotoToPcVanguard({
                    fileName: selectedPhoto.name,
                    ocrText: extracted,
                    summary: selectedPhoto.name,
                    thumbWebpBase64: thumbB64,
                    chips,
                  });
                  if (merlinAuth?.email && merlinAuth.userId && merlinAuth.userId !== 'guest') {
                    void pushCrossDeviceClipboardText({
                      text: extracted,
                      email: merlinAuth.email,
                      userId: merlinAuth.userId,
                      allowBypassEchoGuard: true,
                    });
                  }

                  setActionNotice(
                    copiedLocally
                      ? `'${selectedPhoto.name}' 글자를 내 PC 클립보드(Ctrl+V)와 [내 기기 통합] 7일 보관함에 담았습니다.`
                      : `'${selectedPhoto.name}' 글자를 내 PC 클립보드(Ctrl+V)와 [내 기기 통합] 7일 보관함으로 전송했습니다.`
                  );
                })();
              }}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-medium transition-colors cursor-pointer"
            >
              <span>
                {!hasEffectivePro && !hidePricingForStore ? 'PC로 텍스트 전송 (Pro)' : 'PC로 텍스트 전송'}
              </span>
            </button>

            <button
              onClick={() => {
                if (isGuestPreviewMode) {
                  triggerGuestJoinWall('즐겨찾기 및 댓글');
                  return;
                }
                toggleBookmark(selectedPhoto.id);
              }}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1 border transition-colors cursor-pointer ${
                selectedPhoto.bookmarked
                  ? 'bg-rose-50 border-rose-200 text-rose-700 font-semibold'
                  : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <span
                className="material-symbols-outlined text-[15px]"
                style={
                  selectedPhoto.bookmarked
                    ? { fontVariationSettings: "'FILL' 1, 'wght' 600" }
                    : undefined
                }
              >
                favorite
              </span>
              <span>{selectedPhoto.bookmarked ? '즐겨찾기됨' : '즐겨찾기'}</span>
            </button>

            <button
              onClick={() => {
                if (selectedPhoto.fullPath) {
                  void openLocalFolder('photos', selectedPhoto.fullPath).then(() => {
                    const stAfter = useSaySeeStore.getState();
                    if (stAfter.selectedPhoto?.id === selectedPhoto.id) {
                      setActionNotice(
                        stAfter.lastQuarantineToast || `원본 위치를 열었습니다: ${selectedPhoto.fullPath}`
                      );
                    }
                  });
                  return;
                }
                if (String(selectedPhoto.id || '').startsWith('shadow-remote-')) {
                  setActionNotice(
                    `연결된 다른 기기(${selectedPhoto.locationKo || '타 기기'})에 저장된 사진이라 현재 PC 로컬 폴더에는 저장되어 있지 않습니다.`
                  );
                  return;
                }
                const isSampleOrSharedUrl =
                  selectedPhoto.fullUrl?.startsWith('/sample_photos_301/') ||
                  selectedPhoto.fullUrl?.startsWith('/poc/') ||
                  selectedPhoto.fullUrl?.startsWith('/shared_family_host_thumbs/') ||
                  String(selectedPhoto.id || '').startsWith('shared_host_');
                if (isSampleOrSharedUrl) {
                  setActionNotice(
                    '공유방 또는 예시 사진이라 내 PC 로컬 폴더에는 저장되어 있지 않습니다.'
                  );
                  return;
                }
                const fallbackTarget = selectedPhoto.fullUrl?.includes('/__photos/file')
                  ? selectedPhoto.name
                  : undefined;
                void openLocalFolder('photos', fallbackTarget);
                setActionNotice('탐색기에서 사진 폴더를 열었습니다.');
              }}
              className="hidden sm:flex px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-medium items-center gap-1 cursor-pointer"
            >
              <span>폴더 열기</span>
            </button>
          </div>

          {actionNotice && (
            <div className="px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-medium flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-keep">{actionNotice}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {hostOfflineCtaActive && isSharedLounge && !isMyOwnSharedOriginal && (
                  (() => {
                    const syncOpts = {
                      activeLoungeType,
                      activeFamilyRoom,
                      activeJoinedRoomId: activeJoinedRoomMeta?.roomId,
                      activeSharedRoomId: useSaySeeStore.getState().activeSharedRoomId,
                    };
                    const { primaryKey: syncStorageKey } = getRoomOriginalSyncStorageKey(syncOpts);
                    const isSyncAlreadyOn = readRoomOriginalSyncEnabled(syncOpts);
                    return isSyncAlreadyOn ? (
                      <span className="text-[11px] font-bold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-1 rounded-md">
                        ✅ 원본 동기화 ON (방장 PC가 켜지면 자동 저장)
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!requestPhotoShareProOrPrompt('원본 자동 동기화')) return;
                          try {
                            const prevRaw = localStorage.getItem(syncStorageKey);
                            let prevDir = '';
                            if (prevRaw) {
                              try {
                                const parsed = JSON.parse(prevRaw) as { dir?: string } | null;
                                if (parsed?.dir) prevDir = parsed.dir;
                              } catch {
                                /* ignore */
                              }
                            }
                            localStorage.setItem(
                              syncStorageKey,
                              JSON.stringify({ enabled: true, dir: prevDir })
                            );
                            window.dispatchEvent(
                              new CustomEvent('ghosti:enable-room-original-sync', {
                                detail: { storageKey: syncStorageKey },
                              })
                            );
                          } catch {
                            /* ignore */
                          }
                          setActionNotice(
                            '원본 동기화가 켜져 있어 방장 PC가 켜지면 내 기기에 자동 저장됩니다.'
                          );
                          setHostOfflineCtaActive(false);
                        }}
                        className="text-[11px] font-bold text-white bg-teal-600 hover:bg-teal-700 px-2.5 py-1 rounded-md cursor-pointer"
                      >
                        🔄 방장 PC 켜지면 자동 받기(원본 동기화) 켜기
                      </button>
                    );
                  })()
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActionNotice(null);
                    setHostOfflineCtaActive(false);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-800 font-semibold px-2 py-0.5 rounded shrink-0 cursor-pointer"
                >
                  닫기
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Burst Comparison */}
        {hasBurstGroup && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] text-slate-800 font-semibold">
                연사 {resolvedBurstPhotos.length}장 비교 — 남길 사진 1장을 선택해 주세요
              </span>

              <button
                onClick={() => {
                  void pickBestInBurstPhotos(resolvedBurstPhotos, selectedPhoto.id);
                  setSelectedPhoto(selectedPhoto, null);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer transition-colors"
              >
                현재 1장만 남기고 나머지 {resolvedBurstPhotos.length - 1}장 휴지통 이동
              </button>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {resolvedBurstPhotos.slice(0, 6).map((bp, idx) => {
                const isCurrent = bp.id === selectedPhoto.id;
                return (
                  <div
                    key={bp.id}
                    data-keep-dark="true"
                    onClick={() => setSelectedPhoto(bp, resolvedBurstPhotos)}
                    className={`relative rounded-lg overflow-hidden aspect-[4/3] cursor-pointer border-2 transition-all bg-black ${
                      isCurrent
                        ? 'border-slate-900 ring-2 ring-slate-900/20'
                        : 'border-slate-200 opacity-80 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={bp.thumbUrl || bp.fullUrl}
                      alt={bp.name}
                      crossOrigin={
                        (bp.thumbUrl || bp.fullUrl)?.startsWith('http://127.0.0.1') &&
                        !(bp.thumbUrl || bp.fullUrl)?.includes('/__work/download')
                          ? 'anonymous'
                          : undefined
                      }
                      onError={(e) =>
                        handleLocalPhotoImgError(e.currentTarget, bp, pruneUnreachableLocalPhoto)
                      }
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-semibold text-white">
                      #{idx + 1}
                    </div>
                    {isCurrent && (
                      <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-white text-slate-900 text-[10px] font-bold">
                        선택됨
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Main Photo Preview + Related Tabs */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          <div
            data-keep-dark="true"
            className="md:col-span-7 relative rounded-xl overflow-hidden bg-zinc-950 border border-slate-200 min-h-[220px] max-h-[380px] flex items-center justify-center"
          >
            {selectedPhoto.thumbUrl && !highResLoaded && !thumbBackdropFailed && (
              <img
                src={selectedPhoto.thumbUrl}
                alt=""
                aria-hidden="true"
                style={getPhotoAutoRotationStyle(selectedPhoto, 'contain')}
                crossOrigin={
                  selectedPhoto.thumbUrl.startsWith('http://127.0.0.1') ? 'anonymous' : undefined
                }
                onError={() =>
                  setPreviewState((prev) => ({
                    key: activePreviewKey,
                    stageIdx: prev.key === activePreviewKey ? prev.stageIdx : 0,
                    highResLoaded: prev.key === activePreviewKey ? prev.highResLoaded : false,
                    thumbFailed: true,
                  }))
                }
                className="max-h-[380px] w-auto object-contain select-none"
              />
            )}
            {previewCandidates[previewStageIdx] ? (
              <img
                key={`${activePreviewKey}_${previewStageIdx}`}
                src={
                  zCoreRev > 0 && previewCandidates[previewStageIdx].startsWith('http://127.0.0.1')
                    ? `${previewCandidates[previewStageIdx]}${
                        previewCandidates[previewStageIdx].includes('?') ? '&' : '?'
                      }_zr=${zCoreRev}`
                    : previewCandidates[previewStageIdx]
                }
                alt={selectedPhoto.name}
                style={getPhotoAutoRotationStyle(selectedPhoto, 'contain')}
                crossOrigin={
                  previewCandidates[previewStageIdx].includes('thumb=1') &&
                  previewCandidates[previewStageIdx].startsWith('http://127.0.0.1')
                    ? 'anonymous'
                    : undefined
                }
                onLoad={() =>
                  setPreviewState((prev) => ({
                    key: activePreviewKey,
                    stageIdx: prev.key === activePreviewKey ? prev.stageIdx : 0,
                    highResLoaded: true,
                    thumbFailed: prev.key === activePreviewKey ? prev.thumbFailed : false,
                  }))
                }
                onError={() => {
                  if (previewStageIdx + 1 < previewCandidates.length) {
                    const nextIdx = previewStageIdx + 1;
                    const advance = () =>
                      setPreviewState((prev) => ({
                        key: activePreviewKey,
                        stageIdx: nextIdx,
                        highResLoaded: false,
                        thumbFailed: prev.key === activePreviewKey ? prev.thumbFailed : false,
                      }));
                    const delayMs = previewCandidates[nextIdx]?.includes('_retry=1') ? 150 : 0;
                    if (delayMs > 0) {
                      window.setTimeout(advance, delayMs);
                    } else {
                      advance();
                    }
                  } else if (selectedPhoto.thumbUrl && thumbBackdropFailed) {
                    pruneUnreachableLocalPhoto(selectedPhoto.id);
                  } else if (!selectedPhoto.thumbUrl) {
                    pruneUnreachableLocalPhoto(selectedPhoto.id);
                  }
                }}
                className={`max-h-[380px] w-auto object-contain transition-opacity duration-150 ${
                  highResLoaded
                    ? 'opacity-100'
                    : selectedPhoto.thumbUrl && !thumbBackdropFailed
                    ? 'opacity-0 absolute inset-0 m-auto pointer-events-none'
                    : 'opacity-0'
                }`}
              />
            ) : null}
            {!highResLoaded && (!selectedPhoto.thumbUrl || thumbBackdropFailed) && (
              <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-8 text-zinc-400 select-none">
                <span className="material-symbols-outlined text-[28px] opacity-70">image</span>
                <span className="text-[12px] font-medium truncate max-w-[260px]">
                  {selectedPhoto.name}
                </span>
              </div>
            )}
            {photoNavList.length >= 2 && (
              <>
                <button
                  type="button"
                  data-keep-dark="true"
                  aria-label="이전 사진"
                  title="이전 사진 (←)"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigateAdjacentPhoto(-1);
                  }}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[22px]">chevron_left</span>
                </button>
                <button
                  type="button"
                  data-keep-dark="true"
                  aria-label="다음 사진"
                  title="다음 사진 (→)"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigateAdjacentPhoto(1);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[22px]">chevron_right</span>
                </button>
                {currentPhotoIdx >= 0 && (
                  <span
                    data-keep-dark="true"
                    className="absolute bottom-2.5 right-2.5 z-10 px-2.5 py-0.5 rounded-full bg-black/75 border border-white/25 text-white text-[11px] font-semibold pointer-events-none"
                  >
                    {currentPhotoIdx + 1} / {photoNavList.length}
                  </span>
                )}
              </>
            )}
          </div>

          <div className="md:col-span-5 flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <span className="text-[12px] text-slate-500 font-semibold">
                사진 설명 · 연관 탐색
              </span>
              {selectedPhoto.captionKo && (
                <p className="text-[12.5px] text-slate-700 leading-relaxed bg-slate-50 px-3 py-2 rounded-lg border border-slate-200">
                  {selectedPhoto.captionKo}
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {selectedPhoto.tags
                  .filter((t) => !t.includes('원본보존') && !t.includes('연사·중복'))
                  .map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setActiveTab('drill-down');
                        setDrillQuery(t.replace(/^#/, ''));
                      }}
                      className="cursor-pointer px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11.5px] font-medium transition-colors"
                    >
                      {t}
                    </button>
                  ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <button
                onClick={() => setActiveTab('same-day')}
                className={`px-3 py-2.5 rounded-lg text-left flex items-center justify-between gap-2 border text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'same-day'
                    ? 'bg-teal-600 border-teal-600 text-white font-semibold'
                    : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700 font-medium'
                }`}
              >
                <span>전후 촬영 사진 ({dayString} 기준)</span>
                <span className={`text-[12px] tabular-nums ${activeTab === 'same-day' ? 'text-slate-300' : 'text-slate-400'}`}>
                  {sameDayPhotos.length}장
                </span>
              </button>

              <button
                onClick={() => setActiveTab('similar-visual')}
                className={`px-3 py-2.5 rounded-lg text-left flex items-center justify-between gap-2 border text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'similar-visual'
                    ? 'bg-teal-600 border-teal-600 text-white font-semibold'
                    : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700 font-medium'
                }`}
              >
                <span>비슷한 장면 · 피사체 사진</span>
                <span className={`text-[12px] tabular-nums ${activeTab === 'similar-visual' ? 'text-slate-300' : 'text-slate-400'}`}>
                  {similarVisualPhotos.length}장
                </span>
              </button>

              <button
                onClick={() => setActiveTab('drill-down')}
                className={`px-3 py-2.5 rounded-lg text-left flex items-center justify-between gap-2 border text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'drill-down'
                    ? 'bg-teal-600 border-teal-600 text-white font-semibold'
                    : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700 font-medium'
                }`}
              >
                <span>조건 추가하여 좁혀보기</span>
                <span className={`text-[12px] tabular-nums ${activeTab === 'drill-down' ? 'text-slate-300' : 'text-slate-400'}`}>
                  {drillDownPhotos.length}장
                </span>
              </button>
            </div>

            {activeTab === 'drill-down' && (
              <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="relative flex items-center">
                  <input
                    type="text"
                    value={drillQuery}
                    onChange={(e) => setDrillQuery(e.target.value)}
                    placeholder="추가 검색어 (예: 오후, 해변, 웃는)"
                    className="w-full h-9 pl-3 pr-14 rounded-lg bg-white border border-slate-300 focus:border-slate-600 text-[12.5px] text-slate-900 outline-none"
                  />
                  {drillQuery.trim() && (
                    <button
                      onClick={() => setDrillQuery('')}
                      className="absolute right-2 px-2 py-0.5 rounded bg-slate-100 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      초기화
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {quickDrillKeywords.map((kw) => {
                    const isSelected = drillQuery.trim() === kw;
                    return (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => setDrillQuery(isSelected ? '' : kw)}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {kw}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Related Photo Strip */}
        <div className="flex flex-col gap-2.5 pt-3 border-t border-slate-100">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] text-slate-700 font-semibold">
              {activeTab === 'same-day' && `${dayString} 기준 전후 촬영 사진 (${sameDayPhotos.length}장)`}
              {activeTab === 'similar-visual' && `비슷한 사진 (${similarVisualPhotos.length}장)`}
              {activeTab === 'drill-down' &&
                (drillQuery.trim()
                  ? `‘${drillQuery.trim()}’ 일치 사진 (${drillDownPhotos.length}장)`
                  : `연관 사진 (${drillDownPhotos.length}장)`)}
            </span>
            <span className="text-[11.5px] text-slate-400 shrink-0">
              {activeTab === 'same-day'
                ? '촬영 일시 기준 이전 ➔ 이후 시간순'
                : `상위 ${Math.min(6, currentStripPhotos.length)}장 표시`}
            </span>
          </div>

          {currentStripPhotos.length === 0 ? (
            <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center flex flex-col items-center gap-2">
              <span className="text-[13px] font-medium text-slate-600">
                {drillQuery.trim()
                  ? `‘${drillQuery}’ 조건과 일치하는 연관 사진이 없습니다.`
                  : '표시할 전후 촬영 또는 연관 사진이 없습니다.'}
              </span>
              {drillQuery.trim() && (
                <button
                  type="button"
                  onClick={() => setDrillQuery('')}
                  className="px-3 py-1 rounded-md bg-teal-600 text-white text-[12px] font-medium cursor-pointer"
                >
                  필터 초기화
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {currentStripPhotos.slice(0, 6).map((item, idx) => {
                const simPct =
                  activeTab === 'similar-visual'
                    ? similarVisualWithScores[idx]?.simPct ?? 95 - idx * 2
                    : 95;
                const itemDay = (item.date || '').split(' ')[0];
                const sameYearAsSelected = itemDay.slice(0, 4) === dayString.slice(0, 4);
                const sameDayBadgeText =
                  itemDay === dayString
                    ? `${itemDay.slice(5)} · 당일`
                    : sameYearAsSelected
                    ? itemDay.slice(5)
                    : itemDay.slice(2);
                return (
                  <div
                    key={`${activeTab}_${item.id}`}
                    data-keep-dark="true"
                    onClick={() => setSelectedPhoto(item, null)}
                    className="group cursor-pointer rounded-lg overflow-hidden bg-zinc-900 aspect-square relative border border-slate-200 hover:border-slate-400"
                  >
                    <img
                      src={item.thumbUrl || item.fullUrl}
                      alt={item.name}
                      crossOrigin={
                        (item.thumbUrl || item.fullUrl)?.startsWith('http://127.0.0.1') &&
                        !(item.thumbUrl || item.fullUrl)?.includes('/__work/download')
                          ? 'anonymous'
                          : undefined
                      }
                      onError={(e) =>
                        handleLocalPhotoImgError(e.currentTarget, item, pruneUnreachableLocalPhoto)
                      }
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                    <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-medium">
                      {activeTab === 'same-day' && sameDayBadgeText}
                      {activeTab === 'similar-visual' && `유사 ${simPct}%`}
                      {activeTab === 'drill-down' &&
                        (drillQuery.trim() ? drillQuery.trim() : item.tags[0] || '연관')}
                    </div>
                    <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-black/70 text-[10px] text-white truncate">
                      {item.name}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
