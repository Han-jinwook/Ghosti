/**
 * 👻 귀신비서 대화 엔진 (v1.3) — 7대 영역 마스터 대본집(ghost_secretary_playbook.json) 기반 무토큰 즉답
 *
 * 정본: Secretary 마스터기획서 7장 2)·3)·5), 공문 20261108_1600
 *  - 첫인사 별명 수집 → 매운맛 무당 콜드리딩(JS 실측 수치) → 손보기·복원·냉정한 사양 처방 → 홀림 퀘스트 → 얼굴 인식키
 *  - 기각 항목(넣지 말 것): ① 점괘의 '귀신의 촉' 류 변명 문구 ② 1관문 급행 스킵 버튼
 *  - 금기: 다크모드 언급 배제(시간대만 사용) / 저사양 핀잔 금지 / 구매처·쇼핑몰 링크 제공 금지
 *  - 대본집에 없는 질문은 unmatched_questions 큐에 적재(주 1회 비서 정기 감사로 대본집 편입)
 */
import playbookJson from '../data/ghost_secretary_playbook.json';
import { setGhostiSoundEnabled } from './babyGhostSound';
import { isAndroidMobileBrowserOrApp, isIosMobileBrowserOrApp } from './ghostiMobileCareBridge';
import { updateProfile as updateHubProfile } from './merlin-hub-sdk/Auth/auth';
import { getSessionToken } from './merlin-hub-sdk/CoreLogic/client';
import { getScopedFaceStorageKey } from './ai/onDeviceFacePassportEngine';
import { openPassportRegistration } from './passportRegistrationFlow';

// ─────────────────────────────────────────────────────────────
// 대본집 타입 & 로딩
// ─────────────────────────────────────────────────────────────
export interface PlaybookScenario {
  id: string;
  trigger: string;
  response: string;
}
export interface GhostSecretaryPlaybook {
  version: string;
  updated_at: string;
  persona: { name: string; avatar: string; tone: string; strict_rules: string[] };
  categories: Record<string, PlaybookScenario[]>;
}

export const GHOST_SECRETARY_PLAYBOOK = playbookJson as unknown as GhostSecretaryPlaybook;

/** 말풍선 애기귀신 아이콘 — 대본집 v1.3.1 persona.avatar(실제 파일 /gwisinkachi_app_icon_512.png) 우선, 비어 있으면 공식 앱 아이콘 */
export const GHOST_SECRETARY_AVATAR_SRC =
  (playbookJson as { persona?: { avatar?: string } }).persona?.avatar || '/gwisinkachi_app_icon_512.png';

/** 손보기·진단·복원·설정 명령 문장 판별 — '부팅 경과 시간 진단해줘', '보안프로그램 정리해줘', '시작프로그램 목록 보여줘' 같은 실행 요청이 FAQ(보안·요금) 키워드에 가로채이지 않도록 보호 */
const CARE_COMMAND_RE =
  /(접수|신청|고객\s*센터|1:1|스튜디오|코인\s*충전|결제창|환불\s*(?:해\s*줘|해\s*주세요|해\s*달라|요청|진행)|해지\s*(?:해\s*줘|해\s*주세요|해\s*달라|확정|진행)|정리|지워|삭제|청소|클리너|cleanx|클린\s*x|클린엑스|구독\s*해지|정기\s*(?:구독|결제)|자동\s*결제|주간\s*결제|검진|진단|점검|부팅|재부팅|켜\s*둔|경과|시작\s*프로그램|자동\s*실행|목록|느려|느린|버벅|답답|무거워|렉\s*걸|멈칫|빨라|고쳐|치워|꺼\s*(?:줘|주세요)|최적화|사양|스펙|상태\s*봐|용량|공간|모자라|부족|메모리|램|디스크|하드|백신|디펜더|바이러스|랜섬웨어|복원|복구|되돌려|바탕화면|다운로드|휴지통|비워|이상한|수상한|팝업|광고창|쥐새끼|애드웨어|수동\s*전환|실적|보고서|온보딩|문의방|복사\s*기록|진행해|실행해|적출|언인스톨|알려\s*(?:줘|주세요)|보여\s*(?:줘|주세요)|찾아\s*(?:줘|주세요)|읽어\s*(?:줘|주세요)|낭독|카톡.*?전달|문장.*?읽어|요약해서.*?읽어|좀\s*봐|봐\s*줘)/i;

/** 대본집 부분 문자열 오매칭 방지 (예: '얼마나' 안의 '얼마'가 요금 안내로 튀는 현상, '보안프로그램' 안의 '보안'이 개인정보 FAQ로 튀는 현상, '계약서 해지 나오는 문장 읽어줘' 안의 '해지'가 구독 해지 FAQ로 튀는 현상 차단) */
function matchesPlaybookKeyword(text: string, kw: string, scenarioId: string): boolean {
  if (!kw || !text.includes(kw)) return false;
  if (kw === '얼마') {
    // '얼마나 지났는지', '얼마나 걸려', '얼마나 남았어' 등 정도·시간 부사나 '보증금/월세/공제액계/총액 얼마야' 문서 수치 질문은 요금 질문이 아님!
    if (
      /(보증금|월세|임대료|관리비|위약금|총액|공급가액|부가세|견적|계약서|명세서|공제|실수령|지급|소득세|기본급|식대|수당|연금|건강보험|고용보험|급여|월급|계약금|잔금)/.test(
        text
      )
    ) {
      return false;
    }
    return /얼마(?!\s*(?:나|전|동안|만\s*더))/.test(text);
  }
  if (scenarioId === 'faq_refund_and_cancel' && (kw === '해지' || kw === '취소' || kw === '환불')) {
    // 문서/계약서 조항 발췌, 작업 취소, 또는 실제 1:1 고객센터 접수·구독 해지 실행 요청은 정적 FAQ로 가로채지 않고 트랜잭션 라우터로 통과!
    if (
      /(계약서|견적서|명세서|약관|특약|조항|위약금|문장|읽어|낭독|정리한\s*거|방금\s*한\s*거|복원|접수|신청|고객\s*센터|1:1|스튜디오|문의방|남은\s*코인|해지\s*(?:해\s*줘|확정|진행)|환불\s*(?:해\s*줘|요청|접수))/.test(
        text
      )
    ) {
      return false;
    }
  }
  if (kw === '보안' && scenarioId === 'faq_privacy_zero_cloud_security') {
    // '보안프로그램', '보안 모듈', '보안 쓰레기', '보안 서비스'는 손보기 대상이지 개인정보 유출 FAQ가 아님!
    return /보안(?![\s]*(?:프로그램|모듈|쓰레기|서비스|플러그인|절전))/.test(text);
  }
  if ((kw === '조용히' || kw === '시끄러') && scenarioId === 'cmd_mute_ghost_sound') {
    if (/팬\s*소음|비행기\s*소리|쿨러|발열|노트북/.test(text)) return false;
  }
  if (scenarioId === 'settings_son_free_day_toggle') {
    if (
      /([일월화수목금토])(?:요일|욜)|(\d{1,2})\s*시|(?:점심|정오|아침|출근|퇴근|저녁)(?:에|으로|로|\s*마다)|(?:바꿔|변경|맞춰|돌려)/i.test(
        text
      )
    ) {
      return false;
    }
  }
  return true;
}
export const GHOST_SECRETARY_NAME = '귀신비서';

export function findScenario(id: string, pb: GhostSecretaryPlaybook = GHOST_SECRETARY_PLAYBOOK): PlaybookScenario | null {
  for (const list of Object.values(pb.categories)) {
    const hit = list.find((s) => s.id === id);
    if (hit) return hit;
  }
  return null;
}

/** trigger 문자열의 text_contains(['a','b']) 키워드 목록 추출 (대본집 갱신 시 코드 수정 없이 자동 반영) */
export function extractTextContainsKeywords(trigger: string): string[] {
  const m = trigger.match(/text_contains\(\[(.*?)\]\)/);
  if (!m) return [];
  return Array.from(m[1].matchAll(/['"]([^'"]+)['"]/g)).map((x) => x[1]);
}

/** {nickname} 등 치환. 별명이 미설정이면 '회원' 기본값으로 통일해 '님,' 단독 노출을 원천 차단합니다. */
export function renderPlaybookText(template: string, vars: Record<string, string | number | undefined>): string {
  const rawNick = vars.nickname === undefined || vars.nickname === null ? '' : String(vars.nickname).trim();
  const safeVars: Record<string, string | number | undefined> = {
    ...vars,
    nickname: rawNick || '회원',
  };
  return template
    .replace(/\{(\w+)\}/g, (_, key: string) => {
      const v = safeVars[key];
      return v === undefined || v === null ? '' : String(v);
    })
    .replace(/『회원』님/g, '회원님')
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// ─────────────────────────────────────────────────────────────
// 콜드리딩 컨텍스트 (순수 JS Web API 실측)
// ─────────────────────────────────────────────────────────────
export type TimeBand = '새벽' | '출근길' | '오전' | '오후' | '저녁' | '심야';

export interface ColdReadingContext {
  device: 'desktop' | 'mobile';
  os: 'Windows' | 'Mac' | 'Other';
  cores: number;
  /** navigator.deviceMemory (크롬은 개인정보 보호로 최대 8 로 상한) — 미지원 시 0 */
  ramGb: number;
  screenRes: string;
  gpuLabel: string;
  /** 브라우저 10ms 연산 지연 + 메모리 압박 + 한국 윈도우 상주 보안모듈 통계 기반 객관적 속도 손해율 추정치 (예: 24~38%) */
  lossPct: number;
  /** 현재 발휘 중인 본래 성능 비율 (100 - lossPct, 예: 62~76%) */
  usablePct: number;
  hour: number;
  batteryPct: number | null;
  charging: boolean | null;
}

export function timeBandOf(hour: number): TimeBand {
  if (hour <= 4) return '새벽';
  if (hour <= 8) return '출근길';
  if (hour <= 11) return '오전';
  if (hour <= 17) return '오후';
  if (hour <= 21) return '저녁';
  return '심야';
}

function detectWebGlGpuShortLabel(): string {
  try {
    if (typeof document === 'undefined') return '내장 그래픽';
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return '내장 그래픽';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    if (!raw) return '내장 그래픽';
    // ANGLE (Intel, Intel(R) UHD Graphics 770 ...) -> Intel UHD Graphics 770 등 핵심 모델명만 깔끔히 추출
    const cleaned = raw
      .replace(/^ANGLE\s*\([^,]+,\s*/i, '')
      .replace(/\s*\(0x[0-9A-Fa-f]+\).*$/, '')
      .replace(/\s*Direct3D.*$/i, '')
      .replace(/\s*vs_\d+.*$/i, '')
      .replace(/\(R\)|\(TM\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (/Microsoft Basic Render Driver|SwiftShader|llvmpipe|Google/i.test(cleaned)) {
      return '내장 그래픽';
    }
    return cleaned.slice(0, 32) || '내장 그래픽';
  } catch {
    return '내장 그래픽';
  }
}

function measureObjectiveBrowserLagPct(cores: number, ramGb: number): { lossPct: number; usablePct: number } {
  try {
    const perf = typeof performance !== 'undefined' ? performance : null;
    // 1) 약 6~12ms 규모의 고정 배열·정수 연산 마이크로 벤치마크로 현재 CPU/스케줄러 밀림(Lag) 실측
    let elapsedMs = 5.5;
    if (perf && typeof perf.now === 'function') {
      const t0 = perf.now();
      let acc = 0;
      for (let i = 1; i <= 320_000; i++) {
        acc = (acc + ((i * 31) ^ (i >>> 3))) | 0;
      }
      if (acc === -999999999) console.log(acc);
      elapsedMs = Math.max(1.2, perf.now() - t0);
    }
    // 코어 체급별 유휴 상태 기대 기준 시간(ms)
    const expectedCleanMs = cores >= 12 ? 2.6 : cores >= 8 ? 3.2 : cores >= 6 ? 3.8 : 4.5;
    const cpuSlowdownRatio = Math.max(0, (elapsedMs - expectedCleanMs) / expectedCleanMs);

    // 2) 크롬/엣지 JS 힙 메모리 압박 비율
    const memInfo = (perf as unknown as { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } })?.memory;
    const heapRatio =
      memInfo && memInfo.usedJSHeapSize && memInfo.jsHeapSizeLimit
        ? memInfo.usedJSHeapSize / memInfo.jsHeapSizeLimit
        : 0.18;

    // 3) 한국 윈도우 PC 평균 상주 보안모듈·자동실행 기저 부하(18~24%) + 실시간 연산 지연/메모리 가산 (범위: 22% ~ 38% 클램프)
    const baseOverhead = ramGb > 0 && ramGb <= 4 ? 24 : cores > 0 && cores <= 4 ? 23 : 19;
    const measuredPenalty = Math.round(cpuSlowdownRatio * 14 + heapRatio * 15);
    const lossPct = Math.max(22, Math.min(38, baseOverhead + measuredPenalty));
    return { lossPct, usablePct: 100 - lossPct };
  } catch {
    return { lossPct: 28, usablePct: 72 };
  }
}

export async function collectColdReadingContext(): Promise<ColdReadingContext> {
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as Navigator & {
    deviceMemory?: number;
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };
  const ua = nav.userAgent || '';
  const isMobile =
    /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ||
    (/Macintosh/i.test(ua) && (nav.maxTouchPoints || 0) > 1);
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const sw = typeof screen !== 'undefined' ? Math.round(screen.width * dpr) : 1920;
  const sh = typeof screen !== 'undefined' ? Math.round(screen.height * dpr) : 1080;
  let batteryPct: number | null = null;
  let charging: boolean | null = null;
  try {
    if (nav.getBattery) {
      const b = await nav.getBattery();
      batteryPct = Math.round(b.level * 100);
      charging = b.charging;
    }
  } catch {
    /* 배터리 API 미지원 브라우저 */
  }
  const cores = nav.hardwareConcurrency || 0;
  const ramGb = nav.deviceMemory || 0;
  const gpuLabel = detectWebGlGpuShortLabel();
  const { lossPct, usablePct } = measureObjectiveBrowserLagPct(cores, ramGb);

  return {
    device: isMobile ? 'mobile' : 'desktop',
    os: /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : 'Other',
    cores,
    ramGb,
    screenRes: `${sw}×${sh}`,
    gpuLabel,
    lossPct,
    usablePct,
    hour: new Date().getHours(),
    batteryPct,
    charging,
  };
}

/**
 * 점괘 시나리오 선택 (우선순위: 모바일 → 심야 → 일반 고성능 → 저사양 공감)
 * - 크롬 deviceMemory 는 최대 8 이므로 '고성능(코어≥6 && 램≥8)'을 저사양(램≤8)보다 먼저 판정해야 대부분의 PC가 저사양으로 오판되지 않는다.
 * - 수치를 읽지 못한(0) 경우는 핀잔 위험이 없는 일반 점괘로 처리.
 */
export function pickColdReadingScenarioId(ctx: ColdReadingContext): string {
  if (ctx.device === 'mobile') return 'cold_reading_mobile';
  if (ctx.hour >= 22 || ctx.hour <= 4) return 'cold_reading_late_night_battery';
  if (ctx.cores === 0 || ctx.ramGb === 0) return 'cold_reading_desktop_standard';
  if (ctx.cores >= 6 && ctx.ramGb >= 8) return 'cold_reading_desktop_standard';
  if (ctx.cores <= 4 || ctx.ramGb <= 8) return 'cold_reading_low_spec_empathy';
  return 'cold_reading_desktop_standard';
}

export function buildColdReadingText(nickname: string, ctx: ColdReadingContext): { id: string; text: string } {
  const id = pickColdReadingScenarioId(ctx);
  const sc = findScenario(id);
  const batteryMsg =
    ctx.batteryPct !== null && ctx.charging === false && ctx.batteryPct <= 30
      ? `(배터리도 ${ctx.batteryPct}% 남았어요!)`
      : '';
  const text = renderPlaybookText(sc?.response || '', {
    nickname,
    screen_res: ctx.screenRes,
    cores: ctx.cores || 8,
    gpu_label: ctx.gpuLabel || '내장 그래픽',
    loss_pct: ctx.lossPct || 28,
    usable_pct: ctx.usablePct || 72,
    hour: ctx.hour,
    battery: ctx.batteryPct ?? '—',
    battery_msg: batteryMsg,
  }).replace(/\(배터리\s*—%\)/g, '');
  return { id, text };
}

// ─────────────────────────────────────────────────────────────
// 의도 판별
// ─────────────────────────────────────────────────────────────
const STORE_LINK_RE = /(어디서\s*(사|구매|팔|파)|구매\s*(처|링크|사이트)|링크\s*(줘|좀|주세요|보내)|쇼핑몰|최저가|어디\s*파)/;
const FEATURE_REQUEST_RE = /기능.*(안\s*돼|안돼|없어|없나|있어\?|있나|되나|돼\?|가능)|(안\s*돼|안돼|없어|되나)\??\s*$/;
export const YES_RE = /^(응|네|넹|예|좋아|좋아요|ㅇㅇ|ㅇㅋ|오케이|ok|그래|켜|해줘|부탁|알겠|알았|콜|고고)/i;
export const NO_RE = /^(아니|괜찮|됐어|다음에|다음에요|나중에|나중에요|싫어|ㄴㄴ|no|안\s*할|패스|보류)/i;

export function isStoreLinkIntent(text: string): boolean {
  return STORE_LINK_RE.test(text);
}
export function isImpatientIntent(text: string): boolean {
  const sc = findScenario('impatient_user_wants_search_now');
  const kws = sc ? extractTextContainsKeywords(sc.trigger) : ['급해', '검색부터', '나중에', '바빠'];
  return kws.some((k) => text.includes(k));
}
export function isYes(text: string): boolean {
  return YES_RE.test(text.trim());
}
export function isNo(text: string): boolean {
  return NO_RE.test(text.trim());
}

/** 성별·나이대 힌트가 포함된 응답인지 판별 ('여성 40대', '여자 30대', '남성', '40세' 등) */
const PASSPORT_GENDER_AGE_HINT_RE =
  /(남성|여성|남자|여자|남\s*\d+|여\s*\d+|\d+\s*(대|세|살)|엄마|아빠|아저씨|아줌마|청년|중년|장년|성인|학생|어린이|할머니|할아버지)/i;

export function isPassportGenderAgeHint(text: string): boolean {
  return PASSPORT_GENDER_AGE_HINT_RE.test(text.trim());
}

/** 별명 답변 정제: "저는 멀린이에요", "멀린이라고 불러줘", "안녕 반가워 담곰이라고 불러", "아냐 으노 말고 은호라고 해" → "멀린", "담곰", "은호" */
export function sanitizeNicknameAnswer(raw: string): string {
  let s = raw.trim().replace(/[!.~?？！。"'`‘’“”「」『』[\]]+/g, '').trim();
  // 문장 끝에 'OO(님)이라고/라고 불러/해' 형태가 명확히 있으면 그 바로 앞 단어(별명)를 우선 추출 ("안녕 반가워 담곰이라고 불러" ➔ "담곰")
  const trailingCallMatch = s.match(
    /(?:^|\s)([가-힣a-zA-Z0-9]{1,12}?)(?:님)?\s*(?:이라고|라고)\s*(?:불러\s*(?:줘|주세요|줘요|줄래|라)?|해\s*(?:줘|주세요|줘요|줄래|라)?|부르면\s*(?:돼|돼요|됩니다)|할게|할게요|할래|할래요)\s*$/i
  );
  if (trailingCallMatch && trailingCallMatch[1]) {
    const direct = trailingCallMatch[1].trim();
    if (direct && !/^(저는|나는|이름은|별명은|닉네임은|호칭은|그냥|다시|앞으로)$/i.test(direct)) {
      return direct.slice(0, 12);
    }
  }
  // 앞머리 인사말·감탄사·호명 반복 제거 ("안녕 반가워 저는 담곰이야" ➔ "담곰")
  for (let pass = 0; pass < 4; pass++) {
    const next = s
      .replace(
        /^(?:안녕하세요|안녕|반갑습니다|만나서\s*반가워요?|반가워요?|하이|헬로|고스티야?|고스티|귀신비서야?|귀신아|비서야|아냐|아니야|아니|잠깐|저기요?|음|어|그게|네|응|좋아|좋아요|그럼)\s*[,/·\s]*/i,
        ''
      )
      .replace(/^.+?\s*말고\s+/, '')
      .replace(
        /^(?:저는|전|나는|난|제\s*프로필\s*닉네임은|내\s*프로필\s*닉네임은|프로필\s*닉네임은|제\s*이름은|내\s*이름은|제\s*별명은|내\s*별명은|제\s*닉네임은|내\s*닉네임은|이름은|별명은|닉네임은|호칭은|앞으로는|앞으로|이제부터는|이제부터|그냥|다시)\s*/i,
        ''
      );
    if (next === s) break;
    s = next;
  }
  s = s.replace(
    /\s*(?:이라고|라고|으로|로)\s*(?:불러\s*(?:줘|주세요|줘요|줄래|줄래요|라)?|해\s*(?:줘|주세요|줘요|줄래|줄래요|라)?|바꿔\s*(?:줘|주세요|줘요|줄래|줄래요|라)?|바꾸고\s*싶(?:어|어요|습니다)?|변경\s*(?:해\s*줘|해\s*주세요|해\s*줘요|해\s*줄래|할래|할래요|할게|할게요|부탁해|부탁해요|해)?|수정\s*(?:해\s*줘|해\s*주세요|해\s*줘요|해\s*줄래|할래|할래요|할게|할게요|부탁해|해)?|설정\s*(?:해\s*줘|해\s*주세요|할래|할게|해)?|저장\s*(?:해\s*줘|해\s*주세요|할래|할게|해)?|정할(?:게|게요|래|래요)|부르면\s*(?:돼|돼요|됩니다)?|할게|할게요|할래|할래요|부탁해|부탁해요)?\s*$/i,
    ''
  );
  s = s.replace(/\s*(이에요|예요|입니다|이야|야|요)$/, '');
  s = s.replace(/님$/, '');
  return s.trim().slice(0, 12);
}

/** 일반 지시대명사·의문사·명령어·거절/구경 발화가 새 별명으로 오인식되지 않도록 차단하는 금지어 정규식 */
const INVALID_NICKNAME_CANDIDATE_RE =
  /^(불러|바꿔|변경|수정|이름|별명|닉네임|호칭|뭐|뭘|무엇|다시|새로|다른|다른걸|다른것|다른거|다른이름|다른별명|다른닉네임|딴거|딴걸|아무거나|그거|이거|저거|누구|나|저|싫어|싫어요|구경|구경만|구경만할래|싫어구경만할래|일단구경|눈으로구경|둘러볼래|안할래|안해|됐어|패스|건너뛰기|몰라|비밀)$|(싫어|구경\s*만|구경\s*부터|눈으로\s*구경|둘러\s*볼|연결\s*안|설치\s*안|안\s*할래)/i;

/** 질문·요청·기능/결제/구독/청소앱 발화나 다어절 문장이 별명으로 오인식·오염되지 않도록 구조적으로 판별 */
export function isInvalidNicknameCandidate(candidate: string): boolean {
  const c = candidate.trim();
  if (!c) return true;
  if (INVALID_NICKNAME_CANDIDATE_RE.test(c)) return true;
  if (c.split(/\s+/).length >= 3) return true;
  if (
    /[?？]|(알려\s*(?:줘|주세요|줘요|줄래|달라)?|가르쳐|보여\s*(?:줘|주세요|줘요)?|찾아\s*(?:줘|주세요|줘요)?|지워\s*(?:줘|주세요|줘요)?|삭제|제거|정리|해지|취소|환불|구독|정기\s*결제|자동\s*결제|주간\s*결제|결제|요금|무료|유료|얼마|어떻게|어디서|어디에|뭔지|뭐야|뭔가요|청소\s*앱|클리너|cleanx|클린\s*x|클린엑스|복원|복구|진단|점검|실행|연결|설정|권한|도와\s*줘|사용법|방법|컴퓨터|컴터|피씨|노트북|용량|공간|하드|디스크|느려|버벅|답답|무거워|이상한|수상한|팝업|창이|파일|모자라|부족|안\s*돼|안\s*받아|안\s*열려|봐\s*줘|좀\s*봐|쥐새끼|애드웨어|휴지통|비워)/i.test(
      c
    )
  ) {
    return true;
  }
  return false;
}

/**
 * 별명(호칭) 변경·수정·조회 의도 판별 (무토큰 대본 DB 1단계)
 * - change: 새 별명이 문장 안에 함께 들어있는 경우 ("아냐 으노 말고 은호라고 해", "은숙을 은호로 바꿔줘", "은호로 변경해줘", "내 별명 은호로 수정해줘")
 * - ask: 별명을 바꾸고 싶다고만 말한 경우 ("별명 바꿀래", "내 이름 수정해줘", "이름 다른걸로 바꿔줘", "닉네임 다른 것으로 변경해줘")
 * - query: 현재 저장된 내 이름/별명을 물어본 경우 ("내 이름이 뭐야?", "내 별명 기억해?")
 */
export function parseNicknameSettingIntent(
  raw: string,
  currentNickname?: string
): { kind: 'change'; newNickname: string } | { kind: 'ask' } | { kind: 'query' } | null {
  const tRaw = raw.trim();
  if (!tRaw || tRaw.length > 56) return null;
  const t = tRaw.replace(/["'`‘’“”「」『』[\]]+/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // 파일·폴더·요일·시간·귀신창·얼굴 인식키·구독·청소앱 설정/문의 명령과 혼동 방지
  if (/파일|폴더|사진|문서|인식키|여권|\d+\s*번|요일|시간|소리|효과음|라벨러|검진|알림|귀신검색창|단축키|구독|해지|결제|환불|청소\s*앱|클리너|cleanx|클린\s*x|클린엑스/i.test(t)) return null;

  // 1) 내 이름/별명/닉네임 조회 ("닉네임", "별명", "내 이름이 뭐야?", "내 별명 뭐라고 했지?", "닉네임 알려줘", "나 누구야?")
  if (
    /^(?:내\s*|제\s*)?(?:프로필\s*)?(?:닉네임|별명|호칭)(?:은|이|가|을|를)?(?:\s*(?:뭐|뭐야|뭔지|뭔가요|알려\s*줘|알려\s*주세요|확인|보여\s*줘|보여\s*주세요))?[.!~?]*$/i.test(
      t
    ) ||
    /(?:내|제)\s*(?:프로필\s*)?(?:이름|별명|닉네임|호칭).*?(?:뭐|뭔지|누구|알아|기억|뭐라고)/i.test(t) ||
    /^(?:내가\s*누구게|나\s*누구야|내\s*이름\s*뭐야|내\s*별명\s*뭐야|내\s*닉네임\s*뭐야)\??$/i.test(t)
  ) {
    return { kind: 'query' };
  }

  // 2) "이름/별명/닉네임 다른 걸로 바꿔줘/변경해줘/수정해줘", "닉네임 바꾸고 싶어/변경하고 싶은데/어떻게 바꿔?" 등 새 이름 없이 변경 의사만 말한 경우
  if (
    /(?:다른\s*(?:걸|것|거|이름|별명|닉네임)|딴\s*(?:걸|거|이름|별명)|새\s*(?:이름|별명|닉네임))(?:으로|로)?\s*(?:바꿔|바꿀|바꾸|변경|수정|다시|새로|해)/i.test(t) ||
    /^(?:내\s*|제\s*)?(?:프로필\s*)?(?:이름|별명|닉네임|호칭)(?:은|을|이|가)?\s*(?:좀\s*)?(?:어떻게|어디서)?\s*(?:다시\s*|새로\s*)?(?:바꿔|바꿀|바꾸|변경|수정|설정|등록|정하)(?:고\s*싶[가-힣]*|려면[가-힣\s]*|수\s*있[가-힣]*|방법[가-힣\s]*|줘|주세요|줘요|줄래|줄래요|래|래요|게|게요|까|까요|할래|할래요|할게|할게요|해줘|해주세요|해줄래|부탁해|부탁해요|해|기|어|어요|은데|는데|습니다|요|지|나요)?[.!~?]*$/i.test(t)
  ) {
    return { kind: 'ask' };
  }

  const changeActionTailRe =
    '(?:불러|바꿔|바꾸고\\s*싶|변경|수정|등록|설정|저장|정할|해|부르면|할게|할래)';

  // 3) "A 말고 B라고 해/불러/바꿔/변경/수정" 또는 "A가 아니라 B로 바꿔줘"
  const malgoMatch = t.match(
    new RegExp(`(?:말고|아닌|아니고|아니라)\\s+([가-힣a-zA-Z0-9][가-힣a-zA-Z0-9\\s]{0,11}?)(?:님)?\\s*(?:이라고|라고|으로|로)\\s*${changeActionTailRe}`, 'i')
  );
  if (malgoMatch) {
    const nick = sanitizeNicknameAnswer(malgoMatch[1]);
    if (nick && !isInvalidNicknameCandidate(nick)) {
      return { kind: 'change', newNickname: nick };
    }
  }

  // 4) "A(을/를/에서) B(으)로 바꿔줘/변경해줘/수정해줘" (예: "은숙을 은호로 바꿔줘", "은숙에서 은호로 변경해줘")
  const fromToChangeMatch = t.match(
    new RegExp(`^(?:아냐\\s*|아니야\\s*)?(?:내\\s*|제\\s*)?(?:프로필\\s*)?(?:이름|별명|닉네임|호칭)?\\s*([가-힣a-zA-Z0-9]{1,12}?)(?:님)?(?:을|를|에서|\\s+말고)\\s*([가-힣a-zA-Z0-9][가-힣a-zA-Z0-9\\s]{0,11}?)(?:님)?\\s*(?:으로|로|이라고|라고)\\s*${changeActionTailRe}`, 'i')
  );
  if (fromToChangeMatch) {
    const nick = sanitizeNicknameAnswer(fromToChangeMatch[2]);
    if (nick && !isInvalidNicknameCandidate(nick)) {
      return { kind: 'change', newNickname: nick };
    }
  }

  // 5) "내(프로필) 별명(이름/닉네임)을 B(으)로 바꿔줘/변경해줘/수정해줘/설정해줘/할래"
  const explicitChangeMatch = t.match(
    new RegExp(`(?:내\\s*|제\\s*)?(?:프로필\\s*)?(?:이름|별명|닉네임|호칭)(?:은|을|이|가)?\\s*(?:.+?\\s*말고\\s*)?([가-힣a-zA-Z0-9][가-힣a-zA-Z0-9\\s]{0,11}?)(?:님)?\\s*(?:으로|로|이라고|라고)\\s*${changeActionTailRe}`, 'i')
  );
  if (explicitChangeMatch) {
    const nick = sanitizeNicknameAnswer(explicitChangeMatch[1]);
    if (nick && !isInvalidNicknameCandidate(nick)) {
      return { kind: 'change', newNickname: nick };
    }
  }

  // 6) "(안녕 반가워 / 앞으로는 / 그냥) B라고 불러줘 / B로 바꿔줘 / B로 변경할래 / B로 설정해줘"
  const directCallMatch = t.match(
    /^(?:(?:안녕하세요|안녕|반갑습니다|만나서\s*반가워요?|반가워요?|하이|헬로|고스티야?|고스티|귀신비서야?|귀신아|비서야|아냐|아니야|아니)[\s,!.~]*)*(?:앞으로는?\s*|이제부터는?\s*)?(?:저는\s*|전\s*|나는\s*|난\s*)?(?:내\s*프로필\s*닉네임(?:은|을)?\s*|프로필\s*닉네임(?:은|을)?\s*|내\s*이름(?:은|을)?\s*|제\s*이름(?:은|을)?\s*|내\s*별명(?:은|을)?\s*|별명(?:은|을)?\s*|내\s*닉네임(?:은|을)?\s*|닉네임(?:은|을)?\s*|호칭(?:은|을)?\s*|그냥\s*)?([가-힣a-zA-Z0-9][가-힣a-zA-Z0-9\s]{0,11}?)(?:님)?\s*(?:이라고|라고|으로|로)\s*(?:불러\s*[가-힣]*|바꿔\s*[가-힣]*|바꾸고\s*싶[가-힣]*|변경\s*[가-힣\s]*|수정\s*[가-힣\s]*|설정\s*[가-힣\s]*|저장\s*[가-힣\s]*|정할[가-힣]*|해\s*(?:줘|주세요|줘요|줄래|줄래요|라)?|부르면\s*(?:돼|돼요|됩니다)|할게|할게요|할래|할래요)[.!~?]*$/i
  );
  if (directCallMatch) {
    const nick = sanitizeNicknameAnswer(directCallMatch[1]);
    if (nick && !isInvalidNicknameCandidate(nick)) {
      return { kind: 'change', newNickname: nick };
    }
  }

  // 7) 현재 저장된 별명이 포함된 변경 문장 (예: 현재 '은숙'인데 "은숙 말고 은호", "은숙을 은호로 해줘")
  if (currentNickname && t.includes(currentNickname)) {
    const curEsc = currentNickname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const curMatch = t.match(
      new RegExp(`${curEsc}(?:님)?(?:을|를|에서|말고|\\s)+([가-힣a-zA-Z0-9][가-힣a-zA-Z0-9\\s]{0,11}?)(?:님)?(?:으로|로|이라고|라고)?\\s*${changeActionTailRe}`, 'i')
    );
    if (curMatch) {
      const nick = sanitizeNicknameAnswer(curMatch[1]);
      if (nick && !isInvalidNicknameCandidate(nick)) {
        return { kind: 'change', newNickname: nick };
      }
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────
// 귀신비서 상태 & 얼굴 인식키 저장
// ─────────────────────────────────────────────────────────────
export type QuestStep = 'labeler' | 'son_free' | 'voice' | 'done';

export interface GhostSecretaryState {
  /** 현재 별명이 귀속된 로그인 계정 이메일(소문자) — 타 계정 전환 시 이전 계정 별명('ㅇㄴ' 등) 혼입 0% 차단 */
  ownerEmail?: string;
  nickname?: string;
  awaitingNickname?: boolean;
  coldReadingShownAt?: string;
  questStep?: QuestStep;
  consents?: { labeler?: boolean; sonFreeAndSpeedAlert?: boolean; bankSecurityAutoSleep?: boolean };
  /** 은행 보안프로그램 최초 1회 속도 저하 브리핑 말풍선 노출 일시 */
  bankSleepIntroShownAt?: string;
  /** 숨은 초능력(무소음 안전 검사·더블클릭/우클릭 1초 압축해제) 안내 완료 여부 */
  hiddenSuperpowersShown?: boolean;
  /** 1일 1회 노크: 마지막으로 먼저 말 건 날짜(YYYY-MM-DD) */
  lastKnockDate?: string;
  /** 냉정한 사양 처방에서 안내한 부품 규격 (예: DDR3 PC3-12800 8GB) — 구매처 질문 시 복사 대상 */
  lastRecommendedSpec?: string;
  /** 🛂 얼굴 인식키 발급 대행 진행 단계 */
  passportStep?: 'ask_hint' | 'naming' | 'done' | 'skipped';
  /** 모바일 옛날 사진 마저 스캔 시점 선택 (30분 뒤 안내 vs 저녁 유휴) */
  mobileRemainingScanChoice?: 'now_30min' | 'evening';
  /** 모바일 징검다리 스캔 결과 (100 → 300 → 500장 탐색 창 및 남은 옛날 사진 수) */
  mobileSteppingStoneScanned?: number;
  mobileRemainingOldPhotos?: number;
}

export const GHOST_SECRETARY_STATE_KEY = 'ghosti_ghost_secretary_state_v1';
export const GHOST_PASSPORT_KEY = 'ghosti_ghost_passport_v1';
export const UNMATCHED_QUESTIONS_KEY = 'ghosti_unmatched_questions_v1';
const TEST_ACCOUNT_NICKNAMES = new Set(['AppReviewer', 'KCP심사관']);

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed === null || parsed === undefined) return fallback;
    if (typeof fallback === 'object' && fallback !== null && !Array.isArray(fallback)) {
      if (typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

let _didClearStalePassportStepOnBoot = false;

export function loadGhostSecretaryState(): GhostSecretaryState {
  const st = readJson<GhostSecretaryState>(GHOST_SECRETARY_STATE_KEY, {});
  let dirty = false;
  if (!_didClearStalePassportStepOnBoot) {
    _didClearStalePassportStepOnBoot = true;
    if (st.passportStep === 'naming' || st.passportStep === 'ask_hint') {
      delete st.passportStep;
      dirty = true;
    }
  }
  // 질문·명령 문장(예: '구독 해지 알려줘')이 과거 버그로 별명에 오염된 경우 자동 정화
  if (st.nickname && isInvalidNicknameCandidate(st.nickname)) {
    delete st.nickname;
    dirty = true;
    try {
      const storedNick = localStorage.getItem('userNickname');
      if (storedNick && isInvalidNicknameCandidate(storedNick)) {
        localStorage.removeItem('userNickname');
      }
      const book = loadGhostPassportBook();
      if (book.self?.nickname && isInvalidNicknameCandidate(book.self.nickname)) {
        const cleanedSelf = book.self.realName
          ? { isSelf: true as const, nickname: book.self.realName, realName: book.self.realName }
          : undefined;
        saveGhostPassportBook({ ...book, self: cleanedSelf });
      }
    } catch {
      /* ignore */
    }
  }
  try {
    const activeEmail = (localStorage.getItem('ghosti_hub_user_email') || '').trim().toLowerCase();
    const lastAccountEmail = (localStorage.getItem('ghosti_last_active_account_email') || '')
      .trim()
      .toLowerCase();
    // 다른 계정으로 전환되었거나 로그아웃된 상태에서 이전 계정의 귀신비서 별명('ㅇㄴ' 등)이 남아 있으면 즉시 소거
    if (
      (activeEmail && st.ownerEmail && st.ownerEmail.trim().toLowerCase() !== activeEmail) ||
      (activeEmail && !st.ownerEmail && lastAccountEmail && lastAccountEmail !== activeEmail)
    ) {
      delete st.nickname;
      st.ownerEmail = activeEmail;
      dirty = true;
    } else if (!activeEmail && st.ownerEmail) {
      delete st.nickname;
      delete st.ownerEmail;
      dirty = true;
    }
  } catch {
    /* ignore */
  }
  if (!st.nickname) {
    try {
      const activeEmail = (localStorage.getItem('ghosti_hub_user_email') || '').trim().toLowerCase();
      const hubNick = activeEmail
        ? (localStorage.getItem('ghosti_hub_user_nickname') || '').trim()
        : '';
      if (hubNick && !TEST_ACCOUNT_NICKNAMES.has(hubNick) && !isInvalidNicknameCandidate(hubNick)) {
        st.nickname = hubNick;
        st.ownerEmail = activeEmail;
        if (st.awaitingNickname) {
          st.awaitingNickname = false;
        }
        dirty = true;
      }
    } catch {
      /* ignore */
    }
  }
  if (dirty) {
    writeJson(GHOST_SECRETARY_STATE_KEY, st);
  }
  return st;
}
export function saveGhostSecretaryState(st: GhostSecretaryState): void {
  try {
    const activeEmail = (localStorage.getItem('ghosti_hub_user_email') || '').trim().toLowerCase();
    if (activeEmail && !st.ownerEmail) {
      st = { ...st, ownerEmail: activeEmail };
    }
  } catch {
    /* ignore */
  }
  writeJson(GHOST_SECRETARY_STATE_KEY, st);
  try {
    window.dispatchEvent(new CustomEvent('ghosti_ghost_secretary_state_updated', { detail: st }));
  } catch {
    /* ignore */
  }
}

const LAST_ACTIVE_ACCOUNT_EMAIL_KEY = 'ghosti_last_active_account_email';
const PENDING_HUB_NICK_SYNC_KEY = 'ghosti_pending_hub_nick_sync_v1';

interface PendingHubNickSyncRecord {
  email: string;
  nickname: string;
  ts: number;
}

function readPendingHubNickSync(forEmail: string): string | null {
  if (typeof window === 'undefined' || !forEmail) return null;
  try {
    const raw = localStorage.getItem(PENDING_HUB_NICK_SYNC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingHubNickSyncRecord>;
    const pEmail = (parsed.email || '').trim().toLowerCase();
    const pNick = (parsed.nickname || '').trim();
    const pTs = Number(parsed.ts || 0);
    if (
      pEmail === forEmail.trim().toLowerCase() &&
      pNick &&
      !isInvalidNicknameCandidate(pNick) &&
      Date.now() - pTs < 5 * 60 * 1000
    ) {
      return pNick;
    }
    if (Date.now() - pTs >= 5 * 60 * 1000) {
      localStorage.removeItem(PENDING_HUB_NICK_SYNC_KEY);
    }
  } catch {
    /* ignore */
  }
  return null;
}

function updateCachedHubUserNicknameOptimistic(cleanNick: string): string {
  if (typeof window === 'undefined') return '';
  let existingAvatar = localStorage.getItem('userProfileImage') || '';
  try {
    const rawCached = localStorage.getItem('merlin_cached_user');
    if (rawCached) {
      const parsed = JSON.parse(rawCached);
      if (parsed && typeof parsed === 'object') {
        if (!existingAvatar && typeof parsed.avatar_url === 'string') {
          existingAvatar = parsed.avatar_url;
        }
        parsed.nickname = cleanNick;
        localStorage.setItem('merlin_cached_user', JSON.stringify(parsed));
      }
    }
  } catch {
    /* ignore */
  }
  return existingAvatar;
}

/**
 * 로그인 계정이 확정될 때 귀신비서·여권·공유방 별명 저장소를 해당 이메일 단독 소유로 격리합니다.
 * - 직전 로그인 계정과 이메일이 다르면 이전 계정의 별명/초대 캐시를 100% 초기화하여 타 계정 별명 혼입을 원천 차단합니다.
 */
export function bindGhostSecretaryAccountOwner(
  email: string,
  verifiedHubNickname?: string
): void {
  if (typeof window === 'undefined') return;
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return;
  const pendingLocalNick = readPendingHubNickSync(cleanEmail);
  const rawHubNick =
    verifiedHubNickname &&
    !TEST_ACCOUNT_NICKNAMES.has(verifiedHubNickname.trim()) &&
    !isInvalidNicknameCandidate(verifiedHubNickname.trim())
      ? verifiedHubNickname.trim()
      : '';
  const cleanHubNick = pendingLocalNick || rawHubNick;
  if (pendingLocalNick && rawHubNick === pendingLocalNick) {
    try {
      localStorage.removeItem(PENDING_HUB_NICK_SYNC_KEY);
    } catch {
      /* ignore */
    }
  }

  try {
    const prevEmail = (localStorage.getItem(LAST_ACTIVE_ACCOUNT_EMAIL_KEY) || '')
      .trim()
      .toLowerCase();
    const rawSt = readJson<GhostSecretaryState>(GHOST_SECRETARY_STATE_KEY, {});
    const stOwner = (rawSt.ownerEmail || '').trim().toLowerCase();
    const isDifferentAccount =
      Boolean(prevEmail && prevEmail !== cleanEmail) ||
      Boolean(stOwner && stOwner !== cleanEmail) ||
      Boolean(!stOwner && !prevEmail && !pendingLocalNick && rawSt.nickname && cleanHubNick && rawSt.nickname !== cleanHubNick);

    if (isDifferentAccount) {
      localStorage.removeItem('userNickname');
      localStorage.removeItem('ghosti_invited_member_nickname');
      localStorage.removeItem('ghosti_joined_invite_room_v1');
      localStorage.removeItem(PENDING_HUB_NICK_SYNC_KEY);
      const cleanedBook = loadGhostPassportBook();
      if (cleanedBook.self) {
        saveGhostPassportBook({ ...cleanedBook, self: undefined });
      }
      const nextSt: GhostSecretaryState = {
        ...rawSt,
        ownerEmail: cleanEmail,
        nickname: cleanHubNick || undefined,
        awaitingNickname: !cleanHubNick,
      };
      writeJson(GHOST_SECRETARY_STATE_KEY, nextSt);
      if (cleanHubNick) {
        saveGhostPassportBook(setPassportSelf(loadGhostPassportBook(), cleanHubNick));
      }
    } else {
      // [단일 SSOT 통일]: 내 프로필 닉네임(MerlinHub)이 유효한 고유값이면 귀신비서 별명과 100% 일치시킵니다.
      // 단, 방금 귀신비서 채팅에서 변경해 서버 전송 대기 중인 닉네임(pendingLocalNick)이 있으면 구 캐시로 덮어쓰지 않고 우선 보존 후 재동기화합니다.
      const isGenericHubNick = cleanHubNick === '회원' || cleanHubNick === '가족회원';
      const unifiedNick = pendingLocalNick
        ? pendingLocalNick
        : cleanHubNick && !isGenericHubNick
        ? cleanHubNick
        : !rawSt.nickname || isInvalidNicknameCandidate(rawSt.nickname)
        ? cleanHubNick || undefined
        : rawSt.nickname;
      writeJson(GHOST_SECRETARY_STATE_KEY, {
        ...rawSt,
        ownerEmail: cleanEmail,
        ...(unifiedNick ? { nickname: unifiedNick, awaitingNickname: false } : {}),
      });
      if (unifiedNick) {
        saveGhostPassportBook(setPassportSelf(loadGhostPassportBook(), unifiedNick));
      }
    }
    if (cleanHubNick) {
      localStorage.setItem('ghosti_hub_user_nickname', cleanHubNick);
      localStorage.setItem('userNickname', cleanHubNick);
      if (pendingLocalNick) {
        updateCachedHubUserNicknameOptimistic(pendingLocalNick);
      }
    } else if (isDifferentAccount) {
      localStorage.removeItem('ghosti_hub_user_nickname');
    }
    localStorage.setItem(LAST_ACTIVE_ACCOUNT_EMAIL_KEY, cleanEmail);
    if (pendingLocalNick && rawHubNick !== pendingLocalNick) {
      void syncSecretaryNicknameToHubProfile(pendingLocalNick);
    }
  } catch {
    /* ignore storage error */
  }
}

/**
 * [양방향 동기화 ①: 내 프로필 → 귀신비서·여권]
 * 우측 상단 [내 프로필]에서 닉네임을 수정(profileUpdated)하면 귀신비서 호칭과 여권 프로필 닉네임을 즉시 일치시킵니다.
 */
export function syncProfileNicknameFromHubEvent(rawNick: string): string | null {
  if (typeof window === 'undefined') return null;
  const clean = (rawNick || '').trim();
  if (!clean || clean === '회원' || clean === '가족회원' || TEST_ACCOUNT_NICKNAMES.has(clean) || isInvalidNicknameCandidate(clean)) {
    return null;
  }
  const cur = loadGhostSecretaryState();
  if (cur.nickname !== clean || cur.awaitingNickname) {
    saveGhostSecretaryState({
      ...cur,
      nickname: clean,
      awaitingNickname: false,
    });
  }
  const book = loadGhostPassportBook();
  if (book.self?.nickname !== clean) {
    saveGhostPassportBook(setPassportSelf(book, clean));
  }
  try {
    localStorage.setItem('userNickname', clean);
    localStorage.setItem('ghosti_hub_user_nickname', clean);
    updateCachedHubUserNicknameOptimistic(clean);
  } catch {
    /* ignore */
  }
  return clean;
}

/**
 * [양방향 동기화 ②: 귀신비서 채팅 → 내 프로필(MerlinHub)]
 * 귀신비서 채팅창에서 별명(닉네임)을 등록·변경하면 로그인 계정의 [내 프로필] 닉네임도 즉시 함께 저장합니다.
 */
export async function syncSecretaryNicknameToHubProfile(rawNick: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const clean = (rawNick || '').trim();
  if (!clean || isInvalidNicknameCandidate(clean)) return;
  try {
    localStorage.setItem('userNickname', clean);
    localStorage.setItem('ghosti_hub_user_nickname', clean);
    const existingAvatar = updateCachedHubUserNicknameOptimistic(clean);
    const activeEmail = (
      localStorage.getItem('ghosti_hub_user_email') ||
      localStorage.getItem('userEmail') ||
      ''
    )
      .trim()
      .toLowerCase();
    if (activeEmail) {
      localStorage.setItem(
        PENDING_HUB_NICK_SYNC_KEY,
        JSON.stringify({ email: activeEmail, nickname: clean, ts: Date.now() } satisfies PendingHubNickSyncRecord)
      );
    }
    const token = getSessionToken();
    const isLoggedOut =
      localStorage.getItem('merlin_logged_out') === '1' ||
      sessionStorage.getItem('merlin_logged_out') === '1';
    if (token && !isLoggedOut) {
      const res = await updateHubProfile({ nickname: clean, avatar_url: existingAvatar });
      if (res?.success) {
        const finalNick = (res.nickname || clean).trim();
        localStorage.setItem('userNickname', finalNick);
        localStorage.setItem('ghosti_hub_user_nickname', finalNick);
        updateCachedHubUserNicknameOptimistic(finalNick);
        localStorage.removeItem(PENDING_HUB_NICK_SYNC_KEY);
        window.dispatchEvent(new Event('profileUpdated'));
        return;
      }
      // 서버 반영 실패 시 profileUpdated로 구 서버 값을 다시 당겨와 덮어쓰지 않도록 보호하고 PENDING_HUB_NICK_SYNC_KEY 유지
      return;
    }
    window.dispatchEvent(new Event('profileUpdated'));
  } catch {
    /* non-blocking */
  }
}

export function clearGhostSecretaryAccountNicknameOnLogout(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('userNickname');
    localStorage.removeItem('ghosti_hub_user_nickname');
    localStorage.removeItem('ghosti_invited_member_nickname');
    localStorage.removeItem('ghosti_joined_invite_room_v1');
    const rawSt = readJson<GhostSecretaryState>(GHOST_SECRETARY_STATE_KEY, {});
    if (rawSt.ownerEmail || rawSt.nickname) {
      const nextSt: GhostSecretaryState = { ...rawSt };
      delete nextSt.nickname;
      delete nextSt.ownerEmail;
      writeJson(GHOST_SECRETARY_STATE_KEY, nextSt);
    }
  } catch {
    /* ignore */
  }
}

/**
 * 현재 로그인된 계정(currentEmail)에 정식 귀속된 별명만 반환합니다.
 * - 타 계정의 localStorage 잔재나 비로그인 상태의 잔류 별명은 절대 반환하지 않습니다.
 */
export function resolveAccountScopedNickname(
  currentEmail: string | null | undefined,
  fallbackLabel = '방장'
): string {
  const cleanEmail = (currentEmail || '').trim().toLowerCase();
  if (!cleanEmail || typeof window === 'undefined') {
    return fallbackLabel;
  }
  try {
    const storedEmail = (localStorage.getItem('ghosti_hub_user_email') || '')
      .trim()
      .toLowerCase();
    const secSt = loadGhostSecretaryState();
    const secOwner = (secSt.ownerEmail || '').trim().toLowerCase();
    if (secSt.nickname && secOwner === cleanEmail && !isInvalidNicknameCandidate(secSt.nickname)) {
      return secSt.nickname.trim();
    }
    if (storedEmail === cleanEmail) {
      const hubNick = (localStorage.getItem('ghosti_hub_user_nickname') || '').trim();
      if (hubNick && !TEST_ACCOUNT_NICKNAMES.has(hubNick) && !isInvalidNicknameCandidate(hubNick)) {
        return hubNick;
      }
    }
  } catch {
    /* ignore */
  }
  return cleanEmail.split('@')[0] || fallbackLabel;
}

/**
 * 🛂 얼굴 인식키 저장 표준 (v1.3 수정 채택)
 *  - 관계도 꼬리표('와이프','아들') / 관계 칩 버튼 폐지
 *  - 타인: 실제 이름(realName)만 / 나(본인): isSelf + nickname + realName 세트
 */
export interface GhostPassportSelf {
  isSelf: true;
  nickname: string;
  realName?: string;
}
export interface GhostPassportMember {
  realName: string;
  createdAt: string;
}
export interface GhostPassportBook {
  self?: GhostPassportSelf;
  members: GhostPassportMember[];
}

export function loadGhostPassportBook(): GhostPassportBook {
  const b = readJson<GhostPassportBook>(getScopedFaceStorageKey(GHOST_PASSPORT_KEY), { members: [] });
  return { self: b.self, members: Array.isArray(b.members) ? b.members : [] };
}
export function saveGhostPassportBook(b: GhostPassportBook): void {
  writeJson(getScopedFaceStorageKey(GHOST_PASSPORT_KEY), b);
  try {
    window.dispatchEvent(new CustomEvent('ghosti_ghost_passport_updated', { detail: b }));
  } catch {
    /* ignore */
  }
}

/** 관계 꼬리표가 섞인 입력을 거른다 (실명 원칙 위반 방지 · 큰고모/작은외삼촌/큰아버지/둘째숙모 등 복합 호칭 포함) */
const RELATION_TAG_RE =
  /^(?:(?:큰|작은|막내|첫째|둘째|셋째|넷째|다섯째|장|차|친|외|시|처|새|왕|대|증조|고조)*)(?:와이프|아내|남편|신랑|부인|집사람|아들|아드|딸|따|장남|차남|장녀|차녀|엄마|아빠|어머니|아버지|부모|부모님|할머니|할아버지|형|형님|누나|오빠|언니|동생|남동생|여동생|자녀|애기|아기|첫째|둘째|셋째|넷째|막내|고모|고모부|이모|이모부|삼촌|외삼촌|숙모|외숙모|숙부|외숙부|백부|백모|사촌|육촌|조카|외조카|처남|처형|처제|동서|형수|제수|올케|시누이|시동생|매형|매제|매부|자형|사위|며느리|손자|손녀|외손자|외손녀|장인|장인어른|장모|시아버지|시어머니|사돈|친구|절친|베프|동창|동기|선배|후배|지인|동료|이웃|팀장|과장|부장|차장|대리|사장|회장|대표|원장|실장|소장|선생님|교수님)(?:님|씨|분|네|댁|어른|[0-9]+번?)*$/;
export function isRelationTagOnly(name: string): boolean {
  return RELATION_TAG_RE.test(name.trim().replace(/^#/, '').replace(/\s+/g, ''));
}

export function upsertPassportMember(book: GhostPassportBook, realName: string, now = new Date()): GhostPassportBook {
  const name = realName.trim();
  if (!name || isRelationTagOnly(name)) return book;
  if (book.members.some((m) => m.realName === name)) return book;
  return { ...book, members: [...book.members, { realName: name, createdAt: now.toISOString() }] };
}

export function setPassportSelf(book: GhostPassportBook, nickname: string, realName?: string): GhostPassportBook {
  return { ...book, self: { isSelf: true, nickname, realName: realName ?? book.self?.realName } };
}

// ─────────────────────────────────────────────────────────────
// 미등록 질문 포집 (unmatched_questions)
// ─────────────────────────────────────────────────────────────
export interface UnmatchedQuestion {
  text: string;
  at: string;
  reason: 'no_playbook_match' | 'feature_request';
}
export function logUnmatchedQuestion(text: string, reason: UnmatchedQuestion['reason'], now = new Date()): void {
  const list = readJson<UnmatchedQuestion[]>(UNMATCHED_QUESTIONS_KEY, []);
  list.push({ text: text.slice(0, 300), at: now.toISOString(), reason });
  writeJson(UNMATCHED_QUESTIONS_KEY, list.slice(-200));
}
export function loadUnmatchedQuestions(): UnmatchedQuestion[] {
  return readJson<UnmatchedQuestion[]>(UNMATCHED_QUESTIONS_KEY, []);
}

// ─────────────────────────────────────────────────────────────
// 1일 1회 노크
// ─────────────────────────────────────────────────────────────
export function todayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
export function canKnockToday(st: GhostSecretaryState, now = new Date()): boolean {
  return st.lastKnockDate !== todayKey(now);
}

// ─────────────────────────────────────────────────────────────
// 대화 턴 해석 (대본집 우선 → 없으면 null 반환하여 기존 손보기 라우터로 위임)
// ─────────────────────────────────────────────────────────────
export interface PassportNamingResult {
  selfIndex?: number;
  names: Array<{ index: number; realName: string }>;
  rejectedRelationTags: string[];
}

export interface GhostSecretaryTurn {
  scenarioId: string;
  text: string;
  followUps?: string[];
  /** 여권 후보 번호별 실명 등록 지시 (컴포넌트가 store.registerFaceMember 로 실제 등록) */
  passportNaming?: PassportNamingResult;
  /** 여권에 등록된 첫 가족 실명 (가족 카톡방 1초 구경시켜 주기 바이럴 브릿지용) */
  passportViralFamilyName?: string;
  nextState: GhostSecretaryState;
  /** 응답과 함께 실제로 클립보드에 복사할 텍스트 (대본이 '복사해 드렸다'고 말하는 경우) */
  clipboardText?: string;
  /** 별명 확정 직후 → 콜드리딩 컨텍스트로 점괘를 이어 붙여야 함 */
  needsColdReading?: boolean;
}

export const QUEST_YES_LABELER = '좋아, 예쁘게 바꿔줘';
export const QUEST_YES_ALERT = '좋아, 알려줘';
export const QUEST_NO = '다음에 할래';

function hasHangulBatchim(ch: string): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
}

/**
 * [전사 UX 확정 규칙]
 * - 귀신비서(응답 말풍선): 다정하고 친근한 애기귀신 말투(해요체)로 응대
 * - 유저 입장(추천 버튼/칩): 100% 반말(~해줘, ~보여줘, ~볼래, ~할래, ~까?, 응 ...)로 전부 통일!
 * LLM 생성 문구나 세션 복원 메시지에 존댓말(~해 주세요, ~까요?, ~나요?, ~볼래요, 네 ...)이 섞여 있어도
 * 유저 입장의 자연스러운 반말로 일괄 정규화합니다.
 */
export function normalizeSuggestionChipTone(rawChip: string): string {
  const trimmed = String(rawChip || '').trim();
  if (!trimmed) return '';

  const tailMatch = trimmed.match(/^(.*?)(\s*\([^)]*\))?(\s*➔)?([!.~?]*)$/);
  if (!tailMatch) return trimmed;

  let core = (tailMatch[1] || '').trim();
  const parenPart = tailMatch[2] || '';
  const arrowPart = tailMatch[3] || '';
  let punct = tailMatch[4] || '';

  // 1) 단독 정중 거절·긍정 치환
  if (/^((?:[^\w가-힣]+\s*)*)다음에요$/.test(core)) {
    core = core.replace(/다음에요$/, '다음에 할래');
  } else if (/^((?:[^\w가-힣]+\s*)*)나중에요$/.test(core)) {
    core = core.replace(/나중에요$/, '나중에 할래');
  }

  // 2) 문두 존댓말 감탄사·연결어 -> 반말 통일 ("네, ..." -> "응, ...", "좋아요, ..." -> "좋아, ...", "마음 바꿨어요!" -> "마음 바꿨어!")
  core = core.replace(/^((?:[^\w가-힣]+\s*)*)네,\s*/, '$1응, ');
  core = core.replace(/^((?:[^\w가-힣]+\s*)*)네\s+/, '$1응, ');
  core = core.replace(/^((?:[^\w가-힣]+\s*)*)좋아요,\s*/, '$1좋아, ');
  core = core.replace(/^((?:[^\w가-힣]+\s*)*)좋아요\s+/, '$1좋아, ');
  core = core.replace(/마음\s*바꿨어요([!.~?]*)\s*/g, '마음 바꿨어$1 ');

  // 3) 명사형 액션 라벨 -> 유저 반말 어미 통일 (단, '온보딩 체험관으로 나가서 구경하기'는 고유 네비게이션 버튼명 유지)
  if (/써\s*보기$/.test(core)) {
    core = core.replace(/써\s*보기$/, '써볼래');
  } else if (/구경하기$/.test(core) && !/온보딩\s*체험관/.test(core)) {
    core = core.replace(/구경하기$/, '구경할래');
  } else if (/연결하기$/.test(core)) {
    core = core.replace(/연결하기$/, '연결할래');
  } else if (/자동\s*재우기$/.test(core)) {
    core = core.replace(/자동\s*재우기$/, '알아서 재워줘');
  }

  // 4) 존댓말 요청·청유·의문 어미 -> 반말 통일
  if (/([가-힣])\s*주실래요$/.test(core)) {
    core = core.replace(/([가-힣])\s*주실래요$/, '$1 줄래');
    if (!punct) punct = '?';
  } else if (/([가-힣])\s*주세요$/.test(core)) {
    core = core.replace(/([가-힣])\s*주세요$/, '$1줘');
  } else if (/([가-힣])\s*(?:볼래요|볼게요)$/.test(core)) {
    core = core.replace(/([가-힣])\s*(?:볼래요|볼게요)$/, '$1볼래');
  } else if (/([가-힣])\s*(?:할래요|할게요)$/.test(core)) {
    core = core.replace(/([가-힣])\s*(?:할래요|할게요)$/, '$1할래');
  } else if (/([가-힣])\s*(?:갈래요|갈게요)$/.test(core)) {
    core = core.replace(/([가-힣])\s*(?:갈래요|갈게요)$/, '$1갈래');
  } else if (/([가-힣]+?)까요$/.test(core)) {
    core = core.replace(/([가-힣]+?)까요$/, '$1까');
    if (!punct) punct = '?';
  } else if (/된\s*건가요$/.test(core)) {
    core = core.replace(/된\s*건가요$/, '된 거야');
    if (!punct) punct = '?';
  } else if (/한\s*건가요$/.test(core)) {
    core = core.replace(/한\s*건가요$/, '한 거야');
    if (!punct) punct = '?';
  } else if (/([가-힣])인가요$/.test(core)) {
    core = core.replace(/([가-힣])인가요$/, (_, ch: string) => `${ch}${hasHangulBatchim(ch) ? '이야' : '야'}`);
    if (!punct) punct = '?';
  } else if (/있나요$/.test(core)) {
    core = core.replace(/있나요$/, '있어');
    if (!punct) punct = '?';
  } else if (/없나요$/.test(core)) {
    core = core.replace(/없나요$/, '없어');
    if (!punct) punct = '?';
  } else if (/되나요$/.test(core)) {
    core = core.replace(/되나요$/, '돼');
    if (!punct) punct = '?';
  } else if (/돌아가나요$/.test(core)) {
    core = core.replace(/돌아가나요$/, '돌아가');
    if (!punct) punct = '?';
  } else if (/빨라졌나요$/.test(core)) {
    core = core.replace(/빨라졌나요$/, '빨라졌어');
    if (!punct) punct = '?';
  } else if (/([가-힣])나요$/.test(core)) {
    core = core.replace(/([가-힣])나요$/, '$1나');
    if (!punct) punct = '?';
  } else if (/([가-힣])(?:어요|아요|여요|해요)$/.test(core)) {
    core = core.replace(/요$/, '');
  }

  return `${core}${parenPart}${arrowPart}${punct}`.replace(/\s{2,}/g, ' ').trim();
}

/**
 * [전사 공통 의도 중복 판별 SSOT]
 * 유저가 방금 실행·요청한 명령과 동일한 의도의 추천 칩이 하단 선택지에 다시 중복 노출되는 현상을 원천 차단합니다.
 */
function classifySuggestionIntentKey(raw: string): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
  if (/(?:백신|보안|디펜더|defender).*?(?:db|업데이트|패치|최신\s*버전)/i.test(s)) return 'DEFENDER_DB_UPDATE';
  if (/(?:바이러스|백신|디펜더|defender).*?(?:빠른\s*)?(?:검사|스캔)/i.test(s)) return 'DEFENDER_QUICK_SCAN';
  if (/(?:시작\s*프로그램|부팅.*?켜지는|자동\s*실행).*?(?:목록|보여|관리|점검)/i.test(s)) return 'STARTUP_LIST';
  if (/(?:설치된|깔린)\s*(?:프로그램|앱).*?(?:목록|전체|보여)/i.test(s)) return 'INSTALLED_APPS_LIST';
  if (/(?:임시\s*(?:파일|쓰레기)|temp\s*(?:파일|폴더)).*?(?:정리|청소|봐\s*줘|점검)/i.test(s)) return 'TEMP_JUNK_CLEAN';
  if (/휴지통\s*(?:비워|비우기)/i.test(s)) return 'RECYCLE_BIN_EMPTY';
  if (/복원\s*기록.*?(?:보여|확인|열어)/i.test(s)) return 'RESTORE_POINTS_VIEW';
  if (/(?:원래대로|방금\s*한\s*거).*?(?:되돌려|원복|복구|복원)/i.test(s)) return 'ROLLBACK_LAST';
  if (/(?:사양|스펙).*?(?:봐\s*줘|진단|점검|확인|돌아가)/i.test(s)) return 'PC_SPEC_CHECK';
  if (/(?:부팅\s*경과|켜\s*둔\s*지|경과\s*시간).*?(?:진단|점검|확인|얼마나)/i.test(s)) return 'BOOT_UPTIME_CHECK';
  if (/(?:새벽|자동)\s*재부팅.*?예약/i.test(s)) return 'AUTO_REBOOT_SCHEDULE';
  if (/(?:은행|관공서)?\s*보안\s*(?:절전|잠재우|재워|알아서\s*재우)/i.test(s)) return 'BANK_SECURITY_SLEEP';
  if (/보안\s*프로그램.*?(?:깨워|깨우|기상)/i.test(s)) return 'BANK_SECURITY_WAKE';
  if (/보안\s*프로그램\s*상태.*?(?:확인|봐\s*줘)/i.test(s)) return 'BANK_SECURITY_STATUS';
  if (/바탕화면.*?다운로드.*?(?:정리|봐\s*줘)/i.test(s)) return 'DESKTOP_DOWNLOAD_SCAN';
  if (/(?:편의\s*기능|초능력).*?(?:알려|설명)/i.test(s)) return 'SUPERPOWERS_GUIDE';
  if (/(?:실적\s*보고서|모아둔.*?실적|뒤에서\s*뭐\s*했)/i.test(s)) return 'SECRETARY_REPORT';
  if (/기본\s*압축\s*앱.*?(?:연결|설정)/i.test(s)) return 'DEFAULT_ZIP_APP';
  if (/다운로드\s*폴더\s*열(?:기|어)/i.test(s)) return 'OPEN_DOWNLOADS_FOLDER';
  return null;
}

function extractCoreActionTokens(raw: string): string[] {
  const cleaned = (raw || '')
    .toLowerCase()
    .replace(/[^\w가-힣\s]/g, ' ')
    .replace(
      /\b(?:해줘|해주세요|해줄래|할래|볼래|보여줘|보여주세요|알려줘|알려주세요|실행해줘|실행|봐줘|확인해줘|점검해줘|시작해줘|최신|전체|지금|바로|다시|내|좀|거|것)\b/g,
      ' '
    )
    .replace(/(?:해\s*줘|해\s*주세요|보여\s*줘|알려\s*줘|실행해\s*줘|봐\s*줘|확인해\s*줘)$/g, ' ');
  return cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

export function isSuggestionRedundantWithRecentTurn(
  chip: string,
  recentUserQuery?: string,
  assistantReplyText?: string
): boolean {
  const c = (chip || '').trim();
  const q = (recentUserQuery || '').trim();
  if (!c || !q) return false;
  // 파일 선택창 재호출 버튼 및 PC 엔진 설치·연결 재확인 버튼은 미연결 상태에서 반복 클릭이 필요하므로 절대 필터링하지 않음
  if (/사진\s*1장.*?(?:고르기|선택)/.test(c)) return false;
  if (/(?:PC\s*엔진|Merlin_Z_Core|내\s*컴퓨터\s*연결|엔진\s*켜)/i.test(c)) return false;

  const compactC = c.replace(/[\s!.~?'"`[\]()]/g, '').toLowerCase();
  const compactQ = q.replace(/[\s!.~?'"`[\]()]/g, '').toLowerCase();
  if (compactC === compactQ) return true;

  const chipKey = classifySuggestionIntentKey(c);
  const queryKey = classifySuggestionIntentKey(q);
  if (chipKey && queryKey && chipKey === queryKey) {
    return true;
  }

  // 응답 본문 자체가 이미 해당 작업 완료를 명시한 경우(예: "백신 보안 DB가 이미 최신 버전으로 적용되어 있어") 중복 차단
  if (chipKey === 'DEFENDER_DB_UPDATE' && assistantReplyText && /보안\s*DB.*?(?:이미\s*최신|최신\s*버전|업데이트했어요)/.test(assistantReplyText) && /(?:업데이트|db|패치)/i.test(q)) {
    return true;
  }

  const qTokens = extractCoreActionTokens(q);
  const cTokens = extractCoreActionTokens(c);
  if (qTokens.length >= 2 && cTokens.length >= 2) {
    const cSet = new Set(cTokens);
    const qSet = new Set(qTokens);
    const qInC = qTokens.filter((t) => cSet.has(t)).length / qTokens.length;
    const cInQ = cTokens.filter((t) => qSet.has(t)).length / cTokens.length;
    if (qInC >= 0.8 && cInQ >= 0.65) {
      return true;
    }
  }
  return false;
}

/**
 * 귀신비서가 자체 답변하지 못하고 외부 AI 바톤터치(BATON_TOUCH_CUTOFF)로 넘기는 심층 법률/세무/범위 밖 질문인지 판별합니다.
 * 이런 질문은 유저가 직접 물어봤을 때만 외부 AI로 연결하고, 귀신비서가 먼저 추천 선택지(Chip)로 제시하지 않습니다.
 */
export function isUnanswerableBatonTouchSuggestionChip(chip: string): boolean {
  const s = (chip || '').trim();
  if (!s) return true;
  return /(불리한|유리한|독소\s*조항|법적으로|위험한\s*조항|소송|세금\s*계산|법률\s*자문|변호사|임대차|보호법|전세금|내용\s*증명|계약\s*해지|AI\s*상담|번역해|작문해|소설|레시피|요리법|날씨|운세|주식|비트코인|환율|메인보드\s*타|전원\s*안\s*켜|액정\s*깨)/i.test(
    s
  );
}

export function normalizeSuggestionChips(
  chips?: string[],
  context?: { recentUserQuery?: string; assistantReplyText?: string }
): string[] | undefined {
  if (!chips || !Array.isArray(chips)) return undefined;
  const seenCompact = new Set<string>();
  const seenIntentKeys = new Set<string>();
  const out: string[] = [];

  const isMobileClient = isAndroidMobileBrowserOrApp() || isIosMobileBrowserOrApp();
  for (const raw of chips) {
    const sanitizedRaw = String(raw || '');
    const norm = normalizeSuggestionChipTone(sanitizedRaw);
    if (!norm) continue;
    if (
      !isMobileClient &&
      /(?:카톡|카카오톡).*?(?:전달|보내|전송)|(?:에게|한테|님께).*?(?:카톡|카카오톡)/i.test(norm)
    ) {
      continue;
    }
    if (isUnanswerableBatonTouchSuggestionChip(norm)) {
      continue;
    }
    if (context && isSuggestionRedundantWithRecentTurn(norm, context.recentUserQuery, context.assistantReplyText)) {
      continue;
    }
    const comp = norm.replace(/[\s!.~?]/g, '').toLowerCase();
    const ikey = classifySuggestionIntentKey(norm);
    if (seenCompact.has(comp) || (ikey && seenIntentKeys.has(ikey))) {
      continue;
    }
    seenCompact.add(comp);
    if (ikey) seenIntentKeys.add(ikey);
    out.push(norm);
  }
  return out.length > 0 ? out : undefined;
}

export function questPromptFor(
  step: QuestStep,
  nickname: string
): { id: string; text: string; followUps?: string[] } | null {
  const map: Record<QuestStep, { id: string; followUps?: string[] } | null> = {
    labeler: { id: 'quest_ghost_labeler', followUps: [QUEST_YES_LABELER, QUEST_NO] },
    son_free: { id: 'quest_son_free_day_and_speed_alert', followUps: [QUEST_YES_ALERT, QUEST_NO] },
    voice: { id: 'quest_mobile_voice_search' },
    done: null,
  };
  const m = map[step];
  if (!m) return null;
  const sc = findScenario(m.id);
  return sc ? { id: m.id, text: renderPlaybookText(sc.response, { nickname }), followUps: m.followUps } : null;
}

function nextQuest(step: QuestStep): QuestStep {
  return step === 'labeler' ? 'son_free' : step === 'son_free' ? 'voice' : 'done';
}

export function resolveGhostSecretaryTurn(
  rawText: string,
  st: GhostSecretaryState,
  ctx: { passportClusterCount?: number; isMobileEnv?: boolean; lastAssistantText?: string } = {}
): GhostSecretaryTurn | null {
  const text = rawText.trim();
  if (!text) return null;
  const nickname = st.nickname || '';
  const adaptSearchGuideForMobile = (msg: string): string => {
    if (!ctx.isMobileEnv) return msg;
    return msg
      .replace(
        /왼쪽 두 번째 메뉴인 『(?:👻\s*)?귀신검색』을 눌러서/g,
        '화면 맨 위 검색창(또는 마이크)에서'
      )
      .replace(
        /왼쪽 두 번째 메뉴인 『(?:👻\s*)?귀신검색』을 누르시거나,\s*바탕화면 빈 곳에서 『Ctrl \+ 0』\(또는 『Ctrl \+ 우클릭』\)(?:을 눌러|으로)/g,
        '화면 맨 위 검색창에 글자로 입력하시거나 마이크 버튼을 눌러'
      )
      .replace(
        /왼쪽 두 번째 메뉴\s*(\*\*)?『(?:👻\s*)?귀신검색』(\*\*)?(\(또는 단축키 `Ctrl \+ 0`\))?에서/g,
        '화면 맨 위 **통합 검색창(또는 마이크)**에서'
      );
  };

  // ⓪-00 [모바일 유료 유도 청소앱(CleanX) & 정기구독 해지/확인 최우선 분기]
  // - iOS(아이폰/아이패드): 애플 보안 정책 및 [설정 > 내 이름(Apple 계정) > 구독] 맞춤 안내 즉시 반환 (별명 변경·외부 요금 FAQ 오매칭 원천 차단)
  // - Android: MonsterChatRouter의 3단 원터치 구출(Play 정기결제 해지·앱 삭제·권한 해제)로 즉시 위임
  const isCleanerOrSubscriptionManageText =
    /(cleanx|클린\s*x|클린엑스|(?:악성|유료|이상한|수상한)\s*(?:청소\s*앱|클리너|광고\s*앱|앱|어플)|광고\s*(?:앱|어플)\s*(?:삭제|지워|제거|점검|스캔|확인)|청소\s*앱|클리너|(?:구독|정기\s*구독|정기\s*결제|자동\s*결제|주간\s*결제)\s*(?:해지|취소|확인|관리|알려|어디|어떻게|방법)|해지\s*(?:알려|어디|어떻게|방법))/i.test(
      text
    );
  if (isIosMobileBrowserOrApp() && isCleanerOrSubscriptionManageText) {
    return {
      scenarioId: 'ios_safe_cleaner_and_subscription_guide',
      text: '**아이폰(iOS)은 애플 보안 정책상 악성 청소앱이 자동 설치되지 않으며, 정기구독 확인은 [아이폰 설정 > 내 이름(Apple 계정) > 구독]에서 관리하실 수 있습니다.**',
      followUps: ['내 폰 사진 점검 결과 볼래', '맨 위 검색창으로 바로 찾아볼래'],
      nextState: st.awaitingNickname ? { ...st, awaitingNickname: false } : st,
    };
  }
  if (isAndroidMobileBrowserOrApp() && isCleanerOrSubscriptionManageText) {
    return null;
  }

  // ⓪-0 얼굴 인식키 확인 요청('얼굴 인식키 보여줘' · 구버전 '여권 보여줘' 하위호환) → 중앙 본문 [나와 가족·지인 얼굴 인식키] 탭 즉시 전환
  //  ('얼굴 인식키 등록', '가족 얼굴 등록하자' 등 등록 명령은 채팅창에서 먼저 가로채 해당 탭을 즉시 열며,
  //   장수·규칙·캐릭터·동물 문의는 아래 0토큰 FAQ 엔진으로 넘긴다)
  const isPassportRuleQuestion =
    /몇\s*장|장수|몇\s*명|인원|제한|무제한|규칙|누적|10년|5년|캐릭터|2d|3d|만화|애니|동물|강아지|고양이|반려|실제\s*인물|가능|불가|안\s*떠|왜/i.test(
      text
    );
  if (!isPassportRuleQuestion && /(얼굴\s*인식키|인식키\s*(보여|확인|열어|어디|안내|설정)|(?:등록된\s*)?(?:얼굴|인물)\s*슬롯|귀신계?\s*여권|여권\s*(보여|확인|열어|어디|안내|설정))/i.test(text)) {
    const preferredMode = /(가족|친구|지인)/.test(text) ? 'family' : 'self';
    openPassportRegistration(preferredMode, { forceManualOpen: true });
    const nickLabel = nickname ? `${nickname}님! ` : '';
    return {
      scenarioId: 'passport_manual_open_guide',
      text: `${nickLabel}중앙 화면을 **[나와 가족·지인 얼굴 인식키]** 탭으로 바로 전환해 드렸어요! 내 얼굴과 가족·친구·지인의 얼굴 인식키를 한곳에서 확인·추가하실 수 있어요.`,
      followUps: ['얼굴 인식키 확인하기', '가족 얼굴도 등록할래'],
      nextState: { ...st, awaitingNickname: false },
    };
  }

  // ⓪-2 모바일 옛날 사진 스캔 시점 선택 응답 (얼굴 인식키 등록 완료 여부와 무관하게 언제든 선택 즉시 인식 및 실제 백그라운드 추가 스캔 트리거)
  if (/30\s*분|지금\s*(천천히|돌려)/.test(text) && /사진|스캔|돌려|천천히|30\s*분/.test(text)) {
    return {
      scenarioId: 'mobile_scan_choice_now',
      text: '좋아요! 지금 바로 백그라운드에서 남은 옛날 사진을 천천히 스캔하기 시작했어요. 화면은 멈추지 않게 조절하며, 스캔이 끝나면 채팅으로 바로 알려드릴게요!',
      followUps: ['내 폰 사진 자동 점검 결과 볼래', '맨 위 검색창으로 바로 찾아볼래'],
      nextState: { ...st, mobileRemainingScanChoice: 'now_30min' },
    };
  }
  if (/저녁/.test(text) && /쉴\s*때|조용히|스캔|사진|해\s*줘/.test(text)) {
    return {
      scenarioId: 'mobile_scan_choice_evening',
      text: '알겠어요! 저녁에 쉬실 때(오후 8시 이후 앱 실행 시) 조용히 남은 옛날 사진을 스캔해 두고 완료되면 채팅으로 알려드릴게요.',
      followUps: ['내 폰 사진 자동 점검 결과 볼래', '맨 위 검색창으로 바로 찾아볼래'],
      nextState: { ...st, mobileRemainingScanChoice: 'evening' },
    };
  }

  const isCareActionApprovalText =
    /(진행|실행|정리|복구|복원|치워|꺼\s*줘|고쳐|되돌|원복|원래대로|승인|동의|지워|삭제|적출|언인스톨|사양|스펙|상태\s*봐|느려|느린|버벅|애드웨어|얼굴\s*인식키|인식키|여권|인물\s*사진)/i.test(
      text
    );

  const isLastAssistantAskingNickname =
    /(?:어떤|무슨|새|새로|바꾸실|변경하실|원하시는)\s*(?:별명|이름|닉네임|호칭)|(?:별명|닉네임|호칭)(?:을|으로|로)?\s*(?:말씀|입력|알려|적어)|뭐라고\s*불러\s*드리면|어떻게\s*불러\s*드릴까/i.test(
      ctx.lastAssistantText || ''
    );

  // ① 첫인사 별명 답변 또는 별명 재설정 대기 중인 경우(직전 귀신비서 말풍선이 새 별명을 물어본 문맥 포함)
  //    선택지 칩을 누르지 않고 채팅으로 직접 새 별명('해나라' 등)을 입력해도 외부 AI로 빠지지 않고 즉시 별명을 변경합니다.
  if (
    (st.awaitingNickname || isLastAssistantAskingNickname) &&
    !isCareActionApprovalText &&
    !CARE_COMMAND_RE.test(text) &&
    text.length <= 36
  ) {
    const nick = sanitizeNicknameAnswer(text);
    // 초성/자모음 단타(예: 'ㅇㄴ', 'ㅋㅋ', 'ㅎㅎ', 'ㄴㄴ')가 평생 별명으로 잘못 저장되는 현상 차단
    if (nick && /^[ㄱ-ㅎㅏ-ㅣ]+$/.test(nick)) {
      return {
        scenarioId: 'nickname_jamo_reask',
        text: '초성 대신 부르기 편한 별명(예: 은호, 멀린)으로 알려주실래요? 먼저 컴퓨터 점검부터 진행하시려면 아래 버튼을 눌러보세요.',
        followUps: [
          '부팅할 때 켜지는 시작프로그램 목록도 보여줘',
          '컴퓨터 켜둔 지 얼마나 지났는지 부팅 경과 시간 진단해줘',
        ],
        nextState: st,
      };
    }
    if (nick && !isInvalidNicknameCandidate(nick)) {
      const isFirstTime = !st.nickname;
      saveGhostPassportBook(setPassportSelf(loadGhostPassportBook(), nick));
      try {
        localStorage.setItem('userNickname', nick);
        localStorage.setItem('ghosti_hub_user_nickname', nick);
      } catch {
        /* ignore */
      }
      const changedMsg =
        renderPlaybookText(findScenario('profile_change_nickname')?.response || '', { nickname: nick }) ||
        `앗, 알겠어요! 앞으로는 『${nick}』님이라고 꼭 기억해서 불러드릴게요! 프로필 별명도 『${nick}』님으로 바로 바꿔뒀어요!`;
      return {
        scenarioId: isFirstTime ? 'nickname_registered' : 'profile_change_nickname',
        text: isFirstTime
          ? `${nick}님! 이름 예쁘네요, 평생 이렇게 불러드릴게요.`
          : changedMsg,
        nextState: { ...st, nickname: nick, awaitingNickname: false },
        needsColdReading: isFirstTime,
      };
    }
  }

  // ①-2 프로필 별명(호칭) 변경·수정·조회 (언제든 무토큰 즉시 반영)
  const nickIntent = parseNicknameSettingIntent(text, nickname);
  if (nickIntent) {
    if (nickIntent.kind === 'change') {
      const newNick = nickIntent.newNickname;
      const isFirstTime = !st.nickname || !st.coldReadingShownAt;
      const sc = findScenario('profile_change_nickname');
      saveGhostPassportBook(setPassportSelf(loadGhostPassportBook(), newNick));
      try {
        localStorage.setItem('userNickname', newNick);
        localStorage.setItem('ghosti_hub_user_nickname', newNick);
      } catch {
        /* ignore */
      }
      return {
        scenarioId: isFirstTime ? 'nickname_registered' : sc?.id || 'profile_change_nickname',
        text: isFirstTime
          ? `${newNick}님! 이름 예쁘네요, 평생 이렇게 불러드릴게요.`
          : sc
          ? renderPlaybookText(sc.response, { nickname: newNick })
          : `앗, 알겠어요! 앞으로는 『${newNick}』님이라고 꼭 기억해서 불러드릴게요! 프로필 별명도 『${newNick}』님으로 바로 바꿔뒀어요!`,
        nextState: { ...st, nickname: newNick, awaitingNickname: false },
        needsColdReading: isFirstTime,
      };
    }
    if (nickIntent.kind === 'ask') {
      const sc = findScenario('profile_ask_new_nickname');
      return {
        scenarioId: sc?.id || 'profile_ask_new_nickname',
        text: sc?.response || '좋아요! 앞으로 제가 뭐라고 불러드리면 될까요? 바꾸고 싶으신 새 별명(호칭)을 편하게 말씀해 주세요!',
        nextState: { ...st, awaitingNickname: true },
      };
    }
    if (nickIntent.kind === 'query') {
      const sc = findScenario('profile_query_my_nickname');
      if (nickname) {
        return {
          scenarioId: sc?.id || 'profile_query_my_nickname',
          text: sc
            ? renderPlaybookText(sc.response, { nickname })
            : `현재 프로필에는 『${nickname}』님으로 저장되어 있어요. 다른 호칭으로 바꾸고 싶으시면 '은호라고 불러줘'처럼 말씀해 주세요.`,
          nextState: st,
        };
      }
      return {
        scenarioId: 'profile_query_my_nickname_empty',
        text: '아직 설정된 별명(닉네임)이 없어요! 앞으로 불러드릴 별명(예: 은호, 멀린)을 지금 바로 입력해 주시거나, 화면 오른쪽 위 로그인 후 프로필에서 설정하실 수 있어요.',
        nextState: { ...st, awaitingNickname: true },
      };
    }
  }

  // ①-b 남은 사진 정리(중복·흔들린 사진) 다음에 하기 입력 시: 좌측 정리 화면도 즉시 일시 멈춤 처리 + 다음 안내(귀신검색)로 연결
  if (
    /(남은\s*사진|사진\s*정리|중복\s*사진|흔들린\s*사진|정리\s*후보).*(다음에|나중에|담에|그만|패스|보류|건너뛰)|^(남은\s*(사진\s*)?정리는?\s*다음에(\s*할래|\s*할래요|\s*할게|\s*할게요|\s*하자|\s*해요)?)$/i.test(
      text.trim()
    )
  ) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ghosti_pause_cleanup_pane_only'));
    }
    const nickPrefix = nickname ? `${nickname}님, ` : '';
    return {
      scenarioId: 'cleanup_defer_remaining_flexible',
      text: adaptSearchGuideForMobile(
        `네, ${nickPrefix}남은 사진 정리 화면은 잠시 멈춰 두었어요. 왼쪽 두 번째 메뉴 **『귀신검색』**(또는 단축키 \`Ctrl + 0\`)에서 내 사진과 문서를 바로 검색해 보실까요?`
      ),
      followUps: [ctx.isMobileEnv ? '맨 위 검색창으로 바로 찾아볼래' : '귀신검색으로 내 파일 찾아볼래'],
      nextState: st,
    };
  }

  // ② 구매처·쇼핑몰 링크 요구 → 절대 거절 + 외부 바톤터치
  //    대본은 '규격 이름을 복사해 드렸으니'라고 말하므로, 실제 처방 규격을 알 때만 대본을 쓰고 클립보드 복사를 함께 수행한다.
  //    규격을 모르면(엔진 미연결·사양 미진단) 복사했다는 거짓 안내 대신 정직한 대체 문구로 응대한다.
  if (isStoreLinkIntent(text)) {
    const sc = findScenario('refuse_store_link_strictly');
    if (sc && st.lastRecommendedSpec) {
      return {
        scenarioId: sc.id,
        text: renderPlaybookText(sc.response, { nickname, recommended_ram_spec: st.lastRecommendedSpec }),
        clipboardText: st.lastRecommendedSpec,
        nextState: st,
      };
    }
    return {
      scenarioId: 'refuse_store_link_no_spec_yet',
      text: `에이~ ${nickname ? `${nickname}님, ` : ''}저 부품 장사꾼 아니에요! 저희는 부품이나 쇼핑몰 광고를 절대 팔지 않아요. 엔진을 연결해 주시면 내 PC에 딱 맞는 정확한 부품 규격 이름을 알려드릴게요. 그 이름으로 바깥 AI(제미나이/네이버)에서 직접 찾아보시면 돼요!`,
      nextState: st,
    };
  }

  // ③-0) 퀘스트 전용 수락 칩('좋아, 알려줘' / '좋아, 예쁘게 바꿔줘')은 중간에 다른 대화를 나눈 뒤
  // 위쪽 말풍선의 버튼을 뒤늦게 눌러도 직전 답변 리플레이 없이 정확히 해당 알림/라벨러 설정을 켠다.
  if (text === QUEST_YES_ALERT) {
    const consents = { ...(st.consents || {}), sonFreeAndSpeedAlert: true };
    const nextStep: QuestStep =
      st.questStep === 'son_free'
        ? !ctx.isMobileEnv
          ? 'done'
          : nextQuest('son_free')
        : st.questStep || 'done';
    return {
      scenarioId: 'quest_son_free_day_and_speed_alert_accepted',
      text: '좋아요, 켜뒀어요! 매주 정기 점검 시간에 기기 상태를 확인하고, 평소보다 속도가 20% 이상 느려지면 채팅으로 바로 알려드릴게요.',
      nextState: { ...st, consents, questStep: nextStep === 'voice' ? 'done' : nextStep },
    };
  }
  if (text === QUEST_YES_LABELER) {
    const consents = { ...(st.consents || {}), labeler: true };
    const nextStep: QuestStep = st.questStep === 'labeler' ? nextQuest('labeler') : st.questStep || 'done';
    const prompt = st.questStep === 'labeler' ? questPromptFor(nextStep, nickname) : null;
    const promptBody = prompt ? prompt.text.replace(/^좋아요!\s*/, '') : '';
    return {
      scenarioId: prompt?.id || 'quest_labeler_accepted',
      text: prompt
        ? `좋아요, 켜뒀어요! ${promptBody}`
        : '좋아요, 켜뒀어요! 앞으로 새로 들어오는 사진·파일 이름을 알아보기 쉽게 정리해 드릴게요.',
      followUps: prompt?.followUps,
      nextState: { ...st, consents, questStep: nextStep === 'voice' ? 'done' : nextStep },
    };
  }

  // ③ 홀림 퀘스트 응답 (단, '응 진행해', '응 정리해줘', '응 복구해줘' 같은 손보기 실행/원복 승인 명령은 손보기 라우터가 우선 처리하도록 제외)
  if (
    !isCareActionApprovalText &&
    st.questStep &&
    st.questStep !== 'done' &&
    (isYes(text) || isNo(text) || text === QUEST_YES_LABELER || text === QUEST_YES_ALERT || text === QUEST_NO)
  ) {
    const yes = text === QUEST_YES_LABELER || text === QUEST_YES_ALERT || (isYes(text) && text !== QUEST_NO);
    const consents = { ...(st.consents || {}) };
    if (st.questStep === 'labeler') consents.labeler = yes;
    if (st.questStep === 'son_free') consents.sonFreeAndSpeedAlert = yes;
    const step: QuestStep =
      st.questStep === 'son_free' && !ctx.isMobileEnv ? 'done' : nextQuest(st.questStep);
    const prompt = questPromptFor(step, nickname);
    const ack = yes ? '좋아요, 켜뒀어요! ' : '알겠어요, 언제든 말씀만 하세요! ';
    const after: QuestStep = step === 'voice' ? 'done' : step;
    // 대본 첫머리 '좋아요!'와 ack 중복 방지
    const promptBody = prompt ? prompt.text.replace(/^좋아요!\s*/, '') : '';
    return {
      scenarioId: prompt?.id || 'quest_done',
      text: prompt ? `${ack}${promptBody}` : `${ack}`.trim(),
      followUps: prompt?.followUps,
      nextState: { ...st, consents, questStep: after },
    };
  }

  // [D-35] 성별·나이대 문답 및 "1번은 나, 2번은 홍길동" 번호표 대화는 폐지 (여권은 왼쪽 등록 화면에서 탭으로 조용히 확인)
  // ④ 급한 유저 → 채팅으로 말 걸었을 때만 귀신검색 안내 (버튼 없음)
  if (isImpatientIntent(text)) {
    const sc = findScenario('impatient_user_wants_search_now');
    if (sc) {
      return {
        scenarioId: sc.id,
        text: adaptSearchGuideForMobile(renderPlaybookText(sc.response, { nickname })),
        nextState: st,
      };
    }
  }

  // ④-2 귀신창 음소거/소리 켜기 즉시 제어 (cmd_unmute_ghost_sound / cmd_mute_ghost_sound 우선 처리)
  if (/(귀신\s*소리|검색창\s*소리|소리|효과음|알림음|음소거|무음|조용히|시끄러)/.test(text) && !/스피커|블루투스|윈도우\s*소리/i.test(text)) {
    const isUnmute = /켜|음소거\s*해제|무음\s*해제|다시\s*나게/.test(text);
    const isMute = !isUnmute && /꺼|끄|음소거|무음|조용히|시끄러|안\s*나게/.test(text);
    if (isMute || isUnmute) {
      const sc = findScenario(isMute ? 'cmd_mute_ghost_sound' : 'cmd_unmute_ghost_sound');
      setGhostiSoundEnabled(!isMute);
      if (sc) {
        return {
          scenarioId: sc.id,
          text: renderPlaybookText(sc.response, { nickname }),
          nextState: st,
        };
      }
    }
  }

  // ④-3 전 귀신(1·2·3·4귀신) 전 영역 28대 핵심 기능 FAQ 0토큰 즉답 매처 (docs/귀신비서_FAQ_원본.md SSOT)
  const matchAllDomainGhostiFaq = (q: string): { id: string; text: string; followUps?: string[] } | null => {
    const nickPrefix = nickname ? `${nickname}님, ` : '';
    // 직접 실행 명령("보안프로그램 정리해줘", "휴지통 비워줘", "원래대로 돌려줘", "사양 진단해줘", "미수금 찾아줘")은 실행 라우터로 통과
    const isDirectActionCommand =
      /^(?:응\s*)?(?:휴지통\s*비워|원래대로\s*(?:돌려|복원)|복원\s*기록\s*보여|보안\s*프로그램\s*정리|바탕화면\s*정리|다운로드\s*정리|사양\s*진단|내\s*컴퓨터\s*사양)/i.test(
        q.trim()
      ) ||
      (/(찾아\s*줘|찾아\s*봐|열어\s*줘|전달해\s*줘|보내\s*줘|정리해\s*줘|치워\s*줘|비워\s*줘|살려\s*줘|복구해\s*줘)/.test(q) &&
        !/(무료|유료|요금|돈\s*내|필요해|검색\s*돼|가능해|어떻게|왜|차이|제한|섞이지|다시\s*깔)/.test(q));
    if (isDirectActionCommand) return null;

    // [4귀신 영역: 클라우드 G:/MYBOX · 구글시트 · NAS · S: 업무 공유 · 야간 초절전]
    if (/(?:\.gsheet|\.gdoc|구글\s*(?:스프레드)?시트|구글\s*문서|구글\s*독스|스프레드시트)/i.test(q) && /(검색|인덱싱|본문|글자|내용|되나|돼|가능|찾을\s*수)/i.test(q)) {
      const sc = findScenario('faq_gsheet_gdoc_search');
      if (sc) return { id: sc.id, text: renderPlaybookText(sc.response, { nickname: nickname || '회원' }).replace(/^회원님,\s*/, nickPrefix) };
    }
    if (/(?:\bnas\b|나스|시놀로지|synology|사내\s*서버)/i.test(q)) {
      const sc = findScenario('faq_nas_vs_ghosti_work');
      if (sc) return { id: sc.id, text: renderPlaybookText(sc.response, { nickname: nickname || '회원' }).replace(/^회원님,\s*/, nickPrefix) };
    }
    if (/(업무\s*(?:공유\s*)?폴더|공유\s*폴더|s\s*:\s*(?:드라이브\s*)?폴더)/i.test(q) && /(여러\s*개|몇\s*개|하나만|1개만|두\s*개|다중|복수|추가\s*지정)/i.test(q)) {
      const sc = findScenario('faq_work_folder_count_limit');
      if (sc) return { id: sc.id, text: renderPlaybookText(sc.response, { nickname: nickname || '회원' }).replace(/^회원님,\s*/, nickPrefix) };
    }
    if (
      /(초대받은\s*(?:팀원|직원|사람)|팀원|직원).*?(돈|결제|유료|무료|요금|내야|과금)/i.test(q) ||
      /(무료\s*체험|구독|이용권|만료|끝나면).*?(내\s*파일|원본\s*파일|업무\s*파일|s\s*:\s*드라이브|파일은?\s*어떻게|삭제되나|날아가)/i.test(q)
    ) {
      const sc = findScenario('faq_work_member_free_and_expiry_safe');
      if (sc) return { id: sc.id, text: renderPlaybookText(sc.response, { nickname: nickname || '회원' }).replace(/^회원님,\s*/, nickPrefix) };
    }
    if (/(클라우드|구글\s*드라이브|마이박스|mybox|원드라이브|onedrive)/i.test(q) && /(어떻게.*?(?:검색|인덱싱|본문|읽어)|인덱싱|오프라인\s*사용|본문\s*내용까지)/i.test(q)) {
      const sc = findScenario('faq_cloud_content_indexing');
      if (sc) return { id: sc.id, text: renderPlaybookText(sc.response, { nickname: nickname || '회원' }).replace(/^회원님,\s*/, nickPrefix) };
    }
    if (/(구글\s*드라이브|g\s*:\s*드라이브|네이버\s*마이박스|마이박스|mybox|원드라이브|onedrive)/i.test(q) && /(s\s*:|업무\s*공유|업무\s*폴더|공유로?\s*쓸|연결|연동|같이\s*쓸)/i.test(q)) {
      const sc = findScenario('faq_cloud_drive_s_share');
      if (sc) return { id: sc.id, text: renderPlaybookText(sc.response, { nickname: nickname || '회원' }).replace(/^회원님,\s*/, nickPrefix) };
    }
    if (/(퇴근|야간|대장\s*pc|방장\s*pc|백업\s*pc|예비\s*서버).*?(꺼두면|끄면|전기세|전기료|초절전|고장)/i.test(q)) {
      return {
        id: 'faq_work_night_sleep_and_backup_pc',
        text: `${nickPrefix}[🌙 야간·퇴근 초절전 모드]를 켜두시면 모니터 전원은 끄고 본체 수면만 막아주어 한 달 전기료 약 1,800원 수준으로 24시간 S: 드라이브를 유지하실 수 있어요! 또한 방장 PC가 꺼져도 팀원들은 30KB 요약본으로 검색·열람이 가능하며, 사내 다른 PC를 [🛡️ 백업 PC]로 지정해 두시면 부재 시에도 자동으로 이어집니다.`,
      };
    }

    // [1귀신 영역: 보안프로그램 재설치 우려 · 임의 삭제 우려 · C드라이브/휴지통 안전핀 · 백신 · 스마트 압축]
    if (/(은행|관공서|홈택스|보안\s*프로그램).*?(다시\s*깔|재설치|은행\s*갈\s*때|접속할\s*때)/i.test(q)) {
      return {
        id: 'faq_security_plugin_sleep_wake',
        text: `${nickPrefix}다시 설치하실 필요 없어요! 귀신비서의 기본 [⚡ 보안프로그램 자동 절전·기상]은 프로그램을 무조건 지우지 않고 평소에 잠재워 두었다가, 은행이나 홈택스에 접속하실 때 자동으로 다시 깨워드리는 방식이에요(아예 안 쓰는 앱만 직접 완전 제거 선택 가능).`,
      };
    }
    if (/(멋대로|마음대로|자동으로|몰래|중요한\s*파일).*?(지우|삭제|날리)/i.test(q)) {
      return {
        id: 'faq_no_arbitrary_delete_gate',
        text: `${nickPrefix}귀신같이는 허락 없이 파일이나 프로그램을 임의로 자동 삭제하는 일이 0%예요! 반드시 대상 목록과 용량을 미리보기 카드로 먼저 보여드리고, 직접 버튼을 누르시거나 '응 진행해'라고 승인하셨을 때만 안전하게 휴지통으로 이동하며 중요 서류 사진은 자동으로 보호됩니다.`,
      };
    }
    if (/(c\s*드라이브|용량이?\s*(?:왜|바로)\s*안\s*늘|(?:정리|삭제).*?용량.*?(?:왜|안\s*늘|그대로)|영구\s*삭제하려면|완전히\s*(?:비우|지우)려면)/i.test(q)) {
      return {
        id: 'faq_recycle_bin_safety_pin',
        text:
          `${nickPrefix}정리한 사진·파일을 실수로 영구 삭제하는 일을 막기 위해, **먼저 윈도우 기본 [휴지통]으로 안전하게 이동**해 두었기 때문이에요!\n\n` +
          `• **용량이 바로 안 늘어나는 이유**: 파일이 윈도우 **[휴지통]** 안에 보관되어 있는 동안에는 언제든 1초 만에 복원할 수 있도록 C드라이브 용량을 잠시 유지합니다.\n` +
          `• **지금 바로 용량 확보하는 방법**: 정리된 내역에 이상이 없다면 아래 **[🗑️ 휴지통 비워줘]** 버튼을 누르시거나 채팅창에 직접 **\`"휴지통 비워줘"\`**라고 입력해 주세요. 즉시 휴지통을 비워 실제 C드라이브 여유 공간을 확보해 드릴게요!`,
        followUps: ['휴지통 비워줘', '휴지통에 얼마나 쌓여 있는지 확인해줘'],
      };
    }
    if (/(알약|v3|백신|바이러스\s*검사).*?(안\s*깔아도|깔아야|대신|검사\s*돼|해줘\?)/i.test(q)) {
      return {
        id: 'faq_windows_defender_guard',
        text: `${nickPrefix}광고 창이 뜨는 사설 무료 백신을 따로 까실 필요 없어요! 귀신비서가 윈도우 공식 순정 백신(Windows Defender)을 통합 관제하여 실시간 보호 점검과 새로 내려받는 설치파일(.exe/.msi/.zip) 무소음 자동 경호를 챙겨드립니다.`,
      };
    }
    if (/(알집|반디집|압축\s*파일|암호\s*압축|\bzip\b|\b7z\b).*?(풀|압축|돼|가능|없어도|어떻게|사용|방법)/i.test(q)) {
      return {
        id: 'faq_smart_zip_archive',
        text: `${nickPrefix}네, 광고 없는 [📦 1초 스마트 압축·해제] 기능이 무료로 기본 내장되어 있어요! 일반 윈도우 탐색기나 바탕화면에서 알집 대신 더블클릭·우클릭(\`👻 귀신같이로 깔끔하게 풀기 (한글깨짐·폭탄 방지)\` / \`👻 귀신같이로 ZIP 압축 묶기\`)으로 바로 사용하시거나, \`Ctrl+0\` 귀신검색창(또는 \`2. 귀신검색\`)에서 \`[📦 1초 압축 풀기]\` 버튼으로 즉시 풀고 안의 문서 내용까지 바로 검색하실 수 있습니다.`,
      };
    }

    // [2귀신 영역: 아래아한글/워드 한영 예외 · F1~F6 상용구 · 문서/영상 1초 검색 · 업무공유 여권 미발동]
    if (/(한글|\bhwp\b|워드|word|파워포인트|vs\s*code).*?(한영|영타|오타\s*변환|자동\s*변환).*?(안\s*돼|안돼|왜|작동)/i.test(q)) {
      return {
        id: 'faq_hwp_word_autocorrect_yield',
        text: `${nickPrefix}아래아한글(HWP)이나 MS 워드·파워포인트·VS Code는 프로그램 자체에 독자적인 '한/영 자동 고침'이 내장되어 있어서, 동시에 개입하면 글자가 중복(안안녕녕)되거나 도로 영타로 뒤집히는 충돌을 막기 위해 양보하도록 설계되어 있어요! 대신 크롬·엣지·웨일 인터넷 창과 카카오톡·메모장 등에서는 100% 작동합니다.`,
      };
    }
    if (/(f1\s*~\s*f6|상용구|순차\s*붙여넣기|여러\s*줄\s*붙여넣기)/i.test(q) && /(어떻게|뭐야|쓰는|기능|돼)/i.test(q)) {
      return {
        id: 'faq_f1_f6_sequential_paste',
        text: `${nickPrefix}자주 쓰는 이메일·계좌번호·주소를 F1~F6 6개 슬롯에 저장해 1초 만에 입력하고, 여러 항목을 복사해 두었다가 엑셀이나 입력칸에 순서대로 칸 맞춰 붙여넣는 입력 도우미(자매 앱 귀신키 연동)로 편하게 활용하실 수 있어요!`,
      };
    }
    if (/(업무\s*공유|s\s*:\s*드라이브).*?(얼굴\s*인식키|인식키|여권|인물|얼굴).*?(안\s*떠|왜|없어|안\s*나와)/i.test(q)) {
      return {
        id: 'faq_work_lounge_no_passport',
        text: `${nickPrefix}회사 업무 공유(S: 드라이브)에 올라오는 현장·자재 사진과 계약서 스캔본에서는 프라이버시 보호와 업무 문서 집중을 위해 얼굴 인식키 매칭을 발동하지 않도록 분리해 두었어요!`,
      };
    }
    // [얼굴 인식키 공식 규칙 — 성인 10년·미성년 5년 주기 바구니 × 5대 스타일 슬롯(정면·선명 · 측면·미소 · 야외·노을 · 선글라스·역광 · 야간·실내) 중첩 무제한 · 실제 인물 전용(2D/3D 캐릭터 불가) · 반려동물 다음 버전업 예정]
    if (
      /(얼굴\s*인식키|인식키|여권|얼굴\s*등록|가족\s*(?:얼굴\s*인식키|인식키|여권)|내\s*(?:얼굴\s*인식키|인식키|여권))/i.test(q) ||
      (/(2d|3d|만화\s*캐릭터|캐릭터)/i.test(q) && /(등록|가능|불가|되나|돼|할\s*수)/i.test(q))
    ) {
      const asksCountOrLimit = /(몇\s*장|장수|몇\s*명|인원|제한|무제한|누적|중첩|규칙|10년|5년|추가할\s*수)/i.test(q);
      const asksCharacterOrPet = /(2d|3d|캐릭터|만화|애니|일러스트|동물|강아지|고양이|반려|실제\s*인물)/i.test(q);
      if (asksCountOrLimit && asksCharacterOrPet) {
        return {
          id: 'faq_passport_rules_combined',
          text:
            `${nickPrefix}얼굴 인식키 규칙을 정확히 안내해 드릴게요!\n` +
            `• **시기별 중첩 구조**: 외부 노출 없이 내부 사진 찾기 기준으로만 쓰이며, **성인은 10년 주기 바구니당 최대 5장씩, 미성년자는 5년 주기 바구니당 최대 5장씩**(5대 스타일 슬롯: **정면·선명 · 측면·미소 · 야외·노을 · 선글라스·역광 · 야간·실내**) 계속 중첩 합산되어 총량 제한이 없어요(내 얼굴 인식키·가족 얼굴 인식키 동일).\n` +
            `• **등록 대상**: **실제 사람 얼굴만 등록 가능**(인물 수 무제한)하며, **2D 만화·3D 캐릭터는 등록할 수 없어요.** 반려동물은 다음 버전업에서 지원할 예정입니다!`,
        };
      }
      if (asksCharacterOrPet) {
        return {
          id: 'faq_passport_real_person_only_no_character',
          text: `${nickPrefix}얼굴 인식키는 **실제 사람 얼굴만 등록 가능**하며, **2D 만화 캐릭터나 3D 캐릭터는 등록할 수 없어요!** (실사처럼 생긴 3D 그림이 일반 사진 폴더에 섞여 우연히 후보로 뜨더라도 **[제외]**를 누르시면 앞으로 다시 묻지 않아요. 반려동물은 다음 버전업에서 지원할 예정입니다!)`,
        };
      }
      if (asksCountOrLimit) {
        return {
          id: 'faq_passport_bucket_count_and_limit',
          text: `${nickPrefix}얼굴 인식키는 외부에 공개되지 않는 내부 사진 찾기 기준이며, **성인은 10년 주기 바구니당 최대 5장씩, 미성년자는 5년 주기 바구니당 최대 5장씩**(5대 스타일 슬롯: **정면·선명 · 측면·미소 · 야외·노을 · 선글라스·역광 · 야간·실내**) 계속 중첩 합산되어 총량 제한이 없어요! 내 얼굴 인식키·가족 얼굴 인식키 모두 동일하며 등록할 수 있는 실제 인물 수도 무제한입니다. (반려동물은 다음 버전업에서 지원 예정이에요!)`,
        };
      }
    }
    if (/(제목을?\s*몰라도|파일명을?\s*몰라도|문서\s*본문|동영상\s*(?:자막|장면|글자)).*?(검색|찾을\s*수|돼|가능)/i.test(q)) {
      return {
        id: 'faq_omni_content_video_ocr_search',
        text: `${nickPrefix}파일 제목을 몰라도 한글(HWP)·엑셀·워드·PDF 본문(50,000자) 속 단어와 사진 속 영수증 글자, 동영상에 스쳐 지나간 한글 자막 구간(MM:SS 즉시 점프 재생)까지 Ctrl + 0 귀신검색창에서 1초 만에 찾아드려요!`,
      };
    }

    // [3귀신 영역: 사진 공유방 인원·장수 무료 & 격리 & 삭제 권한 · 모니터 크게 보기/다 같이 보기 · 모바일 웹 다리 원칙 · 클립보드]
    if (/(사진\s*공유|가족방|동창회방|동호회방|공유방).*?(인원|장수\s*제한|용량\s*제한|유료|무료|얼마)/i.test(q)) {
      return {
        id: 'faq_photo_share_unlimited_free',
        text: `${nickPrefix}[4. 📸 사진 공유](우리집·본가·처가·동호회·동창회)는 방장도 초대받은 멤버도 인원수·사진 장수 제한 없이 평생 무료로 함께 보고 1초 만에 찾으실 수 있어요! (고화질 원본 내 폴더 자동 동기화·일괄 저장은 귀신 Pro)`,
      };
    }
    if (/(우리집|본가|처가|초대받은\s*방|공유방).*?(섞이|합쳐|다른\s*방|보이나)/i.test(q)) {
      return {
        id: 'faq_photo_share_room_isolation',
        text: `${nickPrefix}단 1장도 섞이지 않아요! 모든 사진 공유방은 고유 방 번호(room_id)로 1:1 완전 격리되며, 타인에게 초대받은 방은 상단 [💌 초대받은 방] 알약으로 내 기본 방·내 PC 개인 사진과 100% 분리되어 표시됩니다.`,
      };
    }
    if (/(공유방|가족방).*?(누가\s*(?:지울|삭제)|삭제\s*권한|남이\s*지우면)/i.test(q)) {
      return {
        id: 'faq_photo_share_delete_permission',
        text: `${nickPrefix}공유방 사진 삭제는 오직 '방장'과 '그 사진을 직접 올린 업로더 본인'만 할 수 있어요! 권한 없는 멤버가 삭제를 누르면 즉시 차단·원복되어 사진이 안전하게 보호됩니다.`,
      };
    }
    if (/(모니터로?\s*크게\s*보기|큰\s*화면으로\s*보기|다\s*같이\s*보기|앨범\s*싱크)/i.test(q)) {
      return {
        id: 'faq_cast_and_live_album_sync',
        text: `${nickPrefix}[💻 모니터로 크게 보기]를 누르면 폰 사진이 내 노트북/PC 전체화면 클린 뷰어로 0.5초 만에 뜨고 폰이 무선 리모컨이 돼요! 공유방의 [📡 다 같이 보기]를 켜면 한 분이 사진을 넘기거나 2배 확대할 때 방 멤버 전원의 화면이 0.1초 만에 똑같이 함께 움직입니다.`,
      };
    }
    if (/(모바일\s*웹|사파리|크롬\s*브라우저|인터넷\s*창|앱\s*안\s*깔고).*?(기기\s*통합|연결\s*돼|쓸\s*수)/i.test(q)) {
      return {
        id: 'faq_mobile_web_bridge_only',
        text: `${nickPrefix}귀신같이는 엔진이 설치된 PC와 스토어에서 설치한 정식 [모바일 앱(Android/iOS)]만 실사용 기기로 연결돼요! 모바일 웹 브라우저는 온보딩 구경과 QR·초대 링크를 정식 앱으로 넘겨주는 다리(브릿지) 역할만 수행합니다.`,
      };
    }
    if (/(복사한\s*글|클립보드|ctrl\s*\+\s*c).*?(폰|스마트폰|핸드폰|붙여넣기|연동)/i.test(q)) {
      return {
        id: 'faq_e2ee_clipboard_sync',
        text: `${nickPrefix}[3. 📱 내 기기 통합]을 연결하시면 PC에서 Ctrl + C로 복사한 글자·계좌번호·주소가 암호화되어 1초 만에 내 스마트폰으로 전달되고, 폰에서 복사한 글도 PC로 바로 보낼 수 있어요!`,
      };
    }
    if (/(손보기|종합\s*점검).*?(어떤\s*항목|뭘?\s*봐|무엇을|카테고리|분류)|(?:깔아두고|잊어버린|오래된|안\s*쓰는)\s*(?:프로그램|앱).*?(언제\s*썼|마지막\s*사용|용도)/i.test(q)) {
      return {
        id: 'faq_pc_care_4plus1_standard',
        text: `${nickPrefix}귀신비서 손보기는 일반인이 한눈에 보시기 편하게 **① ⚡ 속도 높이기(메모리·시작앱·전원) · ② 🛡️ 광고·보안앱(애드웨어 적출·은행보안 수면·순정백신) · ③ 💾 용량·묵은 앱(임시캐시·최대절전·안 쓰는 앱·D: 이사) · ④ 🗂️ 바탕화면·사진 정돈** 4칸 요약 성적표(+ **🕰️ 1초 되돌리기 보장**)로 보여드려요! 칸을 누르면 세부 내역이 펼쳐지고, 잊고 있던 앱마다 **무슨 용도인지 · 언제 마지막으로 썼는지 · 지워도 안전한지** 3가지 힌트를 함께 알려드립니다.`,
      };
    }
    return null;
  };

  const matchedFaq = matchAllDomainGhostiFaq(text);
  if (matchedFaq) {
    return {
      scenarioId: matchedFaq.id,
      text: matchedFaq.text,
      followUps: matchedFaq.followUps,
      nextState: st,
    };
  }

  // ⑤ 로드맵 및 앱 설정 키워드 (대본집 text_contains 자동 반영)
  for (const list of Object.values(GHOST_SECRETARY_PLAYBOOK.categories)) {
    for (const sc of list) {
      if (sc.id === 'impatient_user_wants_search_now') continue;
      if (sc.id.startsWith('faq_') && CARE_COMMAND_RE.test(text)) continue;
      const kws = extractTextContainsKeywords(sc.trigger);
      if (kws.length && kws.some((k) => matchesPlaybookKeyword(text, k, sc.id))) {
        if (isIosMobileBrowserOrApp() && (sc.id === 'faq_pricing_free_vs_paid' || sc.id === 'faq_refund_and_cancel')) {
          const nickPrefix = nickname ? `${nickname}님! ` : '';
          const iosFaqText =
            sc.id === 'faq_refund_and_cancel'
              ? '**아이폰(iOS)은 애플 보안 정책상 악성 청소앱이 자동 설치되지 않으며, 정기구독 확인은 [아이폰 설정 > 내 이름(Apple 계정) > 구독]에서 관리하실 수 있습니다.**'
              : `${nickPrefix}아이폰 앱에서 쓰시는 **『귀신비서(사진 정리)』**, **『귀신검색』**, **『사진 공유』** 기능은 기본 무료로 이용하실 수 있어요. (정기구독 확인은 **[아이폰 설정 > 내 이름(Apple 계정) > 구독]**에서 관리하실 수 있습니다.)`;
          return {
            scenarioId: sc.id,
            text: iosFaqText,
            nextState: st,
          };
        }
        const isTurnOff = /꺼|끄|해제|중지|안\s*받|안\s*할/.test(text);
        const toggleState = isTurnOff ? 'OFF(해제)' : 'ON(켜짐)';
        let updatedState = st;
        if (sc.id === 'settings_labeler_toggle') {
          updatedState = { ...st, consents: { ...(st.consents || {}), labeler: !isTurnOff } };
        } else if (sc.id === 'settings_son_free_day_toggle') {
          updatedState = { ...st, consents: { ...(st.consents || {}), sonFreeAndSpeedAlert: !isTurnOff } };
        }
        let renderedText = renderPlaybookText(sc.response, { nickname, toggle_state: toggleState });
        const hasRefundOrCancelAsk = /환불|결제\s*취소|해지|청약\s*철회/i.test(text);
        const hasPricingAsk = /요금|가격|얼마(?!나)|3,?900|39,?000/i.test(text);
        if (sc.id === 'faq_pricing_free_vs_paid' && hasRefundOrCancelAsk) {
          const refundSc = findScenario('faq_refund_and_cancel');
          const refundPart = refundSc
            ? renderPlaybookText(refundSc.response, { nickname })
            : '결제 후 7일 이내 미사용 시 전액 환불(우측 상단 [내 프로필 > 1:1 고객문의 · 나의 문의방] 접수) 및 위약금 없는 해지가 가능합니다.';
          renderedText = `${renderedText}\n\n${refundPart}`;
        } else if (sc.id === 'faq_refund_and_cancel' && hasPricingAsk) {
          const priceSc = findScenario('faq_pricing_free_vs_paid');
          if (priceSc) {
            renderedText = `${renderPlaybookText(priceSc.response, { nickname })}\n\n${renderedText}`;
          }
        }
        return {
          scenarioId: sc.id,
          text: renderedText,
          nextState: updatedState,
        };
      }
    }
  }

  // ⑥ 대본집에 없는 기능 요청 → VOC 포집 + 희망 답변
  if (FEATURE_REQUEST_RE.test(text)) {
    const sc = findScenario('roadmap_unknown_feature_voc_capture');
    if (sc) {
      logUnmatchedQuestion(text, 'feature_request');
      return { scenarioId: sc.id, text: renderPlaybookText(sc.response, { nickname }), nextState: st };
    }
  }

  // ⑦ 단답형 긍정/부정·보류('좋아요', '다음에요', '나중에요', '괜찮아요' 등)이 외부 AI 바톤터치로 빠지지 않도록 귀신비서가 직접 응대
  // 단, '응 진행해', '응 정리해줘' 등 손보기 실행 승인 발화는 MonsterChatRouter가 실제 파일 정리·최적화를 수행하도록 위임
  if (!isCareActionApprovalText && text.length <= 16 && (isYes(text) || isNo(text) || text === QUEST_NO)) {
    const ackText = isNo(text) || text === QUEST_NO
      ? `알겠어요 ${nickname ? `${nickname}님` : '회원님'}! 천천히 둘러보시다가 필요하실 때 언제든 말씀해 주세요.`
      : `좋아요 ${nickname ? `${nickname}님` : '회원님'}! 필요하신 손보기나 설정이 있으시면 편하게 말씀해 주세요.`;
    return {
      scenarioId: 'secretary_polite_ack',
      text: ackText,
      nextState: st,
    };
  }

  return null;
}

// ─────────────────────────────────────────────────────────────
// 🛂 얼굴 인식키 발급 대행 보조 로직
// ─────────────────────────────────────────────────────────────

/** 업무용 PC 자동 패스 기준: 인물 사진 20장 미만이면 여권 질문 생략 (마스터기획서 7장 3)-1) */
export const PASSPORT_MIN_FACE_PHOTOS = 20;

export function decidePassportEntry(facePhotoCount: number, passportInitialized: boolean): 'ask' | 'skip' {
  if (passportInitialized) return 'skip';
  return facePhotoCount >= PASSPORT_MIN_FACE_PHOTOS ? 'ask' : 'skip';
}

const NAME_DESCRIPTOR_RE = /^(우리\s*)?(강아지|고양이|댕댕이|멍멍이|냥이|반려견|반려묘)\s+/;
const NAME_TAIL_RE = /(이야|야|예요|이에요|입니다|이고|고|임|요)$/;

/** "1번은 나고, 2번은 홍길동, 3번은 강아지 초코야" → selfIndex 1, names [2:홍길동, 3:초코] (관계 꼬리표만 말하면 거절 목록) */
export function parsePassportNamingAnswer(text: string): PassportNamingResult {
  const result: PassportNamingResult = { names: [], rejectedRelationTags: [] };
  const re = /(\d+)\s*번\s*(?:은|는|이|가)?\s*([^,，.\n]+?)(?=\s*(?:,|，|\.|\n|\s\d+\s*번|$))/g;
  for (const m of text.matchAll(re)) {
    const index = Number(m[1]);
    let name = m[2].trim().replace(/[!?~]+$/, '').trim();
    name = name.replace(NAME_TAIL_RE, '').trim();
    name = name.replace(NAME_DESCRIPTOR_RE, '').trim();
    if (!name) continue;
    if (/^(나|저|본인|내\s*얼굴)$/.test(name)) {
      result.selfIndex = index;
    } else if (isRelationTagOnly(name)) {
      result.rejectedRelationTags.push(name);
    } else {
      result.names.push({ index, realName: name.slice(0, 20) });
    }
  }
  return result;
}

/** 모바일 단독(무료) 징검다리 탐색 창: 100 → 300 → 500장 (인물 미발견 시 다음 창, 500장 이후 중단) */
export const MOBILE_STEPPING_STONE_WINDOWS = [100, 300, 500] as const;
export function nextMobileScanWindow(scannedSoFar: number): number | null {
  return MOBILE_STEPPING_STONE_WINDOWS.find((w) => w > scannedSoFar) ?? null;
}

export interface MobileSteppingStoneScanResult {
  windowsTried: number[];
  scannedPhotos: number;
  foundFacesCount: number;
  stoppedAtWindow: number;
  remainingOldPhotos: number;
  shouldAskRemainingChoice: boolean;
}

/**
 * [v1.3 모바일 징검다리 스캔 루프]
 * - 모바일 단독(무료) 환경에서 처음부터 수천 장을 한꺼번에 돌리지 않고,
 *   nextMobileScanWindow(scanned)로 100장 → (미발견 시) 300장 → 500장 순서로 징검다리 탐색을 수행한다.
 * - 인물 후보가 발견되거나 500장 상한에 도달하면 즉시 멈추고,
 *   남은 사진(remainingOldPhotos)이 있으면 1차 여권 발급 직후 귀신비서가
 *   "지금 천천히 찾아두고 약 30분 뒤에 알려드릴까요, 아니면 저녁에 쉬실 때 조용히 해둘까요?" 선택권을 제안한다.
 */
export function executeMobileSteppingStoneScan(params: {
  totalPhotoCount: number;
  countFacesInWindow: (windowLimit: number) => number;
  minFacesToStop?: number;
}): MobileSteppingStoneScanResult {
  const total = Math.max(0, Math.floor(params.totalPhotoCount));
  const minFaces = params.minFacesToStop ?? 1;
  const windowsTried: number[] = [];
  let scanned = 0;
  let foundFaces = 0;
  let stoppedWindow = 0;

  while (true) {
    const nextWin = nextMobileScanWindow(scanned);
    if (nextWin === null) break;
    stoppedWindow = nextWin;
    windowsTried.push(nextWin);
    const effectiveLimit = total > 0 ? Math.min(total, nextWin) : nextWin;
    scanned = nextWin;
    foundFaces = params.countFacesInWindow(effectiveLimit);
    if (foundFaces >= minFaces) break;
    if (total > 0 && effectiveLimit >= total) break;
  }

  const actualScanned = total > 0 ? Math.min(total, stoppedWindow || 100) : stoppedWindow || 100;
  const remainingOldPhotos = Math.max(0, total - actualScanned);
  return {
    windowsTried,
    scannedPhotos: actualScanned,
    foundFacesCount: foundFaces,
    stoppedAtWindow: stoppedWindow || 100,
    remainingOldPhotos,
    shouldAskRemainingChoice: remainingOldPhotos > 0,
  };
}

/** 모바일에서 1차 얼굴 인식키 등록 직후 남은 옛날 사진 스캔 시점 선택 질문 생성 */
export function buildMobileRemainingPhotosChoicePrompt(
  nickname: string,
  remainingPhotos: number
): { scenarioId: string; text: string; followUps: string[] } | null {
  if (remainingPhotos <= 0) return null;
  const sc = findScenario('passport_mobile_remaining_photos_choice');
  if (!sc) return null;
  return {
    scenarioId: sc.id,
    text: renderPlaybookText(sc.response, {
      nickname,
      remaining_photos: remainingPhotos.toLocaleString('ko-KR'),
    }),
    followUps: ['지금 천천히 돌려줘 (30분 뒤 안내)', '저녁에 쉴 때 조용히 해줘'],
  };
}

/**
 * [전환율 보강 ③] 모바일 온보딩 말미 『모바일 ➔ PC 회수 브릿지』 안내 문구 생성
 */
export const MOBILE_TO_PC_BRIDGE_TEXT =
  '스마트폰으로 접속하셨네요. PC에서 문서를 열지 않고 본문 내용으로 찾는 『귀신검색(Ctrl+0)』과 『귀신비서』를 이어서 쓰실 수 있도록 PC 실행 링크를 저장해 두실래요?';

export function buildMobileToPcBridgePrompt(nickname?: string): {
  scenarioId: string;
  text: string;
} {
  const prefix = nickname ? `${nickname}님, ` : '';
  return {
    scenarioId: 'mobile_to_pc_recovery_bridge',
    text: `${prefix}${MOBILE_TO_PC_BRIDGE_TEXT}`,
  };
}

/** 첫 환영 문구: 별명이 없으면 대본집 ask_nickname_first(모바일은 스마트폰 맞춤 문구), 있으면 별명 호칭 인사 */
export function buildWelcomeTurn(
  st: GhostSecretaryState,
  isMobileEnv = false
): { text: string; nextState: GhostSecretaryState } {
  if (!st.nickname) {
    if (isMobileEnv) {
      return {
        text: '반가워요! 내 폰 사진 정리부터 음성·문장 검색까지 도와드릴 귀신비서 『고스티』예요. 앞으로 어떻게 불러드리면 편하실까요? 부르기 편한 별명(닉네임) 하나만 알려주세요.',
        nextState: { ...st, awaitingNickname: true },
      };
    }
    const sc = findScenario('ask_nickname_first');
    return { text: sc?.response || '', nextState: { ...st, awaitingNickname: true } };
  }
  const cleanNextState = st.awaitingNickname ? { ...st, awaitingNickname: false } : st;
  if (isMobileEnv) {
    return {
      text: `${st.nickname}님, 다시 오셨네요!\n저는 폰 사진·영상 정리 · 얼굴 인식키 · 앱 사용·고객센터 안내는 물론, 말로 하는 음성 검색과 카톡 파일 보내기까지 도와드려요!`,
      nextState: cleanNextState,
    };
  }
  return {
    text: `${st.nickname}님, 다시 오셨네요!\n저는 PC 손보기 · 사진·영상 정리 · 얼굴 인식키 · 앱 사용·고객센터 안내를 도와드리는 전담 비서예요. (파일·문서 검색은 왼쪽 [2. 귀신검색]이나 Ctrl+0을 이용해 주세요!)`,
    nextState: cleanNextState,
  };
}
