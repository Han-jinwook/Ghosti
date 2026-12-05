import React, { useCallback, useEffect, useState } from 'react';
import { getZCoreUrl } from '../../services/zCoreBridge';

interface RamSnapshot {
  totalMb: number;
  usedMb: number;
  availMb: number;
  percent: number;
}

interface BrowserCacheInfo {
  id: 'chrome' | 'edge' | 'whale' | string;
  nameKo: string;
  exe: string;
  exePath: string;
  isRunning: boolean;
  processCount: number;
  isActiveAppBrowser: boolean;
  profileCount: number;
  cacheBytes: number;
  cacheMb: number;
  cacheFileCount: number;
  memorySaverEnabled: boolean;
  memorySaverSupported: boolean;
}

interface TopProcessInfo {
  name: string;
  pid: number;
  pids: number[];
  memoryMb: number;
  processCount: number;
}

interface BoostResultData {
  ok: boolean;
  asyncRestart?: boolean;
  completedAt?: number;
  beforeRam?: RamSnapshot;
  afterRam?: RamSnapshot;
  ramFreedMb?: number;
  tempFreedMb?: number;
  browserFreedMb?: number;
  totalFreedMb?: number;
  cleanedBrowsers?: Array<{
    id: string;
    nameKo: string;
    freedMb: number;
    memorySaverEnabled: boolean;
    restarted: boolean;
  }>;
  memorySaverEnabledBrowsers?: string[];
  stoppedProcesses?: Array<{ pid: number; name: string; memoryMb: number }>;
  safetyGuaranteeKo?: string;
}

interface BoostScanData {
  ok: boolean;
  ram: RamSnapshot;
  browsers: BrowserCacheInfo[];
  totalBrowserCacheBytes: number;
  totalBrowserCacheMb: number;
  temp: { path: string; sizeBytes: number; sizeMb: number; fileCount: number };
  topProcesses: TopProcessInfo[];
  safetyGuaranteeKo: string;
  lastResult?: BoostResultData | null;
}

function detectActiveBrowserId(): 'chrome' | 'edge' | 'whale' {
  if (typeof navigator === 'undefined') return 'chrome';
  const ua = navigator.userAgent || '';
  if (/Whale\//i.test(ua)) return 'whale';
  if (/Edg\//i.test(ua)) return 'edge';
  return 'chrome';
}

function formatMbLabel(mb: number): string {
  if (!Number.isFinite(mb) || mb <= 0) return '0MB';
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)}GB`;
  return `${Math.round(mb)}MB`;
}

function formatFriendlyAppName(exeName: string): string {
  return String(exeName || '').replace(/\.exe$/i, '');
}

interface BrowserSpeedBoostCardProps {
  zConnected: boolean;
}

export const BrowserSpeedBoostCard: React.FC<BrowserSpeedBoostCardProps> = ({ zConnected }) => {
  const [scan, setScan] = useState<BoostScanData | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 체크 상태: 임시 찌꺼기는 기본 ON, 인터넷 찌꺼기(브라우저 2~3초 재시작)는 기본 OFF
  const [cleanTemp, setCleanTemp] = useState(true);
  const [cleanBrowsers, setCleanBrowsers] = useState(false);
  const [enableMemorySaver, setEnableMemorySaver] = useState(true);
  const [selectedBrowserIds, setSelectedBrowserIds] = useState<Record<string, boolean>>({});
  const [selectedProcessNames, setSelectedProcessNames] = useState<Record<string, boolean>>({});

  const [showConfirmRestart, setShowConfirmRestart] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [restartingNotice, setRestartingNotice] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<BoostResultData | null>(null);

  const activeBrowserId = detectActiveBrowserId();

  const runScan = useCallback(async (silent = false) => {
    if (!zConnected) return;
    if (!silent) {
      setLoading(true);
      setErrorMsg(null);
    }
    try {
      const res = await fetch(
        getZCoreUrl(`/api/care/browser-boost-scan?activeBrowserId=${encodeURIComponent(activeBrowserId)}`),
        { cache: 'no-store' }
      );
      const data = (await res.json()) as BoostScanData & { error?: string };
      if (!res.ok || !data?.ok) {
        if (!silent) {
          setErrorMsg('진단 정보를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.');
        }
        return;
      }
      setScan(data);
      if (!silent) {
        const nextBrowsers: Record<string, boolean> = {};
        for (const b of data.browsers || []) {
          nextBrowsers[b.id] = true;
        }
        setSelectedBrowserIds(nextBrowsers);
      }
      if (data.lastResult && data.lastResult.ok) {
        setLastResult(data.lastResult);
      }
    } catch {
      if (!silent) {
        setErrorMsg('내 컴퓨터와 연결을 확인하는 중이에요. 잠시 후 다시 눌러 주세요.');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [zConnected, activeBrowserId]);

  useEffect(() => {
    if (zConnected) {
      void runScan(false);
    }
  }, [zConnected, runScan]);

  // 브라우저 재실행 직후 다른 탭들이 모두 복구되면서 RAM이 안정화되므로,
  // +3초 / +8초 / +15초 시점에 조용히 실시간 RAM을 재측정해 윈도우 작업 관리자 수치와 100% 일치시킵니다.
  useEffect(() => {
    if (!zConnected || !lastResult?.ok || !lastResult?.completedAt) return;
    const t1 = window.setTimeout(() => void runScan(true), 3000);
    const t2 = window.setTimeout(() => void runScan(true), 8000);
    const t3 = window.setTimeout(() => void runScan(true), 15000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [zConnected, lastResult?.ok, lastResult?.completedAt, runScan]);

  const activeBrowserLabel =
    activeBrowserId === 'whale'
      ? '네이버 웨일'
      : activeBrowserId === 'edge'
      ? '엣지'
      : '크롬';

  const checkedBrowserList = (scan?.browsers || []).filter((b) => selectedBrowserIds[b.id]);

  const executeBoost = useCallback(async () => {
    if (!zConnected || executing) return;
    setExecuting(true);
    setShowConfirmRestart(false);
    setErrorMsg(null);

    const stopPids: number[] = [];
    for (const p of scan?.topProcesses || []) {
      if (selectedProcessNames[p.name]) {
        for (const pid of p.pids || [p.pid]) {
          stopPids.push(pid);
        }
      }
    }

    const browserIds = cleanBrowsers
      ? checkedBrowserList.map((b) => b.id)
      : [];

    try {
      if (cleanBrowsers && browserIds.length > 0) {
        try {
          window.localStorage.setItem('ghosti_browser_boost_pending_ts', String(Date.now()));
        } catch {
          /* ignore */
        }
      }

      const res = await fetch(getZCoreUrl('/api/care/browser-boost-execute'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cleanTemp,
          stopProcessPids: stopPids,
          cleanBrowsers: cleanBrowsers && browserIds.length > 0,
          browserIds,
          enableMemorySaver,
          activeBrowserId,
          returnUrl: typeof window !== 'undefined' ? window.location.href : '',
        }),
      });
      const data = (await res.json()) as BoostResultData & { message?: string; error?: string };
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.message || '정리하는 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.');
        return;
      }

      if (data.asyncRestart) {
        setRestartingNotice(
          `${activeBrowserLabel} 창이 2~3초간 닫혔다가 보던 화면 그대로 다시 열립니다. 로그인·쿠키·즐겨찾기는 100% 안전해요.`
        );
        return;
      }

      setLastResult(data);
      setSelectedProcessNames({});
      void runScan();
    } catch {
      setErrorMsg('정리 요청을 보내지 못했어요. 다시 시도해 주세요.');
    } finally {
      setExecuting(false);
    }
  }, [
    zConnected,
    executing,
    scan,
    selectedProcessNames,
    cleanTemp,
    cleanBrowsers,
    checkedBrowserList,
    enableMemorySaver,
    activeBrowserId,
    activeBrowserLabel,
    runScan,
  ]);

  const handlePrimaryClick = () => {
    if (cleanBrowsers && checkedBrowserList.length > 0) {
      setShowConfirmRestart(true);
      return;
    }
    void executeBoost();
  };

  const hasAnySelected =
    cleanTemp ||
    (cleanBrowsers && checkedBrowserList.length > 0) ||
    Object.values(selectedProcessNames).some(Boolean);

  return (
    <div className="md:col-span-2 text-left p-4 rounded-xl bg-emerald-50/55 border border-emerald-200/80 flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-emerald-950 text-[13.5px]">
              ⚡ 느려진 컴퓨터 한 번에 가볍게 만들기
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10.5px] font-bold">
              크롬 · 엣지 · 웨일 지원
            </span>
          </div>
          <span className="text-slate-600 leading-relaxed text-[12px]">
            오래 써서 무거워진 인터넷 찌꺼기와 임시 파일을 한 번에 비워 속도를 되살립니다.
          </span>
        </div>

        <button
          type="button"
          onClick={() => void runScan()}
          disabled={!zConnected || loading}
          className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
        >
          {loading ? '확인 중...' : '🔄 다시 확인'}
        </button>
      </div>

      {/* 로그인·쿠키·즐겨찾기 100% 안전 안심 배지 */}
      <div className="px-3 py-2 rounded-lg bg-white/95 border border-emerald-200 text-[11.5px] text-emerald-950 leading-snug">
        🛡️ <strong>로그인 · 쿠키 · 즐겨찾기(북마크)는 그대로 안전하게 지켜드려요.</strong>
        <span className="text-slate-600"> 내 사진과 문서는 건드리지 않고 쌓인 찌꺼기만 비웁니다.</span>
      </div>

      {/* 정리 완료 후 전/후 비교 배너 */}
      {lastResult && lastResult.ok && (
        <div className="p-3 rounded-xl bg-teal-900 text-white text-[12px] flex flex-col gap-1.5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-teal-200">
              ✅ 컴퓨터가 한결 가벼워졌어요!
            </span>
            <button
              type="button"
              onClick={() => setLastResult(null)}
              className="text-[11px] text-teal-200/80 hover:text-white cursor-pointer"
            >
              닫기
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5 text-[11.5px]">
            <div className="px-2.5 py-1.5 rounded-lg bg-white/10">
              <div className="text-teal-200/90 text-[10.5px]">비운 찌꺼기</div>
              <div className="font-bold">
                총 {formatMbLabel(lastResult.totalFreedMb || 0)}
              </div>
              {(lastResult.cleanedBrowsers || []).length > 0 && (
                <div className="text-[10px] text-teal-100/80 mt-0.5 truncate">
                  {lastResult.cleanedBrowsers!
                    .map((b) => `${b.nameKo.replace(/^구글 |^마이크로소프트 |^네이버 /, '')} ${formatMbLabel(b.freedMb)}`)
                    .join(' · ')}
                </div>
              )}
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-white/10">
              <div className="text-teal-200/90 text-[10.5px]">메모리 사용량 (실시간)</div>
              <div className="font-bold">
                {(() => {
                  const beforePct = lastResult.beforeRam?.percent;
                  const beforeUsed = lastResult.beforeRam?.usedMb ?? 0;
                  // 브라우저가 다시 열린 뒤 실시간 실측(scan.ram)을 최우선 사용해 윈도우 작업 관리자와 일치시킴
                  const liveRam = scan?.ram && scan.ram.totalMb > 0 ? scan.ram : lastResult.afterRam;
                  const afterPct = liveRam?.percent;
                  const afterUsed = liveRam?.usedMb ?? 0;
                  const diffMb = beforeUsed > 0 && afterUsed > 0 ? beforeUsed - afterUsed : 0;
                  return (
                    <>
                      {beforePct ?? '-'}% ➔ {afterPct ?? '-'}%
                      {diffMb >= 50 ? ` (-${formatMbLabel(diffMb)})` : ''}
                    </>
                  );
                })()}
              </div>
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-white/10">
              <div className="text-teal-200/90 text-[10.5px]">메모리 절약 기능</div>
              <div className="font-bold">
                {(lastResult.memorySaverEnabledBrowsers || []).length > 0
                  ? `${lastResult.memorySaverEnabledBrowsers!.join(', ')} 켜짐`
                  : '유지됨'}
              </div>
            </div>
          </div>
          <div className="text-[11px] text-teal-100/90">
            🛡️ 로그인 · 쿠키 · 즐겨찾기(북마크)는 안전하게 유지되었습니다.
          </div>
        </div>
      )}

      {restartingNotice && (
        <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-[12px] font-semibold">
          ⏳ {restartingNotice}
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11.5px]">
          ⚠️ {errorMsg}
        </div>
      )}

      {scan && (
        <>
          {/* 한눈에 보는 현재 상태 3칸 */}
          <div className="grid grid-cols-3 gap-2 text-[11.5px]">
            <div className="p-2.5 rounded-lg bg-white border border-slate-200">
              <div className="text-slate-500 text-[10.5px]">현재 메모리</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {scan.ram.percent}% 사용 중
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-white border border-slate-200">
              <div className="text-slate-500 text-[10.5px]">인터넷 찌꺼기</div>
              <div className="font-bold text-emerald-800 mt-0.5">
                {formatMbLabel(scan.totalBrowserCacheMb)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-white border border-slate-200">
              <div className="text-slate-500 text-[10.5px]">임시 찌꺼기</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {formatMbLabel(scan.temp.sizeMb)}
              </div>
            </div>
          </div>

          {/* 선택지 1: 윈도우 임시 찌꺼기 */}
          <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={cleanTemp}
              onChange={(e) => setCleanTemp(e.target.checked)}
              className="mt-0.5 accent-emerald-700"
            />
            <div className="flex flex-col text-[12px]">
              <span className="font-bold text-slate-900">
                윈도우 임시 찌꺼기 비우기 ({formatMbLabel(scan.temp.sizeMb)})
              </span>
              <span className="text-slate-500 text-[11px]">
                지금 쓰는 파일은 건너뛰고 안 쓰는 임시 찌꺼기만 안전하게 비워요.
              </span>
            </div>
          </label>

          {/* 선택지 2: 인터넷 찌꺼기 비우기 + 메모리 절약 켜기 (기본 해제) */}
          <div className="p-2.5 rounded-lg bg-white border border-emerald-200 flex flex-col gap-2">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={cleanBrowsers}
                onChange={(e) => {
                  setCleanBrowsers(e.target.checked);
                  if (!e.target.checked) setShowConfirmRestart(false);
                }}
                className="mt-0.5 accent-emerald-700"
              />
              <div className="flex flex-col text-[12px]">
                <span className="font-bold text-emerald-950">
                  인터넷 찌꺼기 비우기 + 메모리 절약 켜기 ({formatMbLabel(scan.totalBrowserCacheMb)})
                  <span className="ml-1.5 text-[10.5px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                    2~3초 다시 열림
                  </span>
                </span>
                <span className="text-slate-600 text-[11px] leading-snug mt-0.5">
                  창이 잠깐 닫혔다 <strong>지금 보던 화면 그대로</strong> 다시 열려요.{' '}
                  <strong>로그인·쿠키·즐겨찾기는 안전해요.</strong>
                </span>
              </div>
            </label>

            {scan.browsers.length > 0 && (
              <div className="pl-6 flex flex-wrap gap-1.5">
                {scan.browsers.map((b) => (
                  <label
                    key={b.id}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] cursor-pointer ${
                      cleanBrowsers && selectedBrowserIds[b.id]
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!cleanBrowsers}
                      checked={Boolean(selectedBrowserIds[b.id])}
                      onChange={(e) =>
                        setSelectedBrowserIds((prev) => ({ ...prev, [b.id]: e.target.checked }))
                      }
                      className="accent-emerald-700"
                    />
                    <span>{b.nameKo}</span>
                    <span className="text-slate-500">({formatMbLabel(b.cacheMb)})</span>
                    {b.isActiveAppBrowser && (
                      <span className="px-1 py-0.2 rounded bg-teal-600 text-white text-[9.5px] font-bold">
                        사용 중
                      </span>
                    )}
                    {!b.memorySaverEnabled && b.memorySaverSupported && (
                      <span className="text-[10px] text-amber-700">절약 꺼짐</span>
                    )}
                  </label>
                ))}
              </div>
            )}

            {cleanBrowsers && (
              <label className="pl-6 flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableMemorySaver}
                  onChange={(e) => setEnableMemorySaver(e.target.checked)}
                  className="accent-emerald-700"
                />
                <span>앞으로 덜 느려지도록 <strong>메모리 절약 기능</strong>도 자동으로 켜기</span>
              </label>
            )}
          </div>

          {/* 선택지 3: 메모리를 많이 쓰는 프로그램 (필요한 것만 선택 종료) */}
          {scan.topProcesses.length > 0 && (
            <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex flex-col gap-1.5">
              <div className="text-[11.5px] font-bold text-slate-800">
                지금 메모리를 많이 쓰는 프로그램{' '}
                <span className="font-normal text-slate-500">(안 쓰는 것만 골라 끌 수 있어요)</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {scan.topProcesses.map((p) => (
                  <label
                    key={p.name}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] cursor-pointer ${
                      selectedProcessNames[p.name]
                        ? 'bg-rose-50 border-rose-300 text-rose-900 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(selectedProcessNames[p.name])}
                      onChange={(e) =>
                        setSelectedProcessNames((prev) => ({ ...prev, [p.name]: e.target.checked }))
                      }
                      className="accent-rose-600"
                    />
                    <span>{formatFriendlyAppName(p.name)}</span>
                    <span className="text-slate-500">({formatMbLabel(p.memoryMb)})</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 2~3초 재시작 전 안심 확인 박스 */}
          {showConfirmRestart ? (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 flex flex-col gap-2 text-[12px] text-amber-950">
              <div className="font-bold">
                인터넷 창이 2~3초간 닫혔다가 보던 화면 그대로 다시 열립니다.
              </div>
              <div className="text-[11.5px] leading-relaxed">
                • <strong>로그인 · 쿠키 · 즐겨찾기(북마크)는 100% 안전하게 유지됩니다.</strong><br />
                • ⚠️ 열린 탭 주소는 자동 복구되지만, <strong>작성 중인 글(블로그·문서·댓글)이나 진행 중인 결제창</strong>은 먼저 저장·완료한 뒤 실행해 주세요.
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  data-keep-dark="true"
                  onClick={() => void executeBoost()}
                  disabled={executing}
                  className="px-3.5 py-1.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11.5px] transition cursor-pointer"
                >
                  {executing ? '가볍게 만드는 중...' : '✅ 네, 지금 바로 진행하기'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowConfirmRestart(false)}
                  className="px-3 py-1.5 rounded-full bg-white border border-slate-300 text-slate-700 font-semibold text-[11.5px] hover:bg-slate-50 cursor-pointer"
                >
                  취소
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {cleanBrowsers && (
                <div className="px-3 py-2 rounded-lg bg-amber-50/90 border border-amber-200 text-[11.5px] text-amber-900 leading-relaxed break-keep">
                  ⚠️ 열린 탭 주소는 자동 복구되지만, <strong>작성 중인 글(블로그·문서·댓글)이나 진행 중인 결제창</strong>은 먼저 저장·완료한 뒤 실행해 주세요.
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-keep-dark="true"
                  onClick={handlePrimaryClick}
                  disabled={!zConnected || executing || !hasAnySelected}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-emerald-400/50 text-white font-semibold text-[12px] transition cursor-pointer shadow-xs disabled:opacity-50"
                >
                  <span>⚡</span>
                  <span>{executing ? '가볍게 만드는 중...' : '선택한 항목으로 가볍게 만들기'}</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
