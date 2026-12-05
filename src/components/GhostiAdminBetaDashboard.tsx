import React, { useCallback, useEffect, useMemo, useState } from 'react';

interface BetaParticipantRow {
  email: string;
  first_login_at: string | null;
  zcore_connected_at: string | null;
  zcore_version: string | null;
  free1_secretary_at: string | null;
  free2_search_at: string | null;
  device_integration_at?: string | null;
  free3_photo_share_at: string | null;
  completedCount: number;
  all_completed_at: string | null;
  last_activity_at: string | null;
}

interface BetaParticipantsResponse {
  ok: boolean;
  campaign?: string;
  totalParticipants?: number;
  qualifiedCount?: number;
  participants?: BetaParticipantRow[];
  error?: string;
}

function fmtShortTime(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}/${dd} ${hh}:${mi}`;
  } catch {
    return '';
  }
}

export const GhostiAdminBetaDashboard: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [onlyQualified, setOnlyQualified] = useState(false);
  const [periodMode, setPeriodMode] = useState<'all' | 'official_beta'>('all');
  const [searchEmail, setSearchEmail] = useState('');
  const [copiedNotice, setCopiedNotice] = useState('');
  const [data, setData] = useState<BetaParticipantsResponse | null>(null);

  const fetchParticipants = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      qs.set('campaign', 'vip_beta_202612');
      if (onlyQualified) qs.set('onlyQualified', 'true');
      if (periodMode === 'official_beta') {
        qs.set('from', '2026-12-14T00:00:00+09:00');
        qs.set('to', '2026-12-31T23:59:59+09:00');
      }
      const res = await fetch(`/.netlify/functions/beta-participants-proxy?${qs.toString()}`);
      const json: BetaParticipantsResponse = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || `조회 실패 (HTTP ${res.status})`);
      } else {
        setData(json);
      }
    } catch (e: any) {
      setError(e?.message || '네트워크 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  }, [onlyQualified, periodMode]);

  useEffect(() => {
    void fetchParticipants();
  }, [fetchParticipants]);

  const filteredRows = useMemo(() => {
    const list = data?.participants || [];
    const q = searchEmail.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) => (r.email || '').toLowerCase().includes(q));
  }, [data, searchEmail]);

  const totalCount = data?.totalParticipants ?? filteredRows.length;
  const qualifiedCount =
    data?.qualifiedCount ?? filteredRows.filter((r) => r.completedCount >= 6 || Boolean(r.all_completed_at)).length;
  const ratePct = totalCount > 0 ? Math.round((qualifiedCount / totalCount) * 100) : 0;

  const copyQualifiedEmails = async () => {
    const emails = filteredRows
      .filter((r) => r.completedCount >= 6 || Boolean(r.all_completed_at))
      .map((r) => r.email)
      .filter(Boolean);
    if (emails.length === 0) {
      setCopiedNotice('복사할 6/6 완주자 이메일이 아직 없습니다.');
      window.setTimeout(() => setCopiedNotice(''), 2500);
      return;
    }
    try {
      await navigator.clipboard.writeText(emails.join('\n'));
      setCopiedNotice(`6/6 완주자 ${emails.length}명 이메일을 클립보드에 복사했습니다!`);
    } catch {
      setCopiedNotice('클립보드 복사에 실패했습니다.');
    }
    window.setTimeout(() => setCopiedNotice(''), 3000);
  };

  const renderStepCell = (iso: string | null | undefined, sub?: string | null) => {
    if (!iso) {
      return <span className="text-slate-300 font-medium">-</span>;
    }
    return (
      <div className="inline-flex flex-col items-center leading-tight">
        <span className="text-emerald-600 font-bold text-[12px]">✅ 완료</span>
        <span className="text-[10.5px] text-slate-500">{fmtShortTime(iso)}</span>
        {sub ? <span className="text-[10px] text-teal-700 font-semibold">v{sub}</span> : null}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* 헤더 */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-teal-600 text-white text-[11px] font-bold">
                Ghosti Admin
              </span>
              <span className="text-xs text-slate-500 font-medium">
                MerlinHub 중앙 DB 실시간 연동 (`ghosti_beta_milestones`)
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              👻 VIP 베타 완주 현황 (`2026-12-14 ~ 12-31` · 지금부터 실가동)
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/"
              className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
            >
              ← 귀신같이 앱으로
            </a>
            <button
              type="button"
              onClick={() => void fetchParticipants()}
              disabled={loading}
              className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {loading ? '조회 중...' : '🔄 새로고침'}
            </button>
          </div>
        </div>

        {/* KPI 카드 3개 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500">총 참여자 (로그인 기준)</div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">{totalCount.toLocaleString()}명</div>
          </div>
          <div className="bg-white rounded-xl border border-emerald-200 p-4">
            <div className="text-xs font-semibold text-emerald-700">6/6 전체 완주자 (Pro 1년 지급 대상)</div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-600">{qualifiedCount.toLocaleString()}명</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500">코스 전체 완주율</div>
            <div className="mt-1 text-2xl font-extrabold text-teal-600">{ratePct}%</div>
          </div>
        </div>

        {/* 필터 바 */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPeriodMode('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                periodMode === 'all'
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              전체 기간 (사전 테스트 포함)
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('official_beta')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                periodMode === 'official_beta'
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              본 베타 기간 (12/14 ~ 12/31)
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyQualified}
                onChange={(e) => setOnlyQualified(e.target.checked)}
                className="accent-teal-600"
              />
              <span>6/6 완주자만 보기</span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchEmail}
              onChange={(e) => setSearchEmail(e.target.value)}
              placeholder="이메일 검색..."
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 outline-none focus:border-teal-600"
            />
            <button
              type="button"
              onClick={() => void copyQualifiedEmails()}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              📋 완주자 이메일 일괄 복사
            </button>
          </div>
        </div>

        {copiedNotice && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs font-semibold text-emerald-800">
            {copiedNotice}
          </div>
        )}
        {error && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700">
            ⚠️ {error}
          </div>
        )}

        {/* 실시간 현황 테이블 */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4 font-bold">이메일</th>
                <th className="py-3 px-3 font-bold text-center">1. 로그인</th>
                <th className="py-3 px-3 font-bold text-center">2. PC 엔진</th>
                <th className="py-3 px-3 font-bold text-center">3. 귀신비서</th>
                <th className="py-3 px-3 font-bold text-center">4. 귀신검색</th>
                <th className="py-3 px-3 font-bold text-center">5. 내 기기 통합</th>
                <th className="py-3 px-3 font-bold text-center">6. 사진 공유</th>
                <th className="py-3 px-3 font-bold text-center">완주 상태</th>
                <th className="py-3 px-4 font-bold text-right">최종 활동</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    실시간 참여 현황을 불러오는 중입니다...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    조건에 해당하는 베타 참여 기록이 아직 없습니다.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isDone = row.completedCount >= 6 || Boolean(row.all_completed_at);
                  return (
                    <tr
                      key={row.email}
                      className={isDone ? 'bg-emerald-50/40 hover:bg-emerald-50/70' : 'hover:bg-slate-50'}
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">{row.email}</td>
                      <td className="py-3 px-3 text-center">{renderStepCell(row.first_login_at)}</td>
                      <td className="py-3 px-3 text-center">
                        {renderStepCell(row.zcore_connected_at, row.zcore_version)}
                      </td>
                      <td className="py-3 px-3 text-center">{renderStepCell(row.free1_secretary_at)}</td>
                      <td className="py-3 px-3 text-center">{renderStepCell(row.free2_search_at)}</td>
                      <td className="py-3 px-3 text-center">{renderStepCell(row.device_integration_at)}</td>
                      <td className="py-3 px-3 text-center">{renderStepCell(row.free3_photo_share_at)}</td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {isDone ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold">
                            🏆 6/6 완주
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
                            {row.completedCount}/6 진행 중
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500 whitespace-nowrap">
                        {fmtShortTime(row.last_activity_at) || '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
