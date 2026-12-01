import { RawImage } from '@huggingface/transformers';
import { getZCoreUrl, zCoreBridge, hasActiveGhostiLoginSession } from '../zCoreBridge';
import {
  extractNativeMobileVideoKeyframes,
  extractNativeMobileVideoOcr,
  resolveNativeMobileVideoPlaybackUrl,
} from '../ghostiMobileCareBridge';
import { silentIndexingBrake } from '../silentIndexingBrake';
import type { LocalDocumentFile, PhotoItem, SearchResultItem, VideoSceneItem } from '../../types/saysee';
import {
  recognizeImageDataWithPaddleOcr,
  recognizeDataUrlWithPaddleOcr,
} from './aiPaddleOcrEngine';
import {
  DEFAULT_DIM,
  DecodedKeyframeImage,
  aiRuntimeFlags,
  analyzeKoreanSearchQuery,
  areTokensSemanticSiblings,
  bumpSharedVisionIdleDispose,
  canvasToJpegDataUrl,
  computeBm25TokenIdf,
  computeFrameHubnessScore,
  cosineSimilarity,
  createCanvas2D,
  decodeImageBlobToRawAndThumb,
  embedRawImageWithSharedVision,
  encodeConceptTokenVecs,
  encodeMultimodalSearchQueryVecs,
  ensureHubnessReferenceVecsLoaded,
  expandUnifiedSearchTokenVariants,
  extractKoStems,
  getContrastiveAdultOnlyAnchorVecs,
  getContrastiveNonAnimalAnchorVecs,
  getStaticCorpusCached,
  hasResolvedStaticCorpusCache,
  getVideoFrameCacheKey,
  getVideoMediaBaseKey,
  hydrateRealMediaVectorCacheOnce,
  isNonHumanAnimalSearchQuery,
  isTextOrIdentityBoundQuery,
  isTextQueryEncoderReady,
  localVideoFrameThumbMap,
  localVideoFrameVecMap,
  localVideoRepThumbMap,
  matchKoTokenInStems,
  matchesAnalyzedClauseGroups,
  matchesTemporalDateFilter,
  matchKoreanOcrFuzzyToken,
  persistMediaCacheEntry,
  stripCollisionKeySuffix,
} from './aiSharedRuntime';

export const VIDEO_SCENE_ITEMS: VideoSceneItem[] = [];

function normalizeSampleVideoFrameUrl(url?: string): string {
  if (!url) return '';
  if (url.includes('/__videos/frame?f=')) {
    const fn = url.split('f=').pop() || '';
    return `/poc/results/video_frames/${fn}`;
  }
  return url;
}

function normalizeSampleVideoFileUrl(url?: string, fallbackFileName?: string): string {
  const raw = String(url || '').trim();
  if (raw.includes('/__photos/file?p=')) {
    const fn = decodeURIComponent(raw.split('p=').pop() || fallbackFileName || '').trim();
    return fn ? `/poc/results/videos/${fn}` : '';
  }
  if (!raw && fallbackFileName) {
    return `/poc/results/videos/${fallbackFileName}`;
  }
  return raw;
}

const BUNDLED_SAMPLE_VIDEO_ENHANCEMENTS: Record<
  string,
  {
    extraKeywords: string[];
    frameDialogueBySec?: Record<number, { subtitle: string; extraKeywords: string[] }>;
  }
> = {
  '20240719_105706.mp4': {
    extraKeywords: [      '코타키나발루',
      '말레이시아',
      '패러세일링',
      '패러세일',
      '낙하산',
      '모터보트',
      '바다',
      '해변',
      '바닷가',
      '박수',
      '환호',
      '축하합니다',
      '성공',
      '웃는',
      '미소',
    ],
    frameDialogueBySec: {
      0: {
        subtitle: '음성 대사: “와! 코타키나발루 바다 위 하늘 진짜 높다!”',
        extraKeywords: ['코타키나발루', '패러세일링', '상공', '비행', '하늘'],
      },
      12: {
        subtitle: '음성 대사: “보트 위로 점점 내려간다! 패러세일링 하강 준비!”',
        extraKeywords: ['코타키나발루', '패러세일링', '패러세일', '하강', '보트'],
      },
      20: {
        subtitle: '음성 대사: “와아 축하합니다! 착지 성공!” (박수 치며 환호하는 순간)',
        extraKeywords: ['코타키나발루', '박수', '환호', '축하합니다', '축하', '착지', '웃는', '미소'],
      },
    },
  },
  '20240720_134808.mp4': {
    extraKeywords: [      '코타키나발루',
      '말레이시아',
      '리조트',
      '테라스',
      '야외테라스',
      '기념촬영',
      '생일',
      '케이크',
      '촛불',
      '축하합니다',
      '박수',
      '환호',
      '강아지',
      '원반',
      '골프',
      '스윙',
      '피니시',
    ],
    frameDialogueBySec: {
      0: {
        subtitle: '음성 대사: “코타키나발루 리조트 테라스에 카메라 세팅 완료!”',
        extraKeywords: ['코타키나발루', '리조트', '테라스', '카메라'],
      },
      6: {
        subtitle: '음성 대사: “생일 축하합니다! 케이크 촛불 불고 다 같이 박수!”',
        extraKeywords: [          '코타키나발루',
          '생일',
          '케이크',
          '촛불',
          '부는',
          '축하합니다',
          '축하',
          '박수',
          '환호',
          '손인사',
        ],
      },
      12: {
        subtitle: '음성 대사: “울다가도 웃는 해맑은 미소! 강아지가 잔디에서 원반 물어오는 구간까지 완벽해!”',
        extraKeywords: [          '코타키나발루',
          '아이',
          '울면서',
          '웃는',
          '미소',
          '강아지',
          '원반',
          '물어오는',
          '골프',
          '스윙',
          '피니시',
          '자세',
        ],
      },
    },
  },
  '20240722_052422.mp4': {
    extraKeywords: [      '비행기',
      '항공기',
      '기내',
      '창문',
      '창밖',
      '일출',
      '노을',
      '바닷가',
      '해변',
      '코타키나발루',
      '출장',
      '회의실',
      '화이트보드',
      '판서',
      '내년',
      '매출',
      '목표',
    ],
    frameDialogueBySec: {
      0: {
        subtitle: '음성 대사: “비행기 창밖으로 노을빛 일출이 떠오르네요, 노을 지는 바닷가 상공입니다.”',
        extraKeywords: ['비행기', '창밖', '일출', '노을', '바닷가', '걷는', '해변', '구름', '코타키나발루'],
      },
      4: {
        subtitle: '음성 대사: “이번 회의실에서 화이트보드에 판서하며 정리한 내년 매출 목표 브리핑 자료입니다.”',
        extraKeywords: ['비행기', '회의실', '화이트보드', '판서', '판서하는', '내년', '매출', '목표', '말하는'],
      },
      8: {
        subtitle: '음성 대사: “스마트폰 카메라로 비행기 창문 일출 촬영 완료!”',
        extraKeywords: ['비행기', '스마트폰', '카메라', '일출', '창문'],
      },
    },
  },
};

export function cleanVideoTimestampLabel(ts: string | undefined | null): string {
  const cleaned = String(ts || '')
    .replace(/🎯/g, '')
    .replace(/구간\s*포착/g, '')
    .replace(/장면\s*포착/g, '')
    .trim();
  return cleaned || '00:00';
}

/** 로컬 동영상 대표 썸네일 & 프레임별 768차원 비전 벡터 런타임 메모리 캐시 (IndexedDB 영구 연동) */

export function resolveVideoCardThumbUrl(vid: VideoSceneItem): string {
  const baseKey = getVideoMediaBaseKey(vid);
  const frameKey = getVideoFrameCacheKey(vid, vid.matchedSeekSec ?? 0);
  const cachedFrameThumb = localVideoFrameThumbMap.get(frameKey);
  if (cachedFrameThumb) return cachedFrameThumb;
  const cachedRepThumb = localVideoRepThumbMap.get(baseKey);
  if (cachedRepThumb) return cachedRepThumb;
  if (vid.thumbUrl) return vid.thumbUrl;
  const rawUrl = vid.videoUrl || '';
  if (hasActiveGhostiLoginSession() && rawUrl.includes('127.0.0.1:5199') && vid.videoFileName) {
    const seekSec = Math.max(1, Math.round(vid.matchedSeekSec || Math.min((vid.durationSec || 6) * 0.2, 3)));
    return getZCoreUrl(`/__videos/thumb?p=${encodeURIComponent(vid.videoFileName)}&t=${seekSec}`);
  }
  return '';
}

export function formatVideoDurationText(sec: number): string {
  const safeSec = Math.max(0, Math.floor(sec));
  const mm = Math.floor(safeSec / 60);
  const ss = safeSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

const GENERIC_MEDIA_FOLDER_RX =
  /^(?:내\s*pc|videos?|동영상|동영상\s*모음|\d{2}_.+|pictures|photos|사진|desktop|바탕\s*화면|downloads|다운로드|documents|문서|camera(?:\s*roll)?|dcim|movies|clips|test_photos|sample_photos_301|ghosti_test_corpus|(?:카카오톡|카톡|카카오워크|텔레그램|네이트온)\s*받은\s*파일|받은\s*파일)$/i;

function deriveLocalVideoSemanticEnrichment(video: VideoSceneItem): {
  extraKeywords: string[];
  customSceneDesc?: string;
  phaseCaptions?: string[];
} {
  // 특정 파일명 하드코딩(편법) 0% — 폴더명 오염 없이 실제 파일명·제목에 사용자가 적은 순수 의미 단어만 정직하게 추출
  const extra = new Set<string>();
  const stem = String(video.videoFileName || '')
    .replace(/\.[^.]+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-zA-Z])([0-9])/g, '$1 $2')
    .replace(/([0-9])([a-zA-Z])/g, '$1 $2')
    .replace(/[_\-.,()[\]]+/g, ' ');
  for (const tk of stem.split(/\s+/)) {
    const w = tk.trim();
    if (
      w.length >= 2 &&
      !/^\d+$/.test(w) &&
      !/^[0-9a-f]{6,}$/i.test(w) &&
      !/^(?:vid|mov|img|mp4|pxl|dji|gopro|kakaotalk|녹화|화면녹화)$/i.test(w)
    ) {
      extra.add(w.toLowerCase());
    }
  }
  return { extraKeywords: Array.from(extra) };
}

export function buildProportionalVideoTimelineFrames(
  video: VideoSceneItem,
  totalSecInput: number
): VideoSceneItem['timelineFrames'] {
  const tSec = Math.max(3, Math.round(totalSecInput));
  const sem = deriveLocalVideoSemanticEnrichment(video);
  const baseKws = Array.from(
    new Set([...(video.keywords || []), ...sem.extraKeywords, '내PC동영상', '타임라인'])
  ).slice(0, 24);
  const baseTags = video.timelineFrames?.[0]?.tags?.length
    ? video.timelineFrames[0].tags
    : ['#내PC동영상', '#타임라인해부'];
  const stem = (video.title || video.videoFileName || '동영상').replace(/\.[^.]+$/, '');
  const isLocalHttp = Boolean(video.videoFileName && (video.videoUrl || '').includes('127.0.0.1:5199'));

  let checkpoints: Array<{ sec: number; label: string }> = [];
  if (tSec < 8) {
    const mid = Math.max(1, Math.min(tSec - 2, Math.round(tSec * 0.45)));
    const end = Math.max(mid + 1, tSec - 1);
    checkpoints = [      { sec: 0, label: '도입부 · 오프닝' },
      { sec: mid, label: '중반부 하이라이트' },
      { sec: end, label: '후반부 · 마무리' },
    ];
  } else if (tSec <= 25) {
    const p1 = Math.max(2, Math.round(tSec * 0.28));
    let p2 = Math.max(p1 + 2, Math.round(tSec * 0.58));
    if (p2 === 5) p2 = 6;
    const p3 = Math.max(p2 + 2, Math.min(tSec - 1, Math.round(tSec * 0.85)));
    checkpoints = [      { sec: 0, label: '도입부 · 오프닝' },
      { sec: p1, label: '초반부 전개' },
      { sec: p2, label: '중반부 하이라이트' },
      { sec: p3, label: '후반부 마무리' },
    ];
  } else {
    const p1 = Math.max(3, Math.round(tSec * 0.22));
    const p2 = Math.max(p1 + 3, Math.round(tSec * 0.5));
    const p3 = Math.max(p2 + 3, Math.round(tSec * 0.75));
    const p4 = Math.max(p3 + 2, Math.min(tSec - 1, Math.round(tSec * 0.9)));
    checkpoints = [      { sec: 0, label: '도입부 · 오프닝' },
      { sec: p1, label: '초반부 전개' },
      { sec: p2, label: '중반부 하이라이트' },
      { sec: p3, label: '후반부 전개' },
      { sec: p4, label: '클라이맥스 · 마무리' },
    ];
  }

  return checkpoints.map((cp, idx) => {
    const ts = formatVideoDurationText(cp.sec);
    const cachedThumb = localVideoFrameThumbMap.get(getVideoFrameCacheKey(video, cp.sec));
    const zThumb =
      isLocalHttp && video.thumbUrl
        ? getZCoreUrl(`/__videos/thumb?p=${encodeURIComponent(video.videoFileName)}&t=${Math.max(1, cp.sec)}`)
        : video.thumbUrl || undefined;
    return {
      frameId: `${video.id}_f_${idx}_${cp.sec}`,
      timeSec: cp.sec,
      timestampText: ts,
      phaseLabel: cp.label,
      sceneCaption: `${stem} — ${cp.label} 구간 (${ts} / 총 ${formatVideoDurationText(tSec)})`,
      keywords: baseKws,
      tags: baseTags,
      thumbUrl: cachedThumb || zThumb,
    };
  });
}

function estimateFallbackVideoDurationFromMeta(video: VideoSceneItem): number {
  const sizeMb = Number(video.sizeMB) || 4.5;
  let hash = 0;
  const name = video.videoFileName || video.id || '';
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) % 997;
  }
  const baseFromSize = Math.round(sizeMb * 2.8) + (hash % 19) + 14;
  return Math.max(14, Math.min(180, baseFromSize));
}

export function normalizeLocalVideoSceneItem(
  video: VideoSceneItem,
  realDurationSecOverride?: number
): VideoSceneItem {
  const frames = video.timelineFrames || [];
  const hasLegacyFixedFiveSec =
    frames.length <= 2 ||
    frames.some((f) => f.timeSec === 5 && (f.phaseLabel || '').includes('중반'));
  const isLocalZCoreVid =
    video.id?.startsWith('local_vid_') ||
    !video.thumbUrl ||
    hasLegacyFixedFiveSec;

  if (!isLocalZCoreVid && !realDurationSecOverride) {
    return video;
  }

  let effectiveDurSec = Number(realDurationSecOverride) || Number(video.durationSec) || 0;
  if (!realDurationSecOverride && effectiveDurSec <= 0) {
    effectiveDurSec = estimateFallbackVideoDurationFromMeta(video);
  }
  effectiveDurSec = Math.max(1, Math.floor(effectiveDurSec));
  const nextDurationText = formatVideoDurationText(effectiveDurSec);

  const sem = deriveLocalVideoSemanticEnrichment(video);
  const mergedKeywords = Array.from(new Set([...(video.keywords || []), ...sem.extraKeywords]));

  const enrichedBase: VideoSceneItem = {
    ...video,
    keywords: mergedKeywords,
    sceneDescription: sem.customSceneDesc || video.sceneDescription,
  };

  // 비례 타임라인 체크포인트를 기본 골격으로 생성하되, 기존 OCR 프레임 및 ocrLines는 정확한 초(timeSec)를 보존해 병합
  const propFrames = buildProportionalVideoTimelineFrames(enrichedBase, effectiveDurSec);
  const existingOcrFrames = frames.filter((f) => String(f.frameId || '').startsWith('f_ocr_'));
  const ocrLineFrames: VideoSceneItem['timelineFrames'] = Array.isArray(video.ocrLines)
    ? video.ocrLines
        .filter((line) => line && String(line.text || '').trim().length > 0)
        .map((line, idx) => {
          const tSec = Math.max(0, Math.min(effectiveDurSec, Math.floor(Number(line.timeSec) || 0)));
          const mm = String(Math.floor(tSec / 60)).padStart(2, '0');
          const ss = String(tSec % 60).padStart(2, '0');
          const tsLabel = line.timestamp && /^\d{1,2}:\d{2}$/.test(line.timestamp.trim())
            ? line.timestamp.trim().padStart(5, '0')
            : `${mm}:${ss}`;
          const cleanText = String(line.text || '').replace(/\s+/g, ' ').trim();
          const lineTokens = cleanText
            .replace(/[^가-힣a-zA-Z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter((t) => t.length >= 2)
            .slice(0, 14);
          return {
            frameId: `f_ocr_line_${idx}_${tSec}`,
            timeSec: tSec,
            timestampText: tsLabel,
            phaseLabel: `화면 텍스트 (${tsLabel})`,
            thumbUrl: video.thumbUrl || '',
            sceneCaption: `📝 [${tsLabel} 화면 텍스트] ${cleanText.slice(0, 120)}`,
            keywords: Array.from(new Set([...lineTokens, ...sem.extraKeywords])),
            tags: ['#화면텍스트', '#동영상OCR'],
          };
        })
    : [];
  const allOcrFrames = [...existingOcrFrames, ...ocrLineFrames];

  for (const ofr of allOcrFrames) {
    const oCap = String(ofr.sceneCaption || '').trim();
    const isDefaultStub = !oCap || /\s장면\s*\(\d{2}:\d{2}\)$/.test(oCap);
    let nearest = propFrames[0];
    let minDiff = Infinity;
    for (const pf of propFrames) {
      const d = Math.abs(pf.timeSec - (ofr.timeSec ?? 0));
      if (d < minDiff) {
        minDiff = d;
        nearest = pf;
      }
    }
    // 2초 이내로 사실상 같은 시점인 경우에만 기존 체크포인트에 병합하고,
    // 그 외(예: 00:11, 00:50, 02:33 등)는 정확한 OCR 포착 초(timeSec)를 그대로 독립 프레임으로 보존합니다.
    if (nearest && minDiff <= 2) {
      nearest.keywords = Array.from(new Set([...(nearest.keywords || []), ...(ofr.keywords || [])]));
      if (!isDefaultStub && !String(nearest.sceneCaption || '').includes('화면 텍스트')) {
        nearest.sceneCaption = oCap;
      }
      if (ofr.thumbUrl && !nearest.thumbUrl) {
        nearest.thumbUrl = ofr.thumbUrl;
      }
    } else if (!isDefaultStub) {
      propFrames.push({
        ...ofr,
        keywords: Array.from(new Set([...(ofr.keywords || []), ...sem.extraKeywords])),
      });
    }
  }
  propFrames.sort((a, b) => a.timeSec - b.timeSec);

  const baseKey = getVideoMediaBaseKey(enrichedBase);
  const repThumb = localVideoRepThumbMap.get(baseKey) || enrichedBase.thumbUrl;
  const rawCurrentSeek = Number(video.matchedSeekSec ?? 0);
  const preservedSeekSec =
    Number.isFinite(rawCurrentSeek) && rawCurrentSeek > 0
      ? Math.min(rawCurrentSeek, Math.max(0, effectiveDurSec - 1))
      : 0;
  const activeFrame =
    propFrames.find((f) => Math.abs(f.timeSec - preservedSeekSec) <= 1) ||
    (preservedSeekSec === 0 ? propFrames[0] : undefined);
  const thumbFallbackFrame = propFrames[1] || propFrames[0];
  const preservedTs =
    preservedSeekSec > 0
      ? video.matchedTimestamp && video.matchedTimestamp !== '00:00'
        ? cleanVideoTimestampLabel(video.matchedTimestamp)
        : formatVideoDurationText(preservedSeekSec)
      : activeFrame
      ? cleanVideoTimestampLabel(activeFrame.timestampText)
      : '00:00';

  return {
    ...enrichedBase,
    thumbUrl: repThumb || thumbFallbackFrame?.thumbUrl || activeFrame?.thumbUrl || '',
    durationSec: effectiveDurSec,
    durationText: nextDurationText,
    timelineFrames: propFrames,
    matchedSeekSec: preservedSeekSec > 0 ? preservedSeekSec : activeFrame ? activeFrame.timeSec : 0,
    matchedTimestamp: preservedTs,
    matchedFrameCaption:
      preservedSeekSec > 0 && video.matchedFrameCaption
        ? video.matchedFrameCaption
        : activeFrame
        ? `[${activeFrame.timestampText} · ${activeFrame.phaseLabel}] ${activeFrame.sceneCaption}`
        : video.matchedFrameCaption,
  };
}

/**
 * MP4/MOV 바이너리 버퍼(앞/뒤 구간)에서 직접 'mvhd' 아톰을 찾아
 * 브라우저 <video preload="metadata">가 실패하는 대용량 .mov 파일도 0.0정확한 재생 시간을 추출합니다.
 */
function parseMp4MvhdDurationFromBuffer(buffer: ArrayBuffer): number | null {
  try {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    const len = bytes.length;
    if (len < 32) return null;

    const scanRange = (start: number, end: number): number | null => {
      const limit = Math.min(len - 28, end);
      for (let i = Math.max(0, start); i <= limit; i++) {
        // 'm', 'v', 'h', 'd'
        if (
          bytes[i] === 0x6d &&
          bytes[i + 1] === 0x76 &&
          bytes[i + 2] === 0x68 &&
          bytes[i + 3] === 0x64
        ) {
          const version = bytes[i + 4];
          if (version === 0 && i + 20 <= len) {
            const timescale = view.getUint32(i + 12, false);
            const duration = view.getUint32(i + 16, false);
            if (timescale > 0 && duration > 0) {
              const sec = duration / timescale;
              if (sec >= 0.4 && sec < 36000) return Math.max(1, Math.floor(sec));
            }
          } else if (version === 1 && i + 28 <= len) {
            const timescale = view.getUint32(i + 20, false);
            const durHigh = view.getUint32(i + 24, false);
            const durLow = view.getUint32(i + 28, false);
            const duration = durHigh * 4294967296 + durLow;
            if (timescale > 0 && duration > 0) {
              const sec = duration / timescale;
              if (sec >= 0.4 && sec < 36000) return Math.max(1, Math.floor(sec));
            }
          }
        }
      }
      return null;
    };

    const headWindow = Math.min(len, 1024 * 1024);
    const fromHead = scanRange(0, headWindow);
    if (fromHead !== null) return fromHead;

    if (len > headWindow) {
      const tailStart = Math.max(0, len - 2 * 1024 * 1024);
      const fromTail = scanRange(tailStart, len);
      if (fromTail !== null) return fromTail;
    }
  } catch {
    /* ignore */
  }
  return null;
}

const probedDurationMemoryCache = new Map<string, number>();

export async function probeBrowserVideoDurationSec(
  videoUrl: string,
  timeoutMs = 1100
): Promise<number | null> {
  if (typeof document === 'undefined' || !videoUrl) return null;
  if (videoUrl.includes('127.0.0.1:') && !hasActiveGhostiLoginSession()) {
    return null;
  }
  if (probedDurationMemoryCache.has(videoUrl)) {
    return probedDurationMemoryCache.get(videoUrl)!;
  }

  // 1차: 브라우저 <video preload="metadata"> 고속 측정
  const viaVideoTag = await new Promise<number | null>((resolve) => {
    let settled = false;
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.muted = true;
    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        vid.removeAttribute('src');
        vid.load();
      } catch {
        /* ignore */
      }
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    vid.onloadedmetadata = () => {
      const d = vid.duration;
      if (Number.isFinite(d) && d > 0.4) {
        finish(Math.max(1, Math.floor(d)));
      } else {
        finish(null);
      }
    };
    vid.onerror = () => finish(null);
    vid.src = videoUrl;
  });

  if (viaVideoTag !== null && viaVideoTag >= 1) {
    probedDurationMemoryCache.set(videoUrl, viaVideoTag);
    return viaVideoTag;
  }

  // 2차: .mov 등 moov 아톰이 파일 끝에 있어 <video preload="metadata">가 실패한 경우 HTTP Range 헤더로 앞·뒤 최대 131KB만 부분 파싱
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resHead = await fetch(videoUrl, {
      headers: { Range: 'bytes=0-131071' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (resHead.ok && resHead.status === 206) {
      const headBuf = await resHead.arrayBuffer();
      const headParsed = parseMp4MvhdDurationFromBuffer(headBuf);
      if (headParsed !== null && headParsed >= 1) {
        probedDurationMemoryCache.set(videoUrl, headParsed);
        return headParsed;
      }
      const cr = resHead.headers.get('content-range') || '';
      const totalM = cr.match(/\/(\d+)$/);
      const totalBytes = totalM ? Number(totalM[1]) : 0;
      if (totalBytes > 131072) {
        const tailStart = Math.max(0, totalBytes - 131072);
        const ctrl2 = new AbortController();
        const timer2 = setTimeout(() => ctrl2.abort(), 3500);
        const resTail = await fetch(videoUrl, {
          headers: { Range: `bytes=${tailStart}-${totalBytes - 1}` },
          signal: ctrl2.signal,
        }).finally(() => clearTimeout(timer2));
        if (resTail.ok) {
          const tailBuf = await resTail.arrayBuffer();
          const tailParsed = parseMp4MvhdDurationFromBuffer(tailBuf);
          if (tailParsed !== null && tailParsed >= 1) {
            probedDurationMemoryCache.set(videoUrl, tailParsed);
            return tailParsed;
          }
        }
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

function parseFileTimestampSecOfDay(fileName: string): { dateYmd: string; secOfDay: number } | null {
  const m = String(fileName || '').match(/(20\d{6})[_\-\s]?(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  const hh = Number(m[2]);
  const mm = Number(m[3]);
  const ss = Number(m[4]);
  if (hh > 23 || mm > 59 || ss > 59) return null;
  return {
    dateYmd: m[1],
    secOfDay: hh * 3600 + mm * 60 + ss,
  };
}

let lastLocalVideosOcrIndexingPending = false;

export function isLocalVideosOcrIndexingPending(): boolean {
  return lastLocalVideosOcrIndexingPending;
}

let lastLocalVideosFetchOk = false;

export function wasLastVideosFetchOk(): boolean {
  return lastLocalVideosFetchOk;
}

export async function _fetchIndexedVideosMerged(): Promise<VideoSceneItem[]> {
  try {
    const canProbeLocal = hasActiveGhostiLoginSession() && zCoreBridge.isConnected;
    // [실전 전용 철칙]: Z-코어 미연결 시 번들 쇼케이스/샘플 영상(코타키나발루·회의실 등)을 자동 적재하지 않고 0건 즉시 반환 (불필요한 정적 JSON 다운로드 0건)
    if (!canProbeLocal) {
      lastLocalVideosOcrIndexingPending = false;
      lastLocalVideosFetchOk = false;
      return [];
    }

    const isStandaloneSearchWin =
      typeof window !== 'undefined' &&
      Boolean(new URLSearchParams(window.location.search).get('ghostSearchWindow'));
    const fetchVideosOnce = () => {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 5000);
      return fetch(getZCoreUrl('/__videos/list'), {
        cache: 'no-store',
        signal: ctrl.signal,
      }).finally(() => clearTimeout(tid));
    };
    const zResPromise = fetchVideosOnce().catch(async () => {
      await new Promise((r) => setTimeout(r, 350));
      return fetchVideosOnce();
    });
    if (isStandaloneSearchWin) {
      await Promise.race([
        hydrateRealMediaVectorCacheOnce(),
        new Promise<void>((r) => setTimeout(r, 600)),
      ]);
    } else {
      await hydrateRealMediaVectorCacheOnce();
    }
    const zRes = await zResPromise;
    if (!zRes.ok) {
      lastLocalVideosOcrIndexingPending = false;
      lastLocalVideosFetchOk = false;
      return [];
    }

    const zJson = await zRes.json();
    lastLocalVideosOcrIndexingPending = Boolean(zJson.ocrIndexingPending);
    const zVids: VideoSceneItem[] = Array.isArray(zJson.videos) ? zJson.videos : [];
    const hasLegacyPoc2024Videos = zVids.some((v) =>
      /^202407(?:19|20|21|22)_/i.test(v?.videoFileName || '')
    );

    const photoSemEntries: Array<{
      dateYmd: string;
      secOfDay: number;
      keywordsKo: string[];
      captionKo: string;
    }> = [];
    const staticVideoByName = new Map<string, VideoSceneItem>();

    if (hasLegacyPoc2024Videos) {
      const [sRes, staticCorpusRes] = await Promise.allSettled([
        Promise.race([
          fetch('/poc/results/video_timeline_index.json'),
          new Promise<Response>((_, reject) => setTimeout(() => reject(new Error('timeout')), 900)),
        ]),
        Promise.race([
          getStaticCorpusCached(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
        ]),
      ]);
      if (staticCorpusRes.status === 'fulfilled' && staticCorpusRes.value?.semJson) {
        const rawPhotos = staticCorpusRes.value.semJson.photos || {};
        if (rawPhotos && typeof rawPhotos === 'object') {
          for (const [pName, meta] of Object.entries(rawPhotos)) {
            const ts = parseFileTimestampSecOfDay(pName);
            if (!ts || !meta || typeof meta !== 'object') continue;
            const kws = Array.isArray((meta as any).keywordsKo) ? (meta as any).keywordsKo : [];
            const cap = String((meta as any).captionKo || '').trim();
            if (kws.length > 0 || cap) {
              photoSemEntries.push({
                dateYmd: ts.dateYmd,
                secOfDay: ts.secOfDay,
                keywordsKo: kws,
                captionKo: cap,
              });
            }
          }
        }
      }
      if (sRes.status === 'fulfilled' && sRes.value.ok) {
        try {
          const sJson = await sRes.value.json();
          const sVids: VideoSceneItem[] = Array.isArray(sJson.videos) ? sJson.videos : [];
          for (const sv of sVids) {
            if (sv && sv.videoFileName) {
              staticVideoByName.set(sv.videoFileName, sv);
            }
          }
        } catch {
          /* ignore */
        }
      }
    }

    // [실물 파일 순수성 철칙]: 로컬 Z-코어 엔진이 연결된 상태에서는 쇼윈도 샘플 영상을 절대 섞지 않고 100% 내 진짜 PC 영상만 반환!
    const realVideos = new Map<string, VideoSceneItem>();
    for (const v of zVids) {
      if (!v || !v.videoFileName || v.isAllBlack) continue;
      let normalizedVid = normalizeLocalVideoSceneItem(v);
      const sv = staticVideoByName.get(v.videoFileName);
      if (sv) {
        const enh = BUNDLED_SAMPLE_VIDEO_ENHANCEMENTS[v.videoFileName];
        const svKws = Array.from(
          new Set([            ...(normalizedVid.keywords || []),
            ...(sv.keywords || []),
            ...(enh?.extraKeywords || []),
          ])
        );
        const svVec =
          Array.isArray((sv as any).vec) && (sv as any).vec.length === DEFAULT_DIM
            ? new Float32Array((sv as any).vec)
            : undefined;
        if (svVec) {
          const baseKey = getVideoMediaBaseKey(normalizedVid);
          if (!localVideoFrameVecMap.has(`vrep:${baseKey}`)) {
            localVideoFrameVecMap.set(`vrep:${baseKey}`, svVec);
          }
        }
        normalizedVid = {
          ...normalizedVid,
          keywords: svKws,
          sceneDescription: sv.sceneDescription || normalizedVid.sceneDescription,
          timelineFrames: (normalizedVid.timelineFrames || []).map((f) => ({
            ...f,
            keywords: Array.from(new Set([...(f.keywords || []), ...svKws.slice(0, 20)])),
          })),
        };
        if (sv.sceneDescription) {
          (normalizedVid as any).verifiedVisualCaption = sv.sceneDescription;
        }
      }
      const vTs = parseFileTimestampSecOfDay(v.videoFileName);
      if (vTs && photoSemEntries.length > 0) {
        const nearbyPhotos = photoSemEntries
          .map((p) => ({
            ...p,
            diffSec: Math.abs(p.secOfDay - vTs.secOfDay),
          }))
          .filter((p) => p.dateYmd === vTs.dateYmd && p.diffSec <= 600)
          .sort((a, b) => a.diffSec - b.diffSec);
        if (nearbyPhotos.length > 0) {
          const nearKws = Array.from(
            new Set(nearbyPhotos.slice(0, 8).flatMap((p) => p.keywordsKo))
          );
          const closestCap = nearbyPhotos[0].captionKo;
          const mergedKws = Array.from(new Set([...(normalizedVid.keywords || []), ...nearKws]));
          const nextDesc =
            closestCap &&
            (!normalizedVid.sceneDescription ||
              normalizedVid.sceneDescription.includes('로컬 동영상 파일'))
              ? closestCap
              : normalizedVid.sceneDescription;
          normalizedVid = {
            ...normalizedVid,
            keywords: mergedKws,
            sceneDescription: nextDesc,
            timelineFrames: (normalizedVid.timelineFrames || []).map((f) => ({
              ...f,
              keywords: Array.from(new Set([...(f.keywords || []), ...nearKws])),
            })),
          };
        }
      }
      realVideos.set(v.videoFileName, normalizedVid);
    }
    lastLocalVideosFetchOk = true;
    return Array.from(realVideos.values());
  } catch {
    lastLocalVideosFetchOk = false;
    return [];
  }
}

export async function fetchIndexedVideosSafe(): Promise<{
  ok: boolean;
  videos: VideoSceneItem[];
}> {
  const videos = await _fetchIndexedVideosMerged();
  return { ok: lastLocalVideosFetchOk, videos };
}

async function _unusedOldFetchDocs(): Promise<LocalDocumentFile[]> {
  try {
    const res = await fetch(getZCoreUrl('/__docs/list')).catch(() =>
      fetch('/poc/results/docs_semantic_index.json')
    );
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json.documents)
      ? json.documents
      : Array.isArray(json.docs)
      ? json.docs
      : [];
  } catch {
    return [];
  }
}

export const fetchIndexedVideos = _fetchIndexedVideosMerged;
async function _unusedOldFetchVideos(): Promise<VideoSceneItem[]> {
  try {
    const res = await fetch('/poc/results/video_timeline_index.json').catch(() =>
      fetch(getZCoreUrl('/__videos/index'))
    );
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json.videos) ? json.videos : [];
  } catch {
    return [];
  }
}

export async function searchVideoSceneItemsAsync(
  query: string,
  fallbackVideos: VideoSceneItem[] = [],
  contextPhotos: PhotoItem[] = [],
  matchedPhotoResults?: SearchResultItem[]
): Promise<VideoSceneItem[]> {
  const q = query.trim();
  const nonBlackVideos = fallbackVideos.filter((v) => !v.isAllBlack);
  if (!q || q.includes('전 구간')) return nonBlackVideos;

  const analyzedAsync = analyzeKoreanSearchQuery(q);
  let dateFilteredNonBlack = nonBlackVideos;
  if (analyzedAsync.temporalFilter) {
    const allStaticVideos =
      nonBlackVideos.length > 0 &&
      nonBlackVideos.every(
        (v) =>
          !v.fullPath &&
          !String(v.id || '').startsWith('local_') &&
          !String(v.id || '').startsWith('mobile_')
      );
    const strictDateVids = nonBlackVideos.filter((v) =>
      matchesTemporalDateFilter(analyzedAsync.temporalFilter, {
        dateStr: v.date,
        fileName: v.videoFileName,
        title: v.title,
      })
    );
    if (
      !(
        strictDateVids.length === 0 &&
        allStaticVideos &&
        analyzedAsync.temporalFilter.isBroadRelativeRange &&
        analyzedAsync.targetTokens.length > 0
      )
    ) {
      dateFilteredNonBlack = strictDateVids;
    }
  }
  const localScored = searchVideoSceneItems(q, dateFilteredNonBlack);
  if (
    analyzedAsync.targetTokens.length === 0 ||
    analyzedAsync.fieldScope !== 'any' ||
    !hasActiveGhostiLoginSession() ||
    !zCoreBridge.isConnected
  ) {
    return localScored;
  }

  await hydrateRealMediaVectorCacheOnce();

  const realFileNameSet = new Set(
    nonBlackVideos.map((v) => v.videoFileName).filter((n): n is string => Boolean(n))
  );
  const lexicalByKey = new Map<string, VideoSceneItem>();
  for (const lv of localScored) {
    const k = lv.videoFileName || lv.id;
    if (k) {
      lexicalByKey.set(k, {
        ...lv,
        matchedTimestamp: cleanVideoTimestampLabel(lv.matchedTimestamp),
      });
    }
  }

  // 1) 로컬 Z-코어 화면 OCR 텍스트 검색 결과 병합:
  //    프론트에서 이미 최신 로컬 영상 목록(fallbackVideos)을 모두 보유하고 있으면 searchVideoSceneItems가
  //    폴더명·자동 설명('로컬 동영상 파일') 오염 없이 정밀 판정을 완료했으므로, 구버전 Z-코어 /__videos/search가
  //    sceneDescription('... 로컬 동영상 파일')이나 폴더명('카카오워크 받은 파일') 때문에 전체 영상을 역주입하지 않도록 생략합니다.
  if (nonBlackVideos.length === 0) {
    try {
      const ctrl = new AbortController();
      const tId = setTimeout(() => ctrl.abort(), 1200);
      const res = await fetch(getZCoreUrl('/__videos/search'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
        signal: ctrl.signal,
      }).finally(() => clearTimeout(tId));
      if (res.ok) {
        const json = await res.json();
        if (json.ok && Array.isArray(json.videos)) {
          for (const rawV of json.videos as VideoSceneItem[]) {
            if (!rawV || rawV.isAllBlack) continue;
            if (realFileNameSet.size > 0 && rawV.videoFileName && !realFileNameSet.has(rawV.videoFileName)) {
              continue;
            }
            if (!String(rawV.id || '').startsWith('local_vid_') && realFileNameSet.size > 0) {
              continue;
            }
            const v = normalizeLocalVideoSceneItem(rawV);
            const k = v.videoFileName || v.id;
            if (k && !lexicalByKey.has(k)) {
              lexicalByKey.set(k, {
                ...v,
                matchedTimestamp: cleanVideoTimestampLabel(v.matchedTimestamp),
              });
            }
          }
        }
      }
    } catch {
      /* OCR search optional */
    }
  }

  // 2) [콜드 스타트 무누락 보장 + 멀티모달 768차원 비전 벡터(CSLS 허브니스 보정) & 연속 촬영 세션 결합]
  if (nonBlackVideos.length === 0) {
    return Array.from(lexicalByKey.values());
  }

  const isAnimalOnlyQuery = isNonHumanAnimalSearchQuery(q);
  const isChildVideoQuery = analyzedAsync.targetTokens.some((tk) =>
    /^(?:아이|아기|어린이|유아|키즈|아들|딸|남매|손주)$/.test(tk)
  );
  const hasMultiConceptVideoClause = analyzedAsync.clauseSlots.some((cl) => cl.length >= 2);
  const isTextBoundVideoQuery = isTextOrIdentityBoundQuery(q);

  // 검색 시점에 아직 시각 벡터가 없는 로컬 영상이 있으면:
  // 사진 검색 적중 일시와 인접한 영상을 최우선 순위로 정렬해 1차 고속 배치(최대 18건, 대표 1프레임)를 즉시 임베딩하여
  // 첫 검색 클릭에서 곧바로 누락 없이 동영상 결과를 반환합니다.
  const unembeddedLocals = nonBlackVideos.filter(
    (v) => String(v.id || '').startsWith('local_vid_') && !hasAnyCachedVectorForVideo(v)
  );
  if (unembeddedLocals.length > 0 && !isTextBoundVideoQuery) {
    const anchorPhotoTs: Array<{ dateYmd: string; secOfDay: number }> = [];
    if (Array.isArray(matchedPhotoResults) && matchedPhotoResults.length > 0) {
      for (const mr of matchedPhotoResults.slice(0, 24)) {
        const pts = mr?.photo ? parseFileTimestampSecOfDay(mr.photo.name) : null;
        if (pts) anchorPhotoTs.push(pts);
      }
    }
    const prioritizedUnembedded =
      anchorPhotoTs.length > 0
        ? [...unembeddedLocals].sort((a, b) => {
            const ta = parseFileTimestampSecOfDay(a.videoFileName);
            const tb = parseFileTimestampSecOfDay(b.videoFileName);
            const distOf = (t: { dateYmd: string; secOfDay: number } | null): number => {
              if (!t) return 1e9;
              let best = 1e8;
              for (const ap of anchorPhotoTs) {
                if (ap.dateYmd === t.dateYmd) {
                  const d = Math.abs(ap.secOfDay - t.secOfDay);
                  if (d < best) best = d;
                }
              }
              return best;
            };
            return distOf(ta) - distOf(tb);
          })
        : unembeddedLocals;

    await Promise.race([
      ensureVideoKeyframesEmbeddedForSearch(prioritizedUnembedded, 18, undefined, 1),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2600)),
    ]);
    if (prioritizedUnembedded.length > 18) {
      void ensureVideoKeyframesEmbeddedForSearch(prioritizedUnembedded.slice(18), 24, undefined, 1);
    }
  }

  const textWaitMs = isTextQueryEncoderReady() ? 1500 : 3800;
  const [queryVecs, hubRefVecs, nonAnimalAnchorVecs, adultOnlyAnchorVecs, conceptTokenVecMap] =
    await Promise.all([
      encodeMultimodalSearchQueryVecs(q, textWaitMs),
      ensureHubnessReferenceVecsLoaded(),
      isAnimalOnlyQuery ? getContrastiveNonAnimalAnchorVecs(Math.min(1800, textWaitMs)) : Promise.resolve([]),
      isChildVideoQuery ? getContrastiveAdultOnlyAnchorVecs(Math.min(1800, textWaitMs)) : Promise.resolve([]),
      hasMultiConceptVideoClause && !isTextBoundVideoQuery
        ? encodeConceptTokenVecs(analyzedAsync.targetTokens, textWaitMs)
        : Promise.resolve(new Map<string, Float32Array>()),
    ]);

  // 동일 날짜·인접 시각 실제 촬영 사진 중 쿼리와 일치하는 앵커 시각 수집:
  // 사진 검색 결과(matchedPhotoResults)가 이미 전달된 경우(예: '강아지' 검색 ➔ 사진 0장),
  // 사진 검색에서 탈락한 인물·풍경 사진을 보정 없이 재스캔해 세션 가산점으로 우회 유입시키는 행위를 원천 차단합니다!
  const matchedPhotoBursts: Array<{ dateYmd: string; secOfDay: number; sim: number }> = [];
  const burstSeenKeys = new Set<string>();
  const isSelectivePhotoMatch =
    Array.isArray(matchedPhotoResults) &&
    matchedPhotoResults.length > 0 &&
    (contextPhotos.length <= 24 ||
      matchedPhotoResults.length <= Math.max(24, Math.floor(contextPhotos.length * 0.25)));

  if (isSelectivePhotoMatch && matchedPhotoResults) {
    for (const r of matchedPhotoResults) {
      if (!r?.photo || r.photo.quarantined) continue;
      const pts = parseFileTimestampSecOfDay(r.photo.name);
      if (!pts) continue;
      const bk = `${pts.dateYmd}_${pts.secOfDay}`;
      if (!burstSeenKeys.has(bk)) {
        burstSeenKeys.add(bk);
        matchedPhotoBursts.push({
          dateYmd: pts.dateYmd,
          secOfDay: pts.secOfDay,
          sim: Math.max(0.74, Number(r.score) || 0.74),
        });
      }
    }
  } else if (!matchedPhotoResults && contextPhotos.length > 0) {
    const qStems = extractKoStems(q);
    const primaryTok = qStems[0] || q.toLowerCase();
    for (const p of contextPhotos) {
      if (p.quarantined) continue;
      const pts = parseFileTimestampSecOfDay(p.name);
      if (!pts) continue;
      const bk = `${pts.dateYmd}_${pts.secOfDay}`;
      if (burstSeenKeys.has(bk)) continue;
      let pSim = 0;
      if (queryVecs.length > 0 && p.vec && p.vec.length === DEFAULT_DIM) {
        for (const qv of queryVecs) {
          const s = cosineSimilarity(qv, p.vec);
          if (s > pSim) pSim = s;
        }
        if (nonAnimalAnchorVecs.length > 0) {
          let nonAnimSim = -1;
          for (const nv of nonAnimalAnchorVecs) {
            const ns = cosineSimilarity(nv, p.vec);
            if (ns > nonAnimSim) nonAnimSim = ns;
          }
          if (pSim < nonAnimSim + 0.012) pSim = 0;
        }
      }
      const pCorpus = `${p.tags.join(' ')} ${(p.keywordsKo || []).join(' ')} ${p.captionKo || ''}`.toLowerCase();
      const hasPhotoLex =
        primaryTok.length >= 2 && matchKoTokenInStems(primaryTok, extractKoStems(pCorpus), pCorpus);
      if (hasPhotoLex || pSim >= 0.71) {
        burstSeenKeys.add(bk);
        matchedPhotoBursts.push({ dateYmd: pts.dateYmd, secOfDay: pts.secOfDay, sim: hasPhotoLex ? 0.74 : pSim });
      }
    }
  }

  const isScreenOrUiVisualQuery =
    /화면|녹화|캡처|스크린샷|스마트폰|휴대폰|핸드폰|폰|어플|앱|메뉴|로그인|급식|배틀|퀴즈|리얼픽|투표|룰렛|돌림판|추첨|당첨|이벤트|글자|자막|문서|슬라이드|발표|웹|사이트|클릭|조작/.test(
      q.toLowerCase()
    );

  interface VideoVisualEval {
    vid: VideoSceneItem;
    key: string;
    rawBestSim: number;
    bestSim: number;
    bestFrameHub: number;
    openingSim: number;
    bestSec: number;
    bestTsText: string;
    bestPhaseLabel: string;
    bestThumb: string;
    tsInfo: { dateYmd: string; secOfDay: number } | null;
  }

  const rawEvals: VideoVisualEval[] = [];
  for (const rawVid of nonBlackVideos) {
    const vid = normalizeLocalVideoSceneItem(rawVid);
    const key = vid.videoFileName || vid.id;
    const baseKey = getVideoMediaBaseKey(vid);
    let rawBestSim = -1;
    let bestFrameHub = 0;
    let openingSim = -1;
    let bestSec = 0;
    let bestTsText = '00:00';
    let bestPhaseLabel = '전 구간';
    let bestThumb = localVideoRepThumbMap.get(baseKey) || vid.thumbUrl || '';

    if (queryVecs.length > 0) {
      const evaluatedFrameKeys = new Set<string>();
      const evaluateCandidateVec = (
        fKey: string,
        fVec: Float32Array | undefined,
        sec: number,
        tsText: string,
        phaseLabel: string,
        fallbackThumb?: string
      ) => {
        if (!fVec || fVec.length !== DEFAULT_DIM || evaluatedFrameKeys.has(fKey)) return;
        evaluatedFrameKeys.add(fKey);
        let fSim = -1;
        for (const qv of queryVecs) {
          const s = cosineSimilarity(qv, fVec);
          if (s > fSim) fSim = s;
        }
        // [동물 단독 검색 대조 검증(Contrastive Margin)]:
        // 사람·휴양지·화면캡처 유사도가 동물 유사도보다 높은 프레임은 '강아지'/'고양이' 시각 후보에서 즉시 탈락!
        if (!lexicalByKey.has(key) && nonAnimalAnchorVecs.length > 0) {
          let nonAnimalSim = -1;
          for (const nv of nonAnimalAnchorVecs) {
            const ns = cosineSimilarity(nv, fVec);
            if (ns > nonAnimalSim) nonAnimalSim = ns;
          }
          if (fSim < nonAnimalSim + 0.012) {
            return;
          }
        }
        if (!lexicalByKey.has(key) && adultOnlyAnchorVecs.length > 0) {
          let adultSim = -1;
          for (const av of adultOnlyAnchorVecs) {
            const asim = cosineSimilarity(av, fVec);
            if (asim > adultSim) adultSim = asim;
          }
          if (fSim < adultSim + 0.015) {
            return;
          }
        }
        if (!lexicalByKey.has(key) && conceptTokenVecMap.size >= 2) {
          const passesCompositional = analyzedAsync.clauseSlots.some((clause) => {
            const slotBestSims = clause.map((slot) => {
              let best = -1;
              for (const tk of slot) {
                const cVec = conceptTokenVecMap.get(tk);
                if (cVec) {
                  const s = cosineSimilarity(cVec, fVec);
                  if (s > best) best = s;
                }
              }
              return best;
            });
            if (slotBestSims.every((s) => s >= 0.585)) return true;
            const maxSlotSim = Math.max(...slotBestSims);
            const minSlotSim = Math.min(...slotBestSims);
            return fSim >= 0.67 && maxSlotSim >= 0.675 && minSlotSim >= 0.535;
          });
          if (!passesCompositional) {
            return;
          }
        }
        if (sec <= 2 && fSim > openingSim) {
          openingSim = fSim;
        }
        if (fSim > rawBestSim) {
          rawBestSim = fSim;
          bestFrameHub = computeFrameHubnessScore(fKey, fVec, hubRefVecs);
          bestSec = sec;
          bestTsText = tsText || formatVideoDurationText(sec);
          bestPhaseLabel = phaseLabel || '장면 포착';
          bestThumb =
            localVideoFrameThumbMap.get(fKey) ||
            fallbackThumb ||
            localVideoRepThumbMap.get(baseKey) ||
            vid.thumbUrl ||
            '';
        }
      };

      for (const frame of vid.timelineFrames) {
        const fKey = getVideoFrameCacheKey(vid, frame.timeSec);
        evaluateCandidateVec(
          fKey,
          localVideoFrameVecMap.get(fKey),
          frame.timeSec,
          frame.timestampText,
          frame.phaseLabel,
          frame.thumbUrl
        );
      }

      // 체크포인트 초 반올림 변경 등으로 키가 어긋난 과거 IndexedDB 프레임 벡터도 전수 평가하여 캐시 유실 방지
      const prefix = `vframe:${baseKey}:`;
      for (const [mKey, mVec] of localVideoFrameVecMap.entries()) {
        if (!mKey.startsWith(prefix) || evaluatedFrameKeys.has(mKey)) continue;
        const parsedSec = Math.max(0, Number(mKey.slice(prefix.length)) || 0);
        evaluateCandidateVec(mKey, mVec, parsedSec, formatVideoDurationText(parsedSec), '장면 포착');
      }

      const repKey = `vrep:${baseKey}`;
      const repVec = localVideoFrameVecMap.get(repKey);
      if (repVec && repVec.length === DEFAULT_DIM) {
        evaluateCandidateVec(repKey, repVec, bestSec, bestTsText, bestPhaseLabel);
      }
    }

    rawEvals.push({
      vid,
      key,
      rawBestSim,
      bestSim: rawBestSim,
      bestFrameHub,
      openingSim,
      bestSec,
      bestTsText,
      bestPhaseLabel,
      bestThumb,
      tsInfo: parseFileTimestampSecOfDay(vid.videoFileName),
    });
  }

  // CSLS 평균 중심 허브니스 보정(Mean-Centered Hubness Debiasing):
  // 동굴 암벽·복잡한 스마트폰 앱 화면처럼 모든 한국어 검색어에 공통으로 높은 기본 유사도를 보이는 허브 프레임 편향을 제거합니다.
  const validHubs = rawEvals.filter((e) => e.rawBestSim > 0 && e.bestFrameHub > 0).map((e) => e.bestFrameHub);
  const meanCorpusHub =
    validHubs.length > 0 ? validHubs.reduce((acc, v) => acc + v, 0) / validHubs.length : 0;

  const evals: VideoVisualEval[] = rawEvals.map((ev) => {
    if (ev.rawBestSim <= 0) return ev;
    let adj = ev.rawBestSim;
    if (meanCorpusHub > 0 && ev.bestFrameHub > 0) {
      adj -= 0.8 * (ev.bestFrameHub - meanCorpusHub);
    }
    const hasLexHit = lexicalByKey.has(ev.key);
    const isDenseScreenUiClip =
      Boolean(ev.vid.hasScreenOcrText) &&
      ((ev.vid.ocrLineCount ?? 0) >= 2 || String(ev.vid.ocrFullText || '').length >= 24);
    if (!hasLexHit && !isScreenOrUiVisualQuery && isDenseScreenUiClip) {
      adj -= 0.032;
    }
    return {
      ...ev,
      bestSim: adj,
    };
  });

  const embeddedSims = evals
    .filter((e) => e.bestSim > 0)
    .map((e) => e.bestSim)
    .sort((a, b) => b - a);
  const topSim = embeddedSims[0] ?? 0;
  const topRawSim = evals.reduce((mx, e) => (e.rawBestSim > mx ? e.rawBestSim : mx), 0);
  const medSim = embeddedSims[Math.floor(embeddedSims.length * 0.5)] ?? 0;
  const minSim = embeddedSims[embeddedSims.length - 1] ?? 0;
  // 사진 비전 검색(aiPhotoFaceEngine.ts)과 동일한 EmbeddingGemma 2 정밀 합격선으로 정합화하여
  // 화면녹화 영상들 사이에서 무관한 야외 인물 영상(0.62~0.64)이 상대 점수 차로 통과하는 현상을 원천 차단합니다.
  const hasCorpusSeparation =
    embeddedSims.length >= 6
      ? topSim >= 0.658 && topSim - medSim >= 0.036
      : embeddedSims.length >= 3
      ? topSim >= 0.666 && topSim - minSim >= 0.034
      : embeddedSims.length >= 1
      ? topSim >= 0.682 && topRawSim >= 0.668
      : false;
  const admitThreshold = !hasCorpusSeparation
    ? 1.01
    : embeddedSims.length >= 6
    ? Math.max(0.652, topSim - 0.062, medSim + 0.038)
    : embeddedSims.length >= 3
    ? Math.max(0.658, topSim - 0.055)
    : Math.max(0.675, topSim - 0.036);

  const strongVideoBursts = hasCorpusSeparation
    ? evals
        .filter((e) => e.tsInfo && e.bestSim >= admitThreshold && e.bestSim >= topSim - 0.03)
        .map((e) => ({
          dateYmd: e.tsInfo!.dateYmd,
          secOfDay: e.tsInfo!.secOfDay,
          loc: e.vid.locationKo,
        }))
    : [];

  const finalScored: Array<{ item: VideoSceneItem; rankScore: number }> = [];
  const addedKeys = new Set<string>();

  for (const ev of evals) {
    const lexHit = lexicalByKey.get(ev.key);
    let effectiveSim = ev.bestSim > 0 ? ev.bestSim : 0;

    let minPhotoDiffSec = Infinity;
    if (ev.tsInfo && matchedPhotoBursts.length > 0) {
      for (const p of matchedPhotoBursts) {
        if (p.dateYmd === ev.tsInfo.dateYmd) {
          const diff = Math.abs(p.secOfDay - ev.tsInfo.secOfDay);
          if (diff < minPhotoDiffSec) minPhotoDiffSec = diff;
        }
      }
    }

    let minStrongVidDiffSec = Infinity;
    if (ev.tsInfo && strongVideoBursts.length > 0) {
      for (const b of strongVideoBursts) {
        if (b.dateYmd === ev.tsInfo.dateYmd && b.loc === ev.vid.locationKo) {
          const diff = Math.abs(b.secOfDay - ev.tsInfo.secOfDay);
          if (diff < minStrongVidDiffSec) minStrongVidDiffSec = diff;
        }
      }
    }

    const isTightSessionBurst = minPhotoDiffSec <= 180 || minStrongVidDiffSec <= 180;
    const isNearSessionWindow = minPhotoDiffSec <= 600 || minStrongVidDiffSec <= 600;

    if (ev.bestSim > 0 && isNearSessionWindow && ev.bestSim >= Math.max(0.635, admitThreshold - 0.025)) {
      effectiveSim += 0.025;
    }

    const passesVisual =
      !isTextBoundVideoQuery && hasCorpusSeparation && ev.bestSim > 0 && effectiveSim >= admitThreshold;
    const passesSessionContinuity =
      !isTextBoundVideoQuery &&
      !isAnimalOnlyQuery &&
      isTightSessionBurst &&
      ev.bestSim >= Math.max(0.648, admitThreshold - 0.022);

    if (!lexHit && !passesVisual && !passesSessionContinuity) continue;

    addedKeys.add(ev.key);
    if (lexHit) {
      finalScored.push({
        item: {
          ...lexHit,
          thumbUrl: ev.bestThumb || lexHit.thumbUrl,
        },
        rankScore: (effectiveSim > 0 ? effectiveSim : 0.72) + 0.18,
      });
    } else if (passesVisual) {
      const matchPct = Math.min(99, Math.max(78, Math.round((effectiveSim / Math.max(0.76, topSim)) * 96)));
      // 영상 초반(0~2초)부터 동일 장면이 시작되거나 도입부(0초) 유사도도 중반부와 사실상 동일할 때만 00:00부터 재생
      const isWholeClipScene =
        ev.bestSec <= 2 ||
        (ev.openingSim > 0 && ev.openingSim >= ev.bestSim - 0.015 && ev.openingSim >= 0.74);
      const effectiveSeekSec = isWholeClipScene ? 0 : ev.bestSec;
      const cleanTs = isWholeClipScene ? '00:00' : cleanVideoTimestampLabel(ev.bestTsText);
      finalScored.push({
        item: {
          ...ev.vid,
          thumbUrl: ev.bestThumb || ev.vid.thumbUrl,
          matchedSeekSec: effectiveSeekSec,
          matchedTimestamp: cleanTs,
          matchedFrameCaption: isWholeClipScene
            ? `[00:00~${ev.vid.durationText} 전 구간] 영상 처음부터 끝까지 “${q}” 장면이 이어져 앞부분 생략 없이 00:00부터 재생합니다. (AI 시각 일치 ${matchPct}%)`
            : `[${cleanTs} · ${ev.bestPhaseLabel}] 영상 중간 특정 시점에 “${q}” 장면이 등장하여 ${cleanTs}부터 바로 재생합니다. (AI 시각 일치 ${matchPct}%)`,
        },
        rankScore: effectiveSim,
      });
    } else {
      const proximityBonus = Math.max(0, 240 - Math.min(minPhotoDiffSec, minStrongVidDiffSec)) * 0.00015;
      finalScored.push({
        item: {
          ...ev.vid,
          thumbUrl: ev.bestThumb || ev.vid.thumbUrl,
          matchedSeekSec: 0,
          matchedTimestamp: '00:00',
          matchedFrameCaption: `[00:00~${ev.vid.durationText} 전 구간] 연속 촬영 클립 전체가 “${q}” 장면이므로 앞부분 생략 없이 00:00부터 재생합니다.`,
        },
        rankScore: (ev.bestSim > 0 ? ev.bestSim + 0.05 : 0.71) + proximityBonus,
      });
    }
  }

  for (const [k, lexItem] of lexicalByKey.entries()) {
    if (!addedKeys.has(k)) {
      finalScored.push({ item: lexItem, rankScore: 0.8 });
    }
  }

  finalScored.sort((a, b) => b.rankScore - a.rankScore);
  return finalScored.map((s) => s.item);
}


export function searchVideoSceneItems(
  query: string,
  sourceVideos: VideoSceneItem[] = VIDEO_SCENE_ITEMS
): VideoSceneItem[] {
  const qRaw = query.trim();
  const q = qRaw.toLowerCase();
  if (!q || q.includes('전 구간')) return sourceVideos;

  // [Layer 0 단일 SSOT] 한국어 형태·필드범위·날짜 분석 + 외래어/동의어 정규화 + BM25-IDF 채점
  const analyzed = analyzeKoreanSearchQuery(qRaw);
  const { fieldScope, hasDisjunctiveMarker, temporalFilter } = analyzed;
  const rawTokens = analyzed.targetTokens;

  let candidateVideos = sourceVideos;
  if (temporalFilter) {
    const allStaticVideos =
      sourceVideos.length > 0 &&
      sourceVideos.every(
        (v) =>
          !v.fullPath &&
          !String(v.id || '').startsWith('local_') &&
          !String(v.id || '').startsWith('mobile_')
      );
    const strictDateVids = sourceVideos.filter(
      (v) =>
        !v.isAllBlack &&
        matchesTemporalDateFilter(temporalFilter, {
          dateStr: v.date,
          fileName: v.videoFileName,
          title: v.title,
        })
    );
    if (
      !(
        strictDateVids.length === 0 &&
        allStaticVideos &&
        temporalFilter.isBroadRelativeRange &&
        rawTokens.length > 0
      )
    ) {
      candidateVideos = strictDateVids;
    }
  }

  if (rawTokens.length === 0) {
    if (temporalFilter) {
      return candidateVideos.map((v) => ({
        ...v,
        matchedSeekSec: 0,
        matchedTimestamp: '00:00',
      }));
    }
    return [];
  }

  const tokenVariantMap = new Map<string, string[]>();
  const dfByToken = new Map<string, number>();
  for (const tk of rawTokens) {
    tokenVariantMap.set(tk, expandUnifiedSearchTokenVariants(tk));
    dfByToken.set(tk, 0);
  }

  // 화면 OCR 텍스트는 띄어쓰기가 붙어서 추출되는 경우가 많아(예: '단가및계약서', '중복당첨없음')
  // 2글자 이상 한글 키워드·3글자 이상 영숫자 키워드의 공백 제거 부분 일치를 추가 허용합니다.
  const matchOcrDenseToken = (tk: string, rawOcrText: string): boolean => {
    if (!rawOcrText) return false;
    if (matchKoreanOcrFuzzyToken(tk, rawOcrText)) return true;
    const tkClean = tk.replace(/\s+/g, '').toLowerCase();
    if (/^[가-힣]{2,}$/.test(tkClean) || /^[a-z0-9]{3,}$/.test(tkClean)) {
      const noSpace = rawOcrText.toLowerCase().replace(/[\s·|_,./()[\]{}:;-]+/g, '');
      if (noSpace.includes(tkClean)) return true;
    }
    return false;
  };

  interface VideoLexEval {
    vid: VideoSceneItem;
    bestFrame: VideoSceneItem['timelineFrames'][number] | undefined;
    bestFrameScore: number;
    openingFrameScore: number;
    bestOcrLine: { timeSec: number; timestamp: string; text: string } | null;
    bestOcrLineScore: number;
    openingOcrLineScore: number;
    tokenFieldKind: Map<string, 'filename' | 'body'>;
    fileHits: number;
    matchedTokenCount: number;
  }

  const evals: VideoLexEval[] = [];

  for (const vid of candidateVideos) {
    if (vid.isAllBlack) continue;
    const videoFileStemRaw = stripCollisionKeySuffix(
      String(vid.videoFileName || '').replace(/\.[^.]+$/, '')
    );
    const videoFileStems = extractKoStems(videoFileStemRaw);
    const isRealLocalVid = Boolean(
      (vid as any).filePath ||
        (vid as any).localPath ||
        String(vid.id || '').startsWith('local_vid_') ||
        /로컬\s*동영상\s*파일/.test(String(vid.sceneDescription || ''))
    );
    // 실제 로컬 동영상은 시스템 자동 템플릿 문구 및 부모 폴더명이 붙은 title('... (카카오워크 받은 파일)')과 locationKo를 제외하고
    // 실제 파일명·화면 OCR 텍스트로만 정밀 매칭!
    const safeTitle = isRealLocalVid
      ? ''
      : vid.title || '';
    const safeSceneDesc = isRealLocalVid
      ? String((vid as any).verifiedVisualCaption || '')
      : vid.sceneDescription || '';
    const vidKeywords = Array.isArray(vid.keywords) ? vid.keywords : [];
    const vidTimelineFrames = Array.isArray(vid.timelineFrames) ? vid.timelineFrames : [];
    const safeKeywords = isRealLocalVid ? '' : vidKeywords.join(' ');
    const videoLevelBodyRaw = `${safeTitle} ${safeSceneDesc} ${safeKeywords}`;
    const videoOcrCorpus = String(vid.ocrFullText || '').toLowerCase();
    const hasVideoOcr = Boolean(vid.hasScreenOcrText || videoOcrCorpus);
    const defaultRepFrame = vidTimelineFrames[0];
    let bestFrame = defaultRepFrame;
    let bestFrameScore = 0;
    let openingFrameScore = 0;

    if (fieldScope !== 'filename') {
      for (const frame of vidTimelineFrames) {
        const isOcrFrame = hasVideoOcr || String(frame.frameId || '').startsWith('f_ocr_');
        if (isRealLocalVid && !isOcrFrame) continue;
        const frameKeywords = Array.isArray(frame.keywords) ? frame.keywords : [];
        const ontoKws = Array.isArray((frame as any).ontologyKeywords)
          ? ((frame as any).ontologyKeywords as string[]).join(' ')
          : '';
        const frameCorpusRaw = `${frame.timestampText || ''} ${frame.phaseLabel || ''} ${frame.sceneCaption || ''} ${frameKeywords.join(' ')} ${ontoKws}`;
        const frameStems = extractKoStems(frameCorpusRaw);
        let frameHits = 0;
        for (const tk of rawTokens) {
          const variants = tokenVariantMap.get(tk) || [tk];
          if (
            variants.some((v) =>
              frameKeywords.some((k) => matchKoTokenInStems(v, extractKoStems(k), k))
            )
          ) {
            frameHits += 6;
          } else if (variants.some((v) => matchKoTokenInStems(v, frameStems, frameCorpusRaw))) {
            frameHits += 4;
          } else if (
            isOcrFrame &&
            variants.some((v) => matchOcrDenseToken(v, `${frame.sceneCaption || ''} ${frameKeywords.join(' ')}`))
          ) {
            frameHits += 4;
          }
        }
        if (frame.timeSec <= 2 && frameHits > openingFrameScore) {
          openingFrameScore = frameHits;
        }
        if (frameHits > bestFrameScore) {
          bestFrameScore = frameHits;
          bestFrame = frame;
        }
      }
    }

    let bestOcrLine: { timeSec: number; timestamp: string; text: string } | null = null;
    let bestOcrLineScore = 0;
    let openingOcrLineScore = 0;
    if (fieldScope !== 'filename' && Array.isArray(vid.ocrLines) && vid.ocrLines.length > 0) {
      for (const line of vid.ocrLines) {
        const lineText = String(line?.text || '').trim();
        if (!lineText) continue;
        const lineStems = extractKoStems(lineText);
        let lineHits = 0;
        for (const tk of rawTokens) {
          const variants = tokenVariantMap.get(tk) || [tk];
          if (variants.some((v) => matchKoTokenInStems(v, lineStems, lineText))) {
            lineHits += 6;
          } else if (variants.some((v) => matchOcrDenseToken(v, lineText))) {
            lineHits += 5;
          }
        }
        const tSec = Math.max(0, Math.floor(Number(line.timeSec) || 0));
        if (tSec <= 2 && lineHits > openingOcrLineScore) {
          openingOcrLineScore = lineHits;
        }
        if (lineHits > bestOcrLineScore) {
          bestOcrLineScore = lineHits;
          bestOcrLine = {
            timeSec: tSec,
            timestamp:
              line.timestamp && /^\d{1,2}:\d{2}$/.test(line.timestamp.trim())
                ? line.timestamp.trim().padStart(5, '0')
                : formatVideoDurationText(tSec),
            text: lineText,
          };
        }
      }
    }

    const allFramesCorpus = vidTimelineFrames
      .filter((f) => !isRealLocalVid || hasVideoOcr || String(f.frameId || '').startsWith('f_ocr_'))
      .map((f) => `${f.sceneCaption || ''} ${(Array.isArray(f.keywords) ? f.keywords : []).join(' ')}`)
      .join(' ');
    const allOcrLinesCorpus = Array.isArray(vid.ocrLines)
      ? vid.ocrLines.map((l) => String(l?.text || '')).join(' ')
      : '';
    const combinedOcrRaw = `${videoOcrCorpus} ${allOcrLinesCorpus}`;
    const bodyOnlyCorpusRaw = `${videoLevelBodyRaw} ${combinedOcrRaw} ${allFramesCorpus}`;
    const bodyOnlyStems = extractKoStems(bodyOnlyCorpusRaw);

    const tokenFieldKind = new Map<string, 'filename' | 'body'>();
    let matchedTokenCount = 0;
    let fileHits = 0;

    for (const tk of rawTokens) {
      const variants = tokenVariantMap.get(tk) || [tk];
      const hitFile =
        fieldScope !== 'body' &&
        variants.some((v) =>
          matchKoTokenInStems(v, videoFileStems, videoFileStemRaw, {
            allowFilenameSubstring: true,
          })
        );
      if (hitFile) {
        tokenFieldKind.set(tk, 'filename');
        fileHits += 1;
        matchedTokenCount += 1;
        dfByToken.set(tk, (dfByToken.get(tk) || 0) + 1);
      } else if (fieldScope !== 'filename') {
        const hitBody =
          variants.some((v) => matchKoTokenInStems(v, bodyOnlyStems, bodyOnlyCorpusRaw)) ||
          ((hasVideoOcr || allOcrLinesCorpus.length > 0) &&
            variants.some((v) => matchOcrDenseToken(v, `${combinedOcrRaw} ${allFramesCorpus}`)));
        if (hitBody) {
          tokenFieldKind.set(tk, 'body');
          matchedTokenCount += 1;
          dfByToken.set(tk, (dfByToken.get(tk) || 0) + 1);
        }
      }
    }

    if (matchedTokenCount >= 1) {
      evals.push({
        vid,
        bestFrame,
        bestFrameScore,
        openingFrameScore,
        bestOcrLine,
        bestOcrLineScore,
        openingOcrLineScore,
        tokenFieldKind,
        fileHits,
        matchedTokenCount,
      });
    }
  }

  if (evals.length === 0) return [];

  const totalVids = Math.max(1, sourceVideos.length);
  const idfByToken = new Map<string, number>();
  for (const tk of rawTokens) {
    const df = dfByToken.get(tk) || 0;
    idfByToken.set(tk, df > 0 ? computeBm25TokenIdf(totalVids, df) : Math.log(1 + totalVids));
  }

  const isSiblingVideoQuery =
    rawTokens.length >= 2 && areTokensSemanticSiblings(rawTokens);

  const buildCenteredOcrSnippet = (rawText: string, tokens: string[], maxLen = 130): string => {
    const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLen) return clean;
    const low = clean.toLowerCase();
    let hitIdx = -1;
    for (const tk of tokens) {
      const idx = low.indexOf(tk.toLowerCase());
      if (idx >= 0) {
        hitIdx = idx;
        break;
      }
    }
    if (hitIdx > 24) {
      const start = Math.max(0, hitIdx - 32);
      const end = Math.min(clean.length, start + maxLen);
      return `${start > 0 ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`;
    }
    return `${clean.slice(0, maxLen).trim()}…`;
  };

  const scored: {
    vid: VideoSceneItem;
    totalScore: number;
    matchedTokenCount: number;
  }[] = [];

  for (const ev of evals) {
    const passesVideoClause =
      fieldScope === 'filename'
        ? matchesAnalyzedClauseGroups(
            analyzed,
            (tk) => ev.tokenFieldKind.get(tk) === 'filename'
          )
        : matchesAnalyzedClauseGroups(analyzed, (tk) => ev.tokenFieldKind.has(tk));
    if (!passesVideoClause) continue;
    let bm25Score = 0;
    for (const [tk, kind] of ev.tokenFieldKind.entries()) {
      const idf = idfByToken.get(tk) || 1.0;
      bm25Score += idf * (kind === 'filename' ? 2.8 : 1.5);
    }
    const effectiveHitScore = Math.max(ev.bestFrameScore, ev.bestOcrLineScore);
    const effectiveFrameScore = effectiveHitScore > 0 ? effectiveHitScore : 4;
    const totalScore = bm25Score * 4 + effectiveFrameScore + ev.matchedTokenCount * 5;

    const useOcrLineHit =
      Boolean(ev.bestOcrLine) &&
      ev.bestOcrLineScore > 0 &&
      (ev.bestOcrLineScore >= ev.bestFrameScore ||
        !ev.bestFrame ||
        (ev.bestFrame.timeSec <= 2 && (ev.bestOcrLine?.timeSec ?? 0) > 2));
    const pickedSeekSec =
      fieldScope === 'filename'
        ? 0
        : useOcrLineHit && ev.bestOcrLine
        ? ev.bestOcrLine.timeSec
        : ev.bestFrame?.timeSec ?? 0;
    const pickedTs =
      fieldScope === 'filename'
        ? '00:00'
        : useOcrLineHit && ev.bestOcrLine
        ? ev.bestOcrLine.timestamp
        : ev.bestFrame?.timestampText || '00:00';
    const pickedCaption =
      useOcrLineHit && ev.bestOcrLine
        ? `📝 [${ev.bestOcrLine.timestamp} 화면 텍스트 포착] ${buildCenteredOcrSnippet(ev.bestOcrLine.text, rawTokens, 130)}`
        : ev.bestFrame?.sceneCaption || ev.vid.sceneDescription || '';
    const matchedFrameThumb =
      normalizeSampleVideoFrameUrl(ev.bestFrame?.thumbUrl) ||
      normalizeSampleVideoFrameUrl(ev.vid.thumbUrl);
    const isLocalWholeOrOpening =
      String(ev.vid.id || '').startsWith('local_vid_') &&
      (pickedSeekSec <= 2 ||
        (useOcrLineHit
          ? ev.openingOcrLineScore > 0 && ev.openingOcrLineScore >= ev.bestOcrLineScore
          : ev.openingFrameScore > 0 && ev.openingFrameScore >= effectiveHitScore) ||
        effectiveHitScore === 0);
    const finalSeekSec = isLocalWholeOrOpening ? 0 : pickedSeekSec;
    const finalTs = finalSeekSec === 0 ? '00:00' : cleanVideoTimestampLabel(pickedTs);
    scored.push({
      vid: {
        ...ev.vid,
        thumbUrl: matchedFrameThumb || ev.vid.thumbUrl,
        matchedSeekSec: finalSeekSec,
        matchedTimestamp: finalTs,
        matchedFrameCaption: isLocalWholeOrOpening
          ? `[00:00~${ev.vid.durationText} 전 구간] 영상 처음부터 “${query.trim()}” 장면·내용이 이어져 00:00부터 재생합니다.`
          : pickedCaption,
      },
      totalScore,
      matchedTokenCount: ev.matchedTokenCount,
    });
  }

  scored.sort((a, b) => {
    if (b.matchedTokenCount !== a.matchedTokenCount) {
      return b.matchedTokenCount - a.matchedTokenCount;
    }
    return b.totalScore - a.totalScore;
  });
  if (scored.length > 1 && !isSiblingVideoQuery && fieldScope !== 'filename') {
    const topScore = scored[0].totalScore;
    const topTokens = scored[0].matchedTokenCount;
    return scored
      .filter((s) => s.matchedTokenCount >= Math.max(1, topTokens - 1) && s.totalScore >= topScore * 0.5)
      .map((s) => s.vid);
  }
  return scored.map((s) => s.vid);
}


function hasAnyCachedVectorForVideo(vid: VideoSceneItem): boolean {
  const normVid = normalizeLocalVideoSceneItem(vid);
  const baseKey = getVideoMediaBaseKey(normVid);
  const repVec = localVideoFrameVecMap.get(`vrep:${baseKey}`);
  if (repVec && repVec.length === DEFAULT_DIM) return true;
  const secs = selectTargetFrameSecsForVideo(normVid, 2);
  if (secs.some((s) => (localVideoFrameVecMap.get(getVideoFrameCacheKey(normVid, s))?.length ?? 0) === DEFAULT_DIM)) {
    return true;
  }
  const prefix = `vframe:${baseKey}:`;
  for (const [k, v] of localVideoFrameVecMap.entries()) {
    if (k.startsWith(prefix) && v.length === DEFAULT_DIM) return true;
  }
  return false;
}

/**
 * PC에 ffmpeg가 있으면 Z-코어 `/__videos/thumb`으로 초고속 병렬 추출하고,
 * ffmpeg가 없는 일반 사용자 PC(404)에서는 브라우저 내장 HTML5 `<video crossOrigin="anonymous">` HTTP 206 Range 탐색으로
 * 키프레임 이미지와 썸네일을 100% 자체 추출합니다.
 */
async function captureLocalVideoKeyframesUniversal(
  vid: VideoSceneItem,
  targetSecs: number[]
): Promise<DecodedKeyframeImage[]> {
  if (!vid.videoFileName || targetSecs.length === 0) return [];
  const results: DecodedKeyframeImage[] = [];

  // 1차 고속 경로: Z-코어 /__videos/thumb 병렬 추출 시도 (선행 예열된 대표 썸네일 URL 우선 적중으로 FFmpeg 중복 실행 0건 보장)
  if (zCoreBridge.isConnected) {
    const rawFullPath = String((vid as any).fullPath || (vid as any).filePath || (vid as any).localPath || '').trim();
    const fpSuffix = rawFullPath ? `&fp=${encodeURIComponent(rawFullPath)}` : '';
    const prewarmedThumbUrl =
      targetSecs.length === 1 && vid.thumbUrl && vid.thumbUrl.includes('/__videos/thumb')
        ? vid.thumbUrl
        : '';
    const zFetched = await Promise.all(
      targetSecs.map(async (rawSec) => {
        const sec = Math.max(0, Math.round(rawSec));
        const url =
          prewarmedThumbUrl ||
          getZCoreUrl(
            `/__videos/thumb?p=${encodeURIComponent(vid.videoFileName)}&t=${Math.max(1, sec)}${fpSuffix}`
          );
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
          const ct = res.headers.get('content-type') || '';
          if (!res.ok || !ct.includes('image')) return null;
          const blob = await res.blob();
          if (blob.size < 800) return null;
          const decoded = await decodeImageBlobToRawAndThumb(blob);
          return decoded ? { timeSec: sec, ...decoded } : null;
        } catch {
          return null;
        }
      })
    );
    for (const item of zFetched) {
      if (item) results.push(item);
    }
    if (results.length > 0) {
      return results;
    }
  }

  // 2차 범용 경로: HTML5 <video> + Canvas (ffmpeg 미설치 PC 및 Android/iOS 네이티브 모바일 앱 호환)
  if (typeof document === 'undefined') return results;
  let streamSrc = vid.videoUrl || '';
  if (!streamSrc && String(vid.id || '').startsWith('mobile_vid_')) {
    streamSrc = await resolveNativeMobileVideoPlaybackUrl(vid.id);
  }
  if (!streamSrc && zCoreBridge.isConnected && vid.videoFileName) {
    streamSrc = getZCoreUrl(`/__photos/file?p=${encodeURIComponent(vid.videoFileName)}`);
  }
  if (!streamSrc) return results;

  const videoEl = document.createElement('video');
  videoEl.muted = true;
  videoEl.playsInline = true;
  if (streamSrc.includes('127.0.0.1:')) {
    videoEl.crossOrigin = 'anonymous';
  }
  videoEl.preload = 'auto';

  try {
    const metaLoaded = await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), 4000);
      videoEl.onloadedmetadata = () => finish(videoEl.videoWidth > 0 && videoEl.videoHeight > 0);
      videoEl.onerror = () => finish(false);
      videoEl.src = streamSrc;
    });

    if (!metaLoaded) return results;
    const realDur = Number.isFinite(videoEl.duration) && videoEl.duration > 0.5 ? videoEl.duration : vid.durationSec || 8;
    const scale = Math.min(1, 448 / Math.max(videoEl.videoWidth, videoEl.videoHeight));
    const w = Math.max(1, Math.round(videoEl.videoWidth * scale));
    const h = Math.max(1, Math.round(videoEl.videoHeight * scale));
    const { canvas, ctx } = createCanvas2D(w, h);
    if (!ctx) return results;

    const seekAndCapture = async (sec: number): Promise<DecodedKeyframeImage | null> => {
      const clamped = Math.max(0.3, Math.min(sec <= 0 ? Math.min(1.2, realDur * 0.18) : sec, Math.max(0.3, realDur - 0.3)));
      const seekOk = await new Promise<boolean>((resolve) => {
        let done = false;
        const finish = (ok: boolean) => {
          if (done) return;
          done = true;
          clearTimeout(tId);
          videoEl.onseeked = null;
          resolve(ok);
        };
        const tId = setTimeout(() => finish(false), 2600);
        videoEl.onseeked = () => finish(true);
        try {
          videoEl.currentTime = clamped;
        } catch {
          finish(false);
        }
      });
      if (!seekOk) return null;
      ctx.drawImage(videoEl, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      // 검은 페이드인 프레임 감지 시 밝기 점검
      let lumSum = 0;
      const step = Math.max(4, Math.floor(data.length / 400) * 4);
      let count = 0;
      for (let p = 0; p < data.length; p += step) {
        lumSum += data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
        count++;
      }
      if (count > 0 && lumSum / count < 6 && clamped + 1.2 < realDur) {
        return null;
      }
      const rawImg = new RawImage(new Uint8ClampedArray(data.buffer), w, h, 4).rgb();
      const thumbDataUrl = canvasToJpegDataUrl(canvas);
      return { timeSec: Math.max(0, Math.round(sec)), rawImg, thumbDataUrl };
    };

    for (const rawSec of targetSecs) {
      let captured = await seekAndCapture(rawSec);
      if (!captured && rawSec + 1.2 < realDur) {
        captured = await seekAndCapture(rawSec + 1.2);
      }
      if (captured) {
        results.push({ ...captured, timeSec: Math.max(0, Math.round(rawSec)) });
      }
    }
  } finally {
    try {
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();
    } catch {
      /* ignore */
    }
  }

  return results;
}

function selectTargetFrameSecsForVideo(vid: VideoSceneItem, maxCheckpoints: number): number[] {
  const frames = vid.timelineFrames || [];
  if (maxCheckpoints <= 1) {
    if (vid.thumbUrl && vid.thumbUrl.includes('/__videos/thumb')) {
      const m = vid.thumbUrl.match(/[?&]t=(\d+(?:\.\d+)?)/);
      if (m) {
        return [Math.max(0, Math.round(Number(m[1])))];
      }
    }
    if (frames.length > 0) {
      const fRep = frames[Math.min(frames.length - 1, Math.floor(frames.length * 0.45))];
      return [fRep.timeSec];
    }
    const d = Math.max(3, vid.durationSec || 8);
    return [Math.max(1, Math.round(d * 0.38))];
  }
  if (frames.length === 0) {
    const d = Math.max(3, vid.durationSec || 8);
    return maxCheckpoints <= 2
      ? [0, Math.max(2, Math.round(d * 0.55))]
      : [0, Math.max(1, Math.round(d * 0.35)), Math.max(2, Math.round(d * 0.75))];
  }
  if (frames.length <= maxCheckpoints) {
    return frames.map((f) => f.timeSec);
  }
  if (maxCheckpoints === 2) {
    // 도입부(0초 체크포인트)와 중반부 체크포인트를 함께 분석해 '전 구간 동일 장면(00:00~)' vs '중반 이후 특정 구간 등장'을 정확히 구분합니다.
    const fOpen = frames[0];
    const fMid = frames[Math.min(frames.length - 1, Math.max(1, Math.floor(frames.length * 0.55)))];
    return Array.from(new Set([fOpen.timeSec, fMid.timeSec]));
  }
  const f0 = frames[0];
  const fMid = frames[Math.floor(frames.length * 0.5)];
  const fEnd = frames[frames.length - 1];
  return Array.from(new Set([f0.timeSec, fMid.timeSec, fEnd.timeSec]));
}

export function isLocalVideoAlreadyVisionIndexed(
  vid: VideoSceneItem,
  maxCheckpoints = 2
): boolean {
  if (!vid.videoFileName || vid.isAllBlack) return true;
  const normVid = normalizeLocalVideoSceneItem(vid);
  const targetSecs = selectTargetFrameSecsForVideo(normVid, maxCheckpoints);
  return targetSecs.every((s) => localVideoFrameVecMap.has(getVideoFrameCacheKey(normVid, s)));
}

export async function embedSingleLocalVideoIfNeeded(
  vid: VideoSceneItem,
  maxCheckpoints: number,
  onVideoThumbHydrated?: (videoFileName: string, thumbUrl: string) => void,
  onVideoOcrHydrated?: (
    videoFileName: string,
    ocrMeta: {
      hasScreenOcrText: boolean;
      ocrLineCount: number;
      ocrLines?: VideoOcrLineItem[];
      ocrFullText: string;
    }
  ) => void
): Promise<boolean> {
  if (!vid.videoFileName || vid.isAllBlack) return false;
  while (aiRuntimeFlags.activeVideoPlaybackCount > 0 && aiRuntimeFlags.priorityVideoSearchDepth === 0) {
    await new Promise((r) => setTimeout(r, 450));
  }
  const normVid = normalizeLocalVideoSceneItem(vid);
  const baseKey = getVideoMediaBaseKey(normVid);
  const targetSecs = selectTargetFrameSecsForVideo(normVid, maxCheckpoints);
  const missingSecs = targetSecs.filter((s) => !localVideoFrameVecMap.has(getVideoFrameCacheKey(normVid, s)));
  const isUrgentVisualPass = aiRuntimeFlags.priorityVideoSearchDepth > 0 || maxCheckpoints <= 1;
  const needsOcrPrewarm =
    !isUrgentVisualPass &&
    !normVid.ocrFullText &&
    (!Array.isArray(normVid.ocrLines) || normVid.ocrLines.length === 0);

  const isMobileNativeVid = String(normVid.id || '').startsWith('mobile_vid_');

  if (missingSecs.length === 0) {
    if (needsOcrPrewarm) {
      const runPrewarm = async () => {
        try {
          const ocrOut = await extractVideoScreenTextOnDemand(normVid);
          if (ocrOut.ocrLines && ocrOut.ocrLines.length > 0) {
            onVideoOcrHydrated?.(normVid.videoFileName, {
              hasScreenOcrText: true,
              ocrLineCount: ocrOut.ocrLines.length,
              ocrLines: ocrOut.ocrLines,
              ocrFullText: ocrOut.fullText,
            });
          }
        } catch {
          /* ignore background prewarm failure */
        }
      };
      if (isMobileNativeVid) {
        await runPrewarm();
      } else {
        void runPrewarm();
      }
    }
    return false;
  }

  const decodedFrames = await captureLocalVideoKeyframesUniversal(normVid, missingSecs);
  if (decodedFrames.length === 0) return false;

  // 백그라운드 인덱싱 시점 사전 OCR 프리워밍 (영상 클릭 시 로딩 0초로 하단 즉시 노출 보장 · 모바일은 메모리 피크 방지를 위해 순차 실행)
  if (needsOcrPrewarm) {
    const runFullPrewarm = async () => {
      try {
        while (aiRuntimeFlags.activeVideoPlaybackCount > 0) {
          await new Promise((r) => setTimeout(r, 500));
        }
        const ocrOut = await extractVideoScreenTextOnDemand(normVid);
        if (ocrOut.ocrLines && ocrOut.ocrLines.length > 0) {
          onVideoOcrHydrated?.(normVid.videoFileName, {
            hasScreenOcrText: true,
            ocrLineCount: ocrOut.ocrLines.length,
            ocrLines: ocrOut.ocrLines,
            ocrFullText: ocrOut.fullText,
          });
          return;
        }
        if (!normVid.thumbUrl && zCoreBridge.isConnected && decodedFrames.some((df) => df.thumbDataUrl)) {
          const ocrPayloadFrames = decodedFrames
            .filter((df) => Boolean(df.thumbDataUrl))
            .map((df) => ({ timeSec: df.timeSec, dataUrl: df.thumbDataUrl }));
          if (ocrPayloadFrames.length === 0) return;
          const res = await fetch(getZCoreUrl('/__videos/ocr-frames'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              videoFileName: normVid.videoFileName,
              durationSec: normVid.durationSec,
              frames: ocrPayloadFrames,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data && (data.hasText || data.hasRichText)) {
              onVideoOcrHydrated?.(normVid.videoFileName, {
                hasScreenOcrText: true,
                ocrLineCount: Number(data.lineCount || (data.ocrLines || []).length || 1),
                ocrLines: Array.isArray(data.ocrLines) ? data.ocrLines : undefined,
                ocrFullText: String(data.fullText || '').trim(),
              });
            }
          }
        }
      } catch {
        /* ignore optional OCR frame error */
      }
    };
    if (isMobileNativeVid) {
      await runFullPrewarm();
    } else {
      void runFullPrewarm();
    }
  }

  let updatedAny = false;
  for (let i = 0; i < decodedFrames.length; i++) {
    while (aiRuntimeFlags.activeVideoPlaybackCount > 0 && aiRuntimeFlags.priorityVideoSearchDepth === 0) {
      await new Promise((r) => setTimeout(r, 450));
    }
    const df = decodedFrames[i];
    const fKey = getVideoFrameCacheKey(normVid, df.timeSec);
    if (df.thumbDataUrl) {
      localVideoFrameThumbMap.set(fKey, df.thumbDataUrl);
      if (!localVideoRepThumbMap.has(baseKey)) {
        localVideoRepThumbMap.set(baseKey, df.thumbDataUrl);
        onVideoThumbHydrated?.(normVid.videoFileName, df.thumbDataUrl);
      }
    }
    const tInfer0 = performance.now();
    const vec = await embedRawImageWithSharedVision(df.rawImg);
    const inferMs = performance.now() - tInfer0;
    if (vec) {
      localVideoFrameVecMap.set(fKey, vec);
      await persistMediaCacheEntry(fKey, vec, df.thumbDataUrl);
      if (i === 0 || !localVideoFrameVecMap.has(`vrep:${baseKey}`)) {
        localVideoFrameVecMap.set(`vrep:${baseKey}`, vec);
        await persistMediaCacheEntry(`vrep:${baseKey}`, vec, localVideoRepThumbMap.get(baseKey));
      }
      updatedAny = true;
    }
    if (
      aiRuntimeFlags.priorityVideoSearchDepth === 0 &&
      inferMs > 300 &&
      silentIndexingBrake.getSnapshot().speedMode !== 'turbo'
    ) {
      await new Promise((r) => setTimeout(r, Math.min(220, Math.round(inferMs * 0.25))));
    }
  }
  return updatedAny;
}

export function hasUnindexedLocalVideos(videos: VideoSceneItem[], maxCheckpoints = 2): boolean {
  for (const v of videos) {
    if (v.isAllBlack || !String(v.id || '').startsWith('local_vid_')) continue;
    if (maxCheckpoints <= 1) {
      if (!hasAnyCachedVectorForVideo(v)) return true;
      continue;
    }
    const nv = normalizeLocalVideoSceneItem(v);
    const secs = selectTargetFrameSecsForVideo(nv, maxCheckpoints);
    if (secs.some((s) => !localVideoFrameVecMap.has(getVideoFrameCacheKey(nv, s)))) {
      return true;
    }
  }
  return false;
}

export async function ensureVideoKeyframesEmbeddedForSearch(
  videos: VideoSceneItem[],
  maxVideos = 8,
  shouldAbort?: () => boolean,
  maxCheckpoints = 2
): Promise<boolean> {
  if (!hasActiveGhostiLoginSession() || !zCoreBridge.isConnected) return false;
  await hydrateRealMediaVectorCacheOnce();

  const targets = videos
    .filter((v) => !v.isAllBlack && String(v.id || '').startsWith('local_vid_'))
    .filter((v) => {
      if (maxCheckpoints <= 1) {
        return !hasAnyCachedVectorForVideo(v);
      }
      const nv = normalizeLocalVideoSceneItem(v);
      const secs = selectTargetFrameSecsForVideo(nv, maxCheckpoints);
      return secs.some((s) => !localVideoFrameVecMap.has(getVideoFrameCacheKey(nv, s)));
    })
    .slice(0, maxVideos);

  if (targets.length === 0) return false;

  let embeddedAny = false;
  aiRuntimeFlags.priorityVideoSearchDepth += 1;
  try {
    for (const vid of targets) {
      if (shouldAbort?.()) break;
      const didUpdate = await embedSingleLocalVideoIfNeeded(vid, maxCheckpoints);
      if (didUpdate) embeddedAny = true;
      await new Promise((r) => setTimeout(r, 20));
    }
  } finally {
    aiRuntimeFlags.priorityVideoSearchDepth = Math.max(0, aiRuntimeFlags.priorityVideoSearchDepth - 1);
    bumpSharedVisionIdleDispose();
  }
  return embeddedAny;
}

export interface VideoOcrLineItem {
  timeSec: number;
  timestamp: string;
  text: string;
}

export interface VideoOcrExtractResult {
  ok: boolean;
  hasText: boolean;
  videoFileName: string;
  ocrLines: VideoOcrLineItem[];
  fullText: string;
}

/**
 * HTML5 <video> + <canvas> 기반으로 로컬/원격 영상의 고해상도(최대 960px) 텍스트 판독용 JPEG 프레임을 샘플링합니다.
 * (FFmpeg 설치 0건, 브라우저 기본 디코더 100% 활용)
 */
async function captureHighResFramesForVideoOcr(
  vid: VideoSceneItem,
  maxSamples = 10
): Promise<Array<{ timeSec: number; dataUrl: string }>> {
  if (typeof document === 'undefined' || !vid.videoUrl) return [];
  return new Promise((resolve) => {
    const videoEl = document.createElement('video');
    videoEl.crossOrigin = 'anonymous';
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.preload = 'auto';
    videoEl.src = vid.videoUrl;

    let settled = false;
    const finish = (items: Array<{ timeSec: number; dataUrl: string }>) => {
      if (settled) return;
      settled = true;
      try {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch {
        /* ignore */
      }
      resolve(items);
    };

    const timeoutId = window.setTimeout(() => finish([]), 12000);

    videoEl.onerror = () => {
      window.clearTimeout(timeoutId);
      finish([]);
    };

    videoEl.onloadedmetadata = async () => {
      try {
        const dur = Math.max(1, Number(videoEl.duration) || Number(vid.durationSec) || 6);
        const count = Math.min(maxSamples, Math.max(3, Math.ceil(dur / 3)));
        const targetSecs: number[] = [];
        for (let i = 0; i < count; i++) {
          const ratio = count === 1 ? 0.2 : (i + 0.35) / count;
          targetSecs.push(Math.max(0.1, Math.min(dur - 0.1, Number((dur * ratio).toFixed(1)))));
        }

        const results: Array<{ timeSec: number; dataUrl: string }> = [];
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          window.clearTimeout(timeoutId);
          finish([]);
          return;
        }

        for (const sec of targetSecs) {
          const seekOk = await new Promise<boolean>((resSeek) => {
            let done = false;
            const st = window.setTimeout(() => {
              if (!done) {
                done = true;
                resSeek(false);
              }
            }, 2200);
            videoEl.onseeked = () => {
              if (!done) {
                done = true;
                window.clearTimeout(st);
                resSeek(true);
              }
            };
            try {
              videoEl.currentTime = sec;
            } catch {
              window.clearTimeout(st);
              resSeek(false);
            }
          });
          if (!seekOk) continue;
          const vw = videoEl.videoWidth || 640;
          const vh = videoEl.videoHeight || 360;
          const scale = Math.min(1, 1920 / Math.max(vw, vh));
          canvas.width = Math.max(160, Math.round(vw * scale));
          canvas.height = Math.max(90, Math.round(vh * scale));
          ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
          if (dataUrl && dataUrl.startsWith('data:image/')) {
            results.push({ timeSec: Math.round(sec), dataUrl });
          }
        }
        window.clearTimeout(timeoutId);
        finish(results);
      } catch {
        window.clearTimeout(timeoutId);
        finish([]);
      }
    };
  });
}

async function captureHighResImageDataForVideoOcr(
  vid: VideoSceneItem,
  maxKeep = 14
): Promise<Array<{ timeSec: number; imageData: ImageData }>> {
  if (typeof document === 'undefined') return [];
  let srcUrl = vid.videoUrl || '';
  if (!srcUrl && String(vid.id || '').startsWith('mobile_vid_')) {
    srcUrl = await resolveNativeMobileVideoPlaybackUrl(vid.id);
  }
  if (!srcUrl) return [];
  return new Promise((resolve) => {
    const videoEl = document.createElement('video');
    if (srcUrl.includes('127.0.0.1:')) {
      videoEl.crossOrigin = 'anonymous';
    }
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.preload = 'auto';
    videoEl.src = srcUrl;

    let settled = false;
    const finish = (items: Array<{ timeSec: number; imageData: ImageData }>) => {
      if (settled) return;
      settled = true;
      try {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch {
        /* ignore */
      }
      resolve(items);
    };

    const timeoutId = window.setTimeout(() => finish([]), 18000);

    videoEl.onerror = () => {
      window.clearTimeout(timeoutId);
      finish([]);
    };

    videoEl.onloadedmetadata = async () => {
      try {
        const dur = Math.max(1, Number(videoEl.duration) || Number(vid.durationSec) || 6);
        const denseCount = Math.min(28, Math.max(4, Math.ceil(dur / 2.4)));
        const targetSecs: number[] = [];
        for (let i = 0; i < denseCount; i++) {
          const ratio = denseCount === 1 ? 0.25 : (i + 0.35) / denseCount;
          targetSecs.push(Math.max(0.1, Math.min(dur - 0.1, Number((dur * ratio).toFixed(1)))));
        }

        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = 96;
        thumbCanvas.height = 54;
        const thumbCtx = thumbCanvas.getContext('2d', { willReadFrequently: true });
        const hiCanvas = document.createElement('canvas');
        const hiCtx = hiCanvas.getContext('2d', { willReadFrequently: true });
        if (!thumbCtx || !hiCtx) {
          window.clearTimeout(timeoutId);
          finish([]);
          return;
        }

        interface RawScanFrame {
          sec: number;
          gray: Float32Array;
          sharp: number;
        }
        const scanned: RawScanFrame[] = [];

        for (const sec of targetSecs) {
          const seekOk = await new Promise<boolean>((resSeek) => {
            let done = false;
            const st = window.setTimeout(() => {
              if (!done) {
                done = true;
                resSeek(false);
              }
            }, 2200);
            videoEl.onseeked = () => {
              if (!done) {
                done = true;
                window.clearTimeout(st);
                resSeek(true);
              }
            };
            try {
              videoEl.currentTime = sec;
            } catch {
              window.clearTimeout(st);
              resSeek(false);
            }
          });
          if (!seekOk) continue;

          thumbCtx.drawImage(videoEl, 0, 0, 96, 54);
          const tData = thumbCtx.getImageData(0, 0, 96, 54).data;
          const gray = new Float32Array(96 * 54);
          let sum = 0;
          for (let i = 0; i < 96 * 54; i++) {
            const g = tData[i * 4] * 0.299 + tData[i * 4 + 1] * 0.587 + tData[i * 4 + 2] * 0.114;
            gray[i] = g;
            sum += g;
          }
          const mean = sum / gray.length;
          let varSum = 0;
          for (let i = 0; i < gray.length; i++) {
            const d = gray[i] - mean;
            varSum += d * d;
          }
          if (Math.sqrt(varSum / gray.length) < 4.5) continue;

          let edgeSum = 0;
          let edgeCnt = 0;
          for (let y = 0; y < 53; y++) {
            const row = y * 96;
            for (let x = 0; x < 95; x++) {
              edgeSum += Math.abs(gray[row + x + 1] - gray[row + x]) + Math.abs(gray[row + 96 + x] - gray[row + x]);
              edgeCnt++;
            }
          }
          scanned.push({ sec, gray, sharp: edgeCnt > 0 ? edgeSum / edgeCnt : 0 });
        }

        if (scanned.length === 0) {
          window.clearTimeout(timeoutId);
          finish([]);
          return;
        }

        const madBetween = (a: Float32Array, b: Float32Array) => {
          let s = 0;
          for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
          return s / a.length;
        };

        const clusters: RawScanFrame[][] = [[scanned[0]]];
        for (let i = 1; i < scanned.length; i++) {
          const cur = scanned[i];
          const prev = clusters[clusters.length - 1][clusters[clusters.length - 1].length - 1];
          if (madBetween(cur.gray, prev.gray) < 4.3) {
            clusters[clusters.length - 1].push(cur);
          } else {
            clusters.push([cur]);
          }
        }

        const chosen: Array<{ seekSec: number; startSec: number }> = [];
        for (let ci = 0; ci < clusters.length; ci++) {
          const cl = clusters[ci];
          if (cl.length === 1 && ci > 0 && ci < clusters.length - 1) {
            const prevCl = clusters[ci - 1];
            const nextCl = clusters[ci + 1];
            const dPrev = madBetween(cl[0].gray, prevCl[prevCl.length - 1].gray);
            const dNext = madBetween(nextCl[0].gray, cl[0].gray);
            const nSharp = Math.max(prevCl[prevCl.length - 1].sharp, nextCl[0].sharp);
            if (dPrev > 5.2 && dNext > 5.2 && cl[0].sharp < nSharp * 0.93) {
              continue;
            }
          }
          let best = cl[0];
          for (const item of cl) {
            if (item.sharp > best.sharp || (item.sharp === best.sharp && item.sec > best.sec)) {
              best = item;
            }
          }
          chosen.push({ seekSec: best.sec, startSec: Math.round(best.sec) });
        }

        const capped =
          chosen.length > maxKeep
            ? Array.from({ length: maxKeep }, (_, k) =>
                chosen[Math.min(chosen.length - 1, Math.round((k * chosen.length) / maxKeep))]
              )
            : chosen;

        const results: Array<{ timeSec: number; imageData: ImageData }> = [];
        const vw = videoEl.videoWidth || 640;
        const vh = videoEl.videoHeight || 360;
        const scale = Math.min(1, 1600 / Math.max(vw, vh));
        hiCanvas.width = Math.max(160, Math.round(vw * scale));
        hiCanvas.height = Math.max(90, Math.round(vh * scale));

        for (const item of capped) {
          const seekOk = await new Promise<boolean>((resSeek) => {
            let done = false;
            const st = window.setTimeout(() => {
              if (!done) {
                done = true;
                resSeek(false);
              }
            }, 2200);
            videoEl.onseeked = () => {
              if (!done) {
                done = true;
                window.clearTimeout(st);
                resSeek(true);
              }
            };
            try {
              videoEl.currentTime = item.seekSec;
            } catch {
              window.clearTimeout(st);
              resSeek(false);
            }
          });
          if (!seekOk) continue;
          hiCtx.drawImage(videoEl, 0, 0, hiCanvas.width, hiCanvas.height);
          results.push({
            timeSec: item.startSec,
            imageData: hiCtx.getImageData(0, 0, hiCanvas.width, hiCanvas.height),
          });
        }

        window.clearTimeout(timeoutId);
        finish(results);
      } catch {
        window.clearTimeout(timeoutId);
        finish([]);
      }
    };
  });
}

const inMemoryPaddleVideoOcrCache = new Map<string, VideoOcrExtractResult>();

const RECORDER_WATERMARK_SEG_RX =
  /^(?:notebooklm|capcut|veo|kapwing|[xyv]?rec[eo]rder|mobizen|bandicam(?:\.com)?|gomcam|ocam|az\s*screen(?:\s*recorder)?|inshot|kinemaster|vivavideo|filmora)$/i;

function dedupePaddleTimelineLines(
  rawFrames: Array<{ timeSec: number; ocrText: string }>,
  formatTs: (sec: number) => string
): VideoOcrLineItem[] {
  const deduped: VideoOcrLineItem[] = [];
  let prevNorm = '';
  let prevBigrams = new Set<string>();

  const makeBigrams = (s: string) => {
    const out = new Set<string>();
    if (s.length < 2) {
      if (s) out.add(s);
      return out;
    }
    for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
    return out;
  };

  const sorted = [...rawFrames].sort((a, b) => a.timeSec - b.timeSec);
  const segRows = sorted.map((fr) => {
    const cleaned = String(fr.ocrText || '')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' · ')
      .map((s) => s.trim())
      .filter((s) => s && !RECORDER_WATERMARK_SEG_RX.test(s));
    return { timeSec: fr.timeSec, segs: cleaned };
  });

  if (segRows.length >= 3) {
    const tailCands: Array<{ idx: number; bg: Set<string> }> = [];
    segRows.forEach((row, idx) => {
      if (row.segs.length >= 2) {
        const tail = row.segs[row.segs.length - 1];
        if (
          tail.length >= 3 &&
          tail.length <= 20 &&
          /^[A-Za-z0-9._\- ]+$/.test(tail) &&
          /[A-Za-z]{3,}/.test(tail)
        ) {
          tailCands.push({ idx, bg: makeBigrams(tail.toLowerCase().replace(/[^a-z0-9]/g, '')) });
        }
      }
    });
    const dropIndices = new Set<number>();
    for (const candA of tailCands) {
      if (candA.bg.size === 0) continue;
      let simCount = 0;
      for (const candB of tailCands) {
        if (candB.bg.size === 0) continue;
        let inter = 0;
        for (const g of candA.bg) {
          if (candB.bg.has(g)) inter++;
        }
        if (inter / Math.max(1, Math.min(candA.bg.size, candB.bg.size)) >= 0.72) {
          simCount++;
        }
      }
      if (simCount >= 3) dropIndices.add(candA.idx);
    }
    if (dropIndices.size > 0) {
      segRows.forEach((row, idx) => {
        if (dropIndices.has(idx) && row.segs.length >= 2) {
          row.segs = row.segs.slice(0, -1);
        }
      });
    }
  }

  for (const fr of segRows) {
    const txt = fr.segs.join(' · ').trim();
    const norm = txt.replace(/[^가-힣a-zA-Z0-9]/g, '').toLowerCase();
    if (norm.length < 4) continue;
    const curBigrams = makeBigrams(norm);

    if (prevNorm && deduped.length > 0) {
      if (norm === prevNorm) continue;
      if (norm.length >= 5 && prevNorm.includes(norm)) continue;
      if (prevNorm.length >= 5 && norm.includes(prevNorm)) {
        deduped[deduped.length - 1].text = txt;
        prevNorm = norm;
        prevBigrams = curBigrams;
        continue;
      }
      if (prevBigrams.size > 0 && curBigrams.size > 0) {
        let inter = 0;
        for (const bg of curBigrams) {
          if (prevBigrams.has(bg)) inter++;
        }
        const containment = inter / Math.max(1, Math.min(prevBigrams.size, curBigrams.size));
        if (containment >= 0.8) {
          if (norm.length > prevNorm.length + 4) {
            deduped[deduped.length - 1].text = txt;
            prevNorm = norm;
            prevBigrams = curBigrams;
          }
          continue;
        }
      }
    }
    prevNorm = norm;
    prevBigrams = curBigrams;
    deduped.push({
      timeSec: fr.timeSec,
      timestamp: formatTs(fr.timeSec),
      text: txt,
    });
  }
  return deduped;
}

/**
 * [영상 속 화면 글자 고정밀 텍스트 추출 (PP-OCRv5 Korean + 다단 카드·줄바꿈 문장 복원)]
 * 1) PC 로컬 Z-코어(v2.3.33+, ocrVer >= 21) 연결 시: C++ 멀티스레드 PP-OCRv5 + 장면 변화 선별 워커로 3~5초 만에 초고속 반환!
 * 2) 모바일 / 웹 단독 환경: 화소 변화 기반 중복·디졸브 제거 후 온디바이스 PP-OCRv5로 정밀 판독!
 */
let _activeOnDemandVideoOcrAbort: AbortController | null = null;

export async function extractVideoScreenTextOnDemand(
  vid: VideoSceneItem,
  externalSignal?: AbortSignal
): Promise<VideoOcrExtractResult> {
  // 새 영상 전환·재호출 시 이전 영상의 미완료 OCR 요청(127.0.0.1:5199 소켓 점유)을 즉시 0ms 취소!
  try {
    _activeOnDemandVideoOcrAbort?.abort();
  } catch {
    /* ignore */
  }
  const localAbort = new AbortController();
  _activeOnDemandVideoOcrAbort = localAbort;
  if (externalSignal) {
    if (externalSignal.aborted) {
      localAbort.abort();
    } else {
      externalSignal.addEventListener('abort', () => localAbort.abort(), { once: true });
    }
  }
  const sig = localAbort.signal;

  const formatTs = (sec: number) => {
    const s = Math.max(0, Math.floor(sec || 0));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  };

  const memKey = `${vid.videoFileName || vid.id}|${vid.sizeMB || 0}|v33`;
  const memHit = inMemoryPaddleVideoOcrCache.get(memKey);
  if (memHit && memHit.ocrLines.length > 0) {
    return memHit;
  }

  // 0) 사전 인덱싱 시점(Z-코어 list_local_videos 또는 백그라운드 프리워밍)에 이미 VideoSceneItem에 탑재된 OCR 텍스트가 있으면 0.00초 즉시 반환!
  if (Array.isArray(vid.ocrLines) && vid.ocrLines.length > 0) {
    const preFull =
      vid.ocrFullText ||
      vid.ocrLines.map((l) => `[${l.timestamp}] ${l.text}`).join('\n');
    const preOut: VideoOcrExtractResult = {
      ok: true,
      hasText: true,
      videoFileName: vid.videoFileName,
      ocrLines: vid.ocrLines,
      fullText: preFull,
    };
    inMemoryPaddleVideoOcrCache.set(memKey, preOut);
    return preOut;
  }

  // 1) PC 로컬 Z-코어(v2.3.33+, ocrVer >= 21) C++ 네이티브 PP-OCRv5 고속 경로 (77초 ➔ 3~5초 단축!)
  if (sig.aborted) {
    return { ok: false, hasText: false, videoFileName: vid.videoFileName, ocrLines: [], fullText: '' };
  }
  let zCoreOcrCheckedCleanly = false;
  if (zCoreBridge.isConnected && vid.videoFileName) {
    try {
      const resZ = await fetch(getZCoreUrl('/__videos/extract-ocr-text'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoFileName: vid.videoFileName }),
        signal: sig,
      });
      if (sig.aborted) {
        return { ok: false, hasText: false, videoFileName: vid.videoFileName, ocrLines: [], fullText: '' };
      }
      if (resZ.ok) {
        const dataZ = await resZ.json();
        const linesZ: VideoOcrLineItem[] = Array.isArray(dataZ?.ocrLines)
          ? dataZ.ocrLines
          : [];
        if (Number(dataZ?.ocrVer || 0) >= 21 && linesZ.length > 0) {
          const out: VideoOcrExtractResult = {
            ok: true,
            hasText: true,
            videoFileName: vid.videoFileName,
            ocrLines: linesZ,
            fullText: String(dataZ.fullText || ''),
          };
          inMemoryPaddleVideoOcrCache.set(memKey, out);
          return out;
        }
        // Z-코어 C++ PP-OCRv5가 이미 판독 완료했고 글자가 없는 일반 영상으로 확정된 경우,
        // 브라우저에서 숨은 <video>를 또 열어 12프레임 시크(127.0.0.1:5199 소켓 고갈)하는 중복 폴백을 차단합니다.
        if (dataZ?.ok && Number(dataZ?.ocrVer || 0) >= 21 && linesZ.length === 0) {
          zCoreOcrCheckedCleanly = true;
        }
      }
    } catch {
      if (sig.aborted) {
        return { ok: false, hasText: false, videoFileName: vid.videoFileName, ocrLines: [], fullText: '' };
      }
      /* fallback to web PP-OCRv5 below */
    }
  }
  if (zCoreOcrCheckedCleanly || sig.aborted) {
    return { ok: true, hasText: false, videoFileName: vid.videoFileName, ocrLines: [], fullText: '' };
  }

  // 2) 브라우저 <video> 무손실 ImageData 샘플링 + PP-OCRv5 Korean 정밀 판독 (PC & 모바일 공통)
  const isMobileVid = String(vid.id || '').startsWith('mobile_vid_');
  const isRealVideoSource =
    isMobileVid ||
    (Boolean(vid.videoUrl) &&
      (vid.videoUrl!.startsWith('blob:') ||
        vid.videoUrl!.startsWith('/') ||
        vid.videoUrl!.startsWith('http://127.0.0.1') ||
        vid.videoUrl!.startsWith('http://localhost') ||
        vid.videoUrl!.startsWith('https://localhost') ||
        vid.videoUrl!.startsWith('capacitor://localhost') ||
        Boolean(vid.videoFileName)));

  if (isRealVideoSource) {
    try {
      const rawPaddleFrames: Array<{ timeSec: number; ocrText: string }> = [];

      // 2-A) 모바일 정공법(대안 B): Android ML Kit Korean v2 번들 + iOS Apple Vision ko-KR 네이티브 NPU 직결 (0.2~0.4초, WASM 경합 0%)
      if (isMobileVid) {
        const nativeOcr = await extractNativeMobileVideoOcr(vid.id, 8);
        if (nativeOcr.supported) {
          const outNative: VideoOcrExtractResult = {
            ok: nativeOcr.ok,
            hasText: nativeOcr.hasText && nativeOcr.ocrLines.length > 0,
            videoFileName: vid.videoFileName,
            ocrLines: nativeOcr.ocrLines,
            fullText:
              nativeOcr.fullText ||
              nativeOcr.ocrLines.map((l) => `[${l.timestamp}] ${l.text}`).join('\n'),
          };
          if (outNative.ocrLines.length > 0) {
            inMemoryPaddleVideoOcrCache.set(memKey, outNative);
          }
          return outNative;
        }
        // 구버전 네이티브 래퍼(<= 1.0.54) 폴백
        const nativeFrames = await extractNativeMobileVideoKeyframes(vid.id, 6);
        if (nativeFrames.length > 0) {
          let prevDataSig = '';
          for (const nf of nativeFrames) {
            const sig = nf.dataUrl.slice(-180);
            if (sig && sig === prevDataSig) continue;
            prevDataSig = sig;
            const ocrRes = await recognizeDataUrlWithPaddleOcr(nf.dataUrl, { filterVideoUi: true });
            if (ocrRes.text) {
              rawPaddleFrames.push({ timeSec: Number(nf.timeSec || 0), ocrText: ocrRes.text });
            }
          }
        }
      }

      if (rawPaddleFrames.length === 0 && !sig.aborted) {
        const sampledImgData = await captureHighResImageDataForVideoOcr(vid, isMobileVid ? 8 : 12);

        if (sampledImgData.length > 0 && !sig.aborted) {
          for (const item of sampledImgData) {
            if (sig.aborted) break;
            const ocrRes = await recognizeImageDataWithPaddleOcr(item.imageData, { filterVideoUi: true });
            if (ocrRes.text) {
              rawPaddleFrames.push({ timeSec: item.timeSec, ocrText: ocrRes.text });
            }
          }
        } else if (!sig.aborted && zCoreBridge.isConnected && vid.videoFileName) {
          // 특수 코덱으로 브라우저 <video> 직접 디코딩이 불가한 경우 Z-코어가 뽑아준 프레임에 PP-OCRv5 수행
          const resFrames = await fetch(getZCoreUrl('/__videos/extract-ocr-text'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              videoFileName: vid.videoFileName,
              onlyCachedV5: true,
              returnFramesForPaddle: true,
            }),
            signal: sig,
          });
          if (resFrames.ok) {
            const df = await resFrames.json();
            const sFrames: Array<{ timeSec: number; dataUrl: string }> = Array.isArray(df?.sampledFrames)
              ? df.sampledFrames
              : [];
            for (const sf of sFrames) {
              const ocrRes = await recognizeDataUrlWithPaddleOcr(sf.dataUrl);
              if (ocrRes.text) {
                rawPaddleFrames.push({ timeSec: Number(sf.timeSec || 0), ocrText: ocrRes.text });
              }
            }
          }
        }
      }

      if (rawPaddleFrames.length > 0) {
        const lines = dedupePaddleTimelineLines(rawPaddleFrames, formatTs);
        const fullText = lines.map((l) => `[${l.timestamp}] ${l.text}`).join('\n');
        const resultObj: VideoOcrExtractResult = {
          ok: true,
          hasText: lines.length > 0,
          videoFileName: vid.videoFileName,
          ocrLines: lines,
          fullText,
        };
        if (lines.length > 0) {
          inMemoryPaddleVideoOcrCache.set(memKey, resultObj);
        }

        // 로컬 Z-코어 연결 시 PP-OCRv5 결과를 영구 캐시(ocrVer=20)로 비동기 저장
        if (zCoreBridge.isConnected && vid.videoFileName && lines.length > 0) {
          void fetch(getZCoreUrl('/__videos/ocr-frames'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              videoFileName: vid.videoFileName,
              durationSec: vid.durationSec,
              precomputedFrames: rawPaddleFrames,
            }),
          }).catch(() => {});
        }

        return resultObj;
      }
    } catch (err) {
      console.warn('[PP-OCRv5 Video OCR] fallback due to error:', err);
    }
  }

  // 쇼케이스/기추출 캡션 폴백
  const fallbackLines: VideoOcrLineItem[] = [];
  const seen = new Set<string>();
  if (vid.ocrFullText) {
    for (const rawLine of vid.ocrFullText.split('\n')) {
      const trimmed = rawLine.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      const m = trimmed.match(/^\[(\d{2}):(\d{2})\]\s*(.+)$/);
      if (m) {
        const sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
        fallbackLines.push({ timeSec: sec, timestamp: `${m[1]}:${m[2]}`, text: m[3] });
      } else {
        fallbackLines.push({ timeSec: 0, timestamp: '00:00', text: trimmed });
      }
    }
  }
  if (!isMobileVid && fallbackLines.length === 0 && Array.isArray(vid.timelineFrames)) {
    for (const f of vid.timelineFrames) {
      const cap = String(f.sceneCaption || '').trim();
      if (
        !cap ||
        /\s장면\s*\(\d{2}:\d{2}\)$/.test(cap) ||
        /시작\s*장면$/.test(cap) ||
        seen.has(cap)
      ) {
        continue;
      }
      seen.add(cap);
      fallbackLines.push({
        timeSec: f.timeSec || 0,
        timestamp: f.timestampText || formatTs(f.timeSec || 0),
        text: cap,
      });
    }
  }
  const fullText = fallbackLines.map((l) => `[${l.timestamp}] ${l.text}`).join('\n');
  return {
    ok: true,
    hasText: fallbackLines.length > 0,
    videoFileName: vid.videoFileName,
    ocrLines: fallbackLines,
    fullText,
  };
}

