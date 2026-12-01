/**
 * 🎬 귀신같이 Z몬스터 — 맥락 맞춤 '1분 활용팁 숏폼' 큐레이션 & 무토큰(Zero-LLM) 내용검색 라우팅 엔진
 *
 * [멀린님 확정 3대 원칙]
 * 1. 노출 빈도 (2회당 1번): 매번 나오면 반감이 생기므로 Z몬스터 작업 완료 2회당 1번(짝수 회차)에만 노출합니다.
 * 2. 구독 중인 라운지 주제 제외: 유저가 이미 '가족방(family)'을 구독 중이면 가족방 주제는 빼고, 미구독 라운지 주제만 추천합니다.
 * 3. 영구 잠금 금지 & 새 영상 우선 순환: 읽은 영상을 영구히 잠그지 않고, 미구독 라운지의 안 본 새 영상(shownCount === 0)을
 *    최우선 노출하되 모두 본 경우 가장 오래전에 본 영상부터 자연 순환합니다.
 */

export type LoungeCategory = 'family' | 'club' | 'work' | 'general';

export interface ShortformTipItem {
  id: string;
  title: string;
  durationLabel: string;
  targetLounge: LoungeCategory;
  contextTags: Array<'cleanup' | 'restore' | 'photo' | 'doc' | 'os_repair'>;
  shortUrl: string;
  summaryText: string;
}

export const GHOSTI_SHORTFORM_TIPS_CATALOG: ShortformTipItem[] = [  {
    id: 'sf_family_01',
    title: '[1분 활용팁] 방금 정리한 가족사진, 카톡 압축 없이 원본 화질 그대로 가족들과 자동 공유하는 법',
    durationLabel: '0:55',
    targetLounge: 'family',
    contextTags: ['cleanup', 'photo'],
    shortUrl: 'https://youtube.com/shorts/ghosti-family-sync-tip01',
    summaryText: '얼굴 인식키로 우리 가족 사진만 자동으로 모아 패밀리 라운지에 올리는 꿀팁',
  },
  {
    id: 'sf_family_02',
    title: '[1분 활용팁] 부모님 폰 용량 꽉 찼을 때, 내 PC로 원본 백업하고 폰은 가볍게 비워드리는 법',
    durationLabel: '0:48',
    targetLounge: 'family',
    contextTags: ['cleanup', 'restore', 'photo'],
    shortUrl: 'https://youtube.com/shorts/ghosti-family-backup-tip02',
    summaryText: '경량 미리보기만 남기고 원본은 방장 PC에 영구 보존하는 비결',
  },
  {
    id: 'sf_work_01',
    title: '[1분 활용팁] 정리된 세무·계약 서류, 추가 서버 비용 없음으로 직원들과 S:드라이브로 같이 쓰는 법',
    durationLabel: '0:58',
    targetLounge: 'work',
    contextTags: ['cleanup', 'doc', 'os_repair'],
    shortUrl: 'https://youtube.com/shorts/ghosti-work-sdrive-tip01',
    summaryText: '구글 드라이브/마이박스 폴더 그대로 연결해 계약서 본문까지 내용검색하기',
  },
  {
    id: 'sf_work_02',
    title: '[1분 활용팁] 실수로 덮어쓴 엑셀·한글 문서, 귀신같이 [복원 기록] 타임머신으로 살리는 법',
    durationLabel: '0:52',
    targetLounge: 'work',
    contextTags: ['restore', 'doc', 'os_repair'],
    shortUrl: 'https://youtube.com/shorts/ghosti-work-restore-tip02',
    summaryText: '랜섬웨어 서킷브레이커와 직전 5버전 타임머신 100% 활용 가이드',
  },
  {
    id: 'sf_club_01',
    title: '[1분 활용팁] 등산·골프 모임 단체사진 똑같은 컷 5번씩 올라올 때, 중복 0%로 깔끔하게 모으는 법',
    durationLabel: '0:50',
    targetLounge: 'club',
    contextTags: ['photo', 'cleanup'],
    shortUrl: 'https://youtube.com/shorts/ghosti-club-dhash-tip01',
    summaryText: '64-bit 픽셀 뼈대(dHash) 대조로 이미 올라간 단체사진은 알아서 빼주는 모임방 기능',
  },
];

const STORAGE_KEY_COMPLETION_COUNT = 'ghosti_doctor_completion_count_v1';
const STORAGE_KEY_SHOWN_MAP = 'ghosti_shortform_shown_map_v1';

interface ShownRecord {
  count: number;
  lastShownAt: number;
}

/**
 * Z몬스터 작업 완료 시 호출하여 2회당 1번(짝수 회차) & 구독 중인 라운지 제외 & 새 영상 우선 순환으로 숏폼 1개를 선정합니다.
 */
export function pickNextShortformTipOnCompletion(params: {
  contextTag: 'cleanup' | 'restore' | 'photo' | 'doc' | 'os_repair';
  subscribedLounges: LoungeCategory[];
}): { shouldShow: boolean; completionCount: number; tip: ShortformTipItem | null } {
  try {
    const prevCount = Number(localStorage.getItem(STORAGE_KEY_COMPLETION_COUNT) || '0') || 0;
    const nextCount = prevCount + 1;
    localStorage.setItem(STORAGE_KEY_COMPLETION_COUNT, String(nextCount));

    // 1) 2회당 1번만 노출 (홀수 회차는 스킵)
    if (nextCount % 2 !== 0) {
      return { shouldShow: false, completionCount: nextCount, tip: null };
    }

    // 2) 이미 구독 중인 라운지 주제는 제외 (미구독 라운지만 필터링)
    const subscribedSet = new Set(params.subscribedLounges || []);
    let candidates = GHOSTI_SHORTFORM_TIPS_CATALOG.filter(
      (item) => item.targetLounge === 'general' || !subscribedSet.has(item.targetLounge)
    );

    if (candidates.length === 0) {
      return { shouldShow: false, completionCount: nextCount, tip: null };
    }

    // 맥락 태그 일치 우선 필터링
    const contextMatched = candidates.filter((item) => item.contextTags.includes(params.contextTag));
    if (contextMatched.length > 0) {
      candidates = contextMatched;
    }

    // 3) 영구 잠금 금지 -> 안 본 새 영상(count === 0) 최우선, 다 봤으면 가장 오래전에 본 영상 순환
    const rawMap = localStorage.getItem(STORAGE_KEY_SHOWN_MAP);
    const shownMap: Record<string, ShownRecord> = rawMap ? JSON.parse(rawMap) : {};

    candidates.sort((a, b) => {
      const recA = shownMap[a.id] || { count: 0, lastShownAt: 0 };
      const recB = shownMap[b.id] || { count: 0, lastShownAt: 0 };
      if (recA.count === 0 && recB.count > 0) return -1;
      if (recB.count === 0 && recA.count > 0) return 1;
      return recA.lastShownAt - recB.lastShownAt;
    });

    const chosen = candidates[0];
    const prevRec = shownMap[chosen.id] || { count: 0, lastShownAt: 0 };
    shownMap[chosen.id] = {
      count: prevRec.count + 1,
      lastShownAt: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY_SHOWN_MAP, JSON.stringify(shownMap));

    return {
      shouldShow: true,
      completionCount: nextCount,
      tip: chosen,
    };
  } catch {
    return { shouldShow: false, completionCount: 0, tip: null };
  }
}

import {
  analyzeKoreanSearchQuery,
  isOntologyMediaSearchNoun,
  stripKoSearchParticle,
} from './ai/aiSharedRuntime';

/**
 * Z몬스터 대화창에 입력된 문장이 '단순 파일/사진 찾기'인지 0.00로컬 판별 (LLM 토큰 0원)
 */
export function detectZeroLlmPerspectiveSearchIntent(userInput: string): {
  isSimpleSearchIntent: boolean;
  extractedKeyword: string;
} {
  const text = (userInput || '').trim();
  if (!text) return { isSimpleSearchIntent: false, extractedKeyword: '' };

  // 정리/이동/숨김/복원/수리/진단/시작프로그램/온보딩/설정/얼굴인식키 명령어나 일상 인사가 들어있으면 단순 검색이 아닌 귀신비서 고유 작업으로 분류
  const doctorActionRegex =
    /(정리|옮겨|이동|숨겨|숨김|복원|복구|되돌려|고쳐|수리|안\s*돼|안\s*나와|오류|에러|느려|버벅|폴더\s*만들|진단|점검|검진|부팅|재부팅|경과|켜\s*둔|시작\s*프로그램|자동\s*실행|보안\s*프로그램|보안\s*모듈|애드웨어|백신|디펜더|바이러스|랜섬웨어|사양|스펙|용량|메모리|램|cpu|프로세스|점유율|사라졌|사라진|없어졌|없어진|날아갔|날아간|지웠|지운|휴지통|저장\s*(?:안|못)\s*하고|미저장|꺼졌|살릴\s*수|살려|구출|압축|실적|보고서|온보딩|편의 기능|상용구|복사\s*기록|스튜디오|문의방|요금|가격|구독|결제|해지|별명|닉네임|로그인|로그아웃|얼굴\s*인식키|인식키|얼굴\s*슬롯|인물\s*슬롯|얼굴\s*등록|가족\s*얼굴|여권\s*등록|귀신\s*여권)/i;
  if (doctorActionRegex.test(text)) {
    return { isSimpleSearchIntent: false, extractedKeyword: '' };
  }

  // 1) 한국어 탐색·열람 용언 어간 + 생산적 종결어미 형태 인식 ("~찾아줘/찾아줄래/찾아주세요", "~보여줘/보여줄래", "~골라줘/모아줘", "~어디 있어/어딨지?")
  const searchMatch = text.match(
    /^(.+?)\s*(?:찾|보여|보이|검색하|검색해|모아|골라|열어|띄워|어디\s*있|어딨)(?:고있|어있|아있|어|아|여|어서|아서|줄래|주세요|달라|줘|봐|지|나|니|요|죠|래)*[?？!]*$/i
  );
  if (searchMatch && searchMatch[1]) {
    const analyzed = analyzeKoreanSearchQuery(text);
    const cleaned = searchMatch[1]
      .replace(/(사진|문서|파일|서류|계약서|영수증)\s*중에서/g, '$1')
      .trim();
    return {
      isSimpleSearchIntent:
        analyzed.targetTokens.length > 0 || Boolean(analyzed.temporalFilter) || cleaned.length > 0,
      extractedKeyword: text,
    };
  }

  // 1-B) 날짜·일자 지정 파일/문서/사진/내역 명사구 질의 ("파일 접수 상세 내역 어제꺼", "261101 파일", "19920513 사진", "26일 문서", "그저께 영수증"):
  //      끝에 '찾아줘'를 붙이지 않고 날짜 조건만 덧붙여도 삭제 파일 복구나 외부 AI로 빠지지 않고 즉시 날짜별 검색으로 직결!
  const analyzedDirect = analyzeKoreanSearchQuery(text);
  if (
    analyzedDirect.temporalFilter &&
    !/[?？]/.test(text) &&
    text.length <= 42 &&
    (analyzedDirect.targetTokens.length > 0 ||
      /(?:파일|문서|서류|내역|자료|사진|이미지|영상|동영상|엑셀|피디에프|pdf|xlsx|xls|docx|hwp|계약|견적|영수증|명세)/i.test(
        text
      ) ||
      /^(?:19\d{2}|20\d{2}|(?:\d{2}))(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(text.trim()))
  ) {
    return {
      isSimpleSearchIntent: true,
      extractedKeyword: text,
    };
  }

  // 2) 마이크 단답형 검색어 발화("풍경", "문서", "강아지", "바다 사진", "영수증" 등 1~2어절 시각/미디어/문서 명사):
  //    서술어('찾아줘')를 붙이지 않고 핵심 단어만 말해도 외부 AI 바톤터치나 PC 진단 폴백으로 빠지지 않고 즉시 통합 검색으로 연결!
  if (!/[?？!]/.test(text) && text.length <= 16) {
    const conversationalChitChatRx =
      /^(?:안녕|안녕하세요|반가워|반갑습니다|고마워|고맙습니다|감사합니다|응|네|예|아니|아니요|좋아|좋아요|싫어|됐어|괜찮아|나중에|다음에|확인|취소|시작|중지|그만|멈춰|오케이|ok|yes|no|ㅎㅎ|ㅋㅋ|헤헤)$/i;
    if (!conversationalChitChatRx.test(text)) {
      const words = text.split(/\s+/).filter(Boolean);
      if (words.length >= 1 && words.length <= 2 && words.every((w) => isOntologyMediaSearchNoun(w))) {
        const normalizedWords = words.map((w) => stripKoSearchParticle(w, words.length === 1) || w);
        return {
          isSimpleSearchIntent: true,
          extractedKeyword: normalizedWords.join(' '),
        };
      }
    }
  }

  return { isSimpleSearchIntent: false, extractedKeyword: '' };
}

export const DOCTOR_3_RED_LINES_NOTICE = [  '영구 삭제(포맷/와이핑) 불가: 귀신같이 손보기는 이동·분류·숨김·휴지통 보호만 수행하며 파일을 영구 삭제(Shift+Del)하지 않습니다.',
  'OS 시스템 폴더 개조 불가: C:\\Windows, Program Files 등 시스템 안정성 영역은 절대 건드리지 않습니다.',
  '무단 대리 실행·외부 전송 불가 (Zero-Auto-Action): 미리보기 확인([⭕ 확인 완료]) 없이는 파일을 임의로 옮기거나 설정을 바꾸지 않으며, 외부 서버로 원본을 전송하지 않습니다.',
];
