import React, { useEffect, useRef, useState } from 'react';
import { useHub } from '../services/merlin-hub-sdk/react';
import { useHubAuth } from '../services/merlin-hub-sdk/Auth/useHubAuth';
import {
  clearGhostiLogoutLock,
  syncHubUserToLocalSupabase,
} from '../services/supabaseClient';
import { useSaySeeStore } from '../store/useSaySeeStore';
import { Z_CORE_ZIP_URL, LATEST_Z_CORE_VERSION } from '../services/zCoreBridge';
import { playBabyGhostChime } from './OnboardingModal';
import { GhostiBrandLogo } from './GhostiBrandLogo';
import {
  SAMPLE_FAMILY_PHOTOS,
  SAMPLE_FAMILY_GROUPS,
  SAMPLE_FAMILY_THUMB_BASE,
} from '../domains/free_photo_share/SampleSharedRoomExperienceCard';

import {
  PATENTS_FILED,
  OFFICIAL_LAUNCH_LIVE,
  type GhostiShowroomLandingProps,
  type ShortsItem,
  DEFAULT_SHORTS_DATA,
  INTERACTIVE_SCENARIOS,
  QUICK_EMAIL_DOMAINS,
  type SamplePcProgram,
  SAMPLE_PC_PROGRAMS,
  SAMPLE_PC_BASE_PCT,
  SAMPLE_PC_REVIVED_PCT,
  type OnboardingWeaponTab,
  WEAPON_META,
  SHOWROOM_BEFORE_AFTER_MENU_CASES,
  SHOWROOM_BEFORE_AFTER_JOB_CASES,
} from './showroom/showroomDataAndUtils';
import { ShowroomLowerSections } from './showroom/ShowroomLowerSections';

export { PATENTS_FILED, OFFICIAL_LAUNCH_LIVE, type ShortsItem } from './showroom/showroomDataAndUtils';

export const GhostiShowroomLanding: React.FC<GhostiShowroomLandingProps> = ({
  onEnterWorkspace,
  isDevAuthorized = false,
}) => {
  const { user, isLoggedIn, refreshSession } = useHub();
  const { status: otpStatus, sendOtp, verifyOtp, formatTimer, error: otpError, reset: resetOtp } = useHubAuth();

  // 출시 모드 상태 및 개발자 전체보기(DEV) 스위치
  const [isLaunched, setIsLaunched] = useState<boolean>(OFFICIAL_LAUNCH_LIVE);
  const [devFullView, setDevFullView] = useState<boolean>(false);

  const [shortsList, setShortsList] = useState<ShortsItem[]>(DEFAULT_SHORTS_DATA);
  const [activeShortsModal, setActiveShortsModal] = useState<ShortsItem | null>(null);

  // 공식 무료 사용 확인서 모달 & 유료 홍보 링크(?from=pro / ?from=b2b / #work-share) 핀셋 감지
  const [certModalOpen, setCertModalOpen] = useState<boolean>(false);
  const detectPaidEntry = (): 'pro' | 'b2b' | null => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromVal = (params.get('from') || '').toLowerCase();
      if (fromVal === 'pro' || /[?&]from=pro\b/i.test(window.location.href)) return 'pro';
      if (fromVal === 'b2b' || /[?&]from=b2b\b/i.test(window.location.href) || window.location.hash === '#work-share') {
        return 'b2b';
      }
    } catch {
      // ignore
    }
    return null;
  };
  const [paidEntryType, setPaidEntryType] = useState<'pro' | 'b2b' | null>(() => detectPaidEntry());
  const [activeMainTab, setActiveMainTab] = useState<'home' | 'secretary' | 'search' | 'share' | 'paid'>(() =>
    detectPaidEntry() ? 'paid' : 'home'
  );

  useEffect(() => {
    const syncPaidEntry = () => {
      const detected = detectPaidEntry();
      if (detected) {
        setPaidEntryType(detected);
        setActiveMainTab('paid');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };
    window.addEventListener('hashchange', syncPaidEntry);
    window.addEventListener('popstate', syncPaidEntry);
    return () => {
      window.removeEventListener('hashchange', syncPaidEntry);
      window.removeEventListener('popstate', syncPaidEntry);
    };
  }, []);

  // 단일 풀와이드 인터랙티브 체험 스테이지 상태 (100% 독립 안전 상태)
  const [demoTab, setDemoTab] = useState<OnboardingWeaponTab>('clean');
  const [showStageShortVideo, setShowStageShortVideo] = useState<boolean>(false);
  const [fileBinderSubTab, setFileBinderSubTab] = useState<'experience' | 'cases' | 'videos'>('experience');

  // 우측 단일 스테이지 내부 시뮬레이터 상태
  const [selectedVideoScenarioIdx, setSelectedVideoScenarioIdx] = useState(0);
  const [videoOcrExtracted, setVideoOcrExtracted] = useState(false);
  const [selectedDocScenarioIdx, setSelectedDocScenarioIdx] = useState(0);
  const [cleanDemoDone, setCleanDemoDone] = useState(false);

  // [샘플 체험 A] 귀신비서 샘플 PC 살려보기: 0 대기 → 1 진단 → 2 재우기 → 3 은행 접속(필요한 것만 기상) → 4 원상복구
  const [cleanSubTab, setCleanSubTab] = useState<'speed' | 'photo'>('speed');
  const [speedStep, setSpeedStep] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [sleptCount, setSleptCount] = useState<number>(0);
  const sleepTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // [샘플 체험 B] 사진공유 샘플 가족방: 0 카톡 만료 공감 → 1 초대 링크로 가족방 입장 → 2 사진 원본 받기 비교
  const [shareStep, setShareStep] = useState<0 | 1 | 2>(0);
  const [shareGroupKey, setShareGroupKey] = useState<'summer2024' | 'outing2026'>('summer2024');
  const [sharePickedPhoto, setSharePickedPhoto] = useState<string | null>(null);
  const [shareUploadHint, setShareUploadHint] = useState<boolean>(false);

  useEffect(() => {
    // 온보딩 최초 접근 시 딱 1번만 아기귀신 효과음 재생 (이후 메뉴·버튼 클릭 시 무음)
    const SOUND_ONCE_KEY = 'ghosti_showroom_welcome_sound_once_v1';
    try {
      if (sessionStorage.getItem(SOUND_ONCE_KEY) === '1') return;
    } catch {
      // ignore
    }
    let played = false;
    const playOnce = () => {
      if (played) return;
      played = true;
      try {
        sessionStorage.setItem(SOUND_ONCE_KEY, '1');
      } catch {
        // ignore
      }
      playBabyGhostChime();
      window.removeEventListener('pointerdown', playOnce);
      window.removeEventListener('keydown', playOnce);
    };
    window.addEventListener('pointerdown', playOnce, { once: true });
    window.addEventListener('keydown', playOnce, { once: true });
    return () => {
      window.removeEventListener('pointerdown', playOnce);
      window.removeEventListener('keydown', playOnce);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (sleepTimerRef.current) clearInterval(sleepTimerRef.current);
    };
  }, []);

  const runSpeedDiagnose = () => {
    if (sleepTimerRef.current) clearInterval(sleepTimerRef.current);
    setSleptCount(0);
    setSpeedStep(1);
  };

  const runSpeedSleep = () => {
    if (sleepTimerRef.current) clearInterval(sleepTimerRef.current);
    setSpeedStep(2);
    setSleptCount(0);
    let n = 0;
    sleepTimerRef.current = setInterval(() => {
      n += 1;
      setSleptCount(n);
      if (n >= SAMPLE_PC_PROGRAMS.length && sleepTimerRef.current) {
        clearInterval(sleepTimerRef.current);
        sleepTimerRef.current = null;
      }
    }, 140);
  };

  const runSpeedBankOpen = () => {
    if (sleepTimerRef.current) clearInterval(sleepTimerRef.current);
    setSleptCount(SAMPLE_PC_PROGRAMS.length);
    setSpeedStep(3);
  };

  const runSpeedRestore = () => {
    if (sleepTimerRef.current) clearInterval(sleepTimerRef.current);
    setSleptCount(0);
    setSpeedStep(4);
  };

  // DEV 전체보기 전용 내부 상태 보존 (코드 삭제 없이 일반 방문자에게만 은닉)
  const {
    trialScanPermissions,
    setTrialScanPermission,
    pcAgentPairedMobile,
    setPcAgentPairedMobile,
    merlinAuth,
    isStoreAppMode,
  } = useSaySeeStore();
  const [telemetryEnabled, setTelemetryEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ghosti_telemetry_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [showTermsClause, setShowTermsClause] = useState(false);
  const isCompactH1Slot = React.useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('h1') === 'compact';
  }, []);

  // 사전 가입 & 출시 알림 이메일 인증 상태
  const [emailInput, setEmailInput] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [localVerifiedEmail, setLocalVerifiedEmail] = useState<string>(() => {
    try {
      return (
        localStorage.getItem('ghosti_prelaunch_verified_email') ||
        localStorage.getItem('userEmail') ||
        ''
      );
    } catch {
      return '';
    }
  });
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [dbSyncStatus, setDbSyncStatus] = useState<'idle' | 'syncing' | 'synced'>('idle');
  const [isChangingEmail, setIsChangingEmail] = useState(false);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const heroCtaRef = useRef<HTMLDivElement | null>(null);
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const verifiedUserEmail = isLoggedIn && user?.email ? user.email : localVerifiedEmail;

  // 쇼츠 피드 자동 로드
  useEffect(() => {
    let cancelled = false;
    const loadShortsFeed = async () => {
      try {
        const res = await fetch(`/data/ghosti_shorts_feed.json?t=${Date.now()}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.items) && data.items.length > 0) {
          setShortsList(data.items);
        }
      } catch {
        // 기본 내장 데이터 유지
      }
    };
    void loadShortsFeed();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelectMainTab = (
    tab: 'home' | 'secretary' | 'search' | 'share' | 'paid',
    scrollToTop = true,
    preferredSearchSub?: 'video' | 'doc'
  ) => {
    setActiveMainTab(tab);
    setFileBinderSubTab('experience');
    setShowStageShortVideo(false);
    if (tab === 'secretary') {
      setDemoTab('clean');
      setCleanSubTab('speed');
    } else if (tab === 'search') {
      setDemoTab(preferredSearchSub || (demoTab === 'doc' ? 'doc' : 'video'));
    } else if (tab === 'share') {
      setDemoTab('share');
      setShareStep(0);
      setSharePickedPhoto(null);
      setShareUploadHint(false);
    }
    if (scrollToTop) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSelectWeaponChip = (tab: OnboardingWeaponTab, scrollToDemo = false) => {
    setDemoTab(tab);
    setActiveMainTab(tab === 'clean' ? 'secretary' : tab === 'share' ? 'share' : 'search');
    setFileBinderSubTab('experience');
    setShowStageShortVideo(false);
    if (tab === 'clean') {
      setCleanSubTab('speed');
    }
    if (tab === 'share') {
      setShareStep(0);
      setSharePickedPhoto(null);
      setShareUploadHint(false);
    }
    if (scrollToDemo) {
      setTimeout(() => {
        document.getElementById('main-feature-stage')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 30);
    }
  };

  const showPaidTab = Boolean(paidEntryType) && !isStoreAppMode;

  const MAIN_TAB_META: Record<
    'secretary' | 'search' | 'share' | 'paid',
    { label: string; title: string; priceNote: string; headline: string; subline: string }
  > = {
    secretary: {
      label: '귀신비서',
      title: '1. 귀신비서',
      priceNote: '평생 0원',
      headline: '느려진 내 PC·폰, 귀신비서 Ghosti와 대화하며 안전 쾌적하게',
      subline: '메모리·CPU를 잡아먹는 숨은 프로그램과 어지러운 바탕화면, 중복·연사 사진까지 광고 없이 깔끔하게 정리합니다.',
    },
    search: {
      label: '귀신검색',
      title: '2. 귀신검색',
      priceNote: '평생 0원',
      headline: '파일 이름 몰라도, 열지 않고 1초 소환',
      subline: '계약서 속 문장, 사진 속 글자, 동영상 속 찾던 장면까지 Ctrl+0으로 열지 않고 1초 만에 찾아줍니다.',
    },
    share: {
      label: '사진 공유',
      title: '3. 사진 공유',
      priceNote: '인원·장수 무제한 0원',
      headline: '카톡 기간 만료 없는 평생 무료 원본 사진방',
      subline: '카톡 기간 만료와 화질 저하 없이, 가족·모임·동창회 사진을 얼굴별로 원본 그대로 모아둡니다.',
    },
    paid: {
      label: '확장 플랜',
      title: paidEntryType === 'b2b' ? '5. 업무 공유 (공용 폴더 S:)' : '4. 내 기기 통합 Pro',
      priceNote: '30일 무료체험',
      headline:
        paidEntryType === 'b2b'
          ? '클라우드 월세 0원, 우리 팀 PC를 공용 폴더(S: 드라이브) 하나로'
          : '카톡 ‘나에게 보내기’ 끝, 내 모든 기기를 하나로',
      subline:
        '기본 3대 무료 기능은 평생 0원으로 유지되며, 다중 기기 연동과 사내 공용 폴더만 카드 없는 30일 무료체험으로 선택합니다.',
    },
  };

  const scrollToEmailBox = () => {
    setTimeout(() => {
      heroCtaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => {
        emailInputRef.current?.focus();
      }, 350);
    }, 30);
  };

  const applyQuickDomain = (domain: string) => {
    const clean = emailInput.trim();
    const localPart = clean.split('@')[0] || '';
    const nextEmail = localPart ? `${localPart}${domain}` : domain;
    setEmailInput(nextEmail);
    emailInputRef.current?.focus();
  };

  const handleRequestEmailVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormNotice(null);
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setFormNotice('알림을 받으실 올바른 이메일 주소를 입력해 주세요. (예: name@naver.com)');
      emailInputRef.current?.focus();
      return;
    }
    setOtpDigits(['', '', '', '', '', '']);
    await sendOtp(cleanEmail);
    setTimeout(() => {
      otpInputRefs.current[0]?.focus();
    }, 100);
  };

  const handleOtpDigitChange = (index: number, rawValue: string) => {
    const digitsOnly = rawValue.replace(/\D/g, '');
    if (digitsOnly.length > 1) {
      const pasted = digitsOnly.slice(0, 6).split('');
      const next = [...otpDigits];
      pasted.forEach((d, i) => {
        if (i < 6) next[i] = d;
      });
      setOtpDigits(next);
      if (pasted.length === 6) {
        void handleVerifyOtpCode(pasted.join(''));
      } else {
        otpInputRefs.current[Math.min(pasted.length, 5)]?.focus();
      }
      return;
    }

    const next = [...otpDigits];
    next[index] = digitsOnly.slice(-1);
    setOtpDigits(next);

    if (digitsOnly && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }

    if (next.every((d) => d !== '') && next.join('').length === 6) {
      void handleVerifyOtpCode(next.join(''));
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pasted.length === 6) {
      e.preventDefault();
      setOtpDigits(pasted.split(''));
      void handleVerifyOtpCode(pasted);
    }
  };

  const handleVerifyOtpCode = async (fullCode: string) => {
    if (otpStatus === 'verifying') return;
    const cleanEmail = emailInput.trim().toLowerCase();
    const res = await verifyOtp(fullCode, cleanEmail);
    if (res && res.success) {
      clearGhostiLogoutLock();
      try {
        localStorage.setItem('ghosti_prelaunch_verified_email', cleanEmail);
        localStorage.setItem('userEmail', cleanEmail);
        localStorage.setItem('ghosti_onboarding_seen_v1', 'true');
      } catch {}
      setLocalVerifiedEmail(cleanEmail);
      setIsChangingEmail(false);
      void refreshSession();
      if (res.userId && cleanEmail) {
        setDbSyncStatus('syncing');
        const synced = await syncHubUserToLocalSupabase({
          userId: res.userId,
          email: cleanEmail,
          nickname: res.nickname,
          hubToken: (res as any).token || localStorage.getItem('merlin_session_token') || '',
          signupSource: isLaunched ? 'onboarding_showroom_launch' : 'onboarding_showroom_prelaunch',
          launchNotifyOptIn: true,
          forceSync: true,
        });
        setDbSyncStatus(synced ? 'synced' : 'idle');
      }
    }
  };

  const activeMeta = WEAPON_META[demoTab];

  return (
    <div
      style={{ overflowX: 'clip' }}
      className="min-h-screen bg-[#D8E1EC] text-slate-900 font-sans selection:bg-blue-100 selection:text-slate-900 relative"
    >
      <style>{`
        html, body { overscroll-behavior-y: auto !important; }
      `}</style>

      {/* 상단 GNB: [좌: 귀신같이 앱 미리보기 문패 + 평생 무료 라임 슬로건] | [중: 3대 무료 기능 탭] | [우: 앱 출시 알림 신청하기 버튼] */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-300 shadow-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* 좌측: 귀신같이 앱 미리보기 (한 통의 문패) + 형광 라임 슬로건 */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div
              onClick={() => handleSelectMainTab('home', true)}
              className="inline-flex items-center gap-1.5 cursor-pointer select-none shrink-0"
              title="귀신같이 앱 미리보기"
            >
              <GhostiBrandLogo size="desktop" />
              <span
                className="font-display text-[16px] sm:text-[17px] font-black tracking-tight text-[#0F766E] leading-none pt-0.5 whitespace-nowrap"
                style={{
                  textShadow: '0 1px 0 #99F6E4, 0 0 1px rgba(15, 118, 110, 0.35)',
                }}
              >
                앱 미리보기
              </span>
            </div>
            <span className="hidden xl:inline-flex items-center px-2.5 py-1 rounded-md bg-[#ECFCCB] border border-[#A3E635] text-[#365314] text-[12px] font-semibold whitespace-nowrap">
              가입·카드 등록 없이 · 광고 0% 평생 무료
            </span>
          </div>

          {/* 중앙: 본진 3대 무료 기능 탭 */}
          <nav className="hidden md:flex items-center gap-5 whitespace-nowrap shrink-0">
            {(
              [
                { id: 'secretary', label: '귀신비서' },
                { id: 'search', label: '귀신검색' },
                { id: 'share', label: '사진 공유' },
                ...(showPaidTab ? [{ id: 'paid', label: '확장 플랜' }] : []),
              ] as Array<{ id: 'secretary' | 'search' | 'share' | 'paid'; label: string }>
            ).map((item) => {
              const isActive = activeMainTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectMainTab(item.id, true)}
                  className={`relative py-2 transition-all cursor-pointer ${
                    isActive
                      ? 'text-[16px] font-extrabold text-[#EA580C] after:content-[""] after:absolute after:left-0 after:right-0 after:-bottom-0.5 after:h-[2.5px] after:rounded-full after:bg-[#FB923C]'
                      : 'text-[13.5px] font-semibold text-slate-600 hover:text-[#EA580C]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* 우측: 확실한 민트 CTA 버튼 (+ 개발자 전용 스위치) */}
          <div className="flex items-center gap-2 shrink-0">
            {!isLaunched ? (
              verifiedUserEmail ? (
                <div className="px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
                  <span className="max-w-[90px] sm:max-w-[130px] truncate">{verifiedUserEmail}</span>
                  <span className="hidden sm:inline text-teal-700">예약됨</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={scrollToEmailBox}
                  className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 active:translate-y-[1px] border-b-2 border-teal-800 text-white text-[12.5px] sm:text-[13px] font-bold transition-all cursor-pointer items-center whitespace-nowrap shadow-sm"
                >
                  <span className="sm:hidden">알림 신청</span>
                  <span className="hidden sm:inline">앱 출시 알림 신청하기</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => onEnterWorkspace(true)}
                className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 active:translate-y-[1px] border-b-2 border-teal-800 text-white text-[13px] font-bold transition-all cursor-pointer whitespace-nowrap shadow-sm"
              >
                앱 시작하기
              </button>
            )}

            {isDevAuthorized && (
              <div className="hidden xl:flex items-center gap-1.5 pl-2 border-l border-slate-200">
                <button
                  type="button"
                  onClick={() => setDevFullView((v) => !v)}
                  className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium border transition-colors cursor-pointer ${
                    devFullView
                      ? 'bg-[#FED7AA] text-[#9A3412] border-[#FB923C]'
                      : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                  }`}
                >
                  DEV {devFullView ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsLaunched(!isLaunched)}
                  className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-[11.5px] font-medium transition-colors cursor-pointer"
                >
                  {isLaunched ? '출시후 뷰' : '출시전 뷰'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 모바일 3대 기능 탭 바 (박스 없이 깔끔한 텍스트+언더라인) */}
        <nav className="md:hidden max-w-6xl mx-auto px-4 pb-2.5 flex items-center gap-4 overflow-x-auto no-scrollbar whitespace-nowrap">
          {(
            [
              { id: 'secretary', label: '귀신비서' },
              { id: 'search', label: '귀신검색' },
              { id: 'share', label: '사진 공유' },
              ...(showPaidTab ? [{ id: 'paid', label: '확장 플랜' }] : []),
            ] as Array<{ id: 'secretary' | 'search' | 'share' | 'paid'; label: string }>
          ).map((item) => {
            const isActive = activeMainTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectMainTab(item.id, true)}
                className={`relative py-1 transition-all cursor-pointer shrink-0 ${
                  isActive
                    ? 'text-[14.5px] font-extrabold text-[#EA580C] after:content-[""] after:absolute after:left-0 after:right-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#FB923C]'
                    : 'text-[12.5px] font-semibold text-slate-600'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* 메인 섹션 */}
      <section className="pt-7 pb-8 px-4 sm:px-6 max-w-6xl mx-auto space-y-6">
        {/* 0) 최초 접속 온보딩 대문 (activeMainTab === 'home'일 때만 단독 노출) */}
        {activeMainTab === 'home' && (
          <div className="rounded-2xl bg-white border border-slate-300 p-6 sm:p-9 shadow-md">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-5">
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#FFF3E6] border border-[#FDBA74] text-[#9A3412] text-[12px] font-semibold">
                  내 기기 안에서만 작동 · 원본 외부 전송 0%
                </span>

                <div className="space-y-2.5">
                  <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight leading-[1.3] text-slate-900 break-keep">
                    {isCompactH1Slot
                      ? '귀신같이 정리하고, 찾고, 원본 공유까지'
                      : '귀신같이 정리하고, 찾고, 원본 그대로 모읍니다'}
                  </h1>

                  <p className="text-[15px] sm:text-[16px] text-slate-600 leading-relaxed break-keep max-w-2xl">
                    느려진 PC와 중복 사진은 가볍게 깨우고, 숨은 문서·영상은 열지 않고 1초 만에 찾으며, 가족·모임 사진은 카톡 기간 만료와 중복 없는 원본 하나씩만 제대로 공유합니다.
                  </p>
                </div>

                {/* 소제목 스타일 (아래 3개 체험 카드 안내) */}
                <div className="pt-2 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-1.5 h-4 rounded-full bg-teal-600 shrink-0" />
                    <span className="text-[14px] font-bold text-slate-800">
                      {isLaunched ? '원하는 기능을 눌러 바로 시작해 보세요' : '가입 없이 바로 체험해 보기'}
                    </span>
                  </div>

                  {/* 본진 앱과 100% 일치하는 3대 무료 기능 선택 카드 */}
                  <div className={`grid grid-cols-1 ${showPaidTab ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'} gap-2.5`}>
                    {(
                      [
                        {
                          key: 'secretary',
                          stat: '1. PC · 사진 정리',
                          title: '귀신비서',
                          sub: '느려진 PC 깨우기 · 중복 사진 정리',
                        },
                        {
                          key: 'search',
                          stat: '2. 1초 내용 검색',
                          title: '귀신검색',
                          sub: '열지 않고 문서·사진·영상 1초 찾기',
                        },
                        {
                          key: 'share',
                          stat: '3. 가족 · 모임 앨범',
                          title: '사진 공유',
                          sub: '카톡 기간 만료 없는 원본 공유방',
                        },
                        ...(showPaidTab
                          ? [
                              {
                                key: 'paid',
                                stat: '선택형 확장 플랜',
                                title: paidEntryType === 'b2b' ? '업무 공유 (S:)' : '내 기기 통합 Pro',
                                sub: '다중 기기 연동 · 팀 공용 폴더',
                              },
                            ]
                          : []),
                      ] as Array<{ key: 'secretary' | 'search' | 'share' | 'paid'; stat: string; title: string; sub: string }>
                    ).map((card) => (
                      <button
                        key={card.key}
                        type="button"
                        onClick={() => handleSelectMainTab(card.key, true)}
                        className="p-3.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-[#FFF3E6] hover:border-[#FB923C] text-slate-900 text-left transition-all cursor-pointer group shadow-2xs"
                      >
                        <div className="text-[11.5px] font-semibold mb-0.5 text-[#EA580C]">
                          {card.stat}
                        </div>
                        <div className="text-[14.5px] font-bold group-hover:text-[#9A3412]">{card.title}</div>
                        <div className="text-[12px] break-keep leading-snug mt-0.5 text-slate-600 group-hover:text-[#9A3412]">
                          {card.sub}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 flex flex-col items-center gap-3.5">
                {!isLaunched && (
                  <div className="w-full max-w-md rounded-xl bg-gradient-to-r from-[#FFF3E6] via-[#FFE6CC] to-[#FFF3E6] border-2 border-[#FB923C] px-4 py-3 shadow-xs space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-[#EA580C] text-white text-[11px] font-bold tracking-tight">
                        정식 출시 준비 중
                      </span>
                      <span className="text-[12px] font-bold text-[#9A3412]">
                        공식 체험관 안내
                      </span>
                    </div>
                    <p className="text-[12.5px] font-semibold text-slate-800 leading-snug break-keep">
                      출시 전까지는 여기서 주요 기능을 먼저 구경·체험해 보실 수 있으며, 정식 오픈 날 이 주소에서 본 앱이 바로 열립니다!
                    </p>
                  </div>
                )}
                <div className="w-full max-w-md rounded-xl overflow-hidden border border-slate-300 bg-slate-50 shadow-sm">
                  <img
                    src="/gwisinkachi_hero_banner_neon_after.jpg"
                    alt="귀신비서 Ghosti 대표 이미지"
                    className="w-full h-auto object-cover"
                  />
                  <div className="px-3.5 py-2 bg-white border-t border-slate-200 flex items-center justify-between gap-2 text-[12px]">
                    <span className="font-bold text-[#0F766E]">귀신비서 · Ghosti</span>
                    <span className="text-slate-500 font-medium">내 PC·폰 전담 아기귀신</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 1~3) 선택된 메뉴 전용 페이지 (해당 메뉴 선택 시에만 단독 노출) */}
        {activeMainTab !== 'home' && (
          <div id="main-feature-stage" className="scroll-mt-20 space-y-6">
            {/* 선택 기능 메인 타이틀 헤더 바 (박스 없는 2배 크기 타이틀 + 우측 들여쓰기 2줄 설명) */}
            <div className="rounded-2xl bg-gradient-to-r from-[#FFF3E6] via-[#FFE6CC] to-[#FFD9B3] border border-[#FDBA74] text-slate-900 px-5 sm:px-7 py-4 sm:py-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h2 className="font-display text-[22px] sm:text-[26px] font-black tracking-tight text-[#9A3412] leading-tight">
                    {MAIN_TAB_META[activeMainTab].title}
                  </h2>
                  <span className="text-[13.5px] sm:text-[15px] font-bold text-[#EA580C]">
                    ({MAIN_TAB_META[activeMainTab].priceNote})
                  </span>
                </div>
                <div className="pl-5 sm:pl-7 space-y-0.5">
                  <p className="font-display text-[15.5px] sm:text-[17.5px] font-bold tracking-tight text-slate-900 break-keep">
                    {MAIN_TAB_META[activeMainTab].headline}
                  </p>
                  <p className="text-[12.5px] sm:text-[13.5px] text-slate-700 break-keep">
                    {MAIN_TAB_META[activeMainTab].subline}
                  </p>
                </div>
              </div>
              {activeMainTab === 'search' && (
                <div className="flex items-center gap-1.5 shrink-0 bg-white/85 p-1 rounded-xl border border-[#FDBA74]">
                  <button
                    type="button"
                    onClick={() => handleSelectWeaponChip('video')}
                    className={`px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition-colors cursor-pointer ${
                      demoTab === 'video' ? 'bg-[#FED7AA] text-[#9A3412] border border-[#FB923C] shadow-2xs' : 'text-slate-700 hover:bg-[#FFF3E6]'
                    }`}
                  >
                    동영상 장면 · 글자
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectWeaponChip('doc')}
                    className={`px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition-colors cursor-pointer ${
                      demoTab === 'doc' ? 'bg-[#FED7AA] text-[#9A3412] border border-[#FB923C] shadow-2xs' : 'text-slate-700 hover:bg-[#FFF3E6]'
                    }`}
                  >
                    문서 본문 · 영수증
                  </button>
                </div>
              )}
            </div>

            {activeMainTab !== 'paid' && (() => {
              const matchedMenuCase =
                activeMainTab === 'secretary'
                  ? SHOWROOM_BEFORE_AFTER_MENU_CASES.find((c) => c.id === 'ghost-secretary')
                  : activeMainTab === 'search'
                  ? SHOWROOM_BEFORE_AFTER_MENU_CASES.find((c) => c.id === 'ghost-search')
                  : activeMainTab === 'share'
                  ? SHOWROOM_BEFORE_AFTER_MENU_CASES.find((c) => c.id === 'photo-share')
                  : null;
              const matchedShorts =
                activeMainTab === 'secretary'
                  ? shortsList.filter((s) => s.category === 'clean')
                  : activeMainTab === 'search'
                  ? shortsList.filter((s) => s.category === 'video' || s.category === 'doc')
                  : shortsList;
              const shareJobCases =
                activeMainTab === 'share'
                  ? SHOWROOM_BEFORE_AFTER_JOB_CASES.filter(
                      (j) => j.persona.includes('육아맘') || j.persona.includes('동창회')
                    )
                  : [];
              const binderTabs: Array<{ id: 'experience' | 'cases' | 'videos'; label: string; sub: string }> = [
                { id: 'experience', label: '샘플 화면 체험', sub: '직접 눌러보기' },
                { id: 'cases', label: '실전 활용 사례', sub: 'Before vs After' },
                { id: 'videos', label: '15초 미리보기 영상', sub: '짧은 동작 영상' },
              ];

              return (
                <div id="interactive-demo" className="flex flex-col md:flex-row items-stretch">
                  {/* 좌측 클리어파일 인덱스 탭 3개 (모바일에서는 상단 3탭, 데스크톱에서는 좌측 측면 바인더 탭) */}
                  <div
                    role="tablist"
                    aria-label="기능 상세 클리어파일 탭"
                    className="flex md:flex-col gap-1.5 md:gap-2 md:w-44 lg:w-48 shrink-0 md:pt-5 z-10 -mb-px md:mb-0 md:-mr-px px-2 md:px-0"
                  >
                    {binderTabs.map((bt) => {
                      const isOn = fileBinderSubTab === bt.id;
                      return (
                        <button
                          key={bt.id}
                          type="button"
                          role="tab"
                          aria-selected={isOn}
                          onClick={() => {
                            setFileBinderSubTab(bt.id);
                            if (bt.id !== 'experience') {
                              setShowStageShortVideo(false);
                            }
                          }}
                          className={`flex-1 md:flex-initial text-left px-3.5 py-2.5 md:px-4 md:py-3.5 rounded-t-xl md:rounded-t-none md:rounded-l-xl border transition-all cursor-pointer select-none ${
                            isOn
                              ? 'bg-white border-slate-300 border-b-white md:border-b-slate-300 md:border-r-white text-[#9A3412] shadow-xs relative z-20 md:translate-x-0'
                              : 'bg-[#E9EEF5] hover:bg-[#FFF3E6] border-slate-300 text-slate-600 hover:text-[#9A3412] md:ml-2'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isOn ? 'bg-[#EA580C]' : 'bg-slate-400'
                              }`}
                            />
                            <span className={`text-[13px] sm:text-[13.5px] leading-tight break-keep ${isOn ? 'font-extrabold text-slate-900' : 'font-semibold'}`}>
                              {bt.label}
                            </span>
                          </div>
                          <div className={`hidden sm:block text-[11px] pl-3.5 mt-0.5 ${isOn ? 'text-[#EA580C] font-semibold' : 'text-slate-500'}`}>
                            {bt.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* 우측 클리어파일 본문 보드 (선택된 탭 내용만 깔끔하게 단독 펼침) */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between rounded-2xl md:rounded-tl-none bg-white border border-slate-300 p-5 sm:p-7 shadow-md space-y-6">
                    {fileBinderSubTab === 'experience' && (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#CFFAFE] border border-[#22D3EE] text-[#155E75] text-[12px] font-semibold">
                                샘플 화면 체험
                              </span>
                            </div>
                            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 break-keep">
                              {activeMeta.stageTitle}
                            </h2>
                          </div>

                          {activeMeta.shortVideoUrl && (
                            <button
                              type="button"
                              onClick={() => setFileBinderSubTab('videos')}
                              className="px-3.5 py-2 rounded-lg text-[12.5px] font-medium border transition-colors cursor-pointer flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border-slate-200"
                            >
                              <span>▶</span>
                              <span>15초 미리보기 영상 보기</span>
                            </button>
                          )}
                        </div>

            {showStageShortVideo && activeMeta.shortVideoUrl ? (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col sm:flex-row items-center gap-5">
                <div
                  data-keep-dark="true"
                  className="w-48 sm:w-52 aspect-[9/16] rounded-lg overflow-hidden bg-black border border-slate-200 shrink-0"
                >
                  <video
                    key={activeMeta.shortVideoUrl}
                    src={activeMeta.shortVideoUrl}
                    controls
                    autoPlay
                    playsInline
                    loop
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="space-y-3 text-left">
                  <span className="inline-block px-2.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 text-[12px] font-medium">
                    미리보기 영상 · {activeMeta.keywordBadge}
                  </span>
                  <h3 className="text-[16px] font-semibold text-slate-900 leading-snug break-keep">
                    {activeMeta.stageTitle}
                  </h3>
                  <p className="text-[13px] text-slate-600 leading-relaxed break-keep">
                    원본 파일을 외부 서버로 업로드하지 않고 내 PC와 스마트폰 안에서 바로 동작합니다.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowStageShortVideo(false)}
                    className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-medium text-[13px] cursor-pointer transition-colors"
                  >
                    직접 눌러서 체험하기 →
                  </button>
                </div>
              </div>
            ) : (
              <div>
                {/* ① 동영상 검색 */}
                {demoTab === 'video' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12.5px] font-medium text-slate-500 mr-1">
                        찾을 장면 선택:
                      </span>
                      {INTERACTIVE_SCENARIOS.video.map((item, idx) => {
                        const active = selectedVideoScenarioIdx === idx;
                        return (
                          <button
                            key={item.query}
                            type="button"
                            onClick={() => {
                              setSelectedVideoScenarioIdx(idx);
                              setVideoOcrExtracted(false);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#CFFAFE] text-[#155E75] border-[#22D3EE] font-semibold'
                                : 'bg-white hover:bg-[#ECFEFF] text-slate-700 border-slate-300'
                            }`}
                          >
                            “{item.query}”
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2 text-[12.5px] pb-2.5 border-b border-slate-200">
                        <span className="text-slate-800 font-medium truncate">
                          {INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].file}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[11.5px] font-medium shrink-0">
                          {INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].latency}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                        <div
                          data-keep-dark="true"
                          className="sm:col-span-5 relative aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 bg-black"
                        >
                          <img
                            src={INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].thumbUrl}
                            alt={INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].query}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-white text-[11px] font-medium">
                            ▶ {INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].timestamp} 구간
                          </span>
                        </div>

                        <div className="sm:col-span-7 space-y-2.5">
                          <div className="rounded-lg bg-white p-3.5 border border-slate-200 space-y-1">
                            <div className="text-[11.5px] font-medium text-slate-500">
                              음성 · 장면 매칭 결과
                            </div>
                            <p className="text-slate-900 font-semibold text-[14px] leading-snug break-keep">
                              {INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].transcript}
                            </p>
                            <p className="text-[12.5px] text-slate-600 break-keep">
                              {INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].sceneDesc}
                            </p>
                          </div>

                          <div className="space-y-1">
                            <div className="flex justify-between text-[11.5px] font-mono text-slate-500">
                              <span>00:00</span>
                              <span className="text-slate-900 font-semibold">
                                {INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].timestamp}
                              </span>
                              <span>END</span>
                            </div>
                            <div className="relative h-2 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                style={{
                                  width: `${INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].progressPct}%`,
                                }}
                                className="h-full rounded-full bg-[#06B6D4] transition-all duration-300"
                              />
                            </div>
                          </div>

                          <div className="rounded-lg bg-white p-3 border border-slate-200 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[12.5px] font-medium text-slate-700">
                                영상 화면 속 글자 인식
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setVideoOcrExtracted((prev) => !prev);
                                }}
                                className={`px-2.5 py-1 rounded-md text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                                  videoOcrExtracted
                                    ? 'bg-slate-200 text-slate-800'
                                    : 'bg-teal-600 text-white hover:bg-teal-700'
                                }`}
                              >
                                {videoOcrExtracted ? '✓ 추출 텍스트 확인됨' : '화면 글자 보기'}
                              </button>
                            </div>
                            {videoOcrExtracted && (
                              <div className="rounded-md bg-slate-50 border border-slate-200 p-2.5 text-[12px] text-slate-700 font-sans tracking-normal space-y-1">
                                {INTERACTIVE_SCENARIOS.video[selectedVideoScenarioIdx].screenOcrLines.map((ln, lIdx) => (
                                  <div key={lIdx}>{ln}</div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ② 문서 검색 */}
                {demoTab === 'doc' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12.5px] font-medium text-slate-500 mr-1">
                        찾을 키워드 선택:
                      </span>
                      {INTERACTIVE_SCENARIOS.doc.map((item, idx) => {
                        const active = selectedDocScenarioIdx === idx;
                        return (
                          <button
                            key={item.query}
                            type="button"
                            onClick={() => {
                              setSelectedDocScenarioIdx(idx);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#CFFAFE] text-[#155E75] border-[#22D3EE] font-semibold'
                                : 'bg-white hover:bg-[#ECFEFF] text-slate-700 border-slate-300'
                            }`}
                          >
                            “{item.query}”
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] pb-2.5 border-b border-slate-200">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-2 py-0.5 rounded bg-teal-600 text-white font-medium text-[11px] shrink-0">
                            {INTERACTIVE_SCENARIOS.doc[selectedDocScenarioIdx].docType}
                          </span>
                          <span className="text-slate-800 font-medium truncate">
                            {INTERACTIVE_SCENARIOS.doc[selectedDocScenarioIdx].file}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[11.5px] font-medium shrink-0">
                          {INTERACTIVE_SCENARIOS.doc[selectedDocScenarioIdx].latency}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                        <div className="sm:col-span-4 rounded-lg bg-white border border-slate-200 p-3 flex flex-col items-center justify-center min-h-[132px]">
                          {INTERACTIVE_SCENARIOS.doc[selectedDocScenarioIdx].thumbUrl ? (
                            <img
                              src={INTERACTIVE_SCENARIOS.doc[selectedDocScenarioIdx].thumbUrl}
                              alt="영수증 미리보기"
                              className="w-full h-28 object-cover rounded border border-slate-200"
                            />
                          ) : (
                            <div className="w-full space-y-1.5 text-left text-[12px]">
                              <div className="text-slate-500 font-medium">문서 내부 일치 구간</div>
                              <div className="p-2 rounded bg-slate-50 border border-slate-200 text-slate-400 truncate">
                                상단 조항 생략
                              </div>
                              <div className="p-2 rounded bg-teal-600 text-white font-semibold truncate">
                                {INTERACTIVE_SCENARIOS.doc[selectedDocScenarioIdx].highlightKey}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="sm:col-span-8 space-y-2">
                          <span className="inline-block px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700 text-[12px] font-medium">
                            위치: {INTERACTIVE_SCENARIOS.doc[selectedDocScenarioIdx].location}
                          </span>
                          <p className="text-slate-800 font-medium text-[13.5px] leading-relaxed p-3.5 rounded-lg bg-white border border-slate-200 break-keep">
                            {INTERACTIVE_SCENARIOS.doc[selectedDocScenarioIdx].previewSnippet}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ③ 귀신비서 샘플 체험 */}
                {demoTab === 'clean' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { key: 'speed' as const, label: 'PC 상태 점검 · 절전' },
                          { key: 'photo' as const, label: '연사 사진 선별 · 복원' },
                        ]
                      ).map((st) => {
                        const on = cleanSubTab === st.key;
                        return (
                          <button
                            key={st.key}
                            type="button"
                            onClick={() => {
                              setCleanSubTab(st.key);
                            }}
                            className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium border transition-colors cursor-pointer ${
                              on
                                ? 'bg-[#FED7AA] text-[#9A3412] border-[#FB923C] font-semibold'
                                : 'bg-white hover:bg-[#FFF3E6] text-slate-700 border-slate-300'
                            }`}
                          >
                            {st.label}
                          </button>
                        );
                      })}
                      <span className="text-[11.5px] text-slate-400 ml-auto">샘플 시뮬레이션 (실제 PC 설정 미변경)</span>
                    </div>

                    {cleanSubTab === 'speed' && (() => {
                      const total = SAMPLE_PC_PROGRAMS.length;
                      const neededCount = SAMPLE_PC_PROGRAMS.filter((p) => p.neededForBank).length;
                      const totalMemGb = (SAMPLE_PC_PROGRAMS.reduce((s, p) => s + p.memMb, 0) / 1024).toFixed(1);
                      const isAsleep = (p: SamplePcProgram, idx: number) => {
                        if (speedStep === 2) return idx < sleptCount;
                        if (speedStep === 3) return !p.neededForBank;
                        return false;
                      };
                      const sleepingNow = SAMPLE_PC_PROGRAMS.filter((p, i) => isAsleep(p, i)).length;
                      const gaugePct =
                        speedStep === 0
                          ? null
                          : Math.round(SAMPLE_PC_BASE_PCT + ((SAMPLE_PC_REVIVED_PCT - SAMPLE_PC_BASE_PCT) * sleepingNow) / total);
                      const deletedCount = 0;
                      const stepMsg =
                        speedStep === 0
                          ? '아래 [상태 진단] 버튼을 눌러 샘플 PC에서 상주 중인 보안 모듈을 확인해 보세요.'
                          : speedStep === 1
                          ? `상주 보안프로그램 ${total}개가 메모리 ${totalMemGb}GB를 점유하고 있습니다. 삭제하지 않고 절전 상태로 전환해 보세요.`
                          : speedStep === 2
                          ? sleptCount < total
                            ? '절전 전환 중입니다. 프로그램 파일은 그대로 유지됩니다.'
                            : `${total}개 항목을 모두 절전 전환했습니다. 은행 접속 시 어떻게 동작하는지 확인해 보세요.`
                          : speedStep === 3
                          ? `은행 사이트 접속에 필요한 ${neededCount}개만 자동으로 깨어나고 나머지는 절전 상태를 유지합니다.`
                          : '처음 상태 그대로 복원되었습니다. 언제든 원래 설정으로 되돌릴 수 있습니다.';
                      return (
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-5 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="space-y-0.5">
                              <div className="text-[13.5px] font-semibold text-slate-900">샘플 PC · 사무용 노트북</div>
                              <div className="text-[12px] text-slate-500 break-keep">
                                실제 PC 진단은 앱 내 『귀신비서』에서 『내 컴퓨터 연결』 후 진행됩니다
                              </div>
                            </div>
                            <div className="min-w-[180px] flex-1 max-w-[240px] space-y-1">
                              <div className="flex items-center justify-between text-[12px] font-medium">
                                <span className="text-slate-600">가용 성능 비율</span>
                                <span className="font-semibold text-slate-900">
                                  {gaugePct === null ? '진단 전' : `${gaugePct}%`}
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  style={{ width: `${gaugePct ?? 0}%` }}
                                  className="h-full rounded-full bg-[#06B6D4] transition-all duration-300"
                                />
                              </div>
                            </div>
                          </div>

                          {speedStep > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {SAMPLE_PC_PROGRAMS.map((p, idx) => {
                                const asleep = isAsleep(p, idx);
                                const wokeForBank = speedStep === 3 && p.neededForBank;
                                return (
                                  <div
                                    key={p.id}
                                    className={`rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px] border transition-all ${
                                      asleep
                                        ? 'bg-white/60 border-slate-200 text-slate-400'
                                        : wokeForBank
                                        ? 'bg-white border-slate-900 text-slate-900'
                                        : 'bg-white border-slate-200 text-slate-800'
                                    }`}
                                  >
                                    <span className="font-medium truncate">{p.name}</span>
                                    <span className="text-[10.5px] font-medium shrink-0">
                                      {asleep ? '절전 중' : wokeForBank ? '실행됨' : `${p.memMb}MB 상주`}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          <div className="rounded-lg bg-white border border-slate-200 px-3.5 py-2.5 text-[12.5px] text-slate-700 leading-relaxed break-keep">
                            {stepMsg}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {[
                              { label: '1. 상태 진단', onClick: runSpeedDiagnose, enabled: true, active: speedStep === 0 || speedStep === 4 },
                              { label: '2. 절전 전환하기', onClick: runSpeedSleep, enabled: speedStep >= 1, active: speedStep === 1 },
                              { label: '3. 은행 사이트 열어보기', onClick: runSpeedBankOpen, enabled: speedStep >= 2, active: speedStep === 2 && sleptCount >= total },
                              { label: '4. 원래대로 복원', onClick: runSpeedRestore, enabled: speedStep >= 2 && speedStep !== 4, active: speedStep === 3 },
                            ].map((b) => (
                              <button
                                key={b.label}
                                type="button"
                                disabled={!b.enabled}
                                onClick={b.onClick}
                                className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium border transition-colors ${
                                  !b.enabled
                                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                    : b.active
                                    ? 'bg-[#CFFAFE] text-[#155E75] border-[#22D3EE] font-semibold cursor-pointer shadow-2xs'
                                    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300 cursor-pointer'
                                }`}
                              >
                                {b.label}
                              </button>
                            ))}
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11.5px] text-slate-600">
                            <span className="px-2.5 py-1 rounded-md bg-white border border-slate-200">
                              임의 프로그램 삭제 없음 (삭제 {deletedCount}개)
                            </span>
                            <span className="px-2.5 py-1 rounded-md bg-white border border-slate-200">
                              선택 항목만 적용
                            </span>
                            <span className="px-2.5 py-1 rounded-md bg-white border border-slate-200">
                              언제든 이전 설정 복원
                            </span>
                          </div>
                        </div>
                      );
                    })()}

                    {cleanSubTab === 'photo' && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-5 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <h4 className="text-[14.5px] font-semibold text-slate-900 break-keep">
                              연속 촬영 6장 중 선명한 원본 1장 남기기
                            </h4>
                            <p className="text-[12.5px] text-slate-500 break-keep">
                              나머지 흔들린 사진 5장은 영구 삭제하지 않고 OS 기본 휴지통으로 이동합니다.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setCleanDemoDone(!cleanDemoDone);
                            }}
                            className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-medium text-[12.5px] transition-colors cursor-pointer shrink-0"
                          >
                            {cleanDemoDone ? '휴지통에서 복원하기' : '선명한 1장만 남기고 정리 체험'}
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {[
                            {
                              id: 1,
                              label: '연사 #1 · 흔들림',
                              img: '/sample_photos_301/BLUR_202510_1282_흔들린사진.jpg',
                              imgClass: '',
                              best: false,
                            },
                            {
                              id: 2,
                              label: '연사 #2 · 어두움',
                              img: '/sample_photos_301/IMG_20250510_1001.jpg',
                              imgClass: 'brightness-50 contrast-75',
                              best: false,
                            },
                            {
                              id: 3,
                              label: '추천 원본',
                              img: '/sample_photos_301/IMG_20250510_1002.jpg',
                              imgClass: 'brightness-105',
                              best: true,
                            },
                            {
                              id: 4,
                              label: '연사 #4 · 초점 흐림',
                              img: '/sample_photos_301/BLUR_202510_1283_흔들린사진.jpg',
                              imgClass: '',
                              best: false,
                            },
                            {
                              id: 5,
                              label: '연사 #5 · 구도 흔들림',
                              img: '/sample_photos_301/IMG_20250510_1003.jpg',
                              imgClass: 'blur-[2px] scale-105',
                              best: false,
                            },
                            {
                              id: 6,
                              label: '연사 #6 · 빛 번짐',
                              img: '/sample_photos_301/BLUR_202510_1282_흔들린사진.jpg',
                              imgClass: 'brightness-125',
                              best: false,
                            },
                          ].map((shot) => {
                            const isMovedToTrash = cleanDemoDone && !shot.best;
                            return (
                              <div
                                key={shot.id}
                                className={`relative rounded-lg overflow-hidden border bg-white transition-all ${
                                  shot.best
                                    ? 'border-2 border-slate-900'
                                    : isMovedToTrash
                                    ? 'border-slate-200 opacity-40 grayscale'
                                    : 'border-slate-200'
                                }`}
                              >
                                <div className="relative aspect-[16/10] w-full overflow-hidden">
                                  <img
                                    src={shot.img}
                                    alt={shot.label}
                                    className={`w-full h-full object-cover ${shot.imgClass}`}
                                  />
                                  {shot.best && (
                                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-teal-600 text-white text-[10.5px] font-medium">
                                      보존
                                    </span>
                                  )}
                                </div>
                                <div className="px-2 py-1.5 text-center text-[11.5px] font-medium text-slate-700 bg-white border-t border-slate-100">
                                  {isMovedToTrash ? '휴지통 이동됨' : shot.label}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ④ 사진 공유 샘플 체험 */}
                {demoTab === 'share' && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[13.5px] font-semibold text-slate-900">
                        가족 · 모임 공유방 안내
                      </div>
                      <span className="text-[11.5px] text-slate-500">만료 없는 원본 공유 앨범</span>
                    </div>

                    <div className="space-y-3">
                      <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-1">
                        <div className="text-[12.5px] font-semibold text-slate-800">
                          일반 메신저 대화방의 사진 만료 · 화질 저하 문제
                        </div>
                        <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
                          메신저로 주고받은 사진은 일정 기간이 지나면 다운로드 기간이 만료되거나 해상도가 압축되어 원본 보관이 어렵습니다.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px] break-keep">
                        <div className="rounded-lg bg-white p-4 border border-slate-200 space-y-1.5">
                          <div className="font-semibold text-slate-700">일반 메신저 대화방</div>
                          <div className="text-slate-500 text-[12.5px] leading-relaxed">
                            · 전송 시 화질 압축<br />
                            · 일정 기간 경과 후 만료<br />
                            · 예전 사진을 인물·상황으로 찾기 어려움
                          </div>
                        </div>
                        <div className="rounded-lg bg-white p-4 border border-slate-900 space-y-1.5">
                          <div className="font-semibold text-slate-900">귀신같이 사진 공유방</div>
                          <div className="text-slate-700 text-[12.5px] leading-relaxed">
                            · 원본 해상도 그대로 보관<br />
                            · 초대 링크로 간편 합류<br />
                            · 날짜·인물·장면별 빠른 검색 지원
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
                      </>
                    )}

                    {/* 탭 2: 실전 활용 사례 (Before vs After) */}
                    {fileBinderSubTab === 'cases' && matchedMenuCase && (
                      <div className="space-y-6">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="px-2.5 py-0.5 rounded-md bg-[#CFFAFE] border border-[#22D3EE] text-[#155E75] text-[12px] font-semibold">
                                실전 활용 사례 · Before vs After
                              </span>
                            </div>
                            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 break-keep">
                              {matchedMenuCase.title}
                            </h2>
                            <p className="text-[12.5px] text-slate-500 break-keep">
                              {matchedMenuCase.targetSituation}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="rounded-xl bg-rose-50/70 border border-rose-200 p-4 space-y-2">
                            <div className="text-[12.5px] font-bold text-rose-800">Before (기존 불편함)</div>
                            <ul className="space-y-1.5 text-[13px] text-slate-700 leading-relaxed break-keep list-disc pl-4">
                              {matchedMenuCase.beforeItems.map((bi, idx) => (
                                <li key={idx}>{bi}</li>
                              ))}
                            </ul>
                          </div>
                          <div className="rounded-xl bg-[#ECFDF5]/80 border border-teal-200 p-4 space-y-2">
                            <div className="text-[12.5px] font-bold text-teal-800">After (귀신같이 도입 후)</div>
                            <ul className="space-y-1.5 text-[13px] text-slate-800 font-medium leading-relaxed break-keep list-disc pl-4">
                              {matchedMenuCase.afterItems.map((ai, idx) => (
                                <li key={idx}>{ai}</li>
                              ))}
                            </ul>
                          </div>
                        </div>

                        <div className="px-4 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-[13px] font-semibold text-slate-800 break-keep">
                          {matchedMenuCase.hookLine}
                        </div>

                        {shareJobCases.length > 0 && (
                          <div className="pt-2 border-t border-slate-200 space-y-3">
                            <div className="text-[13.5px] font-bold text-slate-900">
                              가족 · 동호회 · 동창회 실제 활용 시나리오
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {shareJobCases.map((jc) => (
                                <div
                                  key={jc.persona}
                                  className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2"
                                >
                                  <div className="text-[14px] font-bold text-slate-900">{jc.persona}</div>
                                  <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
                                    <strong className="text-rose-700">Before:</strong> {jc.before}
                                  </p>
                                  <p className="text-[12.5px] text-slate-800 font-medium leading-relaxed break-keep">
                                    <strong className="text-blue-800">After:</strong> {jc.after}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 탭 3: 15초 미리보기 영상 */}
                    {fileBinderSubTab === 'videos' && (
                      <div className="space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="px-2.5 py-0.5 rounded-md bg-[#CFFAFE] border border-[#22D3EE] text-[#155E75] text-[12px] font-semibold">
                                15초 미리보기 영상
                              </span>
                            </div>
                            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 break-keep">
                              실제 동작 화면을 짧은 영상으로 바로 확인하세요
                            </h2>
                          </div>
                          <span className="text-[12px] text-slate-500">클릭 시 즉시 재생</span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {matchedShorts.map((item) => {
                            const posterUrl = item.videoUrl ? item.videoUrl.replace(/\.mp4(\?.*)?$/, '.jpg') : '';
                            return (
                              <div
                                key={item.id}
                                onClick={() => setActiveShortsModal(item)}
                                className="group rounded-xl bg-slate-50 border border-slate-300 hover:border-[#EAB866] hover:bg-[#FFFDF8] p-3.5 transition-all hover:shadow-sm cursor-pointer flex items-center gap-4"
                              >
                                <div
                                  data-keep-dark="true"
                                  className="relative w-24 sm:w-28 aspect-[9/14] rounded-lg bg-slate-900 border border-slate-300 overflow-hidden flex items-center justify-center shrink-0"
                                >
                                  {posterUrl ? (
                                    <img
                                      src={posterUrl}
                                      alt={item.title}
                                      loading="lazy"
                                      className="absolute inset-0 w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-300"
                                    />
                                  ) : item.youtubeId ? (
                                    <img
                                      src={`https://i.ytimg.com/vi/${item.youtubeId}/hqdefault.jpg`}
                                      alt={item.title}
                                      loading="lazy"
                                      className="absolute inset-0 w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-300"
                                    />
                                  ) : null}
                                  <div data-keep-dark="true" className="absolute inset-0 bg-black/35 group-hover:bg-black/20 transition-colors" />
                                  <div className="relative z-10 w-9 h-9 rounded-full bg-white/95 flex items-center justify-center text-slate-900 text-xs font-bold shadow-md">
                                    ▶
                                  </div>
                                </div>

                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <span className="inline-block px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[11px] font-medium">
                                    {item.tag}
                                  </span>
                                  <h4 className="font-bold text-[14px] text-slate-900 leading-snug break-keep line-clamp-2">
                                    {item.title}
                                  </h4>
                                  <p className="text-[12px] text-slate-600 leading-relaxed break-keep line-clamp-2">
                                    {item.solutionLine}
                                  </p>
                                  <div className="text-[12px] font-semibold text-[#B45309] pt-0.5">
                                    영상 재생하기 →
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* 개발자 전용 패널 */}
        {isDevAuthorized && devFullView && (
          <div className="mt-6 rounded-2xl bg-white border border-slate-300 p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <span className="px-2.5 py-0.5 rounded-md bg-teal-600 text-white text-[11.5px] font-medium">
                DEV 전체보기 ON (개발자 · QA 전용 점검 영역)
              </span>
              <span className="text-[12px] text-slate-500">
                폴더 권한 및 Z-코어 연결 테스트
              </span>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
              <div className="flex flex-col gap-2 flex-1">
                <div className="text-[13px] font-semibold text-slate-900">
                  로컬 검진 구역 및 Z-코어 설치파일
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-700">
                  <label className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={trialScanPermissions.gallery}
                      onChange={(e) => setTrialScanPermission('gallery', e.target.checked)}
                      className="accent-slate-900"
                    />
                    <span>사진첩(갤러리)</span>
                  </label>
                  <label className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={trialScanPermissions.downloads}
                      onChange={(e) => setTrialScanPermission('downloads', e.target.checked)}
                      className="accent-slate-900"
                    />
                    <span>다운로드 폴더</span>
                  </label>
                  <label className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={trialScanPermissions.desktop}
                      onChange={(e) => setTrialScanPermission('desktop', e.target.checked)}
                      className="accent-slate-900"
                    />
                    <span>바탕화면 폴더</span>
                  </label>
                  <a
                    href={Z_CORE_ZIP_URL}
                    download="Merlin_Z_Core.zip"
                    className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-medium text-[12px]"
                  >
                    PC Z-코어 다운로드 (v{LATEST_Z_CORE_VERSION})
                  </a>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0 bg-white p-2.5 rounded-xl border border-slate-200">
                <img
                  src="https://api.qrserver.com/v1/create-qr-code/?size=160x160&margin=6&data=https%3A%2F%2Fghosti.sundreamer.app"
                  alt="스마트폰 연결 QR 코드"
                  className="w-14 h-14 rounded-lg bg-white border border-slate-100 p-1 shrink-0"
                />
                <div className="flex flex-col gap-1">
                  <span className="text-[12.5px] font-semibold text-slate-900">스마트폰 QR 연결</span>
                  <button
                    type="button"
                    onClick={() => {
                      const isAuthed = Boolean(
                        merlinAuth?.email && merlinAuth.userId && merlinAuth.userId !== 'guest'
                      );
                      if (!isAuthed) {
                        window.dispatchEvent(new CustomEvent('openLoginModal'));
                        return;
                      }
                      setPcAgentPairedMobile(!pcAgentPairedMobile);
                    }}
                    className="text-left text-[12px] text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                  >
                    {merlinAuth?.email && merlinAuth.userId !== 'guest' && pcAgentPairedMobile
                      ? '✓ 내 폰 연결됨'
                      : merlinAuth?.email && merlinAuth.userId !== 'guest'
                      ? '연결 상태 전환'
                      : '로그인하기'}
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={telemetryEnabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setTelemetryEnabled(next);
                    try {
                      localStorage.setItem('ghosti_telemetry_enabled', String(next));
                    } catch {}
                  }}
                  className="w-4 h-4 accent-slate-900 rounded"
                />
                <span>익명 오류 통계 전송 (원본 파일 미수집)</span>
              </label>
              <button
                type="button"
                onClick={() => setShowTermsClause((v) => !v)}
                className="text-slate-600 hover:text-slate-900 underline cursor-pointer"
              >
                {showTermsClause ? '약관 접기' : '약관 보기'}
              </button>
            </div>
          </div>
        )}
      </section>

      <ShowroomLowerSections
        activeMainTab={activeMainTab}
        paidEntryType={paidEntryType}
        shortsList={shortsList}
        activeShortsModal={activeShortsModal}
        setActiveShortsModal={setActiveShortsModal}
        certModalOpen={certModalOpen}
        setCertModalOpen={setCertModalOpen}
        isStoreAppMode={isStoreAppMode}
        verifiedUserEmail={verifiedUserEmail}
        scrollToEmailBox={scrollToEmailBox}
        onSelectFreeTab={(tab) => handleSelectMainTab(tab, true)}
        launchAlertSlot={
          <div ref={heroCtaRef} className="h-full flex flex-col justify-between space-y-4">
            {!isLaunched ? (
              <>
                <div className="space-y-1.5">
                  <span className="inline-flex items-center px-3 py-1 rounded-full bg-white/90 border border-[#9CDAD0] text-teal-800 text-[12px] font-bold">
                    정식 출시 1순위 알림 예약
                  </span>
                  <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900 leading-snug break-keep">
                    정식 오픈 시 이메일로 시작 링크를 보내드립니다
                  </h3>
                  <p className="text-[12.5px] text-slate-600 break-keep">
                    광고 스팸 없이 오픈 당일 딱 1회만 안내해 드립니다.
                  </p>
                </div>

                {verifiedUserEmail && !isChangingEmail ? (
                  <div className="rounded-xl bg-teal-50/60 border border-teal-200 p-4 space-y-3">
                    <div>
                      <div className="text-[14px] font-bold text-teal-900">
                        {dbSyncStatus === 'syncing'
                          ? '알림 예약 등록 중...'
                          : `✓ ${verifiedUserEmail} 님, 출시 알림 신청 완료`}
                      </div>
                      <p className="text-[12.5px] text-slate-600 mt-1 break-keep">
                        정식 오픈 당일 가장 먼저 시작 링크를 발송해 드립니다.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          localStorage.removeItem('ghosti_prelaunch_verified_email');
                        } catch {}
                        setLocalVerifiedEmail('');
                        setIsChangingEmail(true);
                        setEmailInput('');
                        resetOtp();
                        setTimeout(() => emailInputRef.current?.focus(), 60);
                      }}
                      className="text-[12.5px] text-slate-600 hover:text-slate-900 underline cursor-pointer"
                    >
                      다른 이메일로 변경하기
                    </button>
                  </div>
                ) : otpStatus === 'sent' || otpStatus === 'verifying' ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-slate-800 min-w-0 break-keep">
                        <span className="font-semibold break-all">{emailInput.trim().toLowerCase()}</span>로 발송된 인증번호 6자리를 입력해 주세요.
                      </span>
                      <span className="px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-mono font-medium shrink-0">
                        {formatTimer()}
                      </span>
                    </div>
                    <div className="flex items-center justify-center gap-2" onPaste={handleOtpPaste}>
                      {otpDigits.map((digit, idx) => (
                        <input
                          key={idx}
                          ref={(el) => {
                            otpInputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={digit}
                          onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                          className="w-10 h-11 rounded-lg bg-white border border-slate-300 focus:border-teal-600 text-center text-lg font-semibold text-slate-900 outline-none"
                        />
                      ))}
                    </div>
                    {otpError && <p className="text-[12.5px] text-rose-600 font-medium text-center">{otpError}</p>}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={otpStatus === 'verifying' || otpDigits.join('').length < 6}
                        onClick={() => void handleVerifyOtpCode(otpDigits.join(''))}
                        className="flex-1 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold text-[13px] cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        {otpStatus === 'verifying' ? '인증 확인 중...' : '인증 완료 및 출시 알림 등록'}
                      </button>
                      <button
                        type="button"
                        onClick={() => resetOtp()}
                        className="px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-[12.5px] font-medium cursor-pointer"
                      >
                        다시 입력
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleRequestEmailVerification} className="space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        ref={emailInputRef}
                        type="email"
                        value={emailInput}
                        onChange={(e) => {
                          setEmailInput(e.target.value);
                          if (formNotice) setFormNotice(null);
                        }}
                        placeholder="이메일 주소 입력 (예: myid@naver.com)"
                        className="flex-1 px-3.5 py-2.5 rounded-lg bg-white border border-[#9CDAD0] focus:border-teal-600 text-slate-900 placeholder-slate-400 text-[13px] outline-none shadow-2xs"
                      />
                      <button
                        type="submit"
                        disabled={otpStatus === 'sending'}
                        className="px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold text-[13px] shrink-0 cursor-pointer transition-colors"
                      >
                        {otpStatus === 'sending' ? '발송 중...' : '출시 알림 신청'}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-600">
                      <span>빠른 입력:</span>
                      {QUICK_EMAIL_DOMAINS.map((domain) => (
                        <button
                          key={domain}
                          type="button"
                          onClick={() => applyQuickDomain(domain)}
                          className="px-2 py-0.5 rounded bg-white/90 hover:bg-white text-slate-700 border border-[#B5E2DA] font-mono text-[11.5px] cursor-pointer"
                        >
                          {domain}
                        </button>
                      ))}
                    </div>
                    {(formNotice || otpError) && (
                      <p className="text-[12.5px] text-rose-600 font-medium">{formNotice || otpError}</p>
                    )}
                  </form>
                )}
              </>
            ) : (
              <div className="h-full flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <span className="inline-flex items-center px-3 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[12px] font-bold">
                    정식 배포 오픈
                  </span>
                  <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    지금 바로 무료로 시작하세요
                  </h3>
                  <p className="text-[12.5px] text-slate-600 break-keep">
                    별도 카드 등록 없이 웹에서 바로 시작하거나 Windows PC 엔진을 내려받을 수 있습니다.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onEnterWorkspace(true)}
                    className="px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold text-[13.5px] cursor-pointer transition-colors"
                  >
                    웹 앱 시작하기 →
                  </button>
                  <a
                    href={Z_CORE_ZIP_URL}
                    download="Merlin_Z_Core.zip"
                    className="px-4 py-2.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold text-[13px] transition-colors"
                  >
                    PC 엔진 다운로드
                  </a>
                </div>
              </div>
            )}
          </div>
        }
      />
    </div>
  );
};
