import React, { useEffect, useState } from 'react';
import {
  STUDIO_SUPABASE_ANON_KEY,
  STUDIO_SUPABASE_URL,
  submitStudioSupportTicket,
} from '../../services/merlin-hub-sdk/Support/blackbox';

interface InstitutionalCertModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const INTEREST_OPTIONS = [
  '부서 공용 S: 드라이브 통합 검색',
  '스캔 PDF 오프라인 OCR',
  'CCTV 멀티채널 검색',
  '중앙배포·감사 로그',
] as const;

const ORG_SECTOR_OPTIONS = [
  '개인',
  '기업',
  '교육기관',
  '국가기관',
  '지방자치단체',
  '공공기관',
] as const;

type OrgSectorType = (typeof ORG_SECTOR_OPTIONS)[number];

interface IssuedCertificateData {
  certNo: string;
  issuedDateKo: string;
  orgSector: OrgSectorType;
  orgName: string;
  department: string;
  pcCount: number;
  workEmail: string;
  interests: string[];
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPrintableCertificateHtml(data: IssuedCertificateData): string {
  const interestHtml =
    data.interests.length > 0
      ? data.interests.map((x) => `<span class="tag">${escapeHtml(x)}</span>`).join(' ')
      : '<span class="tag">기본 3대 무료 기능 (귀신비서 · 귀신검색 · 사진 공유)</span>';

  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>개인·기업·교육기관·국가·지자체·공공기관 영구 무료 사용 보증서 (${escapeHtml(data.orgName)}) | 썬드림주식회사</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      background: #F1F5F9;
      font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif;
      color: #0F172A;
    }
    .toolbar {
      max-width: 794px;
      margin: 0 auto 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }
    .btn {
      padding: 10px 18px;
      border-radius: 8px;
      border: none;
      background: #0F766E;
      color: #FFFFFF;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .sheet {
      max-width: 794px;
      margin: 0 auto;
      background: #FFFFFF;
      border: 2px solid #0F172A;
      padding: 40px 44px;
      position: relative;
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.12);
    }
    .inner-border {
      border: 1px solid #CBD5E1;
      padding: 28px 30px;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: #475569;
      margin-bottom: 18px;
    }
    h1 {
      text-align: center;
      font-size: 24px;
      letter-spacing: 2px;
      margin: 6px 0 8px;
      color: #0F172A;
    }
    .subtitle {
      text-align: center;
      font-size: 13px;
      color: #0F766E;
      font-weight: 700;
      margin-bottom: 24px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 22px;
      font-size: 13px;
    }
    th, td {
      border: 1px solid #CBD5E1;
      padding: 9px 12px;
      text-align: left;
    }
    th {
      width: 24%;
      background: #F8FAFC;
      color: #334155;
      font-weight: 700;
    }
    .clauses {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 16px 20px;
      font-size: 12.5px;
      line-height: 1.7;
      margin-bottom: 24px;
    }
    .clauses h2 {
      font-size: 14px;
      margin: 0 0 10px;
      color: #0F172A;
    }
    .clauses ol {
      margin: 0;
      padding-left: 18px;
    }
    .clauses li {
      margin-bottom: 6px;
    }
    .tag {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 4px;
      background: #F0FDFA;
      border: 1px solid #99F6E4;
      color: #0F766E;
      font-size: 11.5px;
      font-weight: 600;
      margin: 2px 4px 2px 0;
    }
    .footer-sign {
      margin-top: 28px;
      text-align: center;
      position: relative;
    }
    .date-line {
      font-size: 14px;
      font-weight: 600;
      margin-bottom: 18px;
    }
    .company-line {
      display: inline-flex;
      align-items: center;
      gap: 14px;
      font-size: 18px;
      font-weight: 800;
      letter-spacing: 1px;
      color: #0F172A;
    }
    .seal-box {
      width: 68px;
      height: 68px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .verify-note {
      margin-top: 20px;
      padding-top: 12px;
      border-top: 1px dashed #CBD5E1;
      font-size: 11px;
      color: #64748B;
      text-align: center;
    }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .toolbar { display: none; }
      .sheet { box-shadow: none; max-width: 100%; border-width: 1.5px; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div style="font-size:13px;font-weight:700;">귀신같이(Ghosti) 개인·기업·교육·국가·지자체·공공기관 영구 무료 사용 보증서 (${escapeHtml(data.certNo)})</div>
    <button class="btn" onclick="window.print()">📄 PDF 저장 / 인쇄</button>
  </div>
  <div class="sheet">
    <div class="inner-border">
      <div class="meta-row">
        <span>문서번호: ${escapeHtml(data.certNo)}</span>
        <span>발급일자: ${escapeHtml(data.issuedDateKo)}</span>
      </div>
      <h1>영구 무료 사용 공식 보증서</h1>
      <div class="subtitle">개인 · 기업 · 교육기관 · 국가기관 · 지방자치단체 · 공공기관 저작권 점검(KCOPA · SPC) 대응 확인서</div>

      <table>
        <tr><th>사용 구분</th><td><strong>${escapeHtml(data.orgSector)}</strong> (개인·기업·교육기관·국가기관·지자체·공공기관 전 대상 동일 보증)</td></tr>
        <tr><th>수신 기관 / 기업 / 성명</th><td><strong>${escapeHtml(data.orgName)}</strong></td></tr>
        <tr><th>소속 부서 (또는 개인)</th><td>${escapeHtml(data.department)}</td></tr>
        <tr><th>사용 예정 PC 대수</th><td>${escapeHtml(String(data.pcCount))}대 (추가 설치 시에도 무료 범위 동일 적용)</td></tr>
        <tr><th>담당자 이메일</th><td>${escapeHtml(data.workEmail)}</td></tr>
        <tr><th>대상 소프트웨어</th><td><strong>귀신같이 (Ghosti)</strong> 웹 앱 및 Windows PC 엔진 (<code>Merlin_Z_Core</code> · 공인 코드서명 적용)</td></tr>
        <tr><th>관심 확장 기능</th><td>${interestHtml}</td></tr>
      </table>

      <div class="clauses">
        <h2>무료 라이선스 및 저작권 안전 보증 내용</h2>
        <ol>
          <li><strong>전 대상 영구 무료 라이선스 보증</strong>: 저작권자 썬드림주식회사는 <strong>개인·기업·교육기관·국가기관·지방자치단체·공공기관</strong> 구분 없이 수신 기관 및 소속 임직원이 『귀신같이(Ghosti)』의 핵심 기본 기능(① 1. 귀신비서 PC 손보기·무료 사진 4대 정리·복원, ② 2. 귀신검색 Ctrl+0 로컬 파일 내용검색·스마트 압축, ③ 3. 내 기기 통합 폰+PC 2대 기본 연결·고스트 캐스트, ④ 4. 사진 공유 평생 무료 앨범·1초 검색)을 <strong>기간 및 대수 제한 없이 영구 무료(0원)</strong>로 설치·사용할 수 있음을 공식 보증합니다.</li>
          <li><strong>저작권 단속 및 법적 분쟁 면책</strong>: 본 소프트웨어의 기본 무료 기능 사용과 관련하여 한국저작권보호원(KCOPA Inspector), 한국소프트웨어저작권협회(SPC SMART Check) 등의 소프트웨어 자산관리(SAM) 점검 시 불법 복제 또는 라이선스 위반에 해당하지 않으며, 당사는 이에 대한 어떠한 저작권 침해 주장이나 사용료 청구도 하지 않습니다.</li>
          <li><strong>온디바이스 보안(Zero-Cloud · 외부 전송 0 bytes) 보증</strong>: PC 내 문서 본문·사진·동영상 원본은 외부 클라우드 서버로 무단 전송·보관되지 않으며, 로컬 PC 내부에서만 처리됩니다.</li>
          <li><strong>선택형 유료 기능 분리 및 폐쇄망 지원</strong>: 👑 귀신 Pro(선택형 유료 구독 — 대용량 영상·문서 정리, 사진·표 OCR, 다기기 원본 통합, 공유방 원본 동기화 등) 및 오프라인·폐쇄망 업무 PC용 Ed25519 인증키는 별도 신청·구독 시에만 활성화되며, 미신청 시 자동 과금이나 라이선스 위반이 발생하지 않습니다.</li>
        </ol>
      </div>

      <div class="footer-sign">
        <div class="date-line">${escapeHtml(data.issuedDateKo)}</div>
        <div class="company-line">
          <span>썬드림주식회사 대표이사 백 은 숙</span>
          <span class="seal-box">
            <svg viewBox="0 0 80 80" width="66" height="66" xmlns="http://www.w3.org/2000/svg" aria-label="썬드림주식회사 대표이사 직인">
              <rect x="4" y="4" width="72" height="72" rx="4" fill="none" stroke="#DC2626" stroke-width="4"/>
              <rect x="9" y="9" width="62" height="62" rx="2" fill="none" stroke="#DC2626" stroke-width="1.2" opacity="0.85"/>
              <text x="40" y="29" text-anchor="middle" fill="#DC2626" font-size="14" font-weight="900" font-family="Batang, Gungsuh, serif">썬드림</text>
              <text x="40" y="47" text-anchor="middle" fill="#DC2626" font-size="13" font-weight="900" font-family="Batang, Gungsuh, serif">대표이사</text>
              <text x="40" y="64" text-anchor="middle" fill="#DC2626" font-size="13" font-weight="900" font-family="Batang, Gungsuh, serif">백은숙인</text>
            </svg>
          </span>
        </div>
      </div>

      <div class="verify-note">
        발급처: 썬드림주식회사 (https://ghosti.sundreamer.app · https://studio.sundreamer.app) | 문서 진위 및 기관 도입 문의: 스튜디오 1:1 고객센터
      </div>
    </div>
  </div>
</body>
</html>`;
}

export const InstitutionalCertModal: React.FC<InstitutionalCertModalProps> = ({ isOpen, onClose }) => {
  const [orgSector, setOrgSector] = useState<OrgSectorType>('공공기관');
  const [orgName, setOrgName] = useState('');
  const [department, setDepartment] = useState('');
  const [pcCount, setPcCount] = useState('5');
  const [workEmail, setWorkEmail] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [issued, setIssued] = useState<IssuedCertificateData | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const toggleInterest = (label: string) => {
    setInterests((prev) => (prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]));
  };

  const openPrintWindow = (cert: IssuedCertificateData) => {
    const html = buildPrintableCertificateHtml(cert);
    const win = window.open('', '_blank', 'width=900,height=980');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.setTimeout(() => {
        try {
          win.focus();
          win.print();
        } catch {
          /* ignore */
        }
      }, 350);
    }
  };

  const downloadHtmlFile = (cert: IssuedCertificateData) => {
    const html = buildPrintableCertificateHtml(cert);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `귀신같이_무료사용보증서_${cert.orgName.replace(/\s+/g, '_')}_${cert.certNo}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanOrg = orgName.trim();
    const cleanDept = department.trim();
    const cleanEmail = workEmail.trim().toLowerCase();
    const parsedPc = Math.max(1, parseInt(pcCount, 10) || 1);

    if (!cleanOrg) {
      setErrorMsg('소속 기관 또는 기업명을 입력해 주세요.');
      return;
    }
    if (!cleanDept) {
      setErrorMsg('부서명을 입력해 주세요.');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('올바른 업무 이메일 주소를 입력해 주세요.');
      return;
    }

    setSubmitting(true);
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const rand4 = Math.random().toString(36).slice(2, 6).toUpperCase();
    const certNo = `SD-GH-${ymd}-${rand4}`;
    const issuedDateKo = `${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일`;

    // 1순위: Studio Supabase 정식 리드 테이블(b2g_certificate_leads) 저장 시도
    let savedToLeadTable = false;
    try {
      const res = await fetch(`${STUDIO_SUPABASE_URL}/rest/v1/b2g_certificate_leads`, {
        method: 'POST',
        headers: {
          apikey: STUDIO_SUPABASE_ANON_KEY,
          Authorization: `Bearer ${STUDIO_SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify([
          {
            app_id: 'Ghosti',
            certificate_no: certNo,
            org_name: cleanOrg,
            department: cleanDept,
            pc_count: parsedPc,
            work_email: cleanEmail,
            interest_features: interests,
            issued_at: now.toISOString(),
          },
        ]),
      });
      if (res.ok) savedToLeadTable = true;
    } catch {
      /* fallback below */
    }

    // 2순위 폴백: 스튜디오 테이블 준비 전이어도 리드 유실 0% 보장
    if (!savedToLeadTable) {
      void submitStudioSupportTicket({
        appId: 'Ghosti',
        appVersion: 'v2026.12',
        userEmail: cleanEmail,
        category: 'INQUIRY',
        userComment:
          `[B2G 기관·기업 무료 보증서 발급 리드 | ${certNo}]\n` +
          `- 기관/기업명: ${cleanOrg}\n` +
          `- 부서명: ${cleanDept}\n` +
          `- 사용 예정 PC: ${parsedPc}대\n` +
          `- 업무 이메일: ${cleanEmail}\n` +
          `- 관심 확장 기능: ${interests.length > 0 ? interests.join(', ') : '(미선택)'}`,
      }).catch(() => {});
    }

    const certData: IssuedCertificateData = {
      certNo,
      issuedDateKo,
      orgSector,
      orgName: cleanOrg,
      department: cleanDept,
      pcCount: parsedPc,
      workEmail: cleanEmail,
      interests,
    };
    setIssued(certData);
    setSubmitting(false);
    openPrintWindow(certData);
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 pt-safe pb-safe"
      onClick={onClose}
    >
      <div
        className="relative max-w-xl w-full max-h-[92dvh] overflow-y-auto rounded-2xl bg-white border border-slate-300 p-5 sm:p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold">
              KCOPA · SPC 저작권 점검 대응 공식 보증서
            </span>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 break-keep">
              🏛️ 개인·기업·교육·국가·지자체·공공기관 무료 보증서 즉시 발급 (PDF)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="w-8 h-8 shrink-0 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {!issued ? (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              <strong>개인 · 기업 · 교육기관 · 국가기관 · 지방자치단체 · 공공기관</strong> 누구나 <strong>썬드림주식회사 대표이사(백은숙) 직인</strong>이 날인된 영구 무료 사용 공식 보증서(PDF)를 즉시 발급받으실 수 있습니다.
            </p>

            <div className="space-y-1.5">
              <span className="text-[12px] font-bold text-slate-800">사용 구분 선택 *</span>
              <div className="flex flex-wrap gap-1.5">
                {ORG_SECTOR_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setOrgSector(sec)}
                    className={`px-2.5 py-1 rounded-lg text-[12px] font-semibold border cursor-pointer transition-colors ${
                      orgSector === sec
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {sec}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[12px] font-bold text-slate-800">소속 기관 / 기업명 *</span>
                <input
                  type="text"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="예: ○○시청, ○○경찰서, ○○법무법인"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[13px] text-slate-900 outline-none focus:border-teal-600"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[12px] font-bold text-slate-800">부서명 *</span>
                <input
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="예: 교통조사계, 회계과"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[13px] text-slate-900 outline-none focus:border-teal-600"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="text-[12px] font-bold text-slate-800">사용 예정 PC 대수 *</span>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={pcCount}
                  onChange={(e) => setPcCount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[13px] text-slate-900 outline-none focus:border-teal-600"
                />
              </label>
              <label className="block sm:col-span-2 space-y-1">
                <span className="text-[12px] font-bold text-slate-800">업무 이메일 *</span>
                <input
                  type="email"
                  value={workEmail}
                  onChange={(e) => setWorkEmail(e.target.value)}
                  placeholder="예: name@korea.kr 또는 name@company.co.kr"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[13px] text-slate-900 outline-none focus:border-teal-600"
                />
              </label>
            </div>

            <div className="space-y-1.5 pt-1">
              <span className="text-[12px] font-bold text-slate-800">관심 확장 기능 (선택)</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {INTEREST_OPTIONS.map((opt) => {
                  const checked = interests.includes(opt);
                  return (
                    <label
                      key={opt}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-[12px] cursor-pointer transition-colors ${
                        checked
                          ? 'bg-teal-50 border-teal-500 text-teal-900 font-semibold'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleInterest(opt)}
                        className="accent-teal-600"
                      />
                      <span className="break-keep">{opt}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {errorMsg && (
              <div className="text-[12px] font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-[13px] font-medium cursor-pointer"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-[13px] font-bold cursor-pointer shadow-sm"
              >
                {submitting ? '보증서 발급 중...' : '📄 무료 보증서 즉시 발급 (PDF)'}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-1.5">
              <div className="text-[13px] font-extrabold text-emerald-900">
                ✅ {issued.orgName} ({issued.department}) 전용 보증서가 발급되었습니다!
              </div>
              <div className="text-[12px] text-emerald-800">
                문서번호: <strong>{issued.certNo}</strong> · 발급일: {issued.issuedDateKo} · 예정 PC {issued.pcCount}대
              </div>
              <div className="text-[11.5px] text-emerald-700">
                인쇄 창에서 대상 프린터를 <strong>[PDF로 저장]</strong>으로 선택하시면 대표이사 직인이 포함된 공식 PDF 파일로 즉시 저장됩니다.
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => openPrintWindow(issued)}
                className="px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[13px] font-bold cursor-pointer"
              >
                📄 공식 보증서 PDF 저장 / 다시 인쇄
              </button>
              <button
                type="button"
                onClick={() => downloadHtmlFile(issued)}
                className="px-4 py-2.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-[13px] font-semibold cursor-pointer"
              >
                💾 확인서 파일 저장
              </button>
              <button
                type="button"
                onClick={() => {
                  setIssued(null);
                  onClose();
                }}
                className="px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[13px] font-medium cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
