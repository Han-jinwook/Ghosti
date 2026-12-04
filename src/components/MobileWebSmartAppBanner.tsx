import React, { useMemo, useState } from 'react';
import { isCapacitorNativeMobileRuntime } from '../services/ghostiMobileCareBridge';

const DISMISS_KEY = 'ghosti_mobile_smart_banner_dismissed_v1';
const ANDROID_PLAY_URL = 'https://play.google.com/store/apps/details?id=app.sundreamer.ghosti';
const IOS_APP_STORE_URL = 'https://apps.apple.com/kr/app/id6836307976';

/**
 * 순수 모바일 웹 브라우저(Android Chrome·삼성인터넷·인앱브라우저 / iOS 인앱브라우저) 진입 시
 * 상단 슬림 [귀신같이 앱에서 열기] 바를 표시합니다.
 * - PC 웹 및 설치된 정식 모바일 앱(Capacitor 네이티브)에서는 0px 영구 비노출
 * - iOS Safari는 index.html의 애플 공식 <meta name="apple-itunes-app"> 스마트 배너가 자동 작동하므로 중복을 피합니다.
 */
export const MobileWebSmartAppBanner: React.FC = () => {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  const env = useMemo(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return { show: false, isAndroid: false, isIos: false };
    }
    if (isCapacitorNativeMobileRuntime()) {
      return { show: false, isAndroid: false, isIos: false };
    }
    const ua = navigator.userAgent || '';
    const isAndroid = /Android/i.test(ua);
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    if (!isAndroid && !isIos) {
      return { show: false, isAndroid: false, isIos: false };
    }
    // iOS 순정 Safari는 애플 공식 스마트 앱 배너(apple-itunes-app)가 상단에 자동 뜨므로 인앱브라우저·크롬 등에서만 표시
    const isPureIosSafari =
      isIos &&
      /Safari/i.test(ua) &&
      !/CriOS|FxiOS|EdgiOS|KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line/i.test(ua);
    if (isPureIosSafari) {
      return { show: false, isAndroid: false, isIos: true };
    }
    // 초대/QR 전용 브릿지 오버레이가 이미 열려 있으면 중복 방지
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('invite') || qs.get('workInvite') || qs.get('qrPair') || qs.get('pair')) {
      return { show: false, isAndroid, isIos };
    }
    return { show: true, isAndroid, isIos };
  }, []);

  if (!env.show || dismissed) return null;

  const handleOpenApp = () => {
    try {
      const search = window.location.search ? window.location.search.replace(/^\?/, '') : '';
      if (env.isAndroid) {
        const intentUrl = `intent://open${search ? `?${search}` : ''}#Intent;scheme=ghosti;package=app.sundreamer.ghosti;S.browser_fallback_url=${encodeURIComponent(ANDROID_PLAY_URL)};end`;
        window.location.href = intentUrl;
        return;
      }
      if (env.isIos) {
        const schemeUrl = `ghosti://open${search ? `?${search}` : ''}`;
        const startedAt = Date.now();
        window.location.href = schemeUrl;
        window.setTimeout(() => {
          if (document.visibilityState === 'visible' && Date.now() - startedAt < 2200) {
            window.location.href = IOS_APP_STORE_URL;
          }
        }, 1300);
      }
    } catch {
      /* ignore */
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  return (
    <div
      role="region"
      aria-label="귀신같이 모바일 앱에서 열기"
      className="sticky top-0 z-[130] w-full bg-slate-900 text-white px-3 py-2 flex items-center justify-between gap-2 border-b border-teal-500/30 shadow-sm"
    >
      <div className="flex items-center gap-2 min-w-0">
        <img
          src="/apple-touch-icon.png"
          alt="귀신같이"
          className="w-7 h-7 rounded-lg shrink-0 border border-white/15"
        />
        <div className="min-w-0">
          <div className="text-[12px] font-bold text-white leading-tight truncate">귀신같이(Ghosti) 앱</div>
          <div className="text-[10.5px] text-teal-200 leading-tight truncate">
            갤러리 정리·클립보드는 앱에서 바로 작동해요
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleOpenApp}
          className="px-2.5 py-1 rounded-full bg-teal-500 hover:bg-teal-400 active:scale-95 text-slate-950 text-[11.5px] font-extrabold whitespace-nowrap cursor-pointer"
        >
          앱에서 열기
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="닫기"
          className="p-1 text-slate-400 hover:text-white text-xs cursor-pointer"
        >
          ✕
        </button>
      </div>
    </div>
  );
};
