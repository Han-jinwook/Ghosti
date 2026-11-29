import React, { useEffect, useRef, useState } from 'react';
import { getZCoreUrl, zCoreBridge } from '../../services/zCoreBridge';
import {
  computeGhostSearchWindowRect,
  GHOST_SEARCH_STAGE_LABELS,
  DEFAULT_WORK_AREA,
  type GhostSearchStage,
} from '../../services/ghostSearchWindowGeometry';
import { playBabyGhostChime } from '../OnboardingModal';
import { loadDojoProgress } from '../../services/ghostDojoEngine';
import { GhostSuperpowerDojo } from './GhostSuperpowerDojo';
import {
  GhostSearchDojoStampBoard,
  loadGhostDojoProgress,
  markGhostDojoStep,
  type GhostDojoStepId,
} from './ghostSearchDojoShared';
import {
  DEMO_SEARCH_SAMPLE_DOCS_2,
  DEMO_SEARCH_SAMPLE_PHOTOS_2,
  DEMO_SEARCH_SAMPLE_VIDEOS_2,
  Stage1MinimalSearchPreview,
} from '../Stage1MinimalPreview';
import { maskSensitiveDocText, renderHighlightedDocText } from '../PricingModal';
import { cleanVideoTimestampLabel, resolveVideoCardThumbUrl, stripKoSearchParticle } from '../../services/aiEngine';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import {
  jumpToGhostSecretary,
} from '../GhostSecretaryFirstGuard';

export function ghostSearchWindowUrl(stage: GhostSearchStage, query?: string): string {
  const q = query && query.trim() ? `&q=${encodeURIComponent(query.trim())}` : '';
  return `/?dev=true&preview=legacy&ghostSearchWindow=${stage}${q}`;
}

let _activeRealGhostSearchPopup: Window | null = null;
let _openGhostSearchInflight = false;
let _lastOpenGhostSearchTs = 0;
let _lastGhostSearchWasReused = false;

declare const __GHOSTI_BUILD_ID__: string | undefined;
const CURRENT_WEB_BUILD_ID = typeof __GHOSTI_BUILD_ID__ !== 'undefined' ? __GHOSTI_BUILD_ID__ : '';

function broadcastFocusToOpenGhostSearchWindow(query?: string): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('ghosti_search_window_singleton_v1');
      bc.postMessage({
        type: 'FOCUS_AND_QUERY',
        query: (query || '').trim(),
        buildId: CURRENT_WEB_BUILD_ID,
      });
      bc.close();
    }
  } catch {
    /* ignore */
  }
}

export function bringRealGhostSearchPopupToFront(
  stage: GhostSearchStage = 'medium',
  query?: string,
): void {
  broadcastFocusToOpenGhostSearchWindow(query);
  try {
    if (_activeRealGhostSearchPopup && !_activeRealGhostSearchPopup.closed) {
      _activeRealGhostSearchPopup.focus();
    }
  } catch {
    /* ignore */
  }
  if (zCoreBridge.isConnected) {
    const targetStage: GhostSearchStage = stage === 'large' ? 'large' : 'medium';
    const daemonStage = targetStage === 'large' ? 'gallery' : targetStage;
    const q = (query || '').trim();
    void fetch(getZCoreUrl('/api/superpower/open_search_window'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage: daemonStage, query: q, ui_mode: 'web_monitor', focus_only: true }),
      signal: AbortSignal.timeout(1500),
    }).catch(() => {});
  }
}

function probeOpenGhostSearchWindowAlive(timeoutMs = 150): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof BroadcastChannel === 'undefined') {
      resolve(false);
      return;
    }
    let settled = false;
    let bc: BroadcastChannel | null = null;
    const finish = (alive: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        bc?.close();
      } catch {
        /* ignore */
      }
      resolve(alive);
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    try {
      bc = new BroadcastChannel('ghosti_search_window_singleton_v1');
      bc.onmessage = (ev: MessageEvent) => {
        const msg = ev.data as { type?: string } | null;
        if (msg && msg.type === 'EXISTING_ALIVE') {
          finish(true);
        }
      };
      // 현재 시각 + 큰 오프셋으로 PROBE_EXISTING 전송 시 살아있는 기존 귀신검색창이 즉시 EXISTING_ALIVE 응답
      bc.postMessage({ type: 'PROBE_EXISTING', bornAt: Date.now() + 999999 });
    } catch {
      finish(false);
    }
  });
}

const GHOST_SEARCH_HB_KEY = 'ghosti_search_win_hb_v1';

function hasFreshGhostSearchLocalHeartbeat(maxAgeMs = 3500): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const raw = localStorage.getItem(GHOST_SEARCH_HB_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { ts?: number } | null;
    return typeof parsed?.ts === 'number' && Date.now() - parsed.ts < maxAgeMs;
  } catch {
    return false;
  }
}

export async function openRealGhostSearchWindowViaDaemon(
  stage: GhostSearchStage = 'medium',
  query?: string,
): Promise<boolean> {
  const now = Date.now();
  broadcastFocusToOpenGhostSearchWindow(query);
  // 1차 철벽 싱글톤 방어: 이미 열려 있는 귀신검색창의 1초 하트비트가 살아있거나 직전 3.5초 내 기동 중이면 절대 중복 실행 금지
  if (
    _openGhostSearchInflight ||
    now - _lastOpenGhostSearchTs < 3500 ||
    hasFreshGhostSearchLocalHeartbeat(3500)
  ) {
    _lastGhostSearchWasReused = true;
    bringRealGhostSearchPopupToFront(stage, query);
    return true;
  }
  _openGhostSearchInflight = true;
  _lastGhostSearchWasReused = false;

  try {
    // 2차 싱글톤 방어: 이미 열려 있는 귀신검색창이 BroadcastChannel 응답을 주면 중복 실행하지 않고 전면 포커스만 수행
    const alreadyOpenInBrowser = await probeOpenGhostSearchWindowAlive(260);
    if (alreadyOpenInBrowser) {
      _lastOpenGhostSearchTs = Date.now();
      _lastGhostSearchWasReused = true;
      bringRealGhostSearchPopupToFront(stage, query);
      return true;
    }
    const targetStage: GhostSearchStage = stage === 'large' ? 'large' : 'medium';
    const daemonStage = targetStage === 'large' ? 'gallery' : targetStage;
    const q = (query || '').trim();
    const wasZCoreConnected = zCoreBridge.isConnected;

    try {
      const res = await fetch(getZCoreUrl('/api/superpower/open_search_window'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: daemonStage, query: q, ui_mode: 'web_monitor' }),
        signal: AbortSignal.timeout(wasZCoreConnected ? 4500 : 1800),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data && data.ok !== false && data.launched !== false) {
          _lastOpenGhostSearchTs = Date.now();
          _lastGhostSearchWasReused = Boolean(data.reused || data.deduped);
          return true;
        }
      } else if (res.status === 404 || res.status === 405) {
        const qs = `stage=${encodeURIComponent(daemonStage)}&ui_mode=web_monitor${q ? `&q=${encodeURIComponent(q)}` : ''}`;
        const resGet = await fetch(getZCoreUrl(`/__merlin/open-ghost-search?${qs}`), {
          signal: AbortSignal.timeout(wasZCoreConnected ? 4500 : 1800),
        });
        if (resGet.ok) {
          const dataGet = await resGet.json().catch(() => ({}));
          if (dataGet?.ok !== false && dataGet?.launched !== false) {
            _lastOpenGhostSearchTs = Date.now();
            _lastGhostSearchWasReused = Boolean(dataGet.reused || dataGet.deduped);
            return true;
          }
        }
      }
    } catch (err) {
      const errName = (err as { name?: string } | null)?.name || '';
      if (wasZCoreConnected && (errName === 'TimeoutError' || errName === 'AbortError')) {
        const openedAfterTimeout = await probeOpenGhostSearchWindowAlive(320);
        if (openedAfterTimeout) {
          _lastOpenGhostSearchTs = Date.now();
          return true;
        }
      }
    }

    const targetUrl = ghostSearchWindowUrl(targetStage, query);
    if (typeof window !== 'undefined') {
      try {
        const availW = window.screen?.availWidth || DEFAULT_WORK_AREA.right;
        const availH = window.screen?.availHeight || DEFAULT_WORK_AREA.bottom;
        const anchorX = Math.max(40, Math.round((availW - 960) / 2));
        const anchorY = Math.max(40, Math.round((availH - 640) / 2));
        const rect = computeGhostSearchWindowRect(
          targetStage,
          anchorX,
          anchorY,
          { left: 0, top: 0, right: availW, bottom: availH },
          20,
        );
        const features = `popup=yes,width=${rect.width},height=${rect.height},left=${rect.x},top=${rect.y},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes`;
        if (_activeRealGhostSearchPopup && !_activeRealGhostSearchPopup.closed) {
          _lastOpenGhostSearchTs = Date.now();
          _lastGhostSearchWasReused = true;
          if (q) {
            _activeRealGhostSearchPopup.location.href = targetUrl;
          }
          _activeRealGhostSearchPopup.focus();
          return true;
        }
        const win = window.open(targetUrl, 'ghosti_real_search_window', features);
        if (win) {
          _lastOpenGhostSearchTs = Date.now();
          _activeRealGhostSearchPopup = win;
          win.focus();
          return true;
        }
      } catch {
        /* ignore */
      }
    }
    return false;
  } finally {
    _openGhostSearchInflight = false;
  }
}

function consumePendingGhostSearchQuery(): string {
  try {
    const q = sessionStorage.getItem('ghosti_pending_ghost_search_query') || '';
    if (q) sessionStorage.removeItem('ghosti_pending_ghost_search_query');
    return q;
  } catch {
    return '';
  }
}

const SIMULATOR_LCD_SIZE = { width: 1360, height: 880 };
const SIMULATOR_TASKBAR_H = 38;
const SIMULATOR_WORK_AREA = {
  left: 0,
  top: 0,
  right: SIMULATOR_LCD_SIZE.width,
  bottom: SIMULATOR_LCD_SIZE.height - SIMULATOR_TASKBAR_H,
};
type GameStepId = GhostDojoStepId;

interface DesktopIconItem {
  id: string;
  label: string;
  kind: 'this_pc' | 'recycle_bin' | 'chrome' | 'documents';
}

const VIRTUAL_DESKTOP_ICONS: DesktopIconItem[] = [
  {
    id: 'desk_this_pc',
    label: '내 PC',
    kind: 'this_pc',
  },
  {
    id: 'desk_recycle',
    label: '휴지통',
    kind: 'recycle_bin',
  },
  {
    id: 'desk_chrome',
    label: 'Chrome',
    kind: 'chrome',
  },
  {
    id: 'desk_docs',
    label: '내 문서',
    kind: 'documents',
  },
];

const ShortcutArrowBadge: React.FC = () => (
  <span className="absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 rounded-[2px] bg-white border border-slate-400 shadow-2xs flex items-center justify-center">
    <svg viewBox="0 0 10 10" className="w-2 h-2 text-sky-700" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M2 8C2 5 4 3.5 8 3.5M5.5 1.5L8 3.5L5.5 5.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>
);

const DesktopIconVisual: React.FC<{ item: DesktopIconItem }> = ({ item }) => {
  if (item.kind === 'this_pc') {
    return (
      <svg viewBox="0 0 48 48" className="w-7 h-7 drop-shadow-sm">
        <rect x="6" y="8" width="36" height="25" rx="3" fill="#0EA5E9" stroke="#E0F2FE" strokeWidth="2" />
        <rect x="9" y="11" width="30" height="19" rx="1.5" fill="#38BDF8" />
        <path d="M9 25l9-7 7 5 6-4 8 6v5H9z" fill="#0284C7" opacity="0.65" />
        <rect x="20" y="33" width="8" height="4" fill="#94A3B8" />
        <rect x="14" y="37" width="20" height="3" rx="1.5" fill="#CBD5E1" />
      </svg>
    );
  }
  if (item.kind === 'recycle_bin') {
    return (
      <svg viewBox="0 0 48 48" className="w-7 h-7 drop-shadow-sm">
        <path d="M16 11h16l2 3H14l2-3z" fill="#CBD5E1" />
        <rect x="19" y="8" width="10" height="3" rx="1" fill="#94A3B8" />
        <path d="M13 15h22l-2.2 24a3 3 0 0 1-3 2.7H18.2a3 3 0 0 1-3-2.7L13 15z" fill="#E2E8F0" fillOpacity="0.88" stroke="#94A3B8" strokeWidth="1.5" />
        <line x1="19" y1="20" x2="19.8" y2="36" stroke="#64748B" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="24" y1="20" x2="24" y2="36" stroke="#64748B" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="29" y1="20" x2="28.2" y2="36" stroke="#64748B" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (item.kind === 'chrome') {
    return (
      <div className="relative w-7 h-7 flex items-center justify-center drop-shadow-sm">
        <svg viewBox="0 0 48 48" className="w-6.5 h-6.5">
          <circle cx="24" cy="24" r="20" fill="#FFFFFF" />
          <path d="M24 4A20 20 0 0 1 41.3 14H24V4z" fill="#EA4335" />
          <path d="M6.7 14A20 20 0 0 1 24 4v10H6.7z" fill="#EA4335" />
          <path d="M41.3 14A20 20 0 0 1 24 44l7.8-13.5A9 9 0 0 0 24 15h17.3z" fill="#FBBC05" />
          <path d="M24 44A20 20 0 0 1 6.7 14l8.6 15A9 9 0 0 0 24 33v11z" fill="#34A853" />
          <path d="M6.7 14h10.2A9 9 0 0 0 15.3 29L6.7 14z" fill="#34A853" />
          <circle cx="24" cy="24" r="9" fill="#FFFFFF" />
          <circle cx="24" cy="24" r="7" fill="#4285F4" />
        </svg>
        <ShortcutArrowBadge />
      </div>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className="w-7 h-7 drop-shadow-sm">
      <path
        d="M6 11a4 4 0 0 1 4-4h10l4 4h14a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V11z"
        fill="#F59E0B"
      />
      <path
        d="M6 16h36v21a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V16z"
        fill="#FBBF24"
      />
    </svg>
  );
};

const VirtualMonitorSimulator: React.FC<{
  onStep: (id: GameStepId) => void;
  initialQuery?: string;
  locked?: boolean;
}> = ({
  onStep: _onStep,
  initialQuery = '',
  locked = false,
}) => {
  void _onStep;
  const {
    searchSpace,
    setSelectedPhoto,
    setSelectedDocModal,
    setSelectedVideoModal,
  } = useSaySeeStore();
  const monitorRef = useRef<HTMLDivElement | null>(null);
  const lockedRef = useRef<boolean>(locked);
  lockedRef.current = locked;
  const [monitorW, setMonitorW] = useState(960);
  const [stage, setStage] = useState<GhostSearchStage | null>(() =>
    locked ? null : initialQuery ? 'medium' : 'small',
  );
  const [anchor, setAnchor] = useState({ x: 360, y: 110 });
  const [customPos, setCustomPos] = useState<Partial<Record<GhostSearchStage, { x: number; y: number }>>>({});
  const [isDraggingWin, setIsDraggingWin] = useState(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [sampleQueryText, setSampleQueryText] = useState<string>(initialQuery);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (locked) {
      setStage(null);
      setSampleQueryText('');
    } else {
      setStage((prev) => prev ?? (initialQuery ? 'medium' : 'small'));
    }
  }, [locked, initialQuery]);

  useEffect(() => {
    const el = monitorRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setMonitorW(el.clientWidth));
    ro.observe(el);
    setMonitorW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const summon = React.useCallback((x?: number, y?: number) => {
    if (lockedRef.current) return;
    if (typeof x === 'number' && typeof y === 'number') {
      setAnchor({ x, y });
      setCustomPos((prev) => {
        if (!prev.small) return prev;
        const next = { ...prev };
        delete next.small;
        return next;
      });
    }
    playBabyGhostChime('summon');
    setStage((prev) => prev ?? (sampleQueryText.trim() ? 'medium' : 'small'));
  }, [sampleQueryText]);

  // 1단계 완료 후(locked === false): 2단계 모니터에서 ✕로 창을 닫은 뒤 Ctrl+0 / Ctrl+우클릭 호출 시
  // 1단계가 아니라 이 2단계 모니터 속 귀신검색창이 즉시 다시 열리도록 직결
  useEffect(() => {
    if (locked) return;

    const isZeroKey = (e: KeyboardEvent) =>
      e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0' || e.keyCode === 48 || e.keyCode === 96;

    const onWinKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && !e.shiftKey && isZeroKey(e)) {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        e.preventDefault();
        summon();
      }
    };

    const resolveClickAnchor = (clientX: number, clientY: number) => {
      const box = monitorRef.current?.getBoundingClientRect();
      if (
        box &&
        clientX >= box.left &&
        clientX <= box.right &&
        clientY >= box.top &&
        clientY <= box.bottom
      ) {
        const curScale = box.width / SIMULATOR_LCD_SIZE.width;
        return {
          x: Math.round((clientX - box.left) / curScale),
          y: Math.round((clientY - box.top) / curScale),
        };
      }
      return { x: 360, y: 110 };
    };

    const onWinMouseDown = (e: MouseEvent) => {
      if (e.button === 2 && e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        const pt = resolveClickAnchor(e.clientX, e.clientY);
        summon(pt.x, pt.y);
      }
    };

    const onWinContextMenu = (e: MouseEvent) => {
      if (e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
      }
    };

    const onDaemonSummon = () => {
      summon();
    };

    window.addEventListener('keydown', onWinKeyDown);
    window.addEventListener('mousedown', onWinMouseDown);
    window.addEventListener('contextmenu', onWinContextMenu);
    window.addEventListener('ghosti_daemon_ctrl0_summon', onDaemonSummon);
    return () => {
      window.removeEventListener('keydown', onWinKeyDown);
      window.removeEventListener('mousedown', onWinMouseDown);
      window.removeEventListener('contextmenu', onWinContextMenu);
      window.removeEventListener('ghosti_daemon_ctrl0_summon', onDaemonSummon);
    };
  }, [locked, summon]);

  useEffect(() => {
    const onFocusMonitorWin = (e: Event) => {
      if (lockedRef.current) return;
      const detail = (e as CustomEvent<{ stage?: GhostSearchStage }>).detail;
      const nextStage: GhostSearchStage =
        detail?.stage === 'large' ? 'large' : detail?.stage === 'small' ? 'small' : 'medium';
      setStage(nextStage);
    };
    const onDojoPreviewSearch = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          space?: 'gallery' | 'video' | 'vault';
          query?: string;
          reset?: boolean;
        }>
      ).detail;
      if (!detail) return;
      if (lockedRef.current) {
        setSampleQueryText('');
        setStage(null);
        return;
      }
      const nextQ = detail.reset ? '' : (detail.query || '').trim();
      setSampleQueryText(nextQ);
      setStage((prev) => {
        if (detail.reset) return 'small';
        if (prev === 'large') return 'large';
        return nextQ ? 'medium' : 'small';
      });
    };
    const onSampleActiveQuery = (e: Event) => {
      if (lockedRef.current) return;
      const detail = (e as CustomEvent<{ query?: string }>).detail;
      const nextQ = (detail?.query ?? '').trim();
      setSampleQueryText(nextQ);
      setStage((prev) => {
        if (!prev || prev === 'large') return prev;
        return nextQ ? 'medium' : 'small';
      });
    };

    window.addEventListener('ghosti_focus_virtual_monitor_window', onFocusMonitorWin as EventListener);
    window.addEventListener('ghosti_dojo_preview_search', onDojoPreviewSearch as EventListener);
    window.addEventListener('ghosti_dojo_sample_active_query', onSampleActiveQuery as EventListener);
    return () => {
      window.removeEventListener('ghosti_focus_virtual_monitor_window', onFocusMonitorWin as EventListener);
      window.removeEventListener('ghosti_dojo_preview_search', onDojoPreviewSearch as EventListener);
      window.removeEventListener('ghosti_dojo_sample_active_query', onSampleActiveQuery as EventListener);
    };
  }, []);

  const toggleWindowMaximize = (e: React.MouseEvent) => {
    e.stopPropagation();
    setStage((prev) => (prev === 'large' ? 'small' : 'large'));
  };

  const clampToWorkArea = (x: number, y: number, w: number, h: number, pad = 6) => {
    const maxX = Math.max(pad, SIMULATOR_WORK_AREA.right - w - pad);
    const maxY = Math.max(pad, SIMULATOR_WORK_AREA.bottom - h - pad);
    return {
      x: Math.round(Math.max(pad, Math.min(x, maxX))),
      y: Math.round(Math.max(pad, Math.min(y, maxY))),
    };
  };

  const scale = monitorW / SIMULATOR_LCD_SIZE.width;
  const rect = (() => {
    if (!stage) return null;
    if (stage === 'small') {
      const w = 640;
      const h = 420;
      const raw = customPos.small ?? {
        x: Math.max(18, Math.min(anchor.x, SIMULATOR_WORK_AREA.right - 18 - w)),
        y: Math.max(18, Math.min(anchor.y, SIMULATOR_WORK_AREA.bottom - 18 - h)),
      };
      const clamped = clampToWorkArea(raw.x, raw.y, w, h);
      return { stage: 'small' as const, x: clamped.x, y: clamped.y, width: w, height: h, framelessAppMode: false };
    }
    if (stage === 'medium') {
      const w = 980;
      const h = 580;
      const raw = customPos.medium ?? {
        x: Math.round((SIMULATOR_WORK_AREA.right - w) / 2),
        y: Math.round((SIMULATOR_WORK_AREA.bottom - h) / 2),
      };
      const clamped = clampToWorkArea(raw.x, raw.y, w, h);
      return { stage: 'medium' as const, x: clamped.x, y: clamped.y, width: w, height: h, framelessAppMode: false };
    }
    const base = computeGhostSearchWindowRect('large', anchor.x, anchor.y, SIMULATOR_WORK_AREA, 18);
    if (!customPos.large) return base;
    const clamped = clampToWorkArea(customPos.large.x, customPos.large.y, base.width, base.height, 4);
    return { ...base, x: clamped.x, y: clamped.y };
  })();

  const handleTitleBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stage || !rect) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('button')) return;

    e.preventDefault();
    e.stopPropagation();
    dragCleanupRef.current?.();

    const dragStage = stage;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startRectX = rect.x;
    const startRectY = rect.y;
    const winW = rect.width;
    const winH = rect.height;
    const pad = dragStage === 'large' ? 4 : 6;
    const liveScale = Math.max(
      0.2,
      (monitorRef.current?.clientWidth || monitorW) / SIMULATOR_LCD_SIZE.width,
    );

    setIsDraggingWin(true);

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / liveScale;
      const dy = (ev.clientY - startClientY) / liveScale;
      const next = clampToWorkArea(startRectX + dx, startRectY + dy, winW, winH, pad);
      setCustomPos((prev) => ({ ...prev, [dragStage]: next }));
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      dragCleanupRef.current = null;
      setIsDraggingWin(false);
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const rawPreviewWords = sampleQueryText
    .trim()
    .toLowerCase()
    .replace(/[?!.,"'“”‘’()[\]{}]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 1);
  const qTokens = rawPreviewWords
    .map((w) => stripKoSearchParticle(w, rawPreviewWords.length === 1).trim())
    .filter((w) => w.length >= 1 && !['찾아줘', '보여줘', '알려줘', '얼마야', '얼마', '어디', '있는', '나온', '적힌', '파일', '문서', '사진', '영상', '동영상'].includes(w));

  const pickBestSampleMatch = <T,>(items: T[], getHay: (it: T) => string): T | undefined => {
    if (qTokens.length === 0) return items[0];
    const scored = items
      .map((it) => {
        const hay = getHay(it).toLowerCase();
        const hayCompact = hay.replace(/[\s,]/g, '');
        const hits = qTokens.filter((t) => {
          const tCompact = t.replace(/,/g, '');
          return hay.includes(t) || (tCompact.length >= 2 && hayCompact.includes(tCompact));
        }).length;
        return { it, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits);
    return scored[0]?.it;
  };

  const resolveTopPhoto = () => {
    if (searchSpace !== 'gallery') return undefined;
    return pickBestSampleMatch(
      DEMO_SEARCH_SAMPLE_PHOTOS_2,
      (p) => [p.name, p.captionKo || '', ...(p.tags || []), ...(p.keywordsKo || [])].join(' '),
    );
  };

  const resolveTopVideo = () => {
    if (searchSpace !== 'video') return undefined;
    return pickBestSampleMatch(
      DEMO_SEARCH_SAMPLE_VIDEOS_2,
      (v) => [v.title, v.sceneDescription || '', v.ocrFullText || '', ...(v.keywords || [])].join(' '),
    );
  };

  const resolveTopDoc = () => {
    if (searchSpace !== 'vault') return undefined;
    return pickBestSampleMatch(
      DEMO_SEARCH_SAMPLE_DOCS_2,
      (d) => [d.title, d.fileName, d.extractedText, ...(d.keywords || [])].join(' '),
    );
  };

  return (
    <div className="flex flex-col items-center w-full select-none">
      {/* 실제 모니터 베젤 (상단 카메라 + 메탈 프레임 + 하단 모니터 턱) */}
      <div
        data-keep-dark="true"
        className="w-full rounded-[22px] p-3 sm:p-3.5 shadow-2xl border-2 border-zinc-600/80"
        style={{
          background: 'linear-gradient(180deg, #27272a 0%, #18181b 50%, #09090b 100%)',
          boxShadow: '0 22px 50px -12px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
        }}
      >
        {/* 모니터 상단 베젤 실크 인쇄 레터링 (삼성 모니터 베젤 감성) */}
        <div
          data-keep-dark="true"
          className="flex items-center justify-center pt-0.5 pb-2 px-3"
        >
          <span className="text-[11px] font-semibold tracking-[0.12em] text-zinc-300/80 drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]">
            귀신검색창 미리보기 화면
          </span>
        </div>

        {/* 모니터 실제 LCD 바탕화면 영역 */}
        <div
          ref={monitorRef}
          data-keep-dark="true"
          onScroll={(e) => {
            if (e.currentTarget.scrollTop !== 0) e.currentTarget.scrollTop = 0;
            if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
          }}
          onContextMenu={(e) => {
            if (!locked && e.ctrlKey) e.preventDefault();
          }}
          className="relative w-full overflow-hidden rounded-xl border-2 border-black shadow-inner"
          style={{
            aspectRatio: `${SIMULATOR_LCD_SIZE.width} / ${SIMULATOR_LCD_SIZE.height}`,
            background: 'linear-gradient(135deg, #0c192c 0%, #172554 45%, #1e1b4b 78%, #09090b 100%)',
          }}
        >
          {/* 윈도우 데스크톱 배경 은은한 광원 */}
          <div
            data-keep-dark="true"
            className="absolute inset-0 pointer-events-none opacity-30"
            style={{
              backgroundImage:
                'radial-gradient(circle at 75% 25%, rgba(45, 212, 191, 0.35), transparent 45%), radial-gradient(circle at 22% 72%, rgba(56, 189, 248, 0.3), transparent 50%)',
            }}
          />

          {/* 조그맣고 은은한 순수 바탕화면 데코레이션 아이콘 (비클릭 배경 소품) */}
          <div
            data-keep-dark="true"
            aria-hidden="true"
            className="absolute top-3 left-3 z-0 flex flex-col gap-2.5 opacity-80 pointer-events-none select-none"
          >
            {VIRTUAL_DESKTOP_ICONS.map((item) => (
              <div
                key={item.id}
                className="w-[64px] flex flex-col items-center gap-0.5 text-center"
              >
                <DesktopIconVisual item={item} />
                <span className="w-full text-[9.5px] leading-tight font-normal text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] truncate">
                  {item.label}
                </span>
              </div>
            ))}
          </div>

          {!stage && (
            <div data-keep-dark="true" className="absolute inset-0 flex items-center justify-center px-4 pointer-events-none">
              {locked ? (
                <div className="px-4 py-2.5 rounded-xl bg-black/55 backdrop-blur-md border border-white/15 text-zinc-200 text-[12.5px] font-semibold shadow-lg text-center">
                  위 1단계 단축키 호출 연습(양쪽 3회)을 완료하면 이곳에 귀신검색창이 열립니다
                </div>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    summon();
                  }}
                  className="pointer-events-auto px-4 py-2.5 rounded-xl bg-white text-slate-900 text-[13px] font-bold shadow-xl cursor-pointer hover:bg-teal-50 hover:-translate-y-0.5 transition-all"
                >
                  귀신검색창 다시 열기 (Ctrl + 0)
                </button>
              )}
            </div>
          )}

          {rect && (
            <div
              onClick={(e) => e.stopPropagation()}
              onScroll={(e) => {
                if (e.currentTarget.scrollTop !== 0) e.currentTarget.scrollTop = 0;
                if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
              }}
              className="absolute rounded-xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.55)] border border-slate-300 bg-slate-900 z-20"
              style={{
                left: rect.x * scale,
                top: rect.y * scale,
                width: rect.width * scale,
                height: rect.height * scale,
              }}
            >
              <div
                className="origin-top-left bg-white text-slate-900"
                style={{ width: rect.width, height: rect.height, transform: `scale(${scale})` }}
              >
                {/* 실제 귀신검색창 순정 타이틀 바 (마우스 드래그로 모니터 내 자유 이동 지원) */}
                <div
                  onPointerDown={handleTitleBarPointerDown}
                  onDoubleClick={(e) => {
                    if ((e.target as HTMLElement | null)?.closest('button')) return;
                    toggleWindowMaximize(e);
                  }}
                  title="드래그하여 모니터 안에서 창 위치를 이동할 수 있습니다"
                  className={`h-9 px-3.5 flex items-center justify-between gap-2 bg-slate-900 text-white text-[12px] font-semibold touch-none ${
                    isDraggingWin ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <img
                      src="/gwisinkachi_app_icon_512.png"
                      alt="귀신같이"
                      className="w-4 h-4 rounded-xs object-cover shrink-0"
                    />
                    <span className="font-bold text-white whitespace-nowrap">
                      귀신검색창
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={toggleWindowMaximize}
                      title={stage === 'large' ? '기본 창 크기로 복원' : '넓은 화면으로 펼치기'}
                      aria-label={stage === 'large' ? '기본 창 크기로 복원' : '넓은 화면으로 펼치기'}
                      className="w-6 h-6 rounded hover:bg-white/15 text-slate-200 hover:text-white text-[12px] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      {stage === 'large' ? '⤡' : '⤢'}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setStage(null);
                      }}
                      title="창 닫기"
                      aria-label="창 닫기"
                      className="w-6 h-6 rounded hover:bg-rose-500 text-slate-300 hover:text-white text-[12px] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <div className="h-[calc(100%-2.25rem)] flex overflow-hidden bg-white">
                  <div className="flex-1 min-w-0 h-full overflow-y-auto">
                    <Stage1MinimalSearchPreview
                      initialQuery={initialQuery}
                      forceSampleOnly={true}
                      compactWindow={stage === 'small'}
                    />
                  </div>
                  {(stage === 'medium' || stage === 'large') && (() => {
                    const topPhoto = resolveTopPhoto();
                    const topVideo = resolveTopVideo();
                    const topDoc = resolveTopDoc();
                    return (
                      <aside className="w-[310px] shrink-0 h-full border-l border-slate-200 bg-slate-50 p-3.5 flex flex-col gap-2.5 overflow-y-auto">
                        <div className="text-[12px] font-bold text-slate-800">
                          첫 번째 결과 미리보기
                        </div>
                        {topDoc ? (
                          <>
                            <div className="w-full p-3 rounded-lg bg-white border border-slate-200 flex flex-col gap-1">
                              <div className="flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                                  {topDoc.ext?.toUpperCase() || 'DOC'}
                                </span>
                                <span className="text-[10.5px] text-slate-500 truncate">
                                  {topDoc.categoryBadge || '문서'}
                                </span>
                              </div>
                              <div className="text-[12px] font-semibold text-slate-900 break-all">
                                {topDoc.fileName}
                              </div>
                            </div>
                            <div className="text-[11.5px] text-slate-700 leading-relaxed whitespace-pre-line bg-amber-50/70 p-2.5 rounded-lg border border-amber-200">
                              {renderHighlightedDocText(
                                maskSensitiveDocText(topDoc.extractedText) || '문서 미리보기',
                                sampleQueryText,
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedDocModal(topDoc)}
                              className="mt-auto w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[12px] font-bold cursor-pointer transition-colors"
                            >
                              문서 본문 열기
                            </button>
                          </>
                        ) : topVideo ? (
                          <>
                            <div data-keep-dark="true" className="w-full h-[175px] rounded-lg overflow-hidden bg-black border border-slate-200 flex items-center justify-center relative">
                              {resolveVideoCardThumbUrl(topVideo) ? (
                                <img
                                  src={resolveVideoCardThumbUrl(topVideo)}
                                  alt={topVideo.videoFileName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-[12px] text-slate-400">{topVideo.videoFileName}</span>
                              )}
                              <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/80 text-teal-300 text-[10.5px] font-bold">
                                {cleanVideoTimestampLabel(topVideo.matchedTimestamp)} 구간
                              </span>
                            </div>
                            <div className="text-[12px] font-bold text-slate-900 truncate">
                              {topVideo.title}
                            </div>
                            <div className="text-[11.5px] text-slate-700 leading-relaxed whitespace-pre-line bg-amber-50/70 border border-amber-200 rounded-lg p-2.5">
                              {renderHighlightedDocText(
                                topVideo.ocrFullText || topVideo.matchedFrameCaption || topVideo.sceneDescription,
                                sampleQueryText,
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedVideoModal(topVideo)}
                              className="mt-auto w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[12px] font-bold cursor-pointer transition-colors"
                            >
                              해당 장면 재생
                            </button>
                          </>
                        ) : topPhoto ? (
                          <>
                            <div className="w-full h-[195px] rounded-lg overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center">
                              <img
                                src={topPhoto.thumbUrl}
                                alt={topPhoto.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="text-[12px] font-bold text-slate-900 truncate">
                              {topPhoto.name}
                            </div>
                            <div className="text-[11.5px] text-slate-700 leading-relaxed whitespace-pre-line bg-amber-50/70 border border-amber-200 rounded-lg p-2.5">
                              {renderHighlightedDocText(
                                topPhoto.captionKo || topPhoto.tags.join(' · '),
                                sampleQueryText,
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedPhoto(topPhoto, null)}
                              className="mt-auto w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[12px] font-bold cursor-pointer transition-colors"
                            >
                              사진 크게 보기
                            </button>
                          </>
                        ) : (
                          <div className="text-[11.5px] text-slate-500">
                            첫 번째 검색 결과 요약이 표시됩니다.
                          </div>
                        )}
                      </aside>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* 가상 윈도우 작업표시줄 */}
          <div
            data-keep-dark="true"
            className="absolute bottom-0 inset-x-0 h-8 px-3 bg-black/80 backdrop-blur-md border-t border-white/10 flex items-center justify-between text-[11px] text-zinc-300 z-10"
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 text-white font-semibold cursor-default">
                <span className="grid grid-cols-2 gap-0.5 w-2.5 h-2.5">
                  <span className="bg-sky-400 rounded-[0.5px]" />
                  <span className="bg-sky-400 rounded-[0.5px]" />
                  <span className="bg-sky-400 rounded-[0.5px]" />
                  <span className="bg-sky-400 rounded-[0.5px]" />
                </span>
                <span>시작</span>
              </span>
            </div>
            <div className="flex items-center gap-2.5 text-zinc-400 font-medium cursor-default">
              <span>한</span>
              <span>오후 2:05</span>
            </div>
          </div>
        </div>

        {/* 모니터 하단 턱 (Chin Bezel: 브랜드 마크) */}
        <div
          data-keep-dark="true"
          className="pt-2.5 px-4 flex items-center justify-center text-[11px] text-zinc-400"
        >
          <span className="font-black tracking-[0.22em] text-zinc-400 text-[10.5px]">
            GHOSTI DISPLAY
          </span>
        </div>
      </div>

      {/* 실제 모니터 다리 (목 Neck & 스탠드 받침대 Stand Base) */}
      <div
        data-keep-dark="true"
        className="w-24 h-7 border-x border-zinc-600/70 shadow-inner"
        style={{ background: 'linear-gradient(180deg, #18181b 0%, #3f3f46 50%, #27272a 100%)' }}
      />
      <div
        data-keep-dark="true"
        className="w-64 sm:w-80 h-3.5 rounded-t-2xl border-t border-zinc-500/70 shadow-lg"
        style={{ background: 'linear-gradient(90deg, #18181b 0%, #52525b 50%, #18181b 100%)' }}
      />
    </div>
  );
};

const SmartArchiveDojoSection: React.FC<{
  onStep: (id: GameStepId) => void;
  monitorSectionRef?: React.RefObject<HTMLElement | null>;
  collapsed?: boolean;
  onHeaderClick?: () => void;
}> = ({ onStep, monitorSectionRef: _monitorSectionRef, collapsed = false, onHeaderClick }) => {
  void _monitorSectionRef;
  const [progress, setProgress] = useState(() => loadGhostDojoProgress());
  const [activeTab, setActiveTab] = useState<'extract' | 'zip'>('extract');
  const [extracted, setExtracted] = useState(false);
  const [extractAnim, setExtractAnim] = useState(false);
  const [zipIconSingleClicked, setZipIconSingleClicked] = useState(false);
  const [showExtractContextMenu, setShowExtractContextMenu] = useState(true);
  const [selectedPackIds, setSelectedPackIds] = useState<string[]>([
    'pack_doc_1',
    'pack_doc_2',
    'pack_photo_1',
  ]);
  const [zipped, setZipped] = useState(false);
  const [zipAnim, setZipAnim] = useState(false);
  const [showZipContextMenu, setShowZipContextMenu] = useState(true);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setProgress(loadGhostDojoProgress());
    window.addEventListener('ghosti_dojo_progress_updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('ghosti_dojo_progress_updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const isExtractDone = extracted || Boolean(progress.archive_extract);
  const isZipDone = zipped || Boolean(progress.archive_zip);
  const doneCount = (isExtractDone ? 1 : 0) + (isZipDone ? 1 : 0);

  const EXTRACT_INNER_FILES = [
    {
      id: 'ext_1',
      ext: 'XLSX',
      color: '#16A34A',
      name: '2026_하반기_한일건재_납품견적서.xlsx',
      typeLabel: 'Microsoft Excel 워크시트',
      size: '185 KB',
    },
    {
      id: 'ext_2',
      ext: 'PDF',
      color: '#E11D48',
      name: '2026_표준_사무실임대차계약서.pdf',
      typeLabel: 'PDF 문서',
      size: '420 KB',
    },
    {
      id: 'ext_3',
      ext: 'JPG',
      color: '#0284C7',
      name: 'IMG_20250802_1002_버거영수증.jpg',
      typeLabel: 'JPG 이미지',
      size: '1.8 MB',
    },
  ];

  const PACK_CANDIDATES = [
    {
      id: 'pack_doc_1',
      ext: 'PDF',
      color: '#E11D48',
      shortLabel: '사무실임대차계약서.pdf',
      name: '2026_표준_사무실임대차계약서.pdf',
      size: '420 KB',
    },
    {
      id: 'pack_doc_2',
      ext: 'XLSX',
      color: '#16A34A',
      shortLabel: '한일건재_납품견적서.xlsx',
      name: '2026_하반기_한일건재_납품견적서.xlsx',
      size: '185 KB',
    },
    {
      id: 'pack_photo_1',
      ext: 'JPG',
      color: '#0284C7',
      shortLabel: '영수증_증빙사진.jpg',
      name: '현장실사_영수증_증빙사진_3장.jpg',
      size: '1.8 MB',
    },
  ];

  const handleExtractDemo = () => {
    if (extractAnim) return;
    setActiveTab('extract');
    setZipIconSingleClicked(false);
    setShowExtractContextMenu(false);
    setExtractAnim(true);
    playBabyGhostChime('summon');
    window.setTimeout(() => {
      setExtractAnim(false);
      setExtracted(true);
      onStep('archive_extract');
      setArchiveNotice(
        '바탕화면에 [2026_세무결산_거래처증빙] 새 폴더가 생성되고 윈도우 탐색기가 바로 열렸습니다!',
      );
    }, 220);
  };

  const togglePackSelect = (id: string) => {
    setSelectedPackIds((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id],
    );
    setZipped(false);
    setShowZipContextMenu(true);
  };

  const handleZipDemo = () => {
    if (zipAnim || selectedPackIds.length === 0) return;
    setActiveTab('zip');
    setShowZipContextMenu(false);
    setZipAnim(true);
    playBabyGhostChime('summon');
    window.setTimeout(() => {
      setZipAnim(false);
      setZipped(true);
      onStep('archive_zip');
      const count = selectedPackIds.length;
      const zipName =
        count > 1
          ? `261129_표준_사무실임대차계약서_외${count - 1}건.zip`
          : '261129_표준_사무실임대차계약서.zip';
      setArchiveNotice(
        `바탕화면에서 선택한 파일들이 [${zipName}] 하나로 0.1초 만에 묶였습니다!`,
      );
    }, 220);
  };

  const handleResetArchiveDemo = () => {
    setExtracted(false);
    setZipped(false);
    setZipIconSingleClicked(false);
    setShowExtractContextMenu(true);
    setShowZipContextMenu(true);
    setArchiveNotice(null);
    setSelectedPackIds(['pack_doc_1', 'pack_doc_2', 'pack_photo_1']);
  };

  const zipResultName =
    selectedPackIds.length > 1
      ? `261129_표준_사무실임대차계약서_외${selectedPackIds.length - 1}건.zip`
      : '261129_표준_사무실임대차계약서.zip';

  return (
    <section className="p-5 rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-4">
      {/* 헤더 (제목에만 '광고 팝업 없는' 1회) */}
      <div
        role={onHeaderClick ? 'button' : undefined}
        tabIndex={onHeaderClick ? 0 : undefined}
        onClick={() => onHeaderClick?.()}
        onKeyDown={(e) => {
          if (onHeaderClick && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onHeaderClick();
          }
        }}
        className={`flex flex-wrap items-center justify-between gap-2 ${
          collapsed ? '' : 'pb-2.5 border-b border-slate-100'
        } ${onHeaderClick ? 'cursor-pointer select-none group' : ''}`}
      >
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-bold tracking-tight select-none">
              3단계
            </span>
            <h2 className="text-[15.5px] font-extrabold text-slate-900 tracking-tight group-hover:text-teal-700 transition-colors">
              광고 팝업 없는 1초 압축 풀기 & 묶기
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-[12px] font-bold select-none ${
              doneCount === 2 ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            {doneCount === 2 ? '✓ 압축 풀기·묶기 모두 완료!' : `진행 ${doneCount}/2 완료`}
          </span>
          {!collapsed && (extracted || zipped) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleResetArchiveDemo();
              }}
              className="px-2.5 py-1 rounded-md text-[11.5px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 hover:border-slate-400 shadow-2xs active:scale-95 transition-all cursor-pointer"
            >
              초기화
            </button>
          )}
          {onHeaderClick && (
            <span className="px-2 py-0.5 rounded-md bg-slate-100 group-hover:bg-teal-50 text-slate-600 group-hover:text-teal-800 text-[11.5px] font-bold transition-colors">
              {collapsed ? '펼치기 ▾' : '열림 ▴'}
            </span>
          )}
        </div>
      </div>

      {!collapsed && (
        <>

      {/* 상단 1, 2 선택 버튼 (2단계 카드와 100% 동일한 스타일) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          aria-pressed={activeTab === 'extract'}
          onClick={() => {
            setActiveTab('extract');
            setShowExtractContextMenu(true);
          }}
          className={`group text-left px-3.5 py-3 rounded-xl transition-all duration-150 flex flex-col justify-between gap-1.5 cursor-pointer ${
            activeTab === 'extract'
              ? 'bg-slate-900 text-white border-2 border-slate-900 shadow-md'
              : 'bg-white text-slate-800 border border-slate-300 border-b-[3px] border-b-slate-300 shadow-2xs hover:-translate-y-0.5 hover:shadow-md hover:border-teal-500 hover:border-b-teal-600 hover:bg-teal-50/70 active:translate-y-0 active:scale-[0.98]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold transition-colors ${
                  isExtractDone
                    ? 'bg-emerald-500 text-white shadow-2xs'
                    : activeTab === 'extract'
                    ? 'bg-teal-400 text-slate-950'
                    : 'bg-slate-100 border border-slate-300 text-slate-600 group-hover:border-teal-500 group-hover:bg-teal-100 group-hover:text-teal-900'
                }`}
              >
                {isExtractDone ? '✓' : '1'}
              </span>
              <span className="text-[13px] font-bold truncate">
                1초 압축 풀기 (더블클릭 · 검색창 원클릭)
              </span>
            </div>
            {activeTab !== 'extract' && (
              <span
                aria-hidden="true"
                className="text-[14px] leading-none text-slate-400 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all shrink-0"
              >
                ›
              </span>
            )}
          </div>
          <span
            className={`text-[11.5px] leading-snug ${
              activeTab === 'extract' ? 'text-slate-300' : 'text-slate-500 group-hover:text-slate-700'
            }`}
          >
            광고 팝업 없이 바탕화면 압축파일을 새 폴더로 깔끔하게 풉니다.
          </span>
        </button>

        <button
          type="button"
          aria-pressed={activeTab === 'zip'}
          onClick={() => {
            setActiveTab('zip');
            setShowZipContextMenu(true);
          }}
          className={`group text-left px-3.5 py-3 rounded-xl transition-all duration-150 flex flex-col justify-between gap-1.5 cursor-pointer ${
            activeTab === 'zip'
              ? 'bg-slate-900 text-white border-2 border-slate-900 shadow-md'
              : 'bg-white text-slate-800 border border-slate-300 border-b-[3px] border-b-slate-300 shadow-2xs hover:-translate-y-0.5 hover:shadow-md hover:border-teal-500 hover:border-b-teal-600 hover:bg-teal-50/70 active:translate-y-0 active:scale-[0.98]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold transition-colors ${
                  isZipDone
                    ? 'bg-emerald-500 text-white shadow-2xs'
                    : activeTab === 'zip'
                    ? 'bg-teal-400 text-slate-950'
                    : 'bg-slate-100 border border-slate-300 text-slate-600 group-hover:border-teal-500 group-hover:bg-teal-100 group-hover:text-teal-900'
                }`}
              >
                {isZipDone ? '✓' : '2'}
              </span>
              <span className="text-[13px] font-bold truncate">
                1초 ZIP 묶기 (탐색기 우클릭 1번)
              </span>
            </div>
            {activeTab !== 'zip' && (
              <span
                aria-hidden="true"
                className="text-[14px] leading-none text-slate-400 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all shrink-0"
              >
                ›
              </span>
            )}
          </div>
          <span
            className={`text-[11.5px] leading-snug ${
              activeTab === 'zip' ? 'text-slate-300' : 'text-slate-500 group-hover:text-slate-700'
            }`}
          >
            광고 창 없이 여러 파일을 오늘 날짜 이름으로 한 번에 묶습니다.
          </span>
        </button>
      </div>

      {/* 2단계와 동일한 가상 모니터 베젤 소환 — 바탕화면 위에서 압축 풀기·묶기 실전 시연 */}
      <div className="flex flex-col items-center w-full select-none">
        <div
          data-keep-dark="true"
          className="w-full rounded-[22px] p-3 sm:p-3.5 shadow-2xl border-2 border-zinc-600/80"
          style={{
            background: 'linear-gradient(180deg, #27272a 0%, #18181b 50%, #09090b 100%)',
            boxShadow: '0 22px 50px -12px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
          }}
        >
          {/* 모니터 상단 베젤 실크 인쇄 레터링 */}
          <div
            data-keep-dark="true"
            className="flex items-center justify-center pt-0.5 pb-2 px-3"
          >
            <span className="text-[11px] font-semibold tracking-[0.12em] text-zinc-300/80 drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]">
              바탕화면 1초 압축 풀기 · 묶기 미리보기 화면
            </span>
          </div>

          {/* 모니터 LCD 바탕화면 영역 */}
          <div
            data-keep-dark="true"
            className="relative w-full min-h-[460px] sm:min-h-[520px] overflow-hidden rounded-xl border-2 border-black shadow-inner pb-10 flex items-center justify-center"
            style={{
              background: 'linear-gradient(135deg, #0c192c 0%, #172554 45%, #1e1b4b 78%, #09090b 100%)',
            }}
          >
            {/* 데스크톱 은은한 광원 */}
            <div
              data-keep-dark="true"
              className="absolute inset-0 pointer-events-none opacity-30"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 75% 25%, rgba(45, 212, 191, 0.35), transparent 45%), radial-gradient(circle at 22% 72%, rgba(56, 189, 248, 0.3), transparent 50%)',
              }}
            />

            {/* 좌측 고정 데스크톱 기본 아이콘 (내 PC, 휴지통, Chrome, 내 문서) */}
            <div
              data-keep-dark="true"
              aria-hidden="true"
              className="hidden sm:flex absolute top-3 left-3 z-0 flex-col gap-2.5 opacity-80 pointer-events-none select-none"
            >
              {VIRTUAL_DESKTOP_ICONS.map((item) => (
                <div
                  key={item.id}
                  className="w-[64px] flex flex-col items-center gap-0.5 text-center"
                >
                  <DesktopIconVisual item={item} />
                  <span className="w-full text-[9.5px] leading-tight font-normal text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] truncate">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>

            {/* 바탕화면 정중앙 인터랙티브 압축 시연 무대 */}
            <div className="relative z-10 w-full sm:pl-[92px] pr-4 py-6 flex flex-col items-center justify-center">
              {activeTab === 'extract' ? (
                /* ==================== [모드 1] 바탕화면 1초 압축 풀기 시연 ==================== */
                <div className="w-full max-w-[820px] mx-auto flex flex-col md:flex-row items-center justify-center gap-5">
                  {/* 바탕화면 위 ZIP 아이콘 (+ 풀린 뒤 옆에 생기는 노란 새 폴더 아이콘) + 윈도우 우클릭 컨텍스트 메뉴 */}
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {/* 바탕화면 ZIP 아이콘 & 아래쪽 더블클릭 말풍선 */}
                    <div className="flex flex-col items-center gap-2.5">
                      <div
                        onClick={() => {
                          if (!extracted) setZipIconSingleClicked(true);
                        }}
                        onDoubleClick={handleExtractDemo}
                        title="더블클릭하여 1초 압축 풀기"
                        className={`group w-[132px] p-3 rounded-xl border shadow-lg flex flex-col items-center gap-2 text-center cursor-pointer transition-all ${
                          zipIconSingleClicked && !extracted
                            ? 'bg-sky-400/35 border-sky-200 ring-2 ring-sky-300/60'
                            : 'bg-sky-400/20 hover:bg-sky-400/30 border-sky-300/50'
                        }`}
                      >
                        <div className="relative w-12 h-12 rounded-xl bg-gradient-to-br from-amber-300 via-amber-400 to-amber-600 border border-amber-200 shadow-md flex flex-col items-center justify-center">
                          <div className="w-2.5 h-4 border-x border-dashed border-amber-950/60 bg-amber-100/50 mb-0.5" />
                          <span className="px-1.5 py-0.2 rounded bg-amber-950 text-amber-200 text-[9.5px] font-black tracking-tight">
                            ZIP
                          </span>
                        </div>
                        <span className="text-[11.5px] font-bold text-white leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] break-all">
                          2026_세무결산_거래처증빙.zip
                        </span>
                      </div>

                      {!extracted && (
                        <div
                          onDoubleClick={handleExtractDemo}
                          className="relative rounded-xl bg-amber-50/95 text-amber-950 border border-amber-200 px-3 py-1.5 shadow-md text-[11.5px] font-extrabold whitespace-nowrap select-none"
                        >
                          <span
                            aria-hidden="true"
                            className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-amber-50/95 border-l border-t border-amber-200 rotate-45"
                          />
                          <span>
                            {zipIconSingleClicked ? '💬 빠르게 따닥! 더블클릭해보세요' : '💬 더블클릭해보세요'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 압축 해제 직후 바탕화면 바로 옆에 새로 생기는 노란 윈도우 폴더 아이콘 */}
                    {extracted && (
                      <div className="flex flex-col items-center gap-1.5">
                        <div className="w-[136px] p-3 rounded-xl bg-emerald-400/25 border-2 border-emerald-300/80 shadow-xl flex flex-col items-center gap-1.5 text-center">
                          <div className="relative">
                            <svg viewBox="0 0 48 48" className="w-12 h-12 drop-shadow-md">
                              <path
                                d="M5 11a4 4 0 0 1 4-4h11l4 4h15a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V11z"
                                fill="#F59E0B"
                              />
                              <path
                                d="M5 16h38v21a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V16z"
                                fill="#FBBF24"
                              />
                            </svg>
                            <span className="absolute -top-1 -right-2 px-1.5 py-0.2 rounded-full bg-emerald-500 text-white text-[9px] font-black shadow">
                              NEW
                            </span>
                          </div>
                          <span className="text-[11.5px] font-bold text-white leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] break-all">
                            2026_세무결산_거래처증빙
                          </span>
                          <span className="text-[10px] font-bold text-emerald-200">
                            새 폴더 생성됨
                          </span>
                        </div>
                      </div>
                    )}

                    {/* 실제 윈도우 우클릭 컨텍스트 메뉴 모양 */}
                    {showExtractContextMenu && !extracted && (
                      <div className="w-[240px] rounded-xl bg-white/98 text-slate-800 border border-slate-300 shadow-[0_18px_40px_rgba(0,0,0,0.55)] py-1.5 text-[12px] flex flex-col">
                        <div className="px-3 py-1 text-[11px] text-slate-400 border-b border-slate-100">
                          열기(O)
                        </div>
                        <button
                          type="button"
                          onClick={handleExtractDemo}
                          className="mx-1 my-1 px-2.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-extrabold flex items-center justify-between gap-2 shadow-sm cursor-pointer transition-all hover:scale-[1.01]"
                        >
                          <span className="flex items-center gap-1.5">
                            <span>👻</span>
                            <span>귀신같이 여기에 풀기</span>
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px]">
                            클릭!
                          </span>
                        </button>
                        <div className="px-3 py-1 text-[11px] text-slate-400">
                          잘라내기(T)
                        </div>
                        <div className="px-3 py-1 text-[11px] text-slate-400">
                          복사(C)
                        </div>
                        <div className="px-3 py-1 text-[11px] text-slate-400 border-t border-slate-100">
                          속성(R)
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 우측: 풀리기 전 가벼운 말풍선 안내 또는 풀린 직후 자동으로 열린 실제 윈도우 탐색기 폴더 창 */}
                  {!extracted ? (
                    <div className="relative max-w-[260px] rounded-2xl bg-amber-50/95 text-slate-800 border border-amber-200 px-3.5 py-2.5 shadow-md flex flex-col">
                      {/* 왼쪽을 가리키는 말풍선 꼬리 */}
                      <span
                        aria-hidden="true"
                        className="hidden md:block absolute -left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 bg-amber-50/95 border-l border-b border-amber-200 rotate-45"
                      />
                      <div className="text-[12px] font-extrabold text-amber-950 flex items-center gap-1.5 leading-snug">
                        <span>💬</span>
                        <span>왼쪽 우클릭 메뉴의 [귀신같이 여기에 풀기]를 눌러보세요!</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 w-full max-w-[430px] flex flex-col">
                      {/* 실제 윈도우 파일 탐색기(File Explorer) 폴더 창 */}
                      <div className="rounded-xl overflow-hidden bg-white text-slate-900 border border-slate-300 shadow-[0_22px_50px_rgba(0,0,0,0.55)]">
                        {/* 윈도우 탐색기 상단 타이틀바 */}
                        <div className="h-8 px-3 bg-slate-100 border-b border-slate-200 text-slate-800 flex items-center justify-between text-[11.5px] font-bold">
                          <div className="flex items-center gap-1.5 truncate">
                            <span>📁</span>
                            <span className="truncate">2026_세무결산_거래처증빙 — 파일 탐색기</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setExtracted(false);
                              setZipIconSingleClicked(false);
                              setShowExtractContextMenu(true);
                            }}
                            title="탐색기 닫고 다시 풀기"
                            className="px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10.5px] font-bold cursor-pointer"
                          >
                            다시 풀기 ↺
                          </button>
                        </div>

                        {/* 윈도우 탐색기 주소 표시줄 */}
                        <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 text-[11px] text-slate-600">
                          <span className="text-slate-400">← → ↑</span>
                          <div className="flex-1 px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-700 font-semibold truncate">
                            📁 내 PC ▸ 바탕화면 ▸ 2026_세무결산_거래처증빙
                          </div>
                        </div>

                        {/* 윈도우 탐색기 내부 파일 목록 (이름 / 유형 / 크기) */}
                        <div className="p-2.5 bg-white flex flex-col gap-1">
                          <div className="px-2 py-1 border-b border-slate-100 grid grid-cols-12 text-[10.5px] font-bold text-slate-400">
                            <span className="col-span-7">이름</span>
                            <span className="col-span-3">유형</span>
                            <span className="col-span-2 text-right">크기</span>
                          </div>
                          {EXTRACT_INNER_FILES.map((item) => (
                            <div
                              key={item.id}
                              className="px-2 py-1.5 rounded-md hover:bg-sky-50/80 grid grid-cols-12 items-center gap-1.5 text-[11.5px]"
                            >
                              <div className="col-span-7 flex items-center gap-2 min-w-0">
                                <span
                                  style={{ backgroundColor: item.color }}
                                  className="px-1.5 py-0.5 rounded text-white text-[9px] font-black shrink-0"
                                >
                                  {item.ext}
                                </span>
                                <span className="font-semibold text-slate-800 truncate">
                                  {item.name}
                                </span>
                              </div>
                              <span className="col-span-3 text-[10.5px] text-slate-500 truncate">
                                {item.typeLabel}
                              </span>
                              <span className="col-span-2 text-[10.5px] text-slate-500 text-right">
                                {item.size}
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* 윈도우 탐색기 하단 상태 표시줄 */}
                        <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[10.5px] text-slate-500">
                          <span>3개 항목</span>
                          <span className="font-bold text-teal-700">✓ 0.1초 만에 새 폴더로 풀림</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* ==================== [모드 2] 바탕화면 1초 ZIP 묶기 시연 ==================== */
                <div className="w-full max-w-[780px] mx-auto flex flex-col md:flex-row items-center justify-center gap-5">
                  {/* 좌측: 바탕화면 위 다중 선택된 파일 3개 드래그 박스 + 우클릭 메뉴 */}
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {/* 바탕화면 드래그 선택 영역 */}
                    <div className="p-3 rounded-xl bg-sky-500/15 border-2 border-dashed border-sky-300/70 flex flex-col gap-2">
                      <div className="text-[10.5px] font-bold text-sky-200 px-1 flex items-center justify-between gap-2">
                        <span>바탕화면 파일 선택 ({selectedPackIds.length}개)</span>
                        <span className="text-[10px] text-sky-300/90">클릭해 선택/해제</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {PACK_CANDIDATES.map((f) => {
                          const checked = selectedPackIds.includes(f.id);
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => togglePackSelect(f.id)}
                              className={`w-[92px] p-2 rounded-lg flex flex-col items-center gap-1 text-center transition-all cursor-pointer relative ${
                                checked
                                  ? 'bg-sky-400/30 border border-sky-300 shadow-md'
                                  : 'bg-white/5 border border-white/10 opacity-60 hover:opacity-90'
                              }`}
                            >
                              <span
                                className={`absolute top-1 left-1 w-4 h-4 rounded flex items-center justify-center text-[10px] font-bold ${
                                  checked
                                    ? 'bg-teal-400 text-slate-950'
                                    : 'bg-black/40 border border-white/40 text-transparent'
                                }`}
                              >
                                ✓
                              </span>
                              <div
                                className="w-9 h-10 rounded-md bg-white shadow-sm flex flex-col items-center justify-center border border-slate-200"
                              >
                                <span
                                  style={{ backgroundColor: f.color }}
                                  className="px-1.5 py-0.5 rounded text-white text-[9px] font-black"
                                >
                                  {f.ext}
                                </span>
                              </div>
                              <span className="w-full text-[10px] font-semibold text-white leading-tight truncate drop-shadow">
                                {f.shortLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 우클릭 컨텍스트 메뉴: 귀신같이 ZIP 묶기 */}
                    {showZipContextMenu && !zipped && (
                      <div className="w-[235px] rounded-xl bg-white/98 text-slate-800 border border-slate-300 shadow-[0_18px_40px_rgba(0,0,0,0.55)] py-1.5 text-[12px] flex flex-col">
                        <div className="px-3 py-1 text-[11px] text-slate-400 border-b border-slate-100">
                          열기(O)
                        </div>
                        <button
                          type="button"
                          onClick={handleZipDemo}
                          className="mx-1 my-1 px-2.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-extrabold flex items-center justify-between gap-2 shadow-sm cursor-pointer transition-all hover:scale-[1.01]"
                        >
                          <span className="flex items-center gap-1.5">
                            <span>🗜️</span>
                            <span>귀신같이 ZIP 묶기</span>
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px]">
                            클릭!
                          </span>
                        </button>
                        <div className="px-3 py-1 text-[11px] text-slate-400">
                          보내기(N)
                        </div>
                        <div className="px-3 py-1 text-[11px] text-slate-400 border-t border-slate-100">
                          속성(R)
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 우측: 묶이기 전 가벼운 말풍선 안내 또는 바탕화면에 즉시 생성된 ZIP 아이콘 */}
                  {!zipped ? (
                    <div className="relative max-w-[260px] rounded-2xl bg-amber-50/95 text-slate-800 border border-amber-200 px-3.5 py-2.5 shadow-md flex flex-col">
                      {/* 왼쪽을 가리키는 말풍선 꼬리 */}
                      <span
                        aria-hidden="true"
                        className="hidden md:block absolute -left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 bg-amber-50/95 border-l border-b border-amber-200 rotate-45"
                      />
                      <div className="text-[12px] font-extrabold text-amber-950 flex items-center gap-1.5 leading-snug">
                        <span>💬</span>
                        <span>왼쪽 우클릭 메뉴의 [귀신같이 ZIP 묶기]를 눌러보세요!</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 max-w-[360px] rounded-xl bg-emerald-950/85 backdrop-blur-md border-2 border-emerald-400/70 p-4 text-white flex flex-col items-center text-center gap-2.5 shadow-2xl">
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[11px] font-extrabold">
                        ✓ 바탕화면에 0.1초 생성 완료!
                      </span>
                      <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-300 via-amber-400 to-amber-600 border-2 border-amber-100 shadow-lg flex flex-col items-center justify-center">
                        <div className="w-2.5 h-4 border-x border-dashed border-amber-950/60 bg-amber-100/50 mb-0.5" />
                        <span className="px-1.5 py-0.2 rounded bg-amber-950 text-amber-200 text-[10px] font-black">
                          ZIP
                        </span>
                      </div>
                      <div className="text-[13.5px] font-extrabold text-white break-all">
                        {zipResultName}
                      </div>
                      <div className="text-[11.5px] text-emerald-200">
                        선택한 {selectedPackIds.length}개 파일이 오늘 날짜 이름으로 깔끔하게 묶였습니다.
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setZipped(false);
                          setShowZipContextMenu(true);
                        }}
                        className="mt-1 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11.5px] font-bold cursor-pointer transition-colors"
                      >
                        다시 묶어보기 ↺
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 가상 윈도우 작업표시줄 */}
            <div
              data-keep-dark="true"
              className="absolute bottom-0 inset-x-0 h-8 px-3 bg-black/80 backdrop-blur-md border-t border-white/10 flex items-center justify-between text-[11px] text-zinc-300 z-10"
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 text-white font-semibold cursor-default">
                  <span className="grid grid-cols-2 gap-0.5 w-2.5 h-2.5">
                    <span className="bg-sky-400 rounded-[0.5px]" />
                    <span className="bg-sky-400 rounded-[0.5px]" />
                    <span className="bg-sky-400 rounded-[0.5px]" />
                    <span className="bg-sky-400 rounded-[0.5px]" />
                  </span>
                  <span>시작</span>
                </span>
              </div>
              <div className="flex items-center gap-2.5 text-zinc-400 font-medium cursor-default">
                <span>한</span>
                <span>오후 2:05</span>
              </div>
            </div>
          </div>

          {/* 모니터 하단 턱 (Chin Bezel) */}
          <div
            data-keep-dark="true"
            className="pt-2.5 px-4 flex items-center justify-center text-[11px] text-zinc-400"
          >
            <span className="font-black tracking-[0.22em] text-zinc-400 text-[10.5px]">
              GHOSTI DISPLAY
            </span>
          </div>
        </div>

        {/* 모니터 스탠드 다리 */}
        <div
          data-keep-dark="true"
          className="w-24 h-6 border-x border-zinc-600/70 shadow-inner"
          style={{ background: 'linear-gradient(180deg, #18181b 0%, #3f3f46 50%, #27272a 100%)' }}
        />
        <div
          data-keep-dark="true"
          className="w-60 sm:w-72 h-3 rounded-t-2xl border-t border-zinc-500/70 shadow-lg"
          style={{ background: 'linear-gradient(90deg, #18181b 0%, #52525b 50%, #18181b 100%)' }}
        />
      </div>

      {archiveNotice && (
        <div className="px-3.5 py-2.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-950 text-[12.5px] font-semibold flex items-center justify-between gap-2 cursor-default">
          <span>✓ {archiveNotice}</span>
          <button
            type="button"
            onClick={() => setArchiveNotice(null)}
            className="px-2 py-0.5 rounded bg-white/80 hover:bg-white border border-teal-200 text-[11px] text-teal-800 font-bold shrink-0 cursor-pointer"
          >
            닫기
          </button>
        </div>
      )}
        </>
      )}
    </section>
  );
};

export const GhostSearchInteractiveDojoExperience: React.FC<{
  pendingQuery?: string;
  monitorSectionRef?: React.RefObject<HTMLElement | null>;
}> = ({
  pendingQuery = '',
  monitorSectionRef,
}) => {
  const [activeAccordionStep, setActiveAccordionStep] = useState<1 | 2 | 3>(() =>
    pendingQuery ? 2 : 1,
  );
  const prevStep1DoneRef = useRef<boolean>(Boolean(loadDojoProgress().basics.b1));
  const internalMonitorRef = useRef<HTMLElement | null>(null);
  const effectiveMonitorRef = monitorSectionRef ?? internalMonitorRef;

  useEffect(() => {
    if (pendingQuery) {
      setActiveAccordionStep(2);
    }
  }, [pendingQuery]);

  useEffect(() => {
    const syncStep1 = () => {
      const nextDone = Boolean(loadDojoProgress().basics.b1);
      if (!prevStep1DoneRef.current && nextDone) {
        setActiveAccordionStep(2);
      }
      prevStep1DoneRef.current = nextDone;
    };
    window.addEventListener('ghosti_dojo_progress_updated', syncStep1);
    window.addEventListener('storage', syncStep1);
    return () => {
      window.removeEventListener('ghosti_dojo_progress_updated', syncStep1);
      window.removeEventListener('storage', syncStep1);
    };
  }, []);

  const markStep = (id: GameStepId) => {
    markGhostDojoStep(id);
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* 1단계 · 단축키 호출 연습 */}
      <section className="flex flex-col gap-2">
        <GhostSuperpowerDojo
          variant="basics"
          collapsed={activeAccordionStep !== 1}
          onHeaderClick={() => setActiveAccordionStep(1)}
        />
      </section>

      {/* 2단계 · 4가지 핵심 기능 × 귀신검색창 미리보기 일체형 체험 스테이지 */}
      <section
        ref={effectiveMonitorRef}
        className="p-5 rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-4"
      >
        <GhostSearchDojoStampBoard
          variant="full"
          embeddedInCard={true}
          locked={false}
          collapsed={activeAccordionStep !== 2}
          onHeaderClick={() => setActiveAccordionStep(2)}
        />

        {activeAccordionStep === 2 && (
          <VirtualMonitorSimulator
            onStep={markStep}
            initialQuery={pendingQuery}
            locked={false}
          />
        )}
      </section>

      {/* 3단계 · 광고 없는 1초 스마트 압축 & 풀기 체험 */}
      <SmartArchiveDojoSection
        onStep={markStep}
        monitorSectionRef={effectiveMonitorRef}
        collapsed={activeAccordionStep !== 3}
        onHeaderClick={() => setActiveAccordionStep(3)}
      />
    </div>
  );
};

export const GhostSearchTrainingPage: React.FC = () => {
  const [connected, setConnected] = useState(zCoreBridge.isConnected);
  const [pendingQuery] = useState(() => consumePendingGhostSearchQuery());
  const [realPopupToast, setRealPopupToast] = useState<string | null>(null);
  const [isLaunchingRealWindow, setIsLaunchingRealWindow] = useState(false);
  const monitorSectionRef = useRef<HTMLElement | null>(null);
  const isLaunchingRef = useRef(false);

  const markStep = (id: GameStepId) => {
    markGhostDojoStep(id);
  };

  const triggerRealGhostSearchWindow = async (stage: GhostSearchStage = 'medium', query?: string) => {
    if (isLaunchingRef.current || isLaunchingRealWindow) {
      bringRealGhostSearchPopupToFront(stage, query ?? pendingQuery);
      return;
    }
    isLaunchingRef.current = true;
    setIsLaunchingRealWindow(true);
    window.setTimeout(() => {
      isLaunchingRef.current = false;
      setIsLaunchingRealWindow(false);
    }, 600);
    // [귀신검색창 열기] 단순 창 호출만으로는 '작게 모드'·'크게(갤러리)' 체험 도장을 오표시하지 않습니다.
    // 실제 도장은 도장판 버튼 클릭 또는 검색창 내 [⤡ 작게]·[⤢ 크게(갤러리)] 명시 전환 시에만 기록됩니다.
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ghosti_focus_virtual_monitor_window', { detail: { stage } }),
      );
    }
    const ok = await openRealGhostSearchWindowViaDaemon(stage, query ?? pendingQuery);
    if (ok) {
      if (!_lastGhostSearchWasReused) {
        playBabyGhostChime('summon');
      }
      setRealPopupToast(
        _lastGhostSearchWasReused
          ? '열려 있는 귀신검색창을 화면 앞으로 불러왔습니다.'
          : `귀신검색창(${GHOST_SEARCH_STAGE_LABELS[stage]})을 열었습니다.`,
      );
      setTimeout(() => setRealPopupToast(null), 4000);
    } else {
      monitorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  useEffect(() => {
    if (pendingQuery) {
      monitorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [pendingQuery]);

  useEffect(() => {
    setConnected(zCoreBridge.isConnected);
    const unsub = zCoreBridge.subscribe((c: boolean) => setConnected(c));
    if (!zCoreBridge.isConnected) {
      void zCoreBridge.checkHealth(true).then((ok) => {
        if (ok) setConnected(true);
      });
    }
    return unsub;
  }, []);

  useEffect(() => {
    let baseline: Record<string, number> | null = null;
    const pollTelemetry = async () => {
      if (!zCoreBridge.isConnected) return;
      try {
        const res = await fetch(getZCoreUrl('/api/superpower/telemetry'));
        if (!res.ok) return;
        const data = await res.json();
        const total = (data?.total || {}) as Record<string, number>;
        if (!baseline) {
          baseline = { ...total };
          return;
        }
        const prevBase = baseline;
        baseline = { ...total };
        if (
          (total.ctrl0_summon_bar || 0) > (prevBase.ctrl0_summon_bar || 0) ||
          (total.ghost_search_window_small || 0) > (prevBase.ghost_search_window_small || 0) ||
          (total.ghost_search_window_medium || 0) > (prevBase.ghost_search_window_medium || 0)
        ) {
          window.dispatchEvent(new CustomEvent('ghosti_daemon_ctrl0_summon'));
        }
        if (
          (total.ghost_search_window_large || 0) > (prevBase.ghost_search_window_large || 0) ||
          (total.ghost_search_window_gallery || 0) > (prevBase.ghost_search_window_gallery || 0)
        ) {
          markStep('large');
        }
      } catch {
        /* ignore */
      }
    };
    void pollTelemetry();
    const timer = window.setInterval(() => void pollTelemetry(), 1200);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="flex-1 w-full min-h-full bg-[#D8E1EC]">
      <div className="w-full max-w-[1160px] mx-auto px-4 sm:px-6 md:px-8 py-6 flex flex-col gap-5 pb-20">
        {/* 1단: 귀신검색 정체성 슬로건 + '귀신검색창' 호출 안내 */}
        <div className="flex flex-wrap items-center justify-between gap-3 cursor-default">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline gap-2">
              <h1 className="text-[22px] sm:text-[25px] font-extrabold tracking-tight text-slate-900">
                귀신검색
              </h1>
              <span className="text-[14px] sm:text-[15.5px] font-bold text-teal-800">
                (바탕화면·작업 중 어디서든 바로 불러 쓰는 연습 공간)
              </span>
            </div>
            <p className="text-[15px] sm:text-[16px] font-bold text-slate-800 leading-snug">
              파일 이름 몰라도, 열지 않고 1초 소환 — 계약서 속 문장, 사진 속 글자, 동영상 속 찾던 장면까지 아기귀신 호출(Ctrl+0)로 바로 찾아줍니다.
            </p>
          </div>
          {connected && (
            <button
              type="button"
              aria-busy={isLaunchingRealWindow}
              onClick={() => void triggerRealGhostSearchWindow('medium', pendingQuery)}
              className="group inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 active:bg-teal-700 text-white text-[13px] font-bold border-b-2 border-teal-800 shadow-sm hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] cursor-pointer shrink-0 transition-all duration-150"
            >
              <span>{isLaunchingRealWindow ? '귀신검색창 여는 중...' : '귀신검색창 열기'}</span>
              <span className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true">
                ↗
              </span>
            </button>
          )}
        </div>

        {realPopupToast && (
          <div className="px-4 py-2.5 rounded-lg bg-white border border-slate-300 shadow-xs text-slate-800 text-[13px] font-medium cursor-default">
            {realPopupToast}
          </div>
        )}

        {/* 2~3단: 1단계 단축키 호출 연습 + 2단계 4가지 핵심 기능 × 귀신검색창 미리보기 일체형 체험 스테이지 */}
        <GhostSearchInteractiveDojoExperience
          pendingQuery={pendingQuery}
          monitorSectionRef={monitorSectionRef}
        />

        {/* 4단: 최하단 마무리 배너 — 샘플 체험 후 내 컴퓨터 실전 연결 유도 */}
        {!connected ? (
          <section
            role="status"
            className="px-5 py-4 rounded-2xl bg-amber-50/95 border border-amber-300 border-l-[5px] border-l-amber-500 shadow-sm flex flex-wrap items-center justify-between gap-4 cursor-default"
          >
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-500/20 text-amber-900 text-[11px] font-bold tracking-tight">
                  샘플 체험 모드
                </span>
                <span className="text-[14.5px] font-extrabold text-amber-950">
                  체험해 보셨나요? 이제 내 컴퓨터를 연결해 진짜 내 문서·사진·영상을 1초 만에 찾아보세요!
                </span>
              </div>
              <span className="text-[13px] text-amber-900/85 leading-relaxed">
                위 화면은 체험용 샘플 미리보기입니다. 귀신비서에서 내 컴퓨터를 연결하면 바탕화면 어디서든 Ctrl + 0으로 내 실제 파일을 바로 찾습니다.
              </span>
            </div>
            <button
              type="button"
              data-allow-secretary-jump="true"
              onClick={jumpToGhostSecretary}
              className="group inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 active:bg-teal-700 text-white text-[13px] font-bold border-b-2 border-teal-800 shadow-sm hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-150 cursor-pointer shrink-0"
            >
              <span>귀신비서에서 내 컴퓨터 연결하기</span>
              <span className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true">
                →
              </span>
            </button>
          </section>
        ) : (
          <section className="px-5 py-4 rounded-2xl bg-white border border-slate-300 border-l-[5px] border-l-teal-600 shadow-sm flex flex-wrap items-center justify-between gap-4 cursor-default">
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-teal-500/15 text-teal-900 text-[11px] font-bold tracking-tight">
                  내 컴퓨터 연결됨
                </span>
                <span className="text-[14.5px] font-extrabold text-slate-900">
                  내 컴퓨터 연결이 완료되었습니다! 지금 바로 실제 귀신검색창을 열어 내 파일을 찾아보세요.
                </span>
              </div>
              <span className="text-[13px] text-slate-600 leading-relaxed">
                바탕화면에서 Ctrl + 0 (또는 Ctrl + 우클릭)을 누르거나 오른쪽 버튼을 누르면 실제 내 파일이 담긴 귀신검색창이 열립니다.
              </span>
            </div>
            <button
              type="button"
              aria-busy={isLaunchingRealWindow}
              onClick={() => void triggerRealGhostSearchWindow('medium', pendingQuery)}
              className="group inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 active:bg-teal-700 text-white text-[13px] font-bold border-b-2 border-teal-800 shadow-sm hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] cursor-pointer shrink-0 transition-all duration-150"
            >
              <span>{isLaunchingRealWindow ? '귀신검색창 여는 중...' : '실제 귀신검색창 열기'}</span>
              <span className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true">
                ↗
              </span>
            </button>
          </section>
        )}
      </div>
    </div>
  );
};

export default GhostSearchTrainingPage;
