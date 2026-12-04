import { getZCoreUrl, zCoreBridge } from './zCoreBridge';
import {
  speakSetupMonsterTts,
  SETUP_MONSTER_TTS_RATE_DEFAULT,
  SETUP_MONSTER_TTS_VOICE_HYUNSU,
  SETUP_MONSTER_TTS_VOICE_SUNHI,
  resolveActiveTtsVoiceId,
  getPreferredVoiceGender,
  normalizeTtsText,
  prefetchVoiceActorCacheInBackground,
} from './setupMonsterTts';
import type { LocalDocumentFile } from '../types/saysee';
import {
  analyzeKoreanSearchQuery,
  expandUnifiedSearchTokenVariants,
  matchesTemporalDateFilter,
  type SearchFieldScope,
} from './ai/aiSharedRuntime';

/**
 * 🎙️ 귀신같이(Ghosti) 전 영역 무료 무제한 TTS ('현수 & 선희' 투톱) · 무토큰 문서 요약/키워드 발췌 낭독 ·
 *    모바일 운전·이동 중 원탭 카카오톡 파일 보내기 · 고난도 질문 시 단골 AI(기본값: 제미나이) 라이브 음성 바톤터치 ·
 *    [🎯 찾기] ↔ [✋ 손보기] 양방향 0토큰 통합 음성 라우터 엔진
 *
 * - 유료 Typecast 전면 배제 -> 100% 무료 MS 신경망(edge-tts) '현수(ko-KR-HyunsuNeural) & 선희(ko-KR-SunHiNeural)' 투톱 일원화
 * - 일일 10회 제한 등 횟수 제한 전면 폐지 ("내 폰·PC 속 내용검색·Z몬스터는 무료")
 * - 최근 열어본 AI 기록이 0건인 초기 유저는 기본값으로 '제미나이(Gemini, https://gemini.google.com/app)' 오픈
 */

export type GhostiNeuralVoiceRole = 'hyunsu_briefing' | 'sunhi_doc_reader';

/**
 * 모바일 음성 인식 STT 오타/조사 보정 및 어미 정규화
 * 예: "강아진 사진 찾아줘" -> "강아지 사진 찾아줘"
 *     "음식 사진 찾아" -> "음식 사진 찾아줘"
 */
export function normalizeSpokenKoreanQuery(raw: string): string {
  if (!raw) return '';
  let text = raw.trim();

  // 음성인식 특유의 받침/조사 결합 오인식 보정 (한글은 ASCII \b가 동작하지 않으므로 공백·문장 경계 사용)
  text = text.replace(/(^|\s)강아진(?=\s|$)/g, '$1강아지');
  text = text.replace(/(^|\s)고양인(?=\s|$)/g, '$1고양이');
  text = text.replace(/(^|\s)애완견(?=\s|$)/g, '$1반려견');

  // 문장 끝이 '찾아', '보여', '검색' 등으로 잘렸을 때 온전한 명령어로 복원
  text = text.replace(/(^|\s)(사진|영상|동영상|문서|파일|자료)\s*찾아$/i, '$1$2 찾아줘');
  text = text.replace(/(^|\s)(사진|영상|동영상|문서|파일|자료)\s*보여$/i, '$1$2 보여줘');
  text = text.replace(/(^|\s)(사진|영상|동영상|문서|파일|자료)\s*검색$/i, '$1$2 검색해줘');
  text = text.replace(/(.+?)\s*찾아$/i, '$1 찾아줘');

  return text.trim();
}

export const GHOSTI_VOICE_ACTORS = {
  hyunsu_briefing: {
    voiceId: 'ko-KR-HyunsuNeural',
    nameKo: '현수',
    roleDesc: '귀신같이 손보기 안내, Z-코어 브리핑, 내용검색 짧은 결과 답변, AI 바톤터치 안내',
  },
  sunhi_doc_reader: {
    voiceId: 'ko-KR-SunHiNeural',
    nameKo: '선희',
    roleDesc: '스마트 서류함 문서 사전 요약본 낭독, 키워드 포함 문장 연속 낭독, 문서 본문 전체 낭독',
  },
} as const;

export type ZeroLlmVoiceDocIntentType =
  | 'DOC_SUMMARY_READ'
  | 'DOC_KEYWORD_SENTENCE_READ'
  | 'DOC_FACT_QA_READ'
  | 'KAKAO_REAL_CHATROOM_SEND'
  | 'HIGH_DIFFICULTY_AI_BATON_TOUCH'
  | 'SIMPLE_PERSPECTIVE_SEARCH';

export interface ParsedVoiceDocCommand {
  intentType: ZeroLlmVoiceDocIntentType;
  targetDocKeyword: string;
  extractKeywords: string[];
  kakaoRecipientName: string;
  rawQuestion: string;
  serverTokenCostWon: 0;
}

/**
 * [👻 귀신검색] 화면에서 말했을 때 '[👻 귀신비서(손보기/사진정리/복원/요금·기능)]' 의도인지 판별하는 양방향 0토큰 라우터
 */
export function isMonsterCareIntentFromSearch(utterance: string): boolean {
  const raw = (utterance || '').trim();
  if (!raw) return false;
  // 1) 모바일 원탭 카톡 파일 전달은 [👻 귀신검색] / [👻 귀신비서] 문서·사진 전송 의도
  if (/(카톡|카카오톡).*?(전달|보내|전송)|(?:에게|한테|님께).*?(카톡|카카오톡)/i.test(raw)) return false;

  // 2) 문서/계약서 수치 QA 및 조항 낭독은 [👻 귀신검색] 고유 의도 (단, "파일이 사라졌어/없어졌어/복구해줘"는 귀신비서 손보기!)
  const isMissingFileCry = /(사라졌|없어졌|날아갔|안\s*보여.*?찾아|복구해|되살려)/i.test(raw);
  if (
    !isMissingFileCry &&
    /(계약서|견적서|명세서|등록증|증권|조항|특약|약관|보증금|월세|임대료|관리비|위약금|만기일|사업자|등록번호|손해배상)/i.test(
      raw
    )
  ) {
    return false;
  }
  if (!isMissingFileCry && /(읽어\s*줘|낭독해|들려\s*줘)/i.test(raw)) {
    return false;
  }

  // 3) [👻 귀신비서] 앱 설정 제어 · 폴더/중복사진 정리 · 복원 기록 · 사라진 파일 · PC 사양/수리 의도 전수 감지
  return /(?:글씨|글자)\s*(?:크기|키워|작아|작게|크게|줄여|보통|기본)|큰\s*글씨|돋보기|(?:라이트|다크|블랙|야간|밝은|어두운)\s*모드|(?:화면|테마).*?(?:밝게|어둡게|바꿔|변경)|복사\s*기록.*?(?:보관|기간|바꿔|설정|유지)|상용구.*?(?:등록|바꿔|설정|넣어)|F(?:10|[1-9])\s*(?:번|키)?.*?(?:넣어|바꿔|등록|설정)|귀신창.*?(?:소리|효과음|음소거|켜|꺼|\d+\s*초)|문패.*?(?:바꿔|변경|설정)|모니터\s*(?:크게\s*보기|캐스트)|무선\s*리모컨|다\s*같이\s*보기|앨범\s*싱크|중복\s*사진|연사\s*정리|치워|청소|정리해|바탕화면.*?정리|다운로드.*?정리|(?:스크린샷|바탕화면|다운로드|중복|어지러운).*?모아\s*줘|설치\s*파일|원래대로|되돌려|복원\s*기록|복구해|사라졌|없어졌|날아갔|휴지통\s*비워|프린터|인쇄.*?안|와이파이.*?끊|인터넷.*?안|블루투스|소리.*?안|스피커|(?:컴퓨터|노트북|폰).*?(?:느려|버벅)|느려졌|버벅거|(?:컴퓨터|내\s*PC|노트북|내)\s*(?:사양|스펙)|시작\s*프로그램|바이러스|랜섬웨어|백신|바로가기\s*만들/i.test(
    raw
  );
}

export function isDeepDocReasoningQuery(utterance: string): boolean {
  const raw = (utterance || '').trim();
  if (!raw) return false;
  return /(?:불리한|독소\s*조항|위험한\s*(?:조항|부분|내용)|법적\s*(?:문제|리스크|검토)|세무\s*(?:분석|검토|계산)|비교\s*분석|장단점|반박\s*(?:메일|문자|답장)|답장\s*(?:써|작성|만들)|초안\s*(?:써|작성|만들)|수정안|번역해|영어로\s*바꿔|쉽게\s*(?:해석|풀이|분석)|검토\s*의견|조언해|전략\s*짜)/i.test(
    raw
  );
}

/**
 * 100% 무토큰(Zero-LLM) 로컬 자연어 발화 의도 해석기 (0.001초 정규식/형태소 규칙)
 */
export function parseZeroLlmVoiceDocCommand(utterance: string): ParsedVoiceDocCommand {
  const raw = (utterance || '').trim();

  // 0-A) 미저장 종료·실종·휴지통 복구·압축 요청은 문서 종류('계약서' 등)가 포함되어 있어도 서류함 수치 Q&A로 가로채지 않고 귀신비서 본진으로 직행!
  if (
    /(저장\s*(?:못|안)\s*하|미저장|꺼졌|날아갔|날아간|사라졌|사라진|없어졌|없어진|지웠|지운|지워진|삭제한|삭제된|버린|버렸|살릴\s*수|살려|복구|복원\s*기록|원복|되돌|구출|휴지통|압축)/i.test(
      raw
    )
  ) {
    return {
      intentType: 'SIMPLE_PERSPECTIVE_SEARCH',
      targetDocKeyword: raw,
      extractKeywords: [],
      kakaoRecipientName: '',
      rawQuestion: raw,
      serverTokenCostWon: 0,
    };
  }

  // 0-B) [✋ 손보기 전용 PC 사양·메모리·CPU·속도·애드웨어·정리·복원 후속 질문 가드]
  // "메모리 얼마나 세이브된거야?", "속도 개선된거야?", "얼마나 빨라진거야?", "CPU 점유율 어때?", "왜 아직 남아있어?" 등
  // PC 상태/최적화/정리 관련 질문이 '얼마/알려줘/있어?' 때문에 서류함 검색(DOC_FACT_QA_READ ➔ SEARCH_ROUTING)으로 오인되어
  // 갑자기 [🎯 찾기] 화면으로 튕기는 현상을 원천 차단합니다.
  if (
    /(메모리|램|\bram\b|\bcpu\b|씨피유|점유율|부하|세이브|개선된|빨라진|느려|느린|속도|버벅|애드웨어|보안\s*모듈|보안\s*프로그램|시작\s*프로그램|상주|프로세스|백그라운드|최적화|사양|스펙|용량|디스크|글카|그래픽|주사율|프린터|와이파이|블루투스|스피커|바탕화면|다운로드|설치\s*파일|잡파일)/i.test(
      raw
    ) &&
    !/(계약서|견적서|명세서|영수증|등록증|면허증|등본|여권|증권|약관|특약|보증금|월세|임대료|위약금)/i.test(raw)
  ) {
    return {
      intentType: 'SIMPLE_PERSPECTIVE_SEARCH',
      targetDocKeyword: raw,
      extractKeywords: [],
      kakaoRecipientName: '',
      rawQuestion: raw,
      serverTokenCostWon: 0,
    };
  }

  // 1) 모바일 운전·이동 중 원탭 카톡 파일 보내기 — 어순 무관 통합 슬롯 파서 (SSOT)
  //    ("카톡 보내기", "카톡으로 보내기", "카톡 나에게 보내기", "종이세금계산서 카톡 보내기", "사무실 계약서 김 대리님한테 카톡 보내줘")
  const hasKakaoMention = /(?:카톡|카카오톡)/.test(raw);
  const hasSendAction = /(?:전달|보내|전송|공유|첨부|올려)(?:기|하기|줘|주라|주세요|줄래|줄래요|드릴까요|해\s*줘|해\s*주세요|해\s*주라|해|달라|달라고|자|볼까|봐)?(?:\s*[?.!~]*)?$/i.test(
    raw
  ) || /(?:전달|보내|전송|공유)(?:기|하기|줘|주세요|해\s*줘|해\s*주세요|해)/i.test(raw);
  const isKakaoMaintenanceOrQuestion =
    /(?:임시\s*캐시|캐시\s*비우|용량|정리|삭제|지워|청소|안\s*열|안\s*켜|오류|에러|알림|차단|설치|로그인|업데이트|어떻게|왜\s*안)/.test(raw);

  if (hasKakaoMention && hasSendAction && !isKakaoMaintenanceOrQuestion) {
    let working = raw.trim();
    let recipientName = '나';

    const selfRecipRe = /(?:^|\s)['"]?(?:나|내|저|나와의\s*채팅|내\s*채팅방?)['"]?\s*(?:에게|한테|께|방에|으로|로)(?=\s|$)|(?:^|\s)(?:나와의\s*채팅)(?=\s|$)/i;
    const namedRecipRe =
      /(?:^|\s)['"]?((?!(?:카톡|카카오톡|파일|문서|서류|사진|이미지|이거|그거|저거)$)[가-힣a-zA-Z0-9_]{1,12}(?:\s+(?:대리님?|팀장님?|과장님?|부장님?|차장님?|사장님?|대표님?|실장님?|원장님?|선생님|교수님|매니저님?|주임님?|계장님?|소장님?|본부장님?|이사님?|상무님?|전무님?|선배님?|후배님?|언니|오빠|누나|형|엄마|아빠|어머니|아버지|아내|남편|님|씨))?)['"]?\s*(?:에게|한테|님께|께|방에|채팅방에|대화방에|단톡방에)(?=\s|$)/i;

    const selfMatch = working.match(selfRecipRe);
    const namedMatch = !selfMatch ? working.match(namedRecipRe) : null;
    if (selfMatch) {
      recipientName = '나';
      working = working.replace(selfMatch[0], ' ');
    } else if (namedMatch && namedMatch[1]) {
      recipientName = namedMatch[1].replace(/^찾아서\s*/, '').trim() || '나';
      working = working.replace(namedMatch[0], ' ');
    }

    const cleanedTargetDoc = working
      .replace(/(?:카톡|카카오톡)(?:으로|에다|에|방에|창에|에서|을|를)?/gi, ' ')
      .replace(/(?:찾아서|찾은\s*뒤|찾은\s*다음|찾아\s*가지고|찾고)/gi, ' ')
      .replace(/^(?:이거|그거|저거|방금\s*찾은\s*(?:파일|문서|서류|사진|이미지)?|위\s*(?:파일|문서|서류|사진|이미지))\s*/gi, ' ')
      .replace(/(?:바로|즉시|빨리|얼른|일단|좀)?\s*(?:전달|보내|전송|공유|첨부|올려)[가-힣\s?.!~]*$/gi, ' ')
      .replace(/^(?:파일|문서|서류|사진|이미지)(?:을|를)?$/gi, '')
      .replace(/(?:\s+(?:파일|문서|서류)|(?:을|를|좀))\s*$/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      intentType: 'KAKAO_REAL_CHATROOM_SEND',
      targetDocKeyword: cleanedTargetDoc || '__CONTEXT_LAST_DOC__',
      extractKeywords: [],
      kakaoRecipientName: recipientName,
      rawQuestion: raw,
      serverTokenCostWon: 0,
    };
  }

  // 3) 특정 조항/특약/약관/근무시간/휴일 장문 낭독 ("보험증권 특약 사항 낭독해줘", "근로계약서 근무시간 및 휴일 조항 읽어줘", "원상복구 조항 읽어줘") ➔ 【선희 여성 성우】
  const clauseReadMatch = raw.match(
    /(?:(.+?)\s*(?:에서|의)?\s*)?(특약\s*사항|근무\s*시간.*?(?:휴일\s*조항|조항)|근무\s*시간|휴일\s*조항|원상\s*복구|손해\s*배상|비밀\s*유지|위약금|계약\s*해지|면책|하자\s*담보|조항|특약|약관|규정)(?:\s*사항)?(?:이|은|는|가|을|를)?\s*(?:좀\s*)?(?:다\s*)?(읽어|낭독|들려|말해)/i
  );
  if (clauseReadMatch) {
    const docHint = (clauseReadMatch[1] || '').replace(/(이|그|저|우리|내|문서|서류)\s*/g, '').trim();
    const clauseRaw = clauseReadMatch[2].trim();
    const clauseKey = clauseRaw.replace(/\s+/g, '').trim();
    const extraKws = clauseRaw
      .split(/(?:및|이랑|하고|과|와|\s)+/)
      .map((w) => w.replace(/(조항|사항|규정)$/, '').trim())
      .filter((w) => w.length >= 2);
    return {
      intentType: 'DOC_KEYWORD_SENTENCE_READ',
      targetDocKeyword:
        docHint ||
        (clauseKey.includes('특약')
          ? '보험증권'
          : clauseKey.includes('근무시간') || clauseKey.includes('휴일')
          ? '근로계약서'
          : clauseKey.includes('손해배상') || clauseKey.includes('비밀유지')
          ? '비밀유지'
          : '계약서'),
      extractKeywords: Array.from(
        new Set([clauseKey, clauseKey.replace(/(조항|특약|약관|규정|사항)/g, '').trim(), ...extraKws])
      ).filter(Boolean),
      kakaoRecipientName: '',
      rawQuestion: raw,
      serverTokenCostWon: 0,
    };
  }

  // 3-B) 특정 단어가 나오는 문장 전수 발췌 낭독
  const kwReadMatch = raw.match(
    /(?:(.+?)(?:에서|중에서)\s*)?['"]?([가-힣a-zA-Z0-9_,\s·]+?)['"]?\s*(?:나오는|들어간|포함된|관련)\s*(?:문장|부분|구절).*?(?:읽어|들려|찾아|낭독)/i
  );
  if (kwReadMatch) {
    const rawDocTarget = (kwReadMatch[1] || '').trim();
    const docTarget =
      !rawDocTarget || /^(?:이\s*문서|그\s*문서|방금\s*찾은\s*문서|이\s*서류|이\s*파일)$/.test(rawDocTarget)
        ? '__CONTEXT_LAST_DOC__'
        : rawDocTarget;
    const kwRaw = kwReadMatch[2] || '';
    const kws = kwRaw
      .split(/(?:이나|나|또는|이랑|하고|,|\s)+/)
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
    return {
      intentType: 'DOC_KEYWORD_SENTENCE_READ',
      targetDocKeyword: docTarget,
      extractKeywords: kws.length > 0 ? kws : [kwRaw.trim()],
      kakaoRecipientName: '',
      rawQuestion: raw,
      serverTokenCostWon: 0,
    };
  }

  // 4) 문서 단답 팩트 수치 Q&A ("운전면허증 번호 알려줘", "주민등록등본 발급일자", "보증금이랑 월세 얼마야?", "공제액계 얼마야?", "명세서에서 합계 금액이나 세액 얼마야?") ➔ 【현수 남성 성우】
  const factKeywords =
    '보증금|월세|임대료|관리비|위약금|계약금|잔금|만기일|발급\\s*일자|발급일|교부\\s*일자|적성\\s*검사|계약\\s*기간|특약|' +
    '계좌\\s*번호|계좌|비밀번호|비번|아이디|ID|' +
    '운전\\s*면허\\s*번호|면허\\s*번호|운전\\s*면허증\\s*번호|사업자\\s*등록\\s*번호|사업자\\s*번호|주민\\s*등록\\s*번호|주민\\s*번호|등록\\s*번호|여권\\s*번호|번호|전화\\s*번호|연락처|' +
    '지급\\s*액계|지급\\s*총액|지급\\s*합계|실수령액|차인\\s*지급액|공제\\s*액계|공제\\s*합계|공제\\s*총액|공제액|소득세|지방소득세|국민연금|건강보험료?|고용보험료?|장기요양보험료?|원천징수|기본급|식대|수당|상여금?|급여|' +
    '총액|견적\\s*총액|합계\\s*금액|합계|금액|공급가액|부가세|세액|견적\\s*금액|수수료|가격|비용|단가';
  const factAsk = '얼마|언제|뭐야|뭐|어떻게|알려|몇|누구|어디|확인|있어|있나|있니|있나요|맞아';
  const factQaRegex = new RegExp(
    `(?:(.+?)\\s*(?:에서|의)?\\s*)?(${factKeywords})(?:계|액|금|료|비)?(?:이|은|는|가|을|를|과|와|이랑)?\\s*(?:좀\\s*)?(${factAsk})`,
    'i'
  );
  const factQaMatch = raw.match(factQaRegex);
  if (factQaMatch) {
    const rawPrefix = (factQaMatch[1] || '').trim();
    const lastFactKey = factQaMatch[2].replace(/\s+/g, '').trim();

    // "명세서에서 합계 금액이나 세액 얼마야?" 처럼 '에서/중에서' 앞의 문서명과 뒤의 질문 필드를 정확히 분리
    let docHint = rawPrefix;
    let extraFieldChunk = '';
    const scopeSplit = rawPrefix.match(/^(.+?)(?:에서|중에서)\s*(.*)$/);
    if (scopeSplit) {
      docHint = (scopeSplit[1] || '').trim();
      extraFieldChunk = (scopeSplit[2] || '').trim();
    }
    docHint = docHint.replace(/^(?:이|그|저|우리|내)\s+/, '').trim();
    if (/^(?:문서|서류|파일)$/.test(docHint)) {
      docHint = '__CONTEXT_LAST_DOC__';
    }

    const extraFactKeys = extraFieldChunk
      .split(/(?:이나|나|또는|이랑|랑|하고|및|,|\s)+/)
      .map((s) => s.replace(/(?:이|은|는|가|을|를|과|와)$/, '').trim())
      .filter((s) => s.length >= 2);
    const allExtractKeywords = Array.from(new Set([...extraFactKeys, lastFactKey].filter(Boolean)));

    const resolvedDocTarget =
      docHint ||
      (lastFactKey.includes('사업자')
        ? '사업자등록증'
        : lastFactKey.includes('견적') || lastFactKey.includes('총액')
        ? '견적서'
        : lastFactKey.includes('계좌')
        ? '계좌'
        : '__CONTEXT_LAST_DOC__');

    return {
      intentType: 'DOC_FACT_QA_READ',
      targetDocKeyword: resolvedDocTarget,
      extractKeywords: allExtractKeywords.length > 0 ? allExtractKeywords : [lastFactKey],
      kakaoRecipientName: '',
      rawQuestion: raw,
      serverTokenCostWon: 0,
    };
  }

  // 5) 문서 요약/전체 낭독 ("이 문서 요약해서 읽어줘", "견적서 3줄 요약해줘", "계약서 요약해", "문서 낭독해줘") ➔ 【선희 여성 성우】
  if (
    /(요약해\s*서?\s*읽어|핵심만\s*읽어|요약\s*낭독|간단히\s*읽어|\d+\s*줄\s*요약|세\s*줄\s*요약|핵심\s*요약|요약\s*해\s*(?:줘|달라|봐|주세요|주라)?|읽어\s*줘|낭독\s*해\s*줘|읽어봐|들려줘|낭독|읽어)/i.test(
      raw
    )
  ) {
    const docHint =
      raw
        .replace(
          /(이\s*문서|그\s*문서|방금\s*찾은\s*문서|귀신비서가\s*찾은|찾은|핵심\s*내용(?:을)?|\d+\s*줄(?:로)?|세\s*줄(?:로)?|요약\s*해\s*(?:서|줘|달라|달라고|봐|주세요|주라)?|요약|핵심만|간단히|전체\s*내용|전문|다|좀|읽어\s*줘|낭독\s*해\s*줘|들려\s*줘|읽어\s*봐|낭독|읽어|알려\s*줘|내용\s*확인\s*해\s*줘)/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim() || '__CONTEXT_LAST_DOC__';
    return {
      intentType: 'DOC_SUMMARY_READ',
      targetDocKeyword: docHint,
      extractKeywords: [],
      kakaoRecipientName: '',
      rawQuestion: raw,
      serverTokenCostWon: 0,
    };
  }

  // 6) 범용 질문형/확인형 문서 질의 ("~ 알려줘", "~ 있어?", "~ 있나?", "~ 뭐야?", "~ 얼마야?", "~ 언제야?") ➔ 【현수 남성 성우】
  // ⚠️ 반드시 실제 서류/문서/신분증/계약서/계좌/비밀번호 관련 명사가 포함된 경우에만 서류함 팩트 브리핑으로 매칭합니다.
  // ("메모리 얼마나 세이브된거야?", "속도 얼마나 빨라졌어?" 같은 일반 손보기 대화가 서류 검색으로 빠져나가는 것 원천 방지)
  if (
    /(계약서|견적서|명세서|영수증|등록증|면허증|운전면허|등본|초본|여권|신분증|보험|증권|약관|특약|합의서|규약|문서|서류|보증금|월세|임대료|관리비|위약금|계약금|잔금|만기일|만료일|발급일|교부일|사업자|등록번호|주민번호|면허번호|여권번호|계좌|비밀번호|비번|아이디|총액|공급가액|부가세|세액)/i.test(
      raw
    ) &&
    /(알려\s*줘|알려\s*달라|알려\s*봐|알려|있어\s*\??|있나\s*\??|있니\s*\??|있나요\s*\??|얼마\s*야?\s*\??|언제\s*야?\s*\??|뭐야\s*\??| 뭔가요\s*\??|어디\s*야?\s*\??|맞아\s*\??|확인\s*해\s*줘)/i.test(
      raw
    )
  ) {
    const cleanedTarget = raw
      .replace(/(좀\s*)?(알려\s*줘|알려\s*달라|알려\s*봐|알려|있어\s*\??|있나\s*\??|있니\s*\??|있나요\s*\??|얼마\s*야?\s*\??|언제\s*야?\s*\??|뭐야\s*\??|뭔가요\s*\??|어디\s*야?\s*\??|맞아\s*\??|확인\s*해\s*줘|\?)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    // 사진/동영상 전용 검색어(예: "강아지 사진 있어?", "바닷가 영상 알려줘")가 아닌 경우 서류함 팩트 브리핑으로 직결
    if (!/(사진|영상|동영상|장면|셀카|얼굴)/.test(cleanedTarget)) {
      const tokens = cleanedTarget.split(/\s+/).filter(Boolean);
      return {
        intentType: 'DOC_FACT_QA_READ',
        targetDocKeyword: cleanedTarget || raw,
        extractKeywords: tokens,
        kakaoRecipientName: '',
        rawQuestion: raw,
        serverTokenCostWon: 0,
      };
    }
  }

  // 7) 서류 명사구 단독 발화 ("주민등록등본 발급일자", "운전면허증 번호", "사업자등록증 등록번호", "여권 만료일") ➔ 【현수 남성 성우】
  if (
    /(운전\s*면허증|주민\s*등록\s*등본|등본|사업자\s*등록증|여권|보험\s*증권|근로\s*계약서|임대차\s*계약서|견적서).*?(번호|발급\s*일자|발급일|만기일|만료일|금액|보증금|월세|연락처|주소|세대주)/i.test(
      raw
    )
  ) {
    const tokens = raw.split(/\s+/).filter(Boolean);
    return {
      intentType: 'DOC_FACT_QA_READ',
      targetDocKeyword: raw,
      extractKeywords: tokens,
      kakaoRecipientName: '',
      rawQuestion: raw,
      serverTokenCostWon: 0,
    };
  }

  const analyzed = analyzeKoreanSearchQuery(raw);
  const extractedCoreTokens = (analyzed?.targetTokens || []).filter((t) => t.length >= 2).slice(0, 6);
  const compactKeyword =
    extractedCoreTokens.length > 0 ? extractedCoreTokens.join(' ') : raw;

  return {
    intentType: 'SIMPLE_PERSPECTIVE_SEARCH',
    targetDocKeyword: compactKeyword,
    extractKeywords: extractedCoreTokens,
    kakaoRecipientName: '',
    rawQuestion: raw,
    serverTokenCostWon: 0,
  };
}

/**
 * LLM 없이 로컬 텍스트에서 특정 키워드가 포함된 문장들만 0.00전수 발췌 + 노란 형광펜 하이라이트 생성
 */
export function extractKeywordSentencesZeroLlm(
  fullText: string,
  keywords: string[]
): {
  matchedCount: number;
  hyunsuIntroText: string;
  sunhiReadScript: string;
  highlightedSentences: Array<{ index: number; sentence: string; matchedKeywords: string[] }>;
} {
  const cleanKeywords = (keywords || []).map((k) => k.trim()).filter(Boolean);
  const rawSentences = (fullText || '')
    .split(/(?<=[.?!다요함음])\s+|\r?\n+|\s*\|\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const matched: Array<{ index: number; sentence: string; matchedKeywords: string[] }> = [];
  rawSentences.forEach((sent, idx) => {
    const hitKws = cleanKeywords.filter((kw) => sent.toLowerCase().includes(kw.toLowerCase()));
    if (hitKws.length > 0) {
      matched.push({
        index: idx + 1,
        sentence: sent,
        matchedKeywords: hitKws,
      });
    }
  });

  const kwLabel = cleanKeywords.join(', ');
  const hyunsuIntroText =
    matched.length > 0
      ? `요청하신 '${kwLabel}'관련 조항 총 ${matched.length}개를 찾았습니다. 여성 성우 선희 목소리로 또렷하게 낭독해 드립니다.`
      : `문서 본문에서 '${kwLabel}'단어가 포함된 문장을 찾지 못했습니다.`;

  const sunhiReadScript = matched.map((m, i) => `${i + 1}번째 문장입니다. ${m.sentence}`).join(' ');

  return {
    matchedCount: matched.length,
    hyunsuIntroText,
    sunhiReadScript,
    highlightedSentences: matched,
  };
}

/**
 * [Layer 0 단일 SSOT 위임] 사용자 질의에서 어미·조사·필드범위 슬롯을 형태 분석으로 정제한 핵심 검색 토큰 추출
 * - 중복 불용어 사전(DOC_QUERY_STOP_WORDS) 및 수동 문장 정규식 폐지
 */
export function extractCleanDocQueryTokens(rawQuery: string): string[] {
  return analyzeKoreanSearchQuery(rawQuery || '').targetTokens;
}

/**
 * 개별 문서에 대해 검색어 토큰 일치도를 정밀 채점하여
 * 100% 일치('EXACT') vs 일부 키워드/유의어 일치('SIMILAR') vs 무관(0점)을 판별합니다.
 */
export function scoreAndAnnotateDocumentMatch(
  doc: LocalDocumentFile,
  queryTokens: string[],
  fieldScope: SearchFieldScope = 'any'
): {
  annotatedDoc: LocalDocumentFile;
  score: number;
  matchedTokens: string[];
  unmatchedTokens: string[];
  isExactMatch: boolean;
} {
  if (queryTokens.length === 0) {
    return {
      annotatedDoc: { ...doc, matchType: 'SIMILAR', similarityNoticeKo: undefined },
      score: 0,
      matchedTokens: [],
      unmatchedTokens: [],
      isExactMatch: false,
    };
  }

  const titleAndName = `${doc.title} ${doc.fileName} ${doc.categoryBadge}`.toLowerCase();
  const titleNoSpace = titleAndName.replace(/\s+/g, '');
  const kwText = (doc.keywords || []).join(' ').toLowerCase();
  const kwNoSpace = kwText.replace(/\s+/g, '');
  const bodyText = (doc.extractedText || '').toLowerCase();
  const bodyNoSpace = bodyText.replace(/\s+/g, '');
  const fullHay =
    fieldScope === 'filename'
      ? titleAndName
      : fieldScope === 'body'
      ? bodyText
      : `${titleAndName} ${kwText} ${bodyText}`;

  const matchedTokens: string[] = [];
  const unmatchedTokens: string[] = [];
  let score = 0;

  for (const tk of queryTokens) {
    const variants = expandUnifiedSearchTokenVariants(tk);
    let tokenHit = false;

    for (const v of variants) {
      const vNoSpace = v.replace(/\s+/g, '');
      // 1) 제목 / 파일명 / 카테고리 배지 직접 포함 (가중치 최고: +15점)
      if (
        fieldScope !== 'body' &&
        (titleAndName.includes(v) || (vNoSpace.length >= 2 && titleNoSpace.includes(vNoSpace)))
      ) {
        score += 15;
        tokenHit = true;
        break;
      }
      // 2) 문서 키워드 태그 포함 (+12점)
      if (
        fieldScope === 'any' &&
        (kwText.includes(v) || (vNoSpace.length >= 2 && kwNoSpace.includes(vNoSpace)))
      ) {
        score += 12;
        tokenHit = true;
        break;
      }
      // 3) 본문 텍스트 포함 (+8점)
      if (
        fieldScope !== 'filename' &&
        (bodyText.includes(v) || (vNoSpace.length >= 2 && bodyNoSpace.includes(vNoSpace)))
      ) {
        score += 8;
        tokenHit = true;
        break;
      }
    }

    // 4) 도메인 유의어 매칭 (+6점)
    if (!tokenHit) {
      if (/(사업자|등록번호|사업자번호|인허가|대표자)/.test(tk) && /사업자등록/.test(fullHay)) {
        score += 6;
        tokenHit = true;
      } else if (/(견적|견적서|총액|공급가액|부가세|발주|서버|gpu)/.test(tk) && /견적서|총액/.test(fullHay)) {
        score += 6;
        tokenHit = true;
      } else if (/(비밀유지|nda|손해배상|관할법원|영업비밀)/.test(tk) && /비밀유지|손해배상/.test(fullHay)) {
        score += 6;
        tokenHit = true;
      } else if (/(임대차|보증금|월세|임대료|확정일자|원상복구|청라동|사무실)/.test(tk) && /임대차|보증금/.test(fullHay)) {
        score += 6;
        tokenHit = true;
      } else if (/(계좌|비밀번호|비번|아이디|와이파이|넷플릭스|유튜브|신한은행)/.test(tk) && /계좌|비밀번호/.test(fullHay)) {
        score += 6;
        tokenHit = true;
      } else if (/(여권|신분증|영문이름|만료일)/.test(tk) && /여권/.test(fullHay)) {
        score += 6;
        tokenHit = true;
      } else if (/(자동차|정비|엔진오일|브레이크|타이어)/.test(tk) && /정기점검|엔진오일/.test(fullHay)) {
        score += 6;
        tokenHit = true;
      }
    }

    if (tokenHit) {
      matchedTokens.push(tk);
    } else {
      unmatchedTokens.push(tk);
    }
  }

  // 사용자가 명시적 문서 종류(영수증·견적서·계약서·세금계산서·여권·면허증·등본·사업자등록)를 지정했는데
  // 해당 문서에 그 종류 단어가 전혀 없으면('단가' 등 부수 단어만 우연히 겹친 경우) 오매칭 방지를 위해 0점 처리
  const explicitDocTypeTokens = queryTokens.filter((t) =>
    /^(영수증|견적서|계약서|세금계산서|청구서|여권|운전면허증|면허증|주민등록등본|등본|사업자등록증|사업자등록)$/.test(t)
  );
  if (
    explicitDocTypeTokens.length > 0 &&
    !explicitDocTypeTokens.some((dt) => fullHay.includes(dt) || fullHay.replace(/\s+/g, '').includes(dt))
  ) {
    score = 0;
  }

  const isExactMatch = matchedTokens.length === queryTokens.length && queryTokens.length > 0;
  const matchType: 'EXACT' | 'SIMILAR' = isExactMatch ? 'EXACT' : 'SIMILAR';

  let similarityNoticeKo: string | undefined;
  if (!isExactMatch && matchedTokens.length > 0) {
    similarityNoticeKo = `검색어와 100% 일치하는 문서가 없어 유사한 문서를 찾았습니다! (일치 키워드: ${matchedTokens
      .map((k) => `'${k}'`)
      .join(', ')})`;
  } else if (!isExactMatch) {
    similarityNoticeKo = `검색어와 100% 일치하는 문서가 없어 유사한 문서를 찾았습니다!`;
  }

  return {
    annotatedDoc: {
      ...doc,
      matchType,
      matchedQueryTokens: matchedTokens,
      unmatchedQueryTokens: unmatchedTokens,
      similarityNoticeKo,
    },
    score,
    matchedTokens,
    unmatchedTokens,
    isExactMatch,
  };
}

/**
 * 로컬 서류함 목록에서 발화 키워드와 가장 잘 매칭되는 문서를 찾고,
 * 보증금·월세·만기일·계좌번호 등 핵심 수치 즉답 브리핑 문장을 0토큰으로 생성합니다.
 */
export function resolveTargetDocAndBuildFactAnswer(
  docs: LocalDocumentFile[],
  targetDocKeyword: string,
  extractKeywords: string[] = [],
  intentTypeHint: ZeroLlmVoiceDocIntentType = 'DOC_FACT_QA_READ',
  preferredDocHint?: string
): {
  matchedDoc: LocalDocumentFile | null;
  rankedDocs: LocalDocumentFile[];
  factAnswerKo: string;
  voiceRole: GhostiNeuralVoiceRole;
} {
  const cleanTargetKw = (targetDocKeyword || '').trim();
  const cleanPreferredHint = (preferredDocHint || '').trim();
  const combinedQuery = `${cleanTargetKw} ${(extractKeywords || []).join(' ')}`.trim();
  const analyzedVoiceQuery = analyzeKoreanSearchQuery(combinedQuery);
  const queryTokens = analyzedVoiceQuery.targetTokens;
  const voiceTemporal = analyzedVoiceQuery.temporalFilter;

  if (!docs || docs.length === 0) {
    return {
      matchedDoc: null,
      rankedDocs: [],
      factAnswerKo: '스마트 서류함에서 관련 문서를 찾지 못했습니다.',
      voiceRole: 'hyunsu_briefing',
    };
  }

  const candidateDocs = voiceTemporal
    ? docs.filter((d) =>
        matchesTemporalDateFilter(voiceTemporal, {
          dateStr: d.date,
          fileName: d.fileName,
          title: d.title,
        })
      )
    : docs;

  if (voiceTemporal && candidateDocs.length === 0) {
    return {
      matchedDoc: null,
      rankedDocs: [],
      factAnswerKo: `내 문서함에서 ${voiceTemporal.labelKo} 날짜에 해당하는 '${
        analyzedVoiceQuery.temporalFilter?.strippedQuery || targetDocKeyword
      }' 관련 문서를 찾지 못했습니다.`,
      voiceRole: 'hyunsu_briefing',
    };
  }

  // [직전 대화 문서 맥락 고정]: 방금 찾은 문서('01_2026년10월분_급여명세서_조은호') 직후
  // 후속 버튼("명세서에서 합계 금액이나 세액 얼마야?", "급여명세서 요약해줘" 등)을 눌렀을 때
  // 엉뚱한 다른 문서('재고현황')로 튀지 않도록 직전 문서를 최우선 고정 매칭합니다.
  const normalizeForAnchor = (s: string) =>
    (s || '').toLowerCase().replace(/\.[^.]+$/, '').replace(/[^가-힣a-z0-9]/g, '');

  const isGenericDocCategoryQuery =
    !cleanTargetKw ||
    cleanTargetKw === '__CONTEXT_LAST_DOC__' ||
    /^(?:급여\s*명세서|월급\s*명세서|명세서|세금\s*계산서|견적서|계약서|영수증|청구서|전표|이\s*문서|그\s*문서|문서|서류|파일)$/.test(
      cleanTargetKw
    );

  let anchoredDoc: LocalDocumentFile | null = null;
  if (cleanPreferredHint && isGenericDocCategoryQuery) {
    const normPref = normalizeForAnchor(cleanPreferredHint);
    const normTarget = normalizeForAnchor(cleanTargetKw);
    const targetCompatibleWithPref =
      !normTarget ||
      cleanTargetKw === '__CONTEXT_LAST_DOC__' ||
      /^(?:이문서|그문서|문서|서류|파일)$/.test(normTarget) ||
      normPref.includes(normTarget) ||
      (normTarget.includes('명세') && normPref.includes('명세')) ||
      (normTarget.includes('견적') && normPref.includes('견적')) ||
      (normTarget.includes('계약') && normPref.includes('계약')) ||
      (normTarget.includes('계산서') && normPref.includes('계산서')) ||
      (normTarget.includes('영수증') && normPref.includes('영수증'));

    if (normPref && targetCompatibleWithPref) {
      anchoredDoc =
        candidateDocs.find((d) => {
          const nt = normalizeForAnchor(d.title || '');
          const nf = normalizeForAnchor(d.fileName || '');
          return nt === normPref || nf === normPref || nt.includes(normPref) || normPref.includes(nt);
        }) || null;
    }
  }

  const scoredList =
    queryTokens.length === 0 && voiceTemporal
      ? candidateDocs.map((d) => ({
          annotatedDoc: { ...d, matchType: 'EXACT' as const },
          score: 10,
          isExactMatch: true,
          matchedTokens: [voiceTemporal.matchedRaw],
        }))
      : candidateDocs
          .map((d) => scoreAndAnnotateDocumentMatch(d, queryTokens, analyzedVoiceQuery.fieldScope))
          .sort((a, b) => b.score - a.score);

  // 연관 점수가 있는 문서들을 점수순 정렬 (연관 문서가 1건도 없으면 엉뚱한 첫 문서를 강제 매칭하지 않고 null 반환)
  const positiveMatches = scoredList.filter((item) => item.score > 0);
  if (!anchoredDoc && positiveMatches.length === 0) {
    return {
      matchedDoc: null,
      rankedDocs: [],
      factAnswerKo: `내 문서함에서 '${combinedQuery || targetDocKeyword}' 관련 문서를 찾지 못했습니다. 사진으로 찍은 영수증이나 이미지에 있을 수 있으니 귀신검색에서 확인해 보세요.`,
      voiceRole: 'hyunsu_briefing',
    };
  }

  const bestEntry = anchoredDoc
    ? {
        annotatedDoc: { ...anchoredDoc, matchType: 'EXACT' as const, similarityNoticeKo: undefined },
        score: 100,
        isExactMatch: true,
        matchedTokens: extractKeywords.length > 0 ? extractKeywords : [cleanTargetKw || anchoredDoc.title],
      }
    : positiveMatches[0];

  const doc = bestEntry.annotatedDoc;
  const rankedDocs = anchoredDoc
    ? [doc, ...positiveMatches.map((item) => item.annotatedDoc).filter((d) => d.id !== doc.id)]
    : positiveMatches.length > 0
    ? positiveMatches.map((item) => item.annotatedDoc)
    : [doc];

  const similarPrefixKo = !bestEntry.isExactMatch
    ? bestEntry.matchedTokens.length > 0
      ? `검색어와 100% 일치하는 문서는 없지만, '${bestEntry.matchedTokens.join(', ')}'키워드가 포함된 유사한 문서를 찾았습니다! `
      : `검색어와 100% 일치하는 문서는 없지만, 유사한 문서를 찾았습니다! `
    : '';

  const text = doc.extractedText || '';
  const segments = text
    .split(/\s*\|\s*|\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // 1) 질문형/단답 팩트 확인 의도(DOC_FACT_QA_READ: "알려줘", "있어?", "얼마야?", "뭐야?")는 무조건 현수 남성 성우!
  if (intentTypeHint === 'DOC_FACT_QA_READ') {
    const expandedKeys = new Set<string>([...extractKeywords, ...bestEntry.matchedTokens].filter(Boolean));
    const joinedAsk = `${cleanTargetKw} ${(extractKeywords || []).join(' ')}`;
    if (/합계|총액|금액|급여|명세|세액|실수령|공제/.test(joinedAsk)) {
      ['지급총액', '실수령액', '차인지급액', '공제총액', '공제합계', '합계', '총액', '소득세', '지방소득세', '세액', '부가세', '공급가액', '기본급', '금액', '원'].forEach(
        (syn) => expandedKeys.add(syn)
      );
    }
    const candidateKeys = Array.from(expandedKeys);
    const matchedSegs: string[] = [];
    for (const seg of segments) {
      if (
        candidateKeys.some((k) => {
          const cleanK = k.replace(/(조항|특약|약관|규정|서류|문서)/, '').trim();
          return (k.length >= 2 && seg.includes(k)) || (cleanK.length >= 2 && seg.includes(cleanK));
        })
      ) {
        matchedSegs.push(seg);
      }
    }

    // 실제 숫자/금액/일자 값이 포함된 문장을 최우선 선택 (단순 분류 라벨 '재고 명세서 · 금액' 같은 무의미 응답 방지)
    const numericMatchedSegs = matchedSegs.filter((s) => /\d/.test(s));
    const numericFallbackSegs = segments.filter((s) => /\d{2,}/.test(s));
    const asksNumericFact = /금액|합계|총액|세액|부가세|공급가액|보증금|월세|실수령|공제|소득세|단가|가격|비용|번호|일자|만기/.test(
      joinedAsk
    );

    if (asksNumericFact && numericMatchedSegs.length === 0 && numericFallbackSegs.length === 0) {
      return {
        matchedDoc: doc,
        rankedDocs,
        factAnswerKo:
          `${similarPrefixKo}찾으신 '${doc.title}' 문서는 확인했지만, 본문에서 요청하신 금액·수치 텍스트를 바로 읽지 못했습니다. ` +
          `스캔·이미지 PDF이거나 표 서식일 수 있으니 아래 [귀신검색에서 열기]로 원본 파일을 직접 확인해 주세요.`,
        voiceRole: 'hyunsu_briefing',
      };
    }

    const coreSummary =
      numericMatchedSegs.length > 0
        ? numericMatchedSegs.slice(0, 4).join(' · ')
        : matchedSegs.length > 0
        ? matchedSegs.slice(0, 3).join(' · ')
        : (numericFallbackSegs.length > 0 ? numericFallbackSegs : segments).slice(0, 3).join(' · ');

    return {
      matchedDoc: doc,
      rankedDocs,
      factAnswerKo: `${similarPrefixKo}찾으신 '${doc.title}' 확인 결과, ${coreSummary}입니다.`,
      voiceRole: 'hyunsu_briefing', // 단답/질문/알려줘/있어?  차분한 남성 성우 (현수) 고정!
    };
  }

  // 2) 조항 및 장문 낭독 의도(DOC_SUMMARY_READ / DOC_KEYWORD_SENTENCE_READ: "읽어줘", "낭독해줘") ➔ 선희 여성 아나운서!
  return {
    matchedDoc: doc,
    rankedDocs,
    factAnswerKo: `${similarPrefixKo}찾으신 '${doc.title}'의 본문 내용입니다. ${text}`,
    voiceRole: 'sunhi_doc_reader',
  };
}

/**
 * 무료 MS 신경망 '현수(ko-KR-HyunsuNeural)' 또는 '선희(ko-KR-SunHiNeural)' 음성으로 즉시 발화 (횟수 제한 없음 · 기본 무료)
 * - PC/모바일 공통 3단 캐시 + 구형 기계음(Microsoft Heami) 100% 원천 차단 + 경쾌한 속도(+15%)
 */
export async function speakWithHyunsuOrSunhi(
  text: string,
  role: GhostiNeuralVoiceRole = 'hyunsu_briefing',
  rate: string = SETUP_MONSTER_TTS_RATE_DEFAULT
): Promise<{ ok: boolean; voiceId: string; audioUrl?: string }> {
  // 1) 유저가 [남 | 여] 알약 스위치에서 성우를 선택한 경우 그 성우 목소리를 최우선 존중
  // 2) 명시적으로 서류 장문 낭독(sunhi_doc_reader)이거나 기본 선택일 때만 역할별 성우 적용
  const userGender = getPreferredVoiceGender();
  const voiceId =
    userGender === 'female'
      ? GHOSTI_VOICE_ACTORS.sunhi_doc_reader.voiceId
      : role === 'sunhi_doc_reader'
      ? GHOSTI_VOICE_ACTORS.sunhi_doc_reader.voiceId
      : GHOSTI_VOICE_ACTORS.hyunsu_briefing.voiceId;

  const phoneticText = normalizeTtsText(text);
  // 반대 성우(남<->여) 전환 시 대기 시간 0초로 즉시 들려줄 수 있도록 백그라운드 양방향 캐시 장전
  prefetchVoiceActorCacheInBackground(phoneticText, rate);

  const res = await speakSetupMonsterTts(phoneticText, {
    voice: voiceId,
    rate,
    forceRoleVoice: true,
  });
  return {
    ok: res.ok,
    voiceId,
    audioUrl: res.audioUrl,
  };
}

/**
 * 무료 범위를 넘는 고난도 질문 시 — 유저가 최근 열어본 AI(ChatGPT/Gemini/Claude, 기록 0건 시 기본값: 제미나이)
 * 입력창 자동 채움 & [① 전송 ↑ ➔ ② 라이브 음성 🎧] 2단계 손가락 바톤터치
 */
/**
 * 브라우저 사용자 제스처(Click) 컨텍스트에서 100% 확실하게 클립보드에 복사하는 유틸리티
 * 1) navigator.clipboard.writeText 시도
 * 2) iframe / 권한 제약 시 document.execCommand('copy') textarea 폴백 완벽 보장
 */
export async function copyTextToClipboardDirectly(text: string): Promise<boolean> {
  if (!text) return false;
  let copied = false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    /* fallback below */
  }
  if (!copied && typeof document !== 'undefined') {
    try {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-9999px';
      textArea.style.top = '-9999px';
      textArea.style.opacity = '0';
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      copied = document.execCommand('copy');
      document.body.removeChild(textArea);
    } catch {
      copied = false;
    }
  }
  return copied;
}

export async function triggerUserFavoriteAiLiveVoiceBatonTouch(params: {
  docTitle: string;
  docText: string;
  userQuestion: string;
  deviceSpecSummary?: string;
  openWindow?: boolean;
}): Promise<{
  ok: boolean;
  blockedByPrivacyGuard?: boolean;
  detectedAiService: string;
  detectedAiLabel: string;
  targetUrl: string;
  detectionSource: string;
  stagedPromptText?: string;
  overlayTriggered?: boolean;
  ttsBriefingKo: string;
  twoStepFingerGuide: Array<{ step: number; label: string; desc: string }>;
  floatingReturnPill: string;
}> {
  // 프라이버시 보안 가드: 민감 계정/비밀번호 시트는 외부 AI 자동 바톤터치 원천 제외
  if (/(비밀번호|패스워드|password|계정\s*정리|아이디.*비번|암호\s*목록)/i.test(params.docTitle || '')) {
    const blockedMsg =
      '보안 보호 가드가 작동했습니다. 비밀번호 및 민감 계정 문서는 외부 AI로 절대 전송하지 않으며 오직 내 기기 내부에서만 안전하게 열람할 수 있습니다.';
    void speakWithHyunsuOrSunhi(blockedMsg, 'hyunsu_briefing');
    return {
      ok: false,
      blockedByPrivacyGuard: true,
      detectedAiService: 'none',
      detectedAiLabel: '보안 가드 (외부 전송 차단)',
      targetUrl: '',
      detectionSource: 'PRIVACY_GUARD_BLOCK',
      ttsBriefingKo: blockedMsg,
      twoStepFingerGuide: [],
      floatingReturnPill: '⬅️ 귀신같이 안전 화면 유지',
    };
  }

  const specBlock = (params.deviceSpecSummary || '').trim();
  const hasDistinctDocText = Boolean(
    params.docText && params.docText.trim() && params.docText.trim() !== (params.userQuestion || '').trim()
  );
  const combinedPrompt = !hasDistinctDocText && !specBlock
    ? (params.userQuestion || '').trim()
    : specBlock && !hasDistinctDocText
      ? `[진단 기기 사양 및 상태: ${params.docTitle || '내 PC/기기 실시간 진단 데이터'}]\n${specBlock}\n\n[고난도 수리·스펙 상담 요청]\n${
          params.userQuestion || '현재 내 기기 사양과 증상을 바탕으로 원인과 해결 방법을 쉽게 설명해 줘.'
        }`
      : `[참조 데이터: ${params.docTitle || '선택된 문서'}]\n${(params.docText || '').slice(0, 6000)}${
          specBlock ? `\n\n[참고 기기 사양]\n${specBlock}` : ''
        }\n\n[질문 요청]\n${
          params.userQuestion || '이 문서에서 나에게 불리한 조항이나 핵심 주의사항을 쉽게 설명해 줘.'
        }`;

  // 1) 클릭 제스처가 살아있는 첫 순간에 브라우저 클립보드에 100% 확실하게 복사 (writeText + execCommand 2중 가드)
  await copyTextToClipboardDirectly(combinedPrompt);

  // 2) 팝업 차단(Popup Blocker) 방지를 위해 클릭 제스처 직후 새 탭 창 핸들을 먼저 열어둡니다
  let popupWindow: Window | null = null;
  if (
    params.openWindow !== false &&
    typeof window !== 'undefined' &&
    typeof window.open === 'function'
  ) {
    try {
      popupWindow = window.open('about:blank', '_blank');
    } catch {
      /* ignore popup block */
    }
  }

  try {
    const zcoreCtrl = new AbortController();
    const zcoreTimer = setTimeout(() => zcoreCtrl.abort(), 2500);
    const res = await fetch(getZCoreUrl('/__zcore/ai-baton-touch'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: zcoreCtrl.signal,
    }).finally(() => clearTimeout(zcoreTimer));

    const data = await res.json();
    if (data?.ok || data?.blockedByPrivacyGuard) {
      void speakWithHyunsuOrSunhi(data.ttsBriefingKo, 'hyunsu_briefing');
      if (data.ok && data.targetUrl) {
        if (popupWindow && !popupWindow.closed) {
          popupWindow.location.href = data.targetUrl;
        } else if (params.openWindow !== false && typeof window !== 'undefined') {
          try {
            window.open(data.targetUrl, '_blank', 'noopener,noreferrer');
          } catch {}
        }
      } else if (popupWindow && !popupWindow.closed) {
        popupWindow.close();
      }
      return data;
    }
  } catch {
    /* fallback to default Gemini below */
  }

  const fallbackBriefing =
    '깊은 분석이 필요한 질문이네요! 평소 쓰시는 제미나이(Gemini) 입력창에 넣을 수 있도록 본문과 질문을 클립보드에 바로 준비해 띄워드릴게요. 붙여넣기 후 [전송] 버튼을 누르신 뒤, 바로 옆 [라이브 음성] 버튼을 누르시면 말로 편하게 상담하실 수 있습니다!';
  void speakWithHyunsuOrSunhi(fallbackBriefing, 'hyunsu_briefing');

  const defaultTargetUrl = 'https://gemini.google.com/app';
  if (popupWindow && !popupWindow.closed) {
    popupWindow.location.href = defaultTargetUrl;
  } else if (
    params.openWindow !== false &&
    typeof window !== 'undefined' &&
    typeof window.open === 'function'
  ) {
    try {
      window.open(defaultTargetUrl, '_blank', 'noopener,noreferrer');
    } catch {
      /* ignore popup block */
    }
  }

  return {
    ok: true,
    detectedAiService: 'gemini',
    detectedAiLabel: '제미나이 (Gemini)',
    targetUrl: defaultTargetUrl,
    detectionSource: 'DEFAULT_GEMINI_FALLBACK',
    stagedPromptText: combinedPrompt,
    overlayTriggered: false,
    ttsBriefingKo: fallbackBriefing,
    twoStepFingerGuide: [      { step: 1, label: '① 입력창 붙여넣기(Ctrl+V) 및 [전송 (↑)] 클릭', desc: '이미 복사된 본문+질문 데이터를 즉시 전송합니다.' },
      { step: 2, label: '② 바로 옆 [라이브 음성 ] 버튼 클릭', desc: '운전·이동 중에도 말로 편하게 심층 상담을 이어갑니다.' },
    ],
    floatingReturnPill: '⬅️ 대화 종료 후 귀신같이 복귀',
  };
}
