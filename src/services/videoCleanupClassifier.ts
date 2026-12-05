import type { VideoSceneItem } from '../types/saysee';

export type VideoCleanupReason = 'broken' | 'black_or_short' | 'large_file' | 'low_res';

export interface VideoCleanupCandidate {
  video: VideoSceneItem;
  reason: VideoCleanupReason;
  reasonLabel: string;
  reasonTone: 'rose' | 'amber' | 'indigo' | 'violet';
  defaultSelected: boolean;
  sizeBytes: number;
  quarantineKey: string;
}

const KEPT_VIDEOS_STORAGE_KEY = 'ghosti_kept_video_ids_v1';

export function loadKeptVideoIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(KEPT_VIDEOS_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((x) => String(x))) : new Set();
  } catch {
    return new Set();
  }
}

export function markVideosAsKept(keys: string[]): void {
  if (typeof window === 'undefined' || keys.length === 0) return;
  try {
    const cur = loadKeptVideoIds();
    for (const k of keys) {
      if (k) cur.add(String(k));
    }
    localStorage.setItem(KEPT_VIDEOS_STORAGE_KEY, JSON.stringify(Array.from(cur).slice(-2000)));
  } catch {
    /* ignore */
  }
}

export function unmarkVideosFromKept(keys: string[]): void {
  if (typeof window === 'undefined' || keys.length === 0) return;
  try {
    const cur = loadKeptVideoIds();
    let changed = false;
    for (const k of keys) {
      if (cur.delete(String(k))) changed = true;
    }
    if (changed) {
      localStorage.setItem(KEPT_VIDEOS_STORAGE_KEY, JSON.stringify(Array.from(cur)));
    }
  } catch {
    /* ignore */
  }
}

export function clearAllKeptVideoIds(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(KEPT_VIDEOS_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function countKeptVideoCandidates(videos: VideoSceneItem[]): number {
  if (!Array.isArray(videos) || videos.length === 0) return 0;
  const keptSet = loadKeptVideoIds();
  if (keptSet.size === 0) return 0;
  let count = 0;
  const seen = new Set<string>();
  for (const v of videos) {
    if (!v || !v.id) continue;
    const qKey = getVideoQuarantineKey(v);
    if (!qKey || seen.has(qKey)) continue;
    if (keptSet.has(v.id) || keptSet.has(qKey)) {
      seen.add(qKey);
      count++;
    }
  }
  return count;
}

/** 해상도 문자열('640x360', '480p', '320×240', 'SD' 등)에서 짧은 변 픽셀 수를 파싱합니다. */
export function parseVideoMinResolutionPx(resolution: string | undefined): number | null {
  const raw = String(resolution || '').trim().toLowerCase();
  if (!raw) return null;
  const wh = raw.match(/(\d{2,4})\s*[x×*]\s*(\d{2,4})/);
  if (wh) {
    const w = Number(wh[1]);
    const h = Number(wh[2]);
    if (w > 0 && h > 0) return Math.min(w, h);
  }
  const pMatch = raw.match(/(\d{3,4})\s*p\b/);
  if (pMatch) {
    const p = Number(pMatch[1]);
    if (p > 0) return p;
  }
  if (/\b(?:sd|cif|qcif|qvga|vga|low)\b/.test(raw)) return 360;
  return null;
}

export function getVideoQuarantineKey(v: VideoSceneItem): string {
  const anyV = v as VideoSceneItem & { fullPath?: string; filePath?: string; fileName?: string; name?: string };
  return String(anyV.fullPath || anyV.filePath || anyV.fileName || anyV.name || v.title || v.id || '').trim();
}

/**
 * [05 대용량·불량 동영상 정리] 추가 CPU/디코딩 부하 0% — 이미 수집된 VideoSceneItem 메타데이터로 0.01초 즉시 분류
 * 1) 깨진·손상 파일 (0KB 또는 재생길이 0초) ➔ 기본 체크
 * 2) 검은 화면 · 초단기 오촬영 (isAllBlack 또는 2초 이하) ➔ 기본 체크
 * 3) 대용량 영상 (500MB 이상) ➔ 중요 영상 오삭제 방지를 위해 기본 체크 해제
 * 4) 저화질 영상 (480p 이하) ➔ 옛 추억 영상 오삭제 방지를 위해 기본 체크 해제
 */
export const LARGE_VIDEO_THRESHOLD_MB = 500;

export function classifyVideoCleanupCandidates(
  videos: VideoSceneItem[],
  quarantinedKeys?: Set<string>
): VideoCleanupCandidate[] {
  if (!Array.isArray(videos) || videos.length === 0) return [];
  const keptSet = loadKeptVideoIds();
  const out: VideoCleanupCandidate[] = [];
  const seen = new Set<string>();

  for (const v of videos) {
    if (!v || !v.id) continue;
    const anyV = v as VideoSceneItem & { cloudOnly?: boolean; remoteDeviceId?: string };
    if (anyV.cloudOnly || anyV.remoteDeviceId || String(v.id).startsWith('shadow-remote-')) continue;
    const qKey = getVideoQuarantineKey(v);
    if (!qKey || seen.has(qKey)) continue;
    if (keptSet.has(v.id) || keptSet.has(qKey)) continue;
    if (quarantinedKeys && (quarantinedKeys.has(v.id) || quarantinedKeys.has(qKey))) continue;

    const sizeMB = typeof v.sizeMB === 'number' && Number.isFinite(v.sizeMB) ? v.sizeMB : 0;
    const durationSec = typeof v.durationSec === 'number' && Number.isFinite(v.durationSec) ? v.durationSec : -1;
    const minResPx = parseVideoMinResolutionPx(v.resolution);
    const sizeBytes = Math.max(0, Math.round(sizeMB * 1024 * 1024));

    let reason: VideoCleanupReason | null = null;
    if (v.isBroken || sizeMB <= 0.01 || durationSec === 0) {
      reason = 'broken';
    } else if (v.isAllBlack || (durationSec > 0 && durationSec <= 2)) {
      reason = 'black_or_short';
    } else if (sizeMB >= LARGE_VIDEO_THRESHOLD_MB) {
      reason = 'large_file';
    } else if (minResPx !== null && minResPx <= 480) {
      reason = 'low_res';
    }

    if (!reason) continue;
    seen.add(qKey);

    if (reason === 'broken') {
      out.push({
        video: v,
        reason,
        reasonLabel: '깨진·손상 파일',
        reasonTone: 'rose',
        defaultSelected: true,
        sizeBytes,
        quarantineKey: qKey,
      });
    } else if (reason === 'black_or_short') {
      out.push({
        video: v,
        reason,
        reasonLabel: v.isAllBlack ? '검은 화면' : `${Math.max(1, Math.round(durationSec))}초 오촬영`,
        reasonTone: 'amber',
        defaultSelected: true,
        sizeBytes,
        quarantineKey: qKey,
      });
    } else if (reason === 'large_file') {
      const gbText = sizeMB >= 1024 ? `${(sizeMB / 1024).toFixed(1)}GB` : `${Math.round(sizeMB)}MB`;
      out.push({
        video: v,
        reason,
        reasonLabel: `대용량 (${gbText})`,
        reasonTone: 'indigo',
        defaultSelected: false,
        sizeBytes,
        quarantineKey: qKey,
      });
    } else {
      out.push({
        video: v,
        reason,
        reasonLabel: `저화질 (${v.resolution || '480p↓'})`,
        reasonTone: 'violet',
        defaultSelected: false,
        sizeBytes,
        quarantineKey: qKey,
      });
    }
  }

  // 깨진 파일 ➔ 검은 화면·오촬영 ➔ 대용량(500MB↑) ➔ 저화질 순 정렬
  const rank: Record<VideoCleanupReason, number> = {
    broken: 0,
    black_or_short: 1,
    large_file: 2,
    low_res: 3,
  };
  out.sort((a, b) => rank[a.reason] - rank[b.reason] || b.sizeBytes - a.sizeBytes);
  return out;
}
