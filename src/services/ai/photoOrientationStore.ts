import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

export type AutoPhotoRotationDeg = 0 | 90 | 180 | 270;

const STORAGE_KEY = 'ghosti_photo_auto_rotation_v1';
const MAX_STORED_ENTRIES = 6000;

let memMap: Map<string, AutoPhotoRotationDeg> | null = null;
let versionSeq = 0;
let saveTimer: number | null = null;
const listeners = new Set<() => void>();

function normalizePhotoRotationKey(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$)/i, '')
    .toLowerCase();
}

function ensureLoaded(): Map<string, AutoPhotoRotationDeg> {
  if (memMap) return memMap;
  memMap = new Map<string, AutoPhotoRotationDeg>();
  if (typeof window === 'undefined') return memMap;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return memMap;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (v === 90 || v === 180 || v === 270) {
          memMap.set(k, v);
        }
      }
    }
  } catch {
    /* ignore storage parse error */
  }
  return memMap;
}

function schedulePersist(): void {
  if (typeof window === 'undefined') return;
  if (saveTimer !== null) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    try {
      const map = ensureLoaded();
      const entries = Array.from(map.entries());
      const trimmed = entries.length > MAX_STORED_ENTRIES ? entries.slice(-MAX_STORED_ENTRIES) : entries;
      const obj: Record<string, AutoPhotoRotationDeg> = {};
      for (const [k, v] of trimmed) {
        if (v === 90 || v === 180 || v === 270) obj[k] = v;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      /* ignore quota error */
    }
  }, 350);
}

function notifyListeners(): void {
  versionSeq++;
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      /* ignore */
    }
  }
}

function collectLookupKeys(photo: { id?: string; name?: string; fullPath?: string } | null | undefined): string[] {
  if (!photo) return [];
  const keys: string[] = [];
  const idKey = normalizePhotoRotationKey(photo.id || '');
  if (idKey) keys.push(`id:${idKey}`);
  const nameKey = normalizePhotoRotationKey(photo.name || '');
  if (nameKey) keys.push(`name:${nameKey}`);
  return keys;
}

/**
 * 온디바이스 4각도(0°/90°/180°/270°) 얼굴 정방향 복원에서 확정된 사진 회전 보정각을 기록합니다.
 * - 원본 파일은 전혀 손상시키지 않으며, 검색 결과 카드·크게보기 뷰어에서 즉시 반듯하게 표시됩니다.
 */
export function recordPhotoAutoRotation(
  photo: { id?: string; name?: string; fullPath?: string } | null | undefined,
  degCw: AutoPhotoRotationDeg
): void {
  const keys = collectLookupKeys(photo);
  if (keys.length === 0) return;
  const map = ensureLoaded();
  let changed = false;
  for (const k of keys) {
    const prev = map.get(k) || 0;
    if (degCw === 0) {
      if (map.has(k)) {
        map.delete(k);
        changed = true;
      }
    } else if (prev !== degCw) {
      map.set(k, degCw);
      changed = true;
    }
  }
  if (changed) {
    schedulePersist();
    notifyListeners();
  }
}

export function getPhotoAutoRotationDeg(
  photo: { id?: string; name?: string; fullPath?: string } | null | undefined
): AutoPhotoRotationDeg {
  const keys = collectLookupKeys(photo);
  if (keys.length === 0) return 0;
  const map = ensureLoaded();
  for (const k of keys) {
    const deg = map.get(k);
    if (deg === 90 || deg === 180 || deg === 270) return deg;
  }
  return 0;
}

/**
 * 사진 카드(cover) 또는 크게보기(contain)에 바로 적용할 CSS transform 스타일을 반환합니다.
 */
export function getPhotoAutoRotationStyle(
  photo: { id?: string; name?: string; fullPath?: string } | null | undefined,
  mode: 'cover' | 'contain' = 'cover'
): CSSProperties | undefined {
  const deg = getPhotoAutoRotationDeg(photo);
  if (deg === 0) return undefined;
  if (deg === 180) {
    return { transform: 'rotate(180deg)' };
  }
  // 90° / 270° 측면 회전 사진: cover 카드에서는 모서리 여백 방지, contain 뷰어에서는 원본 비율 보존
  return {
    transform: mode === 'cover' ? `rotate(${deg}deg) scale(1.34)` : `rotate(${deg}deg)`,
  };
}

export function usePhotoAutoRotationVersion(): number {
  const [ver, setVer] = useState(versionSeq);
  useEffect(() => {
    const onChange = () => setVer(versionSeq);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);
  return ver;
}
