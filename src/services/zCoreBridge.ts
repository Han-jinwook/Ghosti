/**
 * ❖ 범용 멀린 Z-코어 (Universal Merlin Z-Core - Port 5199) 웹 브릿지 & 실행 게이트 관리자
 * - 센스톡(SenseTalk)과 동일한 정공법 표준:
 *   1. 로컬 127.0.0.1:5199/__merlin/health 헬스체크 및 자동 감지
 *   2. 웹 환경에서 로컬 파일(사진/문서/포렌식/휴지통) 내용검색 엔드포인트 URL 라우팅
 *   3. 미로그인 또는 Z-코어 미연결 시:
 *      - Step 1: 이메일 6자리 OTP 로그인 모달 오픈 (`openLoginModal`)
 *      - Step 2: 멀린 Z-코어(PC) / 기기 연동 가이드 모달 오픈 (`openZCoreGuideModal`)
 */

export const Z_CORE_PORT = 5199;
export const Z_CORE_ORIGIN = `http://127.0.0.1:${Z_CORE_PORT}`;
export const Z_CORE_ZIP_URL = 'https://ghosti.sundreamer.app/Merlin_Z_Core.zip';
/** 현재 배포 중인 최신 Z-코어 버전 (Merlin_Z_Core.zip 안의 Merlin_Z_Core_Setup.exe 버전과 반드시 일치시킬 것 — 불일치 시 self-update 루프 발생) */
export const LATEST_Z_CORE_VERSION = '2.17.70';

/**
 * 현재 브라우저 세션이 로그인된 실사용자인지, 아니면 비로그인(크롬 게스트 모드 / 시크릿 창 / 첫 방문자)인지 판별합니다.
 * - 비로그인 게스트 상태에서는 백그라운드에서 `http://127.0.0.1:5199`로 요청을 보내지 않아야
 *   Chrome 142+ 로컬 네트워크 액세스(LNA: "이 기기의 다른 앱 및 서비스에 액세스") 권한 팝업이 뜨지 않습니다!
 */
function isMobileBrowserRuntime(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1) return true;
  return false;
}

/**
 * [로컬 PC Z-코어(127.0.0.1:5199) 접근 허용 SSOT]
 * - Chrome 142+ 로컬 네트워크 액세스(LNA: "이 기기의 다른 앱 및 서비스에 액세스") 보안 팝업 원천 차단:
 *   1) 비로그인 공유방 초대 링크 열람 게스트(?invite= / ?preview=guest)는 자동 연결 차단
 *   2) 비로그인 상태의 온보딩(소개·체험관) 첫 화면 진입 시(명시적 PC 연결 동의 전)에도 127.0.0.1 자동 탐지 100% 차단
 * - 로그인 완료 회원, 독립 귀신검색창(?ghostSearchWindow), 또는 사용자가 직접 PC 연결·엔진 실행 단계에 진입/동의한 경우에만 로컬 Z-코어 자동 탐지를 허용합니다.
 *   (수동 [연결 다시 확인] 버튼은 forceProbe=true로 즉시 동작하며, 연결 성공 시 세션 동의 플래그가 자동 기록됩니다.)
 */
export function canAccessLocalZCore(): boolean {
  if (typeof window === 'undefined') return false;
  if (isMobileBrowserRuntime()) return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('ghostSearchWindow')) return true;
  try {
    const isLoggedOut =
      localStorage.getItem('merlin_logged_out') === '1' ||
      sessionStorage.getItem('merlin_logged_out') === '1';
    const hubToken = (localStorage.getItem('merlin_session_token') || '').trim();
    const hubEmail = (localStorage.getItem('ghosti_hub_user_email') || '').trim();
    const hasHubLogin = !isLoggedOut && Boolean((hubToken && hubToken.includes('.')) || hubEmail);
    const hasExplicitPcConsent =
      sessionStorage.getItem('ghosti_one_stop_agreed') === '1' ||
      localStorage.getItem('ghosti_secretary_engine_agreed') === '1';

    const isUnauthedInvitePreview =
      !hasHubLogin &&
      (params.has('invite') ||
        params.has('inviteToken') ||
        params.get('preview') === 'guest' ||
        Boolean(sessionStorage.getItem('ghosti_active_invite_token')));
    if (isUnauthedInvitePreview) {
      return sessionStorage.getItem('ghosti_one_stop_agreed') === '1';
    }

    // 비로그인 온보딩(소개·체험관) 진입 시 Chrome 로컬 네트워크 권한 팝업 원천 차단
    if (!hasHubLogin && !hasExplicitPcConsent) {
      const hasWorkspaceRoute = Boolean(params.get('tab') || params.get('lounge'));
      const isShowroomEntry =
        params.get('view') === 'showroom' ||
        params.get('from') === 'b2b' ||
        !hasWorkspaceRoute ||
        sessionStorage.getItem('ghosti_entered_from_showroom') !== '1';
      if (isShowroomEntry) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

export function hasActiveGhostiLoginSession(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('ghostSearchWindow')) {
    return true;
  }
  try {
    const isLoggedOut =
      localStorage.getItem('merlin_logged_out') === '1' ||
      sessionStorage.getItem('merlin_logged_out') === '1';
    const logoutLockUntil = Number(localStorage.getItem('ghosti_pending_logout_lock_until') || 0);
    const hasActiveLogoutLock = logoutLockUntil > 0 && Date.now() <= logoutLockUntil;
    if (hasActiveLogoutLock || isLoggedOut) {
      return false;
    }
    const hubToken = (localStorage.getItem('merlin_session_token') || '').trim();
    const hubEmail = (localStorage.getItem('ghosti_hub_user_email') || '').trim();
    const hasHubLogin = Boolean((hubToken && hubToken.includes('.')) || hubEmail);
    // [비로그인 공유방 초대 링크 열람 격리]:
    // 비로그인 상태에서 가족·동호회·동창회 초대 링크(?invite= / ?inviteToken= / ?preview=guest)로 접속한 게스트는
    // 이번 세션에서 명시적으로 PC 연결에 동의(ghosti_one_stop_agreed)하기 전까지 로컬 Z-코어에 자동 연결하지 않습니다.
    const isUnauthedInvitePreview =
      !hasHubLogin &&
      (params.has('invite') ||
        params.has('inviteToken') ||
        params.get('preview') === 'guest' ||
        Boolean(sessionStorage.getItem('ghosti_active_invite_token')));
    if (isUnauthedInvitePreview) {
      return sessionStorage.getItem('ghosti_one_stop_agreed') === '1';
    }
    if (
      sessionStorage.getItem('ghosti_one_stop_agreed') === '1' ||
      localStorage.getItem('ghosti_secretary_engine_agreed') === '1'
    ) {
      return true;
    }
    if (hasHubLogin) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** 연결된 Z-코어가 최신 배포 버전보다 낮은지 판정 (버전 정보가 없으면 구버전으로 간주) */
let runtimeLatestZCoreVersion = LATEST_Z_CORE_VERSION;
let lastRemoteVersionFetchAt = 0;

function compareSemverIsLower(currentVer: string, targetVer: string): boolean {
  const a = currentVer.split('.').map((n) => parseInt(n, 10) || 0);
  const b = targetVer.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
}

export function getEffectiveLatestZCoreVersion(): string {
  return compareSemverIsLower(runtimeLatestZCoreVersion, LATEST_Z_CORE_VERSION)
    ? LATEST_Z_CORE_VERSION
    : runtimeLatestZCoreVersion;
}

export function isVersionNewer(
  candidateVer: string | null | undefined,
  baseVer: string | null | undefined
): boolean {
  if (!candidateVer) return false;
  if (!baseVer) return true;
  return compareSemverIsLower(baseVer, candidateVer);
}

export function isZCoreOutdated(version: string | null | undefined): boolean {
  if (!version) return true;
  return compareSemverIsLower(version, getEffectiveLatestZCoreVersion());
}

export interface ZCoreHealthResponse {
  ok: boolean;
  coreName?: string;
  version?: string;
  standardPort?: number;
  autostartEnabled?: boolean;
  isTesterManualUpdateMachine?: boolean;
  stagedUpdateVersion?: string;
  selfUpdateInProgress?: boolean;
  builtinPlugins?: Record<string, any>;
  photoDir?: string;
  photoCount?: number;
}

const ZCORE_CONNECTED_SESSION_KEY = 'ghosti_zcore_last_connected_v1';
const ZCORE_VERSION_SESSION_KEY = 'ghosti_zcore_last_version_v1';

class ZCoreBridgeManager {
  private static instance: ZCoreBridgeManager;
  public isConnected: boolean = false;
  public version: string | null = null;
  public isTesterManualUpdateMachine: boolean = false;
  public stagedUpdateVersion: string | null = null;
  public supportsPrestaging: boolean = false;
  public photoDir: string | null = null;
  public photoCount: number = 0;
  private listeners: Set<(connected: boolean) => void> = new Set();
  private pollTimer: any = null;
  private selfUpdateRequested: boolean = false;
  private selfUpdateCooldownUntil: number = 0;
  private selfUpdateGraceUntil: number = 0;
  private consecutiveFailures: number = 0;
  private nextAllowedProbeAt: number = 0;

  private constructor() {
    if (typeof window !== 'undefined') {
      try {
        const parentBridge =
          window.parent && window.parent !== window
            ? (window.parent as any).__GHOSTI_ZCORE_BRIDGE__
            : null;
        if (parentBridge?.isConnected) {
          this.isConnected = true;
          this.version = parentBridge.version || LATEST_Z_CORE_VERSION;
        } else if (
          !isMobileBrowserRuntime() &&
          hasActiveGhostiLoginSession() &&
          sessionStorage.getItem(ZCORE_CONNECTED_SESSION_KEY) === '1'
        ) {
          this.isConnected = true;
          this.version = sessionStorage.getItem(ZCORE_VERSION_SESSION_KEY) || LATEST_Z_CORE_VERSION;
        }
        (window as any).__GHOSTI_ZCORE_BRIDGE__ = this;
      } catch {
        /* ignore cross-origin */
      }
      this.startHealthPolling();
    }
  }

  public static getInstance(): ZCoreBridgeManager {
    if (!ZCoreBridgeManager.instance) {
      ZCoreBridgeManager.instance = new ZCoreBridgeManager();
    }
    return ZCoreBridgeManager.instance;
  }

  public subscribe(cb: (connected: boolean) => void): () => void {
    this.listeners.add(cb);
    cb(this.isConnected);
    return () => this.listeners.delete(cb);
  }

  private notify() {
    this.listeners.forEach((cb) => {
      try {
        cb(this.isConnected);
      } catch (err) {
        console.error('[ZCoreBridge] listener error:', err);
      }
    });
  }

  /**
   * [웹 새로고침(F5) 없는 60초 최신 버전 실시간 동기화]
   * - 웹 화면을 띄워놓고 일하는 중에는 F5 새로고침을 하지 않아도 60초마다
   *   `/z_core_version.json`을 가볍게 조회하여 새 Z-코어 릴리즈가 올라오면 즉시 감지·업데이트를 트리거합니다.
   */
  private async refreshRemoteLatestVersionIfNeeded(): Promise<void> {
    if (typeof window === 'undefined') return;
    const now = Date.now();
    if (now - lastRemoteVersionFetchAt < 60 * 1000) return;
    lastRemoteVersionFetchAt = now;
    const urls = [
      `/z_core_version.json?ts=${now}`,
      `https://raw.githubusercontent.com/Han-jinwook/Ghosti/main/public/z_core_version.json?ts=${now}`,
    ];
    for (const u of urls) {
      try {
        const res = await fetch(u, { method: 'GET', cache: 'no-store' });
        if (!res.ok) continue;
        const info = await res.json();
        const candVer = typeof info?.version === 'string' ? info.version.trim() : '';
        if (candVer && compareSemverIsLower(getEffectiveLatestZCoreVersion(), candVer)) {
          runtimeLatestZCoreVersion = candVer;
          // 새 버전이 발견되었을 때 이전 쿨다운에 묶이지 않도록 즉시 해제하여 곧바로 업데이트 시작
          this.selfUpdateCooldownUntil = 0;
          this.notify();
        }
      } catch {
        /* ignore network error */
      }
    }
  }

  /**
   * [3초 무소음 자동 업데이트 (Silent Self-Update)]
   * - 1~4호컴(사내 테스터 PC)에서는 자동 호출을 전면 차단하고, 헤더 버튼 수동 클릭(triggerManualSelfUpdate) 시에만 교체합니다.
   * - 5·6호컴 및 일반 외부 유저 PC에서는 백그라운드 사전 다운로드 + 3분 유휴 시 1초 무소음 자동 교체를 수행합니다.
   */
  public async triggerSilentSelfUpdate(): Promise<void> {
    if (typeof window === 'undefined') return;
    if (this.isTesterManualUpdateMachine) return;
    const now = Date.now();
    if (now < this.selfUpdateCooldownUntil) return;
    this.selfUpdateRequested = true;
    // 데몬 자체 감지기(5분)와 동일하게 5분 쿨다운 통일 + 재시작 구간(30초) 동안 미연결 팝업 차단 유예
    this.selfUpdateCooldownUntil = now + 5 * 60 * 1000;
    this.selfUpdateGraceUntil = now + 30 * 1000;
    try {
      const originUrl = Z_CORE_ZIP_URL.startsWith('http')
        ? Z_CORE_ZIP_URL
        : window.location.origin.startsWith('http')
        ? `${window.location.origin}${Z_CORE_ZIP_URL}`
        : `https://ghosti.sundreamer.app${Z_CORE_ZIP_URL}`;
      await fetch(`${Z_CORE_ORIGIN}/__merlin/self-update`, {
        method: 'POST',
        mode: 'cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetVersion: getEffectiveLatestZCoreVersion(),
          downloadUrl: originUrl,
          waitForIdle: true,
          minIdleSec: 180,
        }),
      });
    } catch {
      /* 구버전 데몬이거나 네트워크 일시 오류 시 조용히 무시 (유저 작업 방해 금지) */
    }
  }

  /**
   * [헤더 버튼 수동 1~2초 즉시 교체 (Manual Self-Update)]
   * - 1~4호컴·테스터가 헤더 [🔄 엔진 업데이트] 버튼을 클릭할 때만 호출합니다.
   * - 백그라운드에 사전 스테이징(Pre-stage)된 패키지가 있으면 다운로드를 건너뛰고 1~2초 내에 즉시 교체됩니다.
   * - 구버전 엔진(미스테이징 상태)에서 처음 누른 경우 86MB 다운로드+검증+핸드오버까지 최대 180초간 안정 대기하며,
   *   백그라운드 스테이징 직후 자동 승격이 누락된 구버전 데몬이면 1회 자동 재발사하여 100% 교체를 완결합니다.
   */
  public async triggerManualSelfUpdate(
    onStatus?: (label: string) => void
  ): Promise<{ ok: boolean; newVersion?: string; error?: string }> {
    if (typeof window === 'undefined') return { ok: false, error: 'NO_WINDOW' };
    const latestVer = getEffectiveLatestZCoreVersion();
    const targetVersion =
      this.stagedUpdateVersion && isVersionNewer(this.stagedUpdateVersion, this.version)
        ? this.stagedUpdateVersion
        : latestVer;
    const prevVersion = this.version;
    this.selfUpdateRequested = true;
    this.selfUpdateGraceUntil = Date.now() + 180 * 1000;
    const originUrl = Z_CORE_ZIP_URL.startsWith('http')
      ? Z_CORE_ZIP_URL
      : window.location.origin.startsWith('http')
      ? `${window.location.origin}${Z_CORE_ZIP_URL}`
      : `https://ghosti.sundreamer.app${Z_CORE_ZIP_URL}`;

    const fireSelfUpdatePost = async () => {
      const res = await fetch(`${Z_CORE_ORIGIN}/__merlin/self-update`, {
        method: 'POST',
        mode: 'cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetVersion,
          downloadUrl: originUrl,
          manualClick: true,
          forceImmediate: true,
          stageOnly: false,
        }),
      });
      if (!res.ok) {
        return { ok: false as const, error: `HTTP_${res.status}`, data: {} as any };
      }
      const data = await res.json().catch(() => ({}));
      return { ok: true as const, data };
    };

    try {
      onStatus?.(this.stagedUpdateVersion ? '1초 교체 중...' : '다운로드·준비 중...');
      const first = await fireSelfUpdatePost();
      if (!first.ok) {
        return { ok: false, error: first.error };
      }
      if (first.data?.status === 'ALREADY_UP_TO_DATE') {
        this.version = first.data.version || targetVersion;
        this.stagedUpdateVersion = null;
        this.notify();
        return { ok: true, newVersion: this.version || targetVersion };
      }
      if (first.data?.status === 'DEV_SCRIPT_MODE_SKIPPED') {
        return { ok: false, error: 'DEV_SCRIPT_MODE_SKIPPED' };
      }
    } catch (e: any) {
      return { ok: false, error: e?.message || 'FETCH_FAILED' };
    }

    // 새 버전 핸드오버 확인 폴링 (사전 스테이징 시 1~2초, 미스테이징 86MB 최초 다운로드 포함 최대 180초)
    const startedAt = Date.now();
    const deadline = startedAt + 180 * 1000;
    let sawInProgress = false;
    let retriedAfterPrestage = false;
    let idleNoProgressCount = 0;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 800));
      try {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 2500);
        const hRes = await fetch(`${Z_CORE_ORIGIN}/__merlin/health`, {
          method: 'GET',
          mode: 'cors',
          cache: 'no-store',
          signal: controller.signal,
        });
        clearTimeout(tid);
        if (hRes.ok) {
          const hData: ZCoreHealthResponse = await hRes.json();
          const curVer = typeof hData?.version === 'string' ? hData.version.trim() : '';
          if (
            hData?.ok &&
            curVer &&
            (!compareSemverIsLower(curVer, targetVersion) ||
              (prevVersion && compareSemverIsLower(prevVersion, curVer)))
          ) {
            this.isConnected = true;
            this.version = curVer;
            this.isTesterManualUpdateMachine = Boolean(hData.isTesterManualUpdateMachine);
            this.stagedUpdateVersion = null;
            this.selfUpdateRequested = false;
            try {
              sessionStorage.setItem(ZCORE_VERSION_SESSION_KEY, curVer);
            } catch {
              /* ignore */
            }
            this.notify();
            return { ok: true, newVersion: curVer };
          }
          if (hData?.selfUpdateInProgress) {
            sawInProgress = true;
            idleNoProgressCount = 0;
            onStatus?.('다운로드·검증 중...');
          } else if (
            !retriedAfterPrestage &&
            (sawInProgress || Boolean(hData?.stagedUpdateVersion))
          ) {
            // 사전 다운로드가 막 끝난 경우 즉시 1회 수동 교체 재발사
            retriedAfterPrestage = true;
            idleNoProgressCount = 0;
            onStatus?.('1초 교체 중...');
            await fireSelfUpdatePost().catch(() => {});
          } else if (hData?.selfUpdateInProgress === false && !hData?.stagedUpdateVersion) {
            // 신버전 데몬에서 다운로드/검증이 중단되어 더 이상 진행 중이 아닌 경우 무한 로딩 방지 (8초 내 탈출)
            idleNoProgressCount += 1;
            if (idleNoProgressCount >= 10) {
              return { ok: false, error: 'UPDATE_ABORTED_OR_FAILED' };
            }
          } else if (hData?.selfUpdateInProgress === undefined && Date.now() - startedAt > 20_000) {
            // 구버전 데몬(v2.15.59 이하, SSL 오류 등)에서 20초 이상 변화 없으면 무한 로딩 탈출
            return { ok: false, error: 'LEGACY_DAEMON_UPDATE_FAILED' };
          }
        }
      } catch {
        /* 핸드오버 1초간 소켓 전환 중일 수 있음 - 계속 폴링 */
        idleNoProgressCount = 0;
        onStatus?.('엔진 재시작 중...');
      }
    }
    return { ok: false, error: 'TIMEOUT' };
  }

  public async checkHealth(forceProbe: boolean = false): Promise<boolean> {
    if (isMobileBrowserRuntime()) {
      if (this.isConnected) {
        this.isConnected = false;
        this.notify();
      }
      return false;
    }
    if (!forceProbe && !canAccessLocalZCore()) {
      if (this.isConnected) {
        this.isConnected = false;
        this.notify();
        window.dispatchEvent(new CustomEvent('zCoreDisconnected'));
      }
      return false;
    }

    // [loopback CORS 에러 폭주 방어]: 미연결 상태에서 자동 배경 폴링(!forceProbe)이 연속 실패 중일 때는
    // 지수 백오프(5초 ➔ 15초 ➔ 30초) 동안 불필요한 반복 프로브를 건너뛰며, 수동 연결 확인(forceProbe=true)은 즉시 통과
    if (!forceProbe && !this.isConnected && Date.now() < this.nextAllowedProbeAt) {
      return false;
    }

    void this.refreshRemoteLatestVersionIfNeeded();

    const markConnected = (data: Partial<ZCoreHealthResponse>) => {
      this.consecutiveFailures = 0;
      this.nextAllowedProbeAt = 0;
      const wasConnected = this.isConnected;
      const prevVersion = this.version;
      const prevTesterFlag = this.isTesterManualUpdateMachine;
      const prevStaged = this.stagedUpdateVersion;
      const prevSupportsPrestaging = this.supportsPrestaging;
      this.isConnected = true;
      this.version = data.version !== undefined ? (data.version || null) : (this.version ?? null);
      if (data.isTesterManualUpdateMachine !== undefined) {
        this.isTesterManualUpdateMachine = Boolean(data.isTesterManualUpdateMachine);
      }
      if (data.stagedUpdateVersion !== undefined) {
        this.supportsPrestaging = true;
        this.stagedUpdateVersion =
          typeof data.stagedUpdateVersion === 'string' && data.stagedUpdateVersion.trim()
            ? data.stagedUpdateVersion.trim()
            : null;
      } else {
        this.supportsPrestaging = false;
      }
      try {
        sessionStorage.setItem('ghosti_one_stop_agreed', '1');
        sessionStorage.setItem(ZCORE_CONNECTED_SESSION_KEY, '1');
        if (this.version) {
          sessionStorage.setItem(ZCORE_VERSION_SESSION_KEY, this.version);
        }
      } catch {
        /* ignore storage error */
      }
      if (isZCoreOutdated(this.version)) {
        if (!this.isTesterManualUpdateMachine) {
          void this.triggerSilentSelfUpdate();
        }
      } else {
        this.selfUpdateRequested = false;
      }
      if (!wasConnected) {
        this.notify();
        window.dispatchEvent(
          new CustomEvent('zCoreConnected', { detail: { ok: true, ...data } })
        );
      } else if (
        prevVersion !== this.version ||
        prevTesterFlag !== this.isTesterManualUpdateMachine ||
        prevStaged !== this.stagedUpdateVersion ||
        prevSupportsPrestaging !== this.supportsPrestaging
      ) {
        this.notify();
      }
      return true;
    };

    const healthCandidates =
      forceProbe || this.isConnected
        ? [`${Z_CORE_ORIGIN}/__merlin/health`, `http://localhost:${Z_CORE_PORT}/__merlin/health`]
        : [`${Z_CORE_ORIGIN}/__merlin/health`];

    for (const healthUrl of healthCandidates) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        const res = await fetch(healthUrl, {
          method: 'GET',
          mode: 'cors',
          cache: 'no-store',
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          const data: ZCoreHealthResponse = await res.json();
          if (data.ok) {
            return markConnected(data);
          }
        }
      } catch {
        /* fallback below */
      }
    }

    // [보조 데몬/구버전 포트 폴백]: 수동 연결 시도(forceProbe) 또는 기존 연결 유지 확인 시에만 보조 엔드포인트 추가 프로브
    if (forceProbe || this.isConnected) {
      for (const fallbackUrl of [
        `${Z_CORE_ORIGIN}/api/superpower/status`,
        `http://localhost:${Z_CORE_PORT}/api/superpower/status`,
      ]) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 2500);
          const res = await fetch(fallbackUrl, {
            method: 'GET',
            mode: 'cors',
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (data && (data.ok || data.engine_running)) {
              return markConnected({
                version: typeof data.version === 'string' && data.version.trim() ? data.version.trim() : undefined,
              });
            }
          }
        } catch {
          /* ignore */
        }
      }
    }

    // 자동 업데이트(self-update) 재시작 유예 구간(30초) 동안은 일시 끊김을 미연결로 오판해 다운로드 팝업을 띄우지 않음
    if (this.isConnected && Date.now() < this.selfUpdateGraceUntil) {
      return true;
    }

    this.consecutiveFailures += 1;
    if (!this.isConnected) {
      const backoffMs =
        this.consecutiveFailures <= 1 ? 5_000 : this.consecutiveFailures === 2 ? 15_000 : 30_000;
      this.nextAllowedProbeAt = Date.now() + backoffMs;
    }
    // CPU 과부하 시 일시적 지연으로 연결/해제가 깜빡이며 토스트가 반복되는 현상 방어: 3회 연속 실패 시에만 해제 판정
    if (this.isConnected && this.consecutiveFailures >= 3) {
      this.isConnected = false;
      try {
        sessionStorage.removeItem(ZCORE_CONNECTED_SESSION_KEY);
      } catch {
        /* ignore */
      }
      this.notify();
      window.dispatchEvent(new CustomEvent('zCoreDisconnected'));
    }
    return this.isConnected;
  }

  public isInSelfUpdateGrace(): boolean {
    return Date.now() < this.selfUpdateGraceUntil;
  }

  public startHealthPolling(intervalMs: number = 3000) {
    if (this.pollTimer) clearInterval(this.pollTimer);
    void this.checkHealth();
    this.pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void this.checkHealth();
    }, intervalMs);
    if (typeof window !== 'undefined' && !(this as any)._visBound) {
      (this as any)._visBound = true;
      const onWake = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void this.checkHealth();
      };
      document.addEventListener('visibilitychange', onWake, { passive: true });
      window.addEventListener('focus', onWake, { passive: true });
    }
  }

  public stopHealthPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public disconnectForLogout() {
    this.consecutiveFailures = 0;
    this.selfUpdateRequested = false;
    try {
      sessionStorage.removeItem('ghosti_one_stop_agreed');
      localStorage.removeItem('ghosti_secretary_engine_agreed');
    } catch {
      /* ignore */
    }
    if (this.isConnected) {
      this.isConnected = false;
      this.notify();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('zCoreDisconnected'));
      }
    }
  }
}

export const zCoreBridge = ZCoreBridgeManager.getInstance();

/**
 * [귀신같이 기본 실행 게이트 (Fundamental Execution Gate)]
 * - 개인 라운지(귀신비서·귀신검색)의 모든 실제 실행 액션은
 *   ① 이메일 로그인 완료(`merlin_session_token` 보유) +
 *   ② 로컬 Z-코어(`127.0.0.1:5199`) 또는 모바일 네이티브 환경 가동이 완료된 후에만 실행됩니다.
 * - `/?dev=true`로 접속한 개발자 PC/폰에서도 이 순차 온보딩(로그인 ➔ 코어 실행) 원칙을 동일하게 점검·안내합니다.
 */
/**
 * [내 컴퓨터 1초 연결하기 요청 헬퍼]
 * - 비로그인(게스트) 상태라면 `ghosti_pending_zcore_connect = '1'` 세팅 후 이메일 로그인 모달(`openLoginModal`)을 먼저 오픈하고,
 *   로그인 성공 즉시 자동으로 Z-코어 연결 모달(`openZCoreGuideModal`)로 물 흐르듯 바톤터치합니다.
 * - 이미 로그인된 상태라면 즉시 Z-코어 연결 모달(`openZCoreGuideModal`)을 오픈합니다.
 */
function isCurrentlyInSecretaryTab(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const liveRoute = (window as any).__GHOSTI_ACTIVE_ROUTE__;
    if (liveRoute && liveRoute.lounge && liveRoute.desktopTab) {
      return liveRoute.lounge === 'personal' && liveRoute.desktopTab === 'trash';
    }
    const navState = window.history.state?.ghostiNav;
    if (navState && navState.lounge && navState.desktopTab) {
      return navState.lounge === 'personal' && navState.desktopTab === 'trash';
    }
  } catch {
    /* ignore */
  }
  const params = new URLSearchParams(window.location.search);
  const urlLounge = params.get('lounge') || 'personal';
  const urlTab = params.get('tab') || 'trash';
  return urlLounge === 'personal' && urlTab === 'trash';
}

export function requestConnectMyComputer(): void {
  if (typeof window === 'undefined') return;

  // 가상 모니터(iframe) 내부에서 호출된 경우 상위 창으로 이벤트를 위임하여 모달이 작은 창에 갇히거나 중복 다운로드를 유발하지 않게 함
  try {
    if (window.top && window.top !== window.self) {
      const topReq = (window.top as any).__GHOSTI_REQUEST_CONNECT_MY_COMPUTER__;
      if (typeof topReq === 'function') {
        topReq();
        return;
      }
    }
    (window as any).__GHOSTI_REQUEST_CONNECT_MY_COMPUTER__ = requestConnectMyComputer;
  } catch {
    /* ignore */
  }

  const isMobileViewportOrUA =
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    window.innerWidth < 860;

  if (!isMobileViewportOrUA && !zCoreBridge.isConnected) {
    if (!isCurrentlyInSecretaryTab()) {
      window.dispatchEvent(
        new CustomEvent('openGhostSecretaryFirstModal', { detail: { context: 'default' } })
      );
      return;
    }
  }

  // 이미 Z-코어가 실행 중이면 즉시 헬스체크 후 연결 완료 처리, 미실행 시 귀신비서 인라인 안내로 이동
  void zCoreBridge.checkHealth(true).then((alive) => {
    if (alive) {
      try {
        sessionStorage.setItem('ghosti_one_stop_agreed', '1');
        localStorage.setItem('ghosti_secretary_engine_agreed', '1');
      } catch {
        /* ignore */
      }
      window.dispatchEvent(new CustomEvent('zCoreConnected', { detail: { ok: true } }));
      return;
    }
    window.dispatchEvent(new CustomEvent('ghosti_jump_to_secretary'));
  });
}

/**
 * [귀신같이 기본 실행 게이트 (Fundamental Execution Gate)]
 * - PC 로컬 파일 액션은 『1. 👻 귀신비서』와의 문답을 통해 로컬 Z-코어(`127.0.0.1:5199`)가 연결된 후에만 실행됩니다.
 */
export function ensureLoginAndZCoreReady(_actionName = '실행'): boolean {
  if (typeof window === 'undefined') return true;

  const isMobileViewportOrUA =
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    window.innerWidth < 860;
  const isCapacitorNative = Boolean(
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  );

  if (!isMobileViewportOrUA && !isCapacitorNative) {
    // 이미 Z-코어가 설치·실행되어 있으면 버전과 무관하게 0.1초 무소음 통과 (버전업은 백그라운드 Silent Self-Update로 자동 처리)
    if (zCoreBridge.isConnected) {
      if (isZCoreOutdated(zCoreBridge.version) && !zCoreBridge.isTesterManualUpdateMachine) {
        void zCoreBridge.triggerSilentSelfUpdate();
      }
      return true;
    }
    if (!isCurrentlyInSecretaryTab()) {
      window.dispatchEvent(
        new CustomEvent('openGhostSecretaryFirstModal', { detail: { context: 'default' } })
      );
      return false;
    }
    // 귀신비서 안에서는 로그인·동의된 세션일 때만 조용히 헬스체크 재확인 수행 (비로그인·미동의 게스트 자동 연결 차단)
    if (canAccessLocalZCore()) {
      void zCoreBridge.checkHealth(false);
    }
    return false;
  }

  return true;
}

/**
 * [로컬 Z-코어 URL 라우팅 헬퍼]
 * - 브라우저 웹(`ghosti.sundreamer.app` 등)이거나 로컬 개발 시 5199 포트로 직결 연결합니다.
 */
export function extractWorkSDriveRelPath(fullPath?: string | null): string | null {
  const fp = String(fullPath || '').trim();
  if (!fp) return null;
  if (/^s:[\\/]/i.test(fp)) {
    const rel = fp.replace(/^s:[\\/]+/i, '').replace(/\\/g, '/').trim();
    return rel || null;
  }
  const m = fp.match(/업무공유폴더_s[\\/](.+)$/i);
  if (m && m[1]) {
    return m[1].replace(/\\/g, '/').trim() || null;
  }
  return null;
}

export function resolveWorkSDriveDownloadUrl(fullPath?: string | null): string | null {
  const rel = extractWorkSDriveRelPath(fullPath);
  if (!rel) return null;
  return getZCoreUrl(`/__work/download?relPath=${encodeURIComponent(rel)}&inline=1`);
}

export function handleLocalPhotoImgError(
  imgEl: HTMLImageElement,
  photo: { id: string; thumbUrl?: string; fullUrl?: string; fullPath?: string },
  onAllExhausted?: (photoId: string) => void
): void {
  const stage = imgEl.dataset.errStage || '0';
  const sDriveUrl = resolveWorkSDriveDownloadUrl(photo.fullPath);
  if (stage === '0') {
    if (sDriveUrl && imgEl.src !== sDriveUrl) {
      imgEl.dataset.errStage = '1';
      imgEl.removeAttribute('crossorigin');
      imgEl.src = sDriveUrl;
      return;
    }
    if (photo.fullUrl && imgEl.src !== photo.fullUrl) {
      imgEl.dataset.errStage = '1';
      imgEl.removeAttribute('crossorigin');
      imgEl.src = photo.fullUrl;
      return;
    }
  }
  if ((stage === '0' || stage === '1') && sDriveUrl && imgEl.src !== sDriveUrl) {
    imgEl.dataset.errStage = '2';
    imgEl.removeAttribute('crossorigin');
    imgEl.src = sDriveUrl;
    return;
  }
  if (stage !== '3' && (photo.thumbUrl || photo.fullUrl)) {
    const base = sDriveUrl || photo.thumbUrl || photo.fullUrl || '';
    if (base) {
      imgEl.dataset.errStage = '3';
      imgEl.removeAttribute('crossorigin');
      const sep = base.includes('?') ? '&' : '?';
      imgEl.src = `${base}${sep}_r=1`;
      return;
    }
  }
  if (imgEl.dataset.pruned !== '1') {
    imgEl.dataset.pruned = '1';
    onAllExhausted?.(photo.id);
  }
}

export function getZCoreUrl(path: string): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) {
    return path;
  }
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  // 웹 배포(Netlify) 상태에서는 무조건 로컬 데몬 5199로 라우팅
  if (typeof window !== 'undefined') {
    const isLocalhost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    if (!isLocalhost) {
      return `${Z_CORE_ORIGIN}${cleanPath}`;
    }
  }

  // 로컬 개발 환경(localhost)에서도 모든 Z-코어 데몬 엔드포인트는 5199 단일 포트 직결
  if (
    cleanPath.startsWith('/__merlin/') ||
    cleanPath.startsWith('/__setup-monster/') ||
    cleanPath.startsWith('/__photos/') ||
    cleanPath.startsWith('/__videos/') ||
    cleanPath.startsWith('/__docs/') ||
    cleanPath.startsWith('/__faces/') ||
    cleanPath.startsWith('/__search/') ||
    cleanPath.startsWith('/__quarantine/') ||
    cleanPath.startsWith('/__zcore/') ||
    cleanPath.startsWith('/__sync/') ||
    cleanPath.startsWith('/__work/') ||
    cleanPath.startsWith('/api/sync/') ||
    cleanPath.startsWith('/api/work/') ||
    cleanPath.startsWith('/api/ghosti/') ||
    cleanPath.startsWith('/api/care/') ||
    cleanPath.startsWith('/api/superpower/') ||
    cleanPath.startsWith('/api/teleport/') ||
    cleanPath.startsWith('/api/senstalk/') ||
    cleanPath.startsWith('/api/aggrofilter/')
  ) {
    return `${Z_CORE_ORIGIN}${cleanPath}`;
  }

  return cleanPath;
}
