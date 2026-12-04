import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Send,
  User,
  Mic,
  MicOff,
  Settings,
  X,
  RotateCcw,
} from 'lucide-react';
import {
  getSharedMonsterChatState,
  subscribeSharedMonsterChat,
  setSharedMonsterMessages,
  setSharedMonsterLiteracyLevel,
  setSharedMonsterBusy,
  processUnifiedMonsterChatQuery,
  resetOffTopicGuard,
  checkStudioSupportFeedbackLoop,
  syncSharedMonsterChatAccountScope,
  resetSharedMonsterChatToWelcome,
  type MonsterChatMessage,
  type DigitalHealthCheckRecord,
} from '../services/monsterChatRouter';
import { MonsterInteractiveCardView } from './MonsterInteractiveCards';
import { VoiceActorControlPill } from './VoiceActorControlPill';
import { detectAgentCareIntent, getLastCareScanContext } from '../services/ghostCareAgentEngine';
import { flushUnmatchedQuestionsToCloud } from '../services/ghostPassportSync';
import {
  unlockMobileAudioOnUserGesture,
  notifyMicSessionEndedForTts,
  isMobileVoiceEnvironment,
} from '../services/setupMonsterTts';
import { transcribeAudioBlobViaCloud } from '../services/aiEngine';
import { normalizeSpokenKoreanQuery } from '../services/voiceSearchAndAiBatonEngine';
import { useSaySeeStore } from '../store/useSaySeeStore';
import {
  computeLocalPhotoCleanupSummary,
} from '../services/mobilePhotoPicker';
import { getZCoreUrl, hasActiveGhostiLoginSession, Z_CORE_ZIP_URL, zCoreBridge } from '../services/zCoreBridge';
import {
  PC_MONSTER_ROLLING_PLACEHOLDERS_10,
  MOBILE_CLEAN_ROLLING_PLACEHOLDERS_10,
  getAndAdvanceSessionPlaceholderStartIndex,
  PLACEHOLDER_ROLLING_INTERVAL_MS,
  evaluateDualProactiveCareEngine,
  loadWeeklyCareSchedule,
  saveWeeklyCareSchedule,
  formatCompactScheduleLabelKo,
  parseConversationalCareScheduleCommand,
  type CareScheduleFrequency,
} from '../services/weeklyCareAndPlaceholderEngine';
import {
  GHOST_SECRETARY_AVATAR_SRC,
  GHOST_SECRETARY_NAME,
  buildWelcomeTurn,
  buildColdReadingText,
  collectColdReadingContext,
  resolveGhostSecretaryTurn,
  loadGhostSecretaryState,
  saveGhostSecretaryState,
  loadGhostPassportBook,
  saveGhostPassportBook,
  setPassportSelf,
  questPromptFor,
  logUnmatchedQuestion,
  loadUnmatchedQuestions,
  canKnockToday,
  todayKey,
  executeMobileSteppingStoneScan,
  buildMobileRemainingPhotosChoicePrompt,
  buildMobileToPcBridgePrompt,
  findScenario,
  renderPlaybookText,
  isImpatientIntent,
  isStoreLinkIntent,
  isYes,
  isNo,
  parseNicknameSettingIntent,
  normalizeSuggestionChips,
  syncProfileNicknameFromHubEvent,
  syncSecretaryNicknameToHubProfile,
  type GhostSecretaryState,
} from '../services/ghostSecretaryEngine';
import {
  pushGhostPassportsToCloud,
  pullGhostPassportsFromCloud,
  buildPassportExtrasFromClusters,
  reconcileCloudPassportsWithFaceClusters,
} from '../services/ghostPassportSync';
import { isOnDeviceFaceScanRunning } from '../services/ai/onDeviceFacePassportEngine';
import {
  PASSPORT_CHIP_PICK_FILE,
  PASSPORT_MANUAL_UPLOAD_EVENT,
  PASSPORT_MIN_FACE_PHOTOS_FOR_ASK,
  PASSPORT_REG_DONE_EVENT,
  PASSPORT_REG_STATE_EVENT,
  PASSPORT_SCAN_FINISHED_EVENT,
  consumeQueuedUserPassportWait,
  countFacePhotos,
  familyCandidates,
  findSelfCluster,
  getConfirmedFamilyPassportViews,
  getConfirmedSelfPassportView,
  isPassportDirectPickFollowUp,
  loadPassportRegState,
  markFirstOfferShown,
  markPassportPrompted,
  matchPassportRegCommand,
  openPassportRegistration,
  passportPromptForActivity,
  passportUnavailableReason,
  peekQueuedUserPassportWait,
  rankFaceClusters,
  resolveStageProjectionSubTab,
  focusProjectedSecretaryCard,
  routeSecretarySubTabByUtterance,
  summarizePassportPending,
  triggerGlobalPassportFileInputClick,
  type PassportManualUploadEventDetail,
  type PassportRegMode,
} from '../services/passportRegistrationFlow';

/** 얼굴 인식키 등록 카드 선택지 (유저 화면 공식 용어: '얼굴 인식키') */
const PASSPORT_CHIP_OPEN_SELF = '얼굴 인식키 확인하기';
const PASSPORT_CHIP_OPEN_FAMILY = '가족 사진도 등록할래';
const PASSPORT_CHIP_VIEW_FAMILY = '등록된 가족 얼굴 확인·추가';
const PASSPORT_CHIP_LATER = '다음에 할게';

/** [v1.3] 내 컴퓨터 연결 직후 자동 실행할 1단계 분석 문구 — 멋대로 삭제하지 않고 실측 사양 + 속도 저하 범인(상주 보안모듈·애드웨어) 분석표를 먼저 제시 */
const SECRETARY_FIRST_CARE_QUERY = '요즘 컴퓨터가 좀 느린데 내 사양이랑 누가 속도 잡아먹는지 분석해줘';

/** 이미 타이핑 연출이 완료된 귀신비서 메시지 ID 캐시 (탭 전환·리렌더 시 중복 재생 방지) */
const completedSecretaryAnimIds = new Set<string>();

function renderFormattedSecretaryLine(text: string): React.ReactNode {
  const safeLine = typeof text === 'string' ? text : String(text ?? '');
  const parts = safeLine.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-teal-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-teal-400/20 border border-teal-300/40 text-teal-100 font-semibold text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

class ChatBubbleCardErrorBoundary extends React.Component<
  { children: React.ReactNode; resetKey?: string },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; resetKey?: string }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: { resetKey?: string }): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

function splitSecretarySentences(raw: string): string[] {
  const safeRaw = typeof raw === 'string' ? raw : String(raw ?? '');
  const lines = safeRaw.split('\n');
  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    // 마크다운 볼드(**...**)나 목록 항목(•, 1), -)이 포함된 줄은 볼드 쌍이 쪼개지지 않도록 줄 단위로 보존
    if (line.includes('**') || /^[•\-*]|\d+[.)]/.test(trimmed)) {
      out.push(line);
      continue;
    }
    const parts = line
      .split(/(?<=[.!?~요다죠네])\s+(?=\S)/)
      .map((p) => p.trimEnd())
      .filter((p) => p.length > 0);
    if (parts.length > 0) {
      out.push(...parts);
    } else {
      out.push(line);
    }
  }
  return out.length > 0 ? out : [raw];
}

const AnimatedSecretaryText: React.FC<{
  messageId: string;
  text: string;
  onProgressScroll?: () => void;
  onComplete?: () => void;
}> = ({ messageId, text, onProgressScroll, onComplete }) => {
  const safeText = typeof text === 'string' ? text : String(text ?? '');
  const sentences = React.useMemo(() => splitSecretarySentences(safeText), [safeText]);
  const alreadyDone =
    completedSecretaryAnimIds.has(messageId) ||
    (typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const [visibleCount, setVisibleCount] = useState<number>(() =>
    alreadyDone ? sentences.length : 1
  );
  const [done, setDone] = useState<boolean>(alreadyDone);
  const didNotifyCompleteRef = useRef<boolean>(alreadyDone);

  // 부모 리렌더(타이핑·플레이스홀더 롤링 등)로 콜백 참조가 바뀌어도 타이머가 절대 취소되지 않도록 ref로 보관
  const onProgressScrollRef = useRef(onProgressScroll);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onProgressScrollRef.current = onProgressScroll;
    onCompleteRef.current = onComplete;
  });

  // 외부(유저 새 질문 전송 등)에서 이미 완료 처리된 경우 즉시 동기화
  useEffect(() => {
    if (!done && completedSecretaryAnimIds.has(messageId)) {
      setVisibleCount(sentences.length);
      setDone(true);
    }
  }, [done, messageId, sentences.length]);

  useEffect(() => {
    if (done) {
      completedSecretaryAnimIds.add(messageId);
      if (!didNotifyCompleteRef.current) {
        didNotifyCompleteRef.current = true;
        onCompleteRef.current?.();
      }
      return;
    }
    if (visibleCount >= sentences.length) {
      const finishTimer = window.setTimeout(() => {
        completedSecretaryAnimIds.add(messageId);
        didNotifyCompleteRef.current = true;
        setDone(true);
        onProgressScrollRef.current?.();
        onCompleteRef.current?.();
      }, 80);
      return () => window.clearTimeout(finishTimer);
    }

    const nextSentence = sentences[visibleCount] ?? '';
    // 체감 답답함 없이 빠르고 경쾌하게 한 문장씩 등장 (빈 줄 45ms, 장문 브리핑 75ms, 일반 110ms)
    const delayMs = nextSentence.length === 0 ? 45 : sentences.length > 4 ? 75 : 110;
    const t = window.setTimeout(() => {
      setVisibleCount((c) => c + 1);
      onProgressScrollRef.current?.();
    }, delayMs);
    return () => window.clearTimeout(t);
  }, [done, visibleCount, sentences.length, messageId]);

  const handleSkip = () => {
    if (done) return;
    completedSecretaryAnimIds.add(messageId);
    didNotifyCompleteRef.current = true;
    setVisibleCount(sentences.length);
    setDone(true);
    onProgressScrollRef.current?.();
    onCompleteRef.current?.();
  };

  const renderedLines = done ? sentences : sentences.slice(0, visibleCount);
  return (
    <div
      onClick={done ? undefined : handleSkip}
      title={done ? undefined : '클릭하면 전체 문장을 바로 볼 수 있어요'}
      className={done ? 'space-y-1' : 'cursor-pointer space-y-1'}
    >
      {renderedLines.map((line, idx) => {
        if (!line || line.trim() === '') {
          return <div key={`sp-${idx}`} className="h-2" />;
        }
        return (
          <div
            key={`ln-${idx}`}
            className={done ? undefined : 'animate-[fadeIn_0.35s_ease-out]'}
          >
            {renderFormattedSecretaryLine(line)}
          </div>
        );
      })}
    </div>
  );
};

/** 중첩 괄호를 포함해 긴 부연·목록 괄호 블록을 안전하게 제거한다 */
function stripVerboseParentheses(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '(') {
      let depth = 1;
      let j = i + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === '(') depth++;
        else if (text[j] === ')') depth--;
        j++;
      }
      const inside = text.slice(i + 1, j - 1);
      const isVerbose =
        inside.length > 22 ||
        /감지된|상세|포함|목록|삭제 권장|잠재우기 권장|외\s*\d+건/.test(inside);
      if (!isVerbose) {
        out += text.slice(i, j);
      }
      i = j;
    } else {
      out += text[i];
      i++;
    }
  }
  return out.replace(/\s{2,}/g, ' ').replace(/\s+([,.)!?])/g, '$1').trim();
}

function summarizeProjectedChatMent(raw: string): string {
  const lines = String(raw ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^[•\-*]/.test(l) && !/^🛡️/.test(l));
  if (lines.length === 0) return String(raw ?? '');
  const cleanedLines = lines
    .map((line) => stripVerboseParentheses(line))
    .filter((l) => l.length > 0);
  if (cleanedLines.length === 0) return lines[0];
  // 글자수 강제 말줄임(...) 없이 완전한 문장 단위로 핵심 1문장(짧으면 2문장)만 깔끔하게 유지
  const firstLine = cleanedLines[0];
  const sentences = firstLine
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length > 1) {
    return sentences[0].length <= 45 && sentences[0].length + sentences[1].length <= 95
      ? `${sentences[0]} ${sentences[1]}`
      : sentences[0];
  }
  if (cleanedLines.length > 1 && firstLine.length <= 45 && cleanedLines[1].length <= 55) {
    return `${firstLine}\n${cleanedLines[1]}`;
  }
  return firstLine;
}

function nowTimeKo(): string {
  return new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function secretaryOwnerEmail(): string {
  return useSaySeeStore.getState().merlinAuth?.email || '';
}

/** 홀림 퀘스트 마지막(차 안 음성검색 안내) 직후 → 🪪 여권(내 사진) 확인 제안 또는 업무용 PC 자동 패스 (모바일은 100→300→500장 징검다리 스캔 연결) */
function buildPassportEntryTurn(
  st: GhostSecretaryState,
  isMobileEnv = false
): { text: string; followUps?: string[]; nextState: GhostSecretaryState } {
  const state = useSaySeeStore.getState();
  const clusters = state.faceClusters || [];
  const photos = state.photos || [];
  const nickname = st.nickname || '';

  let nextSt: GhostSecretaryState = { ...st };
  let effectiveFacePhotos = countFacePhotos(clusters);

  if (isMobileEnv) {
    const orderedPhotos = photos
      .filter((p) => !p.quarantined)
      .slice()
      .sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0));
    const totalMobilePhotos = Math.max(orderedPhotos.length, effectiveFacePhotos);
    const faceFileSet = new Set<string>();
    clusters
      .filter((c) => !c.excludedAsPasserby)
      .forEach((c) => (c.matchedPhotoFiles || []).forEach((f) => faceFileSet.add(f)));

    const stepping = executeMobileSteppingStoneScan({
      totalPhotoCount: totalMobilePhotos,
      countFacesInWindow: (windowLimit) => {
        const slice = orderedPhotos.slice(0, windowLimit);
        const matchedInSlice = slice.filter(
          (p) => faceFileSet.has(p.name) || (p.tags || []).some((t) => /인물|가족|얼굴|셀카/.test(t))
        ).length;
        if (matchedInSlice > 0) return matchedInSlice;
        return windowLimit >= 100 ? effectiveFacePhotos : 0;
      },
      minFacesToStop: 1,
    });
    effectiveFacePhotos = Math.max(effectiveFacePhotos, stepping.foundFacesCount);
    nextSt = {
      ...nextSt,
      mobileSteppingStoneScanned: stepping.scannedPhotos,
      mobileRemainingOldPhotos: stepping.remainingOldPhotos,
    };
  }

  // [D-35] 첫날엔 '내 사진'만 조용히 확인받는다 (본인·가족 공통 동일 인물 3장 이상 단일 기준)
  const pending = summarizePassportPending();
  const hasSelfToAsk = pending.needsSelfPick || pending.selfPendingCount > 0;
  if (hasSelfToAsk) {
    markFirstOfferShown();
    return {
      text: buildPassportSelfOfferText(nickname),
      followUps: [PASSPORT_CHIP_OPEN_SELF, PASSPORT_CHIP_LATER],
      nextState: { ...nextSt, passportStep: 'done' },
    };
  }
  return {
    text: `${nickname}님, 기본 세팅은 다 끝났습니다. 이제 귀신검색에서 내 파일을 바로 찾아보실 수 있습니다.`,
    nextState: { ...nextSt, passportStep: 'skipped' },
  };
}

function buildPassportSelfOfferText(nickname: string): string {
  const who = nickname ? `${nickname}님` : '회원님';
  return `**시기별 얼굴 인식키 등록**\n사진에서 ${who}으로 보이는 얼굴을 찾았습니다. 확인해 보실까요?`;
}

function buildPassportFamilyOfferText(): string {
  return `**시기별 얼굴 인식키 등록**\n가족으로 보이는 사진도 등록할까요?`;
}

/** 얼굴 인식키 등록 직후 계정 동기화(명시적 동의 시에만 실제 업로드) */
function syncPassportAfterRegistration(): void {
  const store = useSaySeeStore.getState();
  const book = loadGhostPassportBook();
  const names = new Set<string>([
    ...(book.self ? [(book.self.realName || book.self.nickname || '').trim()] : []),
    ...book.members.map((m) => m.realName),
  ]);
  const named = (store.faceClusters || [])
    .filter((c) => c.registeredName && names.has(c.registeredName.trim()))
    .map((c) => ({ name: c.registeredName.trim(), seedVecPreview: c.seedVecPreview, avatarUrl: c.avatarUrl, cropUrl: c.cropUrl }));
  void pushGhostPassportsToCloud(
    secretaryOwnerEmail(),
    isMobileVoiceEnvironment() ? 'mobile' : 'pc',
    buildPassportExtrasFromClusters(named)
  );
}

function passportOfferWasLast(lastAssistantText: string): boolean {
  return /시기별\s*(?:다양한\s*)?(?:얼굴\s*인식키|여권사진)\s*등록/.test(lastAssistantText || '');
}

/**
 * [D-35] 얼굴 인식키 등록 명령 · 카드 선택지 즉시 처리
 *  - "얼굴 인식키 등록", "내 사진 등록", "가족 얼굴 등록하자" 등 → 왼쪽 등록 화면 즉시 오픈
 *  - 미연결·스캔 중·후보 없음 → 지어내지 않고 정직하게 안내
 *  - 카드의 [다음에 할게] → 조용히 물러남 (다음 사진 활동 때 다시)
 */
function resolvePassportCommandReply(
  raw: string,
  sourceTab: 'trash' | 'repair',
  lastAssistantText: string
): MonsterChatMessage | null {
  const text = (raw || '').trim();
  const nickname = (loadGhostSecretaryState().nickname || '').trim();
  const nickPrefix = nickname ? `${nickname}님, ` : '';
  const base = { role: 'assistant' as const, timestamp: nowTimeKo(), sourceTab };

  if (text === PASSPORT_CHIP_LATER && passportOfferWasLast(lastAssistantText)) {
    return {
      ...base,
      id: `secretary_passport_later_${Date.now()}`,
      text: `네, ${nickPrefix}다음에 사진 보실 때 다시 안내해 드릴게요.\n귀신검색에서 내 파일을 찾아보실 수 있습니다.`,
      followUpSuggestions: ['귀신검색으로 내 파일 찾아볼래'],
    };
  }

  // "갤러리에서 고를래", "사진 선택할게", "새로운 사진으로 변경할래" 또는 [📁 내 기기에서 사진 1장 고르기] 칩 클릭 시
  // LLM 환각 응답 없이 즉시 실제 OS 파일 탐색기 / 스마트폰 사진첩을 열고 왼쪽 여권 패널도 함께 표시
  if (isPassportDirectPickFollowUp(text, lastAssistantText)) {
    useSaySeeStore.getState().setDesktopTab('trash');
    openPassportRegistration('self', { forceManualOpen: true });
    markPassportPrompted();
    const openedNativeDialog = triggerGlobalPassportFileInputClick();
    return {
      ...base,
      id: `secretary_passport_file_pick_${Date.now()}`,
      text: openedNativeDialog
        ? `${nickPrefix}내 얼굴이 나온 사진 1장을 고를 수 있도록 **사진 선택 창**을 열어 드렸습니다! (창이 보이지 않으면 아래 버튼이나 왼쪽 얼굴 인식키 화면의 **[내 기기에서 사진 1장 직접 고르기]**를 눌러 주세요.)`
        : `${nickPrefix}왼쪽 얼굴 인식키 화면과 아래 버튼에 **[내 기기에서 사진 1장 고르기]**를 준비해 두었습니다. 버튼을 누르면 바로 내 폴더(갤러리)가 열립니다!`,
      followUpSuggestions: [PASSPORT_CHIP_PICK_FILE],
    };
  }

  const isExplicitChangeOrUploadAsk =
    /(?:얼굴\s*인식키|인식키|여권).*?(?:변경|바꾸|바꿔|바꿀|교체|새로|올릴|업로드|선택|고를)|(?:새로운|다른|새)\s*사진으로\s*(?:얼굴\s*인식키|인식키|여권)/i.test(text);

  let mode: PassportRegMode | null = null;
  if (
    text === PASSPORT_CHIP_OPEN_SELF ||
    text === '얼굴 인식키 확인하기' ||
    text === '여권사진 확인하기' ||
    text === '🪪 여권사진 확인하기'
  ) {
    mode = 'self';
  }
  else if (
    text === PASSPORT_CHIP_OPEN_FAMILY ||
    text === PASSPORT_CHIP_VIEW_FAMILY ||
    text === '👨‍👩‍👧 가족 사진도 등록할래'
  ) {
    mode = 'family';
  }
  else mode = matchPassportRegCommand(text);
  if (!mode) return null;

  const unavailable = passportUnavailableReason(mode, nickname, zCoreBridge.isConnected);
  if (unavailable) {
    const needsPcEngineAction =
      !zCoreBridge.isConnected && /PC\s*엔진|Z-코어|멀린\s*Z-코어/i.test(unavailable);
    return {
      ...base,
      id: `secretary_passport_unavailable_${Date.now()}`,
      text: unavailable,
      ...(needsPcEngineAction
        ? {
            followUpSuggestions: [
              'PC 엔진(Merlin_Z_Core.zip) 내려받기',
              '내 컴퓨터 연결 다시 확인',
            ],
          }
        : {}),
    };
  }

  useSaySeeStore.getState().setDesktopTab('trash');
  const { selfCluster: self, cuts: confirmedSelfCuts, regState: regSt } = getConfirmedSelfPassportView();
  const confirmedFamily = getConfirmedFamilyPassportViews(regSt);
  // 가족을 원해도 '나'를 아직 고르지 않았고 자동 3장 이상 후보가 있을 때는 내 얼굴부터 자연스럽게 고르게 하되,
  // 사용자가 명시적으로 가족 등록을 눌렀거나 내 얼굴이 이미 등록되어 있으면 가족 모드를 강제 오픈!
  const openMode: PassportRegMode = mode === 'family' && !self && confirmedSelfCuts.length === 0 ? 'self' : mode;
  const pending = summarizePassportPending(regSt);
  const qualifiedCandidates = rankFaceClusters(useSaySeeStore.getState().faceClusters || []);
  const hasRegisteredFamilyOnly = confirmedFamily.length > 0 && pending.familyPersonCount === 0;
  const familyFollowUpChip = hasRegisteredFamilyOnly ? PASSPORT_CHIP_VIEW_FAMILY : PASSPORT_CHIP_OPEN_FAMILY;

  // 1) 이미 내 얼굴 인식키가 등록된 상태에서 "얼굴 인식키 변경하고 싶어" / "얼굴 인식키 등록" 등을 말했을 때:
  //    단순히 "모두 등록되어 있습니다"로 닫지 않고 왼쪽 등록 패널을 강제 오픈 + 실제 사진 선택창 호출 버튼을 함께 제공!
  if (openMode === 'self' && (isExplicitChangeOrUploadAsk || (Boolean(self || confirmedSelfCuts.length > 0) && pending.selfPendingCount === 0))) {
    openPassportRegistration('self', { forceManualOpen: true });
    markPassportPrompted();
    if (isExplicitChangeOrUploadAsk) {
      triggerGlobalPassportFileInputClick();
    }
    const familyNamesSummary = confirmedFamily.map((f) => f.name).join('·');
    return {
      ...base,
      id: `secretary_passport_change_open_${Date.now()}`,
      text: isExplicitChangeOrUploadAsk
        ? `${nickPrefix}새 사진으로 얼굴 인식키를 추가·변경하실 수 있도록 **왼쪽 얼굴 인식키 화면**과 **사진 선택 창**을 열어 드렸습니다! 아래 버튼을 누르시면 언제든 내 폴더(갤러리)에서 사진 1장을 직접 고르실 수 있어요.`
        : hasRegisteredFamilyOnly
        ? `${nickPrefix}왼쪽에 내 얼굴 인식키 화면을 띄워 드렸습니다. 새 사진 1장을 직접 골라 추가·변경하거나, **[등록된 가족 얼굴 확인·추가]**를 눌러 등록해 둔 가족(${familyNamesSummary}) 얼굴 인식키를 확인하실 수 있어요.`
        : `${nickPrefix}왼쪽에 내 얼굴 인식키 화면을 띄워 드렸습니다. 새 사진 1장을 직접 골라 추가·변경하거나, **[가족 사진도 등록할래]**를 눌러 가족 얼굴 인식키를 등록하실 수 있어요.`,
      followUpSuggestions: [PASSPORT_CHIP_PICK_FILE, familyFollowUpChip],
    };
  }

  // 2) 내 사진이 0~2장뿐이라 자동 후보(3장 이상)가 0명인 PC에서 얼굴 인식키 등록을 요청했을 때:
  if (openMode === 'self' && !self && qualifiedCandidates.length === 0) {
    openPassportRegistration('self', { forceManualOpen: true });
    markPassportPrompted();
    return {
      ...base,
      id: `secretary_passport_manual_first_${Date.now()}`,
      text: `${nickPrefix}현재 기기에서 3장 이상 자동으로 묶인 얼굴 후보가 없어, **내 얼굴 사진 1장을 직접 골라 등록**하실 수 있도록 왼쪽 화면을 열어 드렸습니다. 아래 버튼을 눌러 사진 1장을 선택해 주세요!`,
      followUpSuggestions: [PASSPORT_CHIP_PICK_FILE, familyFollowUpChip],
    };
  }

  openPassportRegistration(openMode, { forceManualOpen: true });
  markPassportPrompted();
  const guide =
    openMode === 'self' && !self
      ? mode === 'family'
        ? `가족 등록 전에 ${nickname ? `${nickname}님` : '내'} 얼굴부터 왼쪽 화면에서 선택해 주세요. (원하는 사진이 없으면 아래 버튼으로 사진 1장을 직접 고를 수 있어요.)`
        : `왼쪽 화면에 띄워 드렸습니다. ${nickname ? `${nickname}님` : '내'} 얼굴을 선택하거나, 아래 버튼으로 내 사진 1장을 직접 골라 등록해 주세요.`
      : openMode === 'family'
      ? confirmedFamily.length > 0
        ? `왼쪽 화면에 등록된 가족 얼굴 인식키(${confirmedFamily.map((f) => f.name).join('·')}) 목록과 추가 등록 창을 띄워 드렸습니다.`
        : `왼쪽 화면에 가족 얼굴 인식키 등록 창을 띄워 드렸습니다. 자동 묶인 가족 얼굴에 이름을 적어 등록하거나, 이름을 입력하고 **[📁 사진 1장 직접 골라 가족 얼굴 인식키 등록]**을 눌러 바로 추가해 주세요!`
      : `왼쪽 화면에 띄워 드렸습니다. 아닌 사진만 제외하고 [등록]을 눌러주세요.`;
  return {
    ...base,
    id: `secretary_passport_open_${Date.now()}`,
    text: guide,
    followUpSuggestions: openMode === 'self' ? [PASSPORT_CHIP_PICK_FILE, familyFollowUpChip] : [PASSPORT_CHIP_OPEN_SELF],
  };
}

interface MonsterStandardChatColumnProps {
  sourceTab: 'trash' | 'repair';
  ghostScope?: 'secretary' | 'showroom' | 'page_dock';
  currentPageKey?: 'secretary' | 'showroom' | 'search' | 'shared' | 'sync' | 'work';
  isPreLaunchView?: boolean;
  onEnterWorkspace?: () => void;
  externalQueryTrigger?: { id: number; query: string } | null;
  onHealthRecordAdded: (record: DigitalHealthCheckRecord) => void;
  onJumpToSearch: (keyword: string) => void;
  onToast?: (msg: string) => void;
  onTriggerOsRepair?: (query: string) => void;
  onRepairSymptomDetected?: (query: string) => void;
  showWelcomeQuickCareActions?: boolean;
}

export const MonsterStandardChatColumn: React.FC<MonsterStandardChatColumnProps> = ({
  sourceTab,
  ghostScope = 'secretary',
  currentPageKey = 'secretary',
  isPreLaunchView = false,
  onEnterWorkspace,
  externalQueryTrigger,
  onHealthRecordAdded,
  onJumpToSearch,
  onToast,
  onTriggerOsRepair,
  onRepairSymptomDetected,
  showWelcomeQuickCareActions = false,
}) => {
  const [, setTick] = useState(0);
  const [inputText, setInputText] = useState('');
  const [isMicListening, setIsMicListening] = useState(false);
  const speechRecRef = useRef<any>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const latestTranscriptRef = useRef<string>('');
  const silenceAutoTimerRef = useRef<number>(0);
  const submittedOnceRef = useRef<boolean>(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lastHandledTriggerIdRef = useRef<number | null>(null);

  const isStoreAppMode = useSaySeeStore((s) => s.isStoreAppMode);
  const layout = useSaySeeStore((s) => s.layout);
  // PC 창을 좁게 줄였을 때도 음성/성우 UI가 절대 노출되지 않도록 실제 모바일 기기(UA/네이티브 앱)만 모바일로 판별
  const isMobileOrStore =
    Boolean(isStoreAppMode) || layout === 'mobile' || isMobileVoiceEnvironment();

  // [멀린님 확정 명세 ③] 추천 칩 그리드 전면 폐지 ➔ 입력창 내 '연한 색 1줄 롤링 플레이스홀더 10선 (3분 주기 + 재로그인 로테이션)'
  const activePlaceholderPool = isMobileOrStore
    ? MOBILE_CLEAN_ROLLING_PLACEHOLDERS_10
    : PC_MONSTER_ROLLING_PLACEHOLDERS_10;

  const [placeholderIndex, setPlaceholderIndex] = useState<number>(() =>
    getAndAdvanceSessionPlaceholderStartIndex(activePlaceholderPool.length)
  );
  const [careScheduleSummary, setCareScheduleSummary] = useState<string>(() =>
    formatCompactScheduleLabelKo(loadWeeklyCareSchedule())
  );
  const [careSettingsOpen, setCareSettingsOpen] = useState<boolean>(false);

  const openCareSettingsModal = useCallback(() => {
    setCareSettingsOpen(true);
  }, []);

  const closeCareSettingsModal = useCallback(() => {
    setCareSettingsOpen(false);
  }, []);

  const handleSavedCareSchedule = useCallback(
    (saved: { enabled: boolean }, summary: string) => {
      setCareScheduleSummary(summary);
      setCareSettingsOpen(false);
      onToast?.(
        saved.enabled
          ? `정기 손보기 일정이 '${summary}'(으)로 저장되었습니다.`
          : '정기 손보기가 꺼졌습니다.'
      );
    },
    [onToast]
  );
  const [awaitingNickname, setAwaitingNickname] = useState<boolean>(() => !loadGhostSecretaryState().nickname);
  const [welcomeChipsDismissed, setWelcomeChipsDismissed] = useState<boolean>(false);
  const [isZCoreLive, setIsZCoreLive] = useState<boolean>(zCoreBridge.isConnected);

  useEffect(() => {
    setIsZCoreLive(zCoreBridge.isConnected);
    return zCoreBridge.subscribe((conn) => setIsZCoreLive(conn));
  }, []);

  // [계정별 로컬 대화 세션 복원 & 계정 전환 격리]: 새로고침 시 직전 대화 즉시 복원(재타이핑 0ms)
  const currentHubEmail = useSaySeeStore((s) => s.merlinAuth?.email || '');
  useEffect(() => {
    syncSharedMonsterChatAccountScope(currentHubEmail);
    const curMsgs = getSharedMonsterChatState().messages;
    curMsgs.forEach((m) => {
      if (m.role !== 'user') completedSecretaryAnimIds.add(m.id);
    });
  }, [currentHubEmail]);

  // [0토큰 고객센터 확인 피드백 루프]: 접수해 둔 스튜디오 문의의 수정·답변 완료 여부를 비차단 조회해 알림 카드 주입
  useEffect(() => {
    if (ghostScope === 'showroom') return;
    const t = window.setTimeout(() => {
      checkStudioSupportFeedbackLoop().catch(() => {});
    }, 2500);
    return () => window.clearTimeout(t);
  }, [ghostScope]);

  // [v1.3 귀신비서 1관문] 첫 환영 말풍선: 별명 미등록 시 대본집 ask_nickname_first, 등록 시 별명 호칭 인사
  const pendingReturnShareRoom = useSaySeeStore((s) => s.pendingReturnShareRoom);
  const returnToSharedRoomAndOpenUpload = useSaySeeStore((s) => s.returnToSharedRoomAndOpenUpload);

  useEffect(() => {
    if (sourceTab !== 'trash') return;
    const refreshWelcomeForSecretary = () => {
      const t = buildWelcomeTurn(loadGhostSecretaryState(), isMobileOrStore);
      saveGhostSecretaryState(t.nextState);
      setAwaitingNickname(Boolean(t.nextState.awaitingNickname));
      setWelcomeChipsDismissed(false);
      setSharedMonsterMessages((prev) =>
        prev.map((m) => (m.id === 'monster_welcome_init' && prev.length === 1 ? { ...m, text: t.text } : m))
      );
      return t;
    };
    const turn = refreshWelcomeForSecretary();
    const onJumpRefresh = () => {
      refreshWelcomeForSecretary();
    };
    window.addEventListener('ghosti_jump_to_secretary', onJumpRefresh);
    const onProfileUpdated = () => {
      try {
        const synced = syncProfileNicknameFromHubEvent(localStorage.getItem('userNickname') || '');
        if (synced) setAwaitingNickname(false);
      } catch {
        /* ignore */
      }
    };
    window.addEventListener('merlinSessionExpired', onJumpRefresh);
    window.addEventListener('merlinLoggedIn', onJumpRefresh);
    window.addEventListener('ghostiSupabaseUserSynced', onJumpRefresh);
    window.addEventListener('profileUpdated', onProfileUpdated);

    // [Stage 1: 최초 1회 은행 보안프로그램 속도 저하 브리핑 & 1회성 동의 칩 (한 턴 연타 금지 · 호흡 분리)]
    if (
      !isMobileOrStore &&
      zCoreBridge.isConnected &&
      !turn.nextState.awaitingNickname &&
      !turn.nextState.consents?.bankSecurityAutoSleep &&
      !turn.nextState.bankSleepIntroShownAt
    ) {
      void fetch(getZCoreUrl('/api/care/security-services/status'))
        .then((r) => r.json())
        .catch(() => null)
        .then((secRes) => {
          if (!secRes || secRes.ok === false) return;
          const curSt = loadGhostSecretaryState();
          if (curSt.bankSleepIntroShownAt || curSt.consents?.bankSecurityAutoSleep) return;
          const activeCount = Math.max(0, Number(secRes?.activeCount ?? 0));
          const ramMb = Math.max(0, Number(secRes?.estimatedRamMb ?? 0));
          const nickLabel = curSt.nickname ? `${curSt.nickname}님, ` : '';
          saveGhostSecretaryState({
            ...curSt,
            bankSleepIntroShownAt: new Date().toISOString(),
          });
          const introText =
            activeCount > 0
              ? `${nickLabel}컴퓨터 백그라운드 상태를 확인해 보니, 현재 사용하지 않는 **은행·관공서 보안프로그램 ${activeCount}개(약 ${ramMb}MB)**가 메모리를 점유하고 있습니다.\n` +
                `이 프로그램들을 삭제하지 않고 **평소에는 잠재워 두었다가, 은행·홈택스 접속 시에만 다시 깨워드릴까요?**`
              : `${nickLabel}컴퓨터 백그라운드 상태를 확인해 보니 현재 실행 중인 은행·관공서 보안프로그램은 **0개**입니다.\n` +
                `앞으로도 은행·홈택스 접속 시에만 켜고 **평소에는 자동으로 잠재워 두도록 설정할까요?**`;
          setSharedMonsterMessages((prev) => {
            if (prev.some((m) => m.id.startsWith('secretary_bank_sleep_intro_'))) return prev;
            return [
              ...prev,
              {
                id: `secretary_bank_sleep_intro_${Date.now()}`,
                role: 'assistant',
                timestamp: nowTimeKo(),
                sourceTab: 'trash',
                text: introText,
                followUpSuggestions: [
                  '응, 앞으로 알아서 재우고 깨워줘',
                ],
              },
            ];
          });
        });
    }
    // 같은 계정의 다른 기기(PC ↔ 모바일)에서 등록한 여권(실명 + 128차원 얼굴 벡터)은 질문 없이 물밑에서 자동 동기화 및 로컬 사진첩 즉시 매칭
    void pullGhostPassportsFromCloud(secretaryOwnerEmail()).then((pulled) => {
      if (!pulled.ok) return;
      const cur = useSaySeeStore.getState();
      if (!cur.faceClusters || cur.faceClusters.length === 0) return;
      const reconciled = reconcileCloudPassportsWithFaceClusters(cur.faceClusters);
      if (reconciled.newlyMatchedNames.length === 0) return;
      const tagMap = new Map<string, string[]>();
      for (const fc of reconciled.clusters) {
        if (fc.excludedAsPasserby) continue;
        const namesForFc = Array.from(
          new Set([fc.registeredName, ...Object.values(fc.roomPersonas || {})].map((s) => (s || '').trim()).filter(Boolean))
        );
        if (namesForFc.length === 0) continue;
        const tagsForFc = namesForFc.map((n) => `#${n}`);
        for (const fName of fc.matchedPhotoFiles || []) {
          const prev = tagMap.get(fName) || [];
          tagMap.set(fName, Array.from(new Set([...prev, ...tagsForFc])));
        }
      }
      useSaySeeStore.setState({
        faceClusters: reconciled.clusters,
        photos: cur.photos.map((p) => {
          const extra = tagMap.get(p.name);
          return extra && extra.length > 0 ? { ...p, tags: Array.from(new Set([...p.tags, ...extra])) } : p;
        }),
      });
    });
    return () => {
      window.removeEventListener('ghosti_jump_to_secretary', onJumpRefresh);
      window.removeEventListener('merlinSessionExpired', onJumpRefresh);
      window.removeEventListener('merlinLoggedIn', onJumpRefresh);
      window.removeEventListener('ghostiSupabaseUserSynced', onJumpRefresh);
      window.removeEventListener('profileUpdated', onProfileUpdated);
    };
  }, [sourceTab, isMobileOrStore]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setPlaceholderIndex((prev) => (prev + 1) % activePlaceholderPool.length);
    }, PLACEHOLDER_ROLLING_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [activePlaceholderPool.length]);

  useEffect(() => {
    const onScheduleChange = () => {
      setCareScheduleSummary(formatCompactScheduleLabelKo(loadWeeklyCareSchedule()));
    };
    window.addEventListener('ghosti_weekly_care_updated', onScheduleChange);
    return () => window.removeEventListener('ghosti_weekly_care_updated', onScheduleChange);
  }, []);

  // 좌측 정리창 상단 [⏭️ 남은 사진 정리는 다음에] 클릭 시: 좌측 화면은 멈추고 우측 귀신비서는 즉시 다음 안내로 자연스럽게 진행
  useEffect(() => {
    if (sourceTab !== 'trash') return;
    const onDeferCleanupAndContinue = () => {
      const storeNow = useSaySeeStore.getState();
      const pendingShare = storeNow.pendingReturnShareRoom;
      const st = loadGhostSecretaryState();
      const nickPrefix = st.nickname ? `${st.nickname}님, ` : '';

      if (pendingShare) {
        setSharedMonsterMessages((prev) => [
          ...prev,
          {
            id: `secretary_continue_after_defer_${Date.now()}`,
            role: 'assistant',
            timestamp: nowTimeKo(),
            sourceTab: 'trash',
            text: `네, ${nickPrefix}남은 사진 정리 화면은 멈춰 두었습니다.\n아래 **[아까 보던 '${pendingShare.roomTitle}'으로 가서 내 사진 올리기]** 버튼을 눌러 사진방으로 돌아가실 수 있습니다.`,
          },
        ]);
        return;
      }

      if (st.passportStep !== 'done' && st.passportStep !== 'skipped' && st.passportStep !== 'naming') {
        const entry = buildPassportEntryTurn({ ...st, passportStep: undefined }, isMobileOrStore);
        const updatedState: GhostSecretaryState = { ...entry.nextState, questStep: 'done' };
        saveGhostSecretaryState(updatedState);
        if (entry.followUps) {
          setSharedMonsterMessages((prev) => [
            ...prev,
            {
              id: `secretary_continue_passport_${Date.now()}`,
              role: 'assistant',
              timestamp: nowTimeKo(),
              sourceTab: 'trash',
              text: `네, ${nickPrefix}남은 사진 정리 화면은 멈춰 두고 다음 안내로 넘어갈게요.\n\n${entry.text}`,
              followUpSuggestions: entry.followUps,
            },
          ]);
          return;
        }
      }

      saveGhostSecretaryState({ ...st, questStep: 'done' });
      setSharedMonsterMessages((prev) => [
        ...prev,
        {
          id: `secretary_continue_search_${Date.now()}`,
          role: 'assistant',
          timestamp: nowTimeKo(),
          sourceTab: 'trash',
          text: isMobileOrStore
            ? `네, ${nickPrefix}남은 사진 정리 화면은 멈춰 두고 다음 안내로 넘어갈게요.\n상단 **통합 검색창(또는 마이크)**에서 방금 불러온 사진·문서를 찾아보실 수 있습니다.`
            : `네, ${nickPrefix}남은 사진 정리 화면은 멈춰 두고 다음 안내로 넘어갈게요.\n**귀신검색**에서 방금 읽어둔 사진·문서를 찾아보실 수 있습니다.`,
          followUpSuggestions: isMobileOrStore
            ? ['맨 위 검색창으로 바로 찾아볼래']
            : [
                '귀신검색으로 내 파일 찾아볼래',
              ],
        },
      ]);
    };

    const onSamplePcStepChat = (ev: Event) => {
      const detail = (ev as CustomEvent<{ text?: string }>).detail;
      const msgText = detail?.text?.trim();
      if (!msgText) return;
      const isRestoreDone = msgText.includes('원상복구') || msgText.includes('복구됐어요');
      const extraRealHint =
        isRestoreDone && zCoreBridge.isConnected
          ? '\n\n현재 내 컴퓨터가 연결되어 있으니 아래 버튼으로 **실제 내 PC의 시작프로그램 목록**도 점검해 보실 수 있습니다.'
          : '';
      setSharedMonsterMessages((prev) => [
        ...prev,
        {
          id: `secretary_sample_pc_${Date.now()}`,
          role: 'assistant',
          timestamp: nowTimeKo(),
          sourceTab: 'trash',
          text: `${msgText}${extraRealHint}`,
          followUpSuggestions:
            isRestoreDone && zCoreBridge.isConnected
              ? [
                  '부팅할 때 켜지는 시작프로그램 목록도 보여줘',
                  '컴퓨터 켜둔 지 얼마나 지났는지 부팅 경과 시간 진단해줘',
                  '내 PC 사양이랑 남은 용량 진단해줘',
                ]
              : undefined,
        },
      ]);
    };

    const onPhotoAuditSummary = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          total?: number;
          candidates?: number;
          dupPhotos?: number;
          dupSets?: number;
          blurry?: number;
          memoScreen?: number;
          remainingOldPhotos?: number;
        }>
      ).detail;
      if (!detail) return;
      const storeSnap = useSaySeeStore.getState();
      const ssot = computeLocalPhotoCleanupSummary(storeSnap.photos || [], storeSnap.duplicateGroups || [], {
        isDesktopWebMode: !isMobileOrStore,
        zConnected: zCoreBridge.isConnected,
      });
      const total = Number(detail.total ?? ssot.totalLocalPhotoCount);
      const candidates = Number(detail.candidates ?? ssot.totalCandidateCount);
      const dupPhotos = Number(detail.dupPhotos ?? ssot.dupPhotoCount);
      const dupSets = Number(detail.dupSets ?? ssot.dupSetCount);
      const blurry = Number(detail.blurry ?? ssot.blurryCount);
      const memoScreen = Number(detail.memoScreen ?? ssot.memoAndScreenCount);
      const remainingOldPhotos = Number(detail.remainingOldPhotos ?? 0);
      const st = loadGhostSecretaryState();
      const nickPrefix = st.nickname ? `${st.nickname}님, ` : '';
      const paneLabel = isMobileOrStore ? '아래 정리 화면에서' : '왼쪽 정리 화면에서';
      const text =
        candidates === 0 && dupSets === 0 && blurry === 0 && memoScreen === 0
          ? `${nickPrefix}사진 전체 ${total}장을 확인했습니다. 정리할 중복·연사·캡처·흔들림 후보가 없습니다(0장).`
          : `${nickPrefix}사진 전체 ${total}장 중 **정리 후보 ${candidates}장** 분류가 완료되었습니다.\n` +
            `• 중복·연사: ${dupPhotos}장 (${dupSets}세트)\n` +
            `• 메모·캡처: ${memoScreen}장\n` +
            `• 흔들림·오촬영: ${blurry}장\n` +
            `\n임의로 삭제하지 않습니다. ${paneLabel} 직접 확인하시고 정리 여부를 선택해 주세요.`;

      const storeNow = useSaySeeStore.getState();
      const allowPcBridge =
        isMobileOrStore && (!storeNow.isStoreAppMode || storeNow.enablePcGuideShareButton);
      const pcBridgeTail = allowPcBridge
        ? `\n\n집이나 회사 PC에서도 내 파일·사진을 찾으시려면 아래 버튼으로 카카오톡(나에게 보내기)에 PC 실행 링크를 저장해 두실 수 있습니다.`
        : '';

      for (const prevMsg of getSharedMonsterChatState().messages) {
        if (prevMsg.role !== 'user') {
          completedSecretaryAnimIds.add(prevMsg.id);
        }
      }

      const auditMsgId = `secretary_photo_audit_${Date.now()}`;
      completedSecretaryAnimIds.add(auditMsgId);

      const nextBubbles: MonsterChatMessage[] = [
        {
          id: auditMsgId,
          role: 'assistant',
          timestamp: nowTimeKo(),
          sourceTab: 'trash',
          text: `${text}${pcBridgeTail}`,
          showMobileToPcBridgeButton: allowPcBridge,
          followUpSuggestions: isMobileOrStore
            ? ['맨 위 검색창으로 방금 불러온 사진 찾아볼래']
            : undefined,
        },
      ];

      if (isMobileOrStore && remainingOldPhotos > 0 && !st.mobileRemainingScanChoice) {
        // [2026-11-27 멀린님 확정: 불필요한 질문 0회 · 무소음 유휴/충전 자동 확장 인덱싱]
        // 유저에게 "30분 뒤 vs 저녁"을 묻지 않고, 충전 중이거나 유휴 시 조용히 백그라운드에서 자동 확장 스캔합니다.
        saveGhostSecretaryState({ ...st, mobileRemainingScanChoice: 'now_30min' });
        const scheduleQuietExtendedScan = async () => {
          let delayMs = 12000;
          try {
            const navAny = navigator as Navigator & {
              getBattery?: () => Promise<{ charging?: boolean; level?: number }>;
            };
            if (typeof navAny.getBattery === 'function') {
              const bat = await navAny.getBattery();
              // 배터리 20% 미만 비충전 상태면 배터리 보호를 위해 이번 세션 확장 스캔을 보류
              if (bat && !bat.charging && typeof bat.level === 'number' && bat.level < 0.2) {
                return;
              }
              delayMs = bat?.charging ? 4000 : 12000;
            }
          } catch {
            /* ignore */
          }
          window.setTimeout(() => {
            if (document.visibilityState === 'visible') {
              void useSaySeeStore
                .getState()
                .syncMobileNativeGalleryAuto({ promptPermission: false, maxTargetCount: 2500 });
            }
          }, delayMs);
        };
        void scheduleQuietExtendedScan();
      }

      setSharedMonsterMessages((prev) => [...prev, ...nextBubbles]);
      window.setTimeout(() => {
        const el = scrollContainerRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      }, 60);
    };

    window.addEventListener('ghosti_defer_photo_cleanup_and_continue', onDeferCleanupAndContinue);
    window.addEventListener('ghosti_sample_pc_step_chat', onSamplePcStepChat);
    window.addEventListener('ghosti_photo_audit_summary', onPhotoAuditSummary);
    return () => {
      window.removeEventListener('ghosti_defer_photo_cleanup_and_continue', onDeferCleanupAndContinue);
      window.removeEventListener('ghosti_sample_pc_step_chat', onSamplePcStepChat);
      window.removeEventListener('ghosti_photo_audit_summary', onPhotoAuditSummary);
    };
  }, [sourceTab, isMobileOrStore]);

  // [D-35] 🪪 여권 조용한 등록: ① 내 사진 등록 완료 → 가족 질문(따로) ② 얼굴 인덱싱 완료 시 비서 먼저 제안 ③ 사진 활동 직후 1회 질문
  const faceClusterCount = useSaySeeStore((s) => s.faceClusters.length);
  useEffect(() => {
    if (sourceTab !== 'trash') return;
    const pushOnce = (idPrefix: string, msg: Omit<MonsterChatMessage, 'id' | 'role' | 'timestamp' | 'sourceTab'>) => {
      setSharedMonsterMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last?.id.startsWith(idPrefix) && Date.now() - Number(last.id.split('_').pop() || 0) < 3000) return prev;
        return [
          ...prev,
          { id: `${idPrefix}${Date.now()}`, role: 'assistant', timestamp: nowTimeKo(), sourceTab: 'trash', ...msg },
        ];
      });
    };

    const onRegDone = (e: Event) => {
      const detail = (e as CustomEvent<{ mode?: PassportRegMode; registered?: number; dismissedCount?: number; names?: string[] }>).detail;
      const mode = detail?.mode;
      const registered = Number(detail?.registered || 0);
      const dismissedCount = Number(detail?.dismissedCount || 0);
      syncPassportAfterRegistration();
      if (registered <= 0) {
        if (dismissedCount > 0) {
          pushOnce('secretary_passport_dismissed_', { text: '선택하신 얼굴을 후보에서 제외했습니다.' });
        }
        return;
      }
      if (mode === 'self') {
        const hasFamily = familyCandidates().length > 0;
        if (hasFamily) {
          pushOnce('secretary_passport_family_offer_', {
            text: `등록이 완료되었습니다.\n\n${buildPassportFamilyOfferText()}`,
            followUpSuggestions: [PASSPORT_CHIP_OPEN_FAMILY, PASSPORT_CHIP_LATER],
          });
        } else {
          pushOnce('secretary_passport_done_', { text: '등록이 완료되었습니다.' });
        }
        // 모바일 단독: 1차 얼굴 인식키 등록 직후 남은 옛날 사진 스캔 시점 선택권 + PC 연결 브릿지 (기존 v1.3 흐름 유지)
        if (isMobileOrStore) {
          const st = loadGhostSecretaryState();
          if (st.nickname && !st.mobileRemainingScanChoice) {
            const remainingPhotos =
              st.mobileRemainingOldPhotos ??
              Math.max(0, (useSaySeeStore.getState().photos || []).length - (st.mobileSteppingStoneScanned || 100));
            const choicePrompt = buildMobileRemainingPhotosChoicePrompt(st.nickname, remainingPhotos);
            if (choicePrompt) {
              pushOnce('secretary_mobile_remaining_', {
                text: choicePrompt.text,
                followUpSuggestions: choicePrompt.followUps,
              });
            }
          }
          const pcBridge = buildMobileToPcBridgePrompt(st.nickname);
          pushOnce('secretary_mobile_pc_bridge_', { text: pcBridge.text, showMobileToPcBridgeButton: true });
        }
      } else {
        const detail =
          (
            e as CustomEvent<{
              registered?: number;
              mergedCount?: number;
              mergedNames?: string[];
              dismissedCount?: number;
              names?: string[];
            }>
          ).detail || {};
        const names = detail.names || [];
        const mergedNames = detail.mergedNames || [];
        if (names[0]) {
          const joinedNames = names.join('·');
          pushOnce('secretary_passport_done_', {
            text: `가족 얼굴 인식키(${joinedNames}) 등록이 완료되었습니다. 왼쪽 등록 목록에서 바로 확인하실 수 있고, 귀신검색창에서 "${names[0]}" 이름으로 사진을 바로 찾아보실 수 있습니다.`,
            followUpSuggestions: [PASSPORT_CHIP_VIEW_FAMILY],
          });
        } else if ((detail.mergedCount || 0) > 0) {
          const targetLabel = mergedNames[0] ? `${mergedNames[0]}님 ` : '';
          pushOnce('secretary_passport_done_', {
            text: `선글라스·모자 등으로 따로 떴던 사진을 ${targetLabel}원래 얼굴 인식키에 하나로 합쳐 두었습니다. 왼쪽 [나와 가족·지인 얼굴 인식키] 탭에서 바로 확인하실 수 있어요.`,
            followUpSuggestions: [PASSPORT_CHIP_VIEW_FAMILY],
          });
        } else if ((detail.dismissedCount || 0) > 0 && (detail.registered || 0) === 0) {
          pushOnce('secretary_passport_done_', {
            text: '제외하신 얼굴은 앞으로 다시 묻지 않도록 반영했습니다.',
          });
        } else {
          pushOnce('secretary_passport_done_', {
            text: '등록이 완료되었습니다.',
          });
        }
      }
    };

    const fulfillUserWaitIfReady = (isScanFinished: boolean): boolean => {
      const waited = peekQueuedUserPassportWait();
      if (!waited) return false;
      if (!isScanFinished && isOnDeviceFaceScanRunning()) return false;

      const curStore = useSaySeeStore.getState();
      const qualified = rankFaceClusters(curStore.faceClusters || [], 12, PASSPORT_MIN_FACE_PHOTOS_FOR_ASK);
      const nick = (waited.nickname || loadGhostSecretaryState().nickname || '').trim();
      const nickPrefix = nick ? `${nick}님, ` : '';

      if (qualified.length > 0) {
        consumeQueuedUserPassportWait();
        const regSt = loadPassportRegState();
        const self = findSelfCluster(regSt);
        const openMode: PassportRegMode = waited.mode === 'family' && !self ? 'self' : waited.mode;
        const pending = summarizePassportPending(regSt);
        const hasRealName = Boolean((loadGhostPassportBook().self?.realName || '').trim());
        const nothingForSelf = openMode === 'self' && self && pending.selfPendingCount === 0 && hasRealName;

        if (nothingForSelf) {
          if (familyCandidates(regSt).length > 0) {
            pushOnce('secretary_passport_fulfilled_', {
              text: `${nickPrefix}얼굴을 다 찾았어요! 내 얼굴 인식키는 이미 등록되어 있어서 가족 얼굴 등록 안내를 드릴게요.\n\n${buildPassportFamilyOfferText()}`,
              followUpSuggestions: [PASSPORT_CHIP_OPEN_FAMILY, PASSPORT_CHIP_LATER],
            });
          } else {
            pushOnce('secretary_passport_fulfilled_', {
              text: `${nickPrefix}얼굴을 다 찾았어요! 지금 찾은 사진은 이미 모두 얼굴 인식키에 등록되어 있습니다.`,
            });
          }
          return true;
        }
        if (openMode === 'family' && familyCandidates(regSt).length === 0) {
          pushOnce('secretary_passport_fulfilled_', {
            text: `${nickPrefix}얼굴을 다 찾았어요! 지금은 새로 등록할 가족 얼굴이 없어요. 새 사진이 들어오면 다시 찾아볼게요!`,
          });
          return true;
        }

        openPassportRegistration(openMode);
        markPassportPrompted();
        const guide =
          openMode === 'self' && !self
            ? waited.mode === 'family'
              ? `${nickPrefix}얼굴을 다 찾았어요! 가족 등록 전에 ${nick ? `${nick}님` : '내'} 얼굴부터 왼쪽 화면에서 선택해 주세요.`
              : `${nickPrefix}얼굴을 다 찾았어요! 왼쪽 화면에 띄워 드렸으니 ${nick ? `${nick}님` : '내'} 얼굴을 선택해 주세요.`
            : `${nickPrefix}얼굴을 다 찾았어요! 왼쪽 화면에 띄워 드렸으니 아닌 사진만 제외하고 [등록]을 눌러주세요.`;
        pushOnce('secretary_passport_fulfilled_', { text: guide });
        return true;
      }

      if (isScanFinished && (curStore.photos || []).length > 0) {
        consumeQueuedUserPassportWait();
        pushOnce('secretary_passport_fulfilled_', {
          text: `${nickPrefix}사진을 모두 살펴봤지만 같은 분이 3장 이상 나온 인물 사진을 아직 찾지 못했어요. 새 사진이 들어오면 자동으로 찾아둘게요!`,
        });
        return true;
      }
      return false;
    };

    const onRegState = () => {
      // 비로그인 초대 링크 열람 모드이거나 데스크톱 PC 엔진 미연결·미동의 상태에서는 얼굴 인식키 사진 등록을 선제 안내하지 않음
      const curStoreForPassport = useSaySeeStore.getState();
      if (
        curStoreForPassport.isGuestPreviewMode ||
        (!isMobileOrStore && (!zCoreBridge.isConnected || !hasActiveGhostiLoginSession()))
      ) {
        return;
      }

      // 유저가 '얼굴 인식키 등록'을 먼저 입력해 '다 찾으면 바로 알려드릴게요!'라고 약속한 대기 요청이 있으면 최우선 이행
      if (fulfillUserWaitIfReady(false)) return;

      // [멀린님 확정 UX 가드]:
      // 1) PC 손보기·보안앱·사진 정리 결과/승인 화면을 보고 결정 중인 흐름에는 절대 얼굴 인식키 권유를 끼워 넣지 않는다.
      // 2) 최소 1회 실제 효용 체험(PC 손보기 완료·귀신검색 실행·사진 정리 실행)을 하기 전에는 먼저 등록을 재촉하지 않는다.
      const recentMsgs = getSharedMonsterChatState().messages;
      const lastRecentMsg = recentMsgs[recentMsgs.length - 1];
      const hasPendingOrActiveCareWork = recentMsgs.slice(-4).some(
        (m) =>
          m &&
          m.role === 'assistant' &&
          (m.cardKind === 'DEEP_UNINSTALL_GATE' ||
            m.cardKind === 'CLEANUP_PREVIEW_GATE' ||
            m.cardKind === 'DESKTOP_SHORTCUT_GATE' ||
            m.cardKind === 'BOOT_CARE_PREVIEW_GATE' ||
            m.cardKind === 'AGENT_CARE_BATCH_CARD' ||
            m.cardKind === 'SECURITY_SLEEP_RESULT_CARD' ||
            m.cardKind === 'INSTALLED_APPS_CARD' ||
            m.cardKind === 'STARTUP_MANAGER_CARD' ||
            m.cardKind === 'DEFENDER_GUARD_CARD')
      );
      if (hasPendingOrActiveCareWork || (lastRecentMsg && lastRecentMsg.role === 'user')) {
        return;
      }
      const hasExperiencedAnyValue =
        Boolean(curStoreForPassport.hasExecutedUserSearch) ||
        (curStoreForPassport.photos || []).some((p) => p.quarantined) ||
        recentMsgs.some((m) => Boolean(m?.healthRecordIssued));
      if (!hasExperiencedAnyValue) {
        return;
      }

      // [D-35] ① 최소 1회 효용 체험 완료 & 작업 공백 시에만 조용히 1회 제안 (세션당 1회).
      const regSt = loadPassportRegState();
      const offeredThisSession = (() => {
        try {
          return sessionStorage.getItem('ghosti_passport_offered_this_session') === '1';
        } catch {
          return false;
        }
      })();
      const selfActive = findSelfCluster(regSt);
      if ((!regSt.firstOfferShown || !selfActive) && !offeredThisSession) {
        const pending = summarizePassportPending(regSt);
        const hasSelfToAsk = pending.needsSelfPick || pending.selfPendingCount > 0;
        if (hasSelfToAsk) {
          markFirstOfferShown();
          try {
            sessionStorage.setItem('ghosti_passport_offered_this_session', '1');
          } catch {
            /* ignore */
          }
          pushOnce('secretary_passport_first_offer_', {
            text: buildPassportSelfOfferText(loadGhostSecretaryState().nickname || ''),
            followUpSuggestions: [PASSPORT_CHIP_OPEN_SELF, PASSPORT_CHIP_LATER],
          });
          return;
        }
      }
      const mode = passportPromptForActivity();
      if (!mode) return;
      markPassportPrompted();
      pushOnce('secretary_passport_activity_offer_', {
        text:
          mode === 'self'
            ? buildPassportSelfOfferText(loadGhostSecretaryState().nickname || '')
            : buildPassportFamilyOfferText(),
        followUpSuggestions: [mode === 'self' ? PASSPORT_CHIP_OPEN_SELF : PASSPORT_CHIP_OPEN_FAMILY, PASSPORT_CHIP_LATER],
      });
    };

    const onScanFinished = () => {
      fulfillUserWaitIfReady(true);
    };

    const onManualPassportUpload = (ev: Event) => {
      const detail = (ev as CustomEvent<PassportManualUploadEventDetail>).detail;
      if (!detail || detail.phase === 'busy') return;
      if (detail.phase === 'done' && detail.ok) {
        syncPassportAfterRegistration();
        pushOnce('secretary_passport_manual_done_', {
          text: `✅ ${detail.message || '선택하신 사진으로 내 얼굴 인식키 등록·변경을 완료했어요!'}`,
          followUpSuggestions:
            familyCandidates().length > 0 ? [PASSPORT_CHIP_OPEN_FAMILY] : undefined,
        });
      } else if (detail.phase === 'error') {
        pushOnce('secretary_passport_manual_err_', {
          text: detail.message || '선택하신 사진에서 얼굴을 찾지 못했어요. 얼굴이 잘 나온 다른 사진 1장을 골라 주세요.',
          followUpSuggestions: [PASSPORT_CHIP_PICK_FILE],
        });
      }
    };

    window.addEventListener(PASSPORT_REG_DONE_EVENT, onRegDone);
    window.addEventListener(PASSPORT_REG_STATE_EVENT, onRegState);
    window.addEventListener(PASSPORT_SCAN_FINISHED_EVENT, onScanFinished);
    window.addEventListener(PASSPORT_MANUAL_UPLOAD_EVENT, onManualPassportUpload);
    // 다른 화면에서 사진 활동이 있었거나 얼굴 클러스터가 막 준비되었다면 즉시 1회 묻는다
    onRegState();
    return () => {
      window.removeEventListener(PASSPORT_REG_DONE_EVENT, onRegDone);
      window.removeEventListener(PASSPORT_REG_STATE_EVENT, onRegState);
      window.removeEventListener(PASSPORT_SCAN_FINISHED_EVENT, onScanFinished);
      window.removeEventListener(PASSPORT_MANUAL_UPLOAD_EVENT, onManualPassportUpload);
    };
  }, [sourceTab, isMobileOrStore, faceClusterCount]);
  useEffect(() => {
    let cancelled = false;
    const runProactiveCheck = async () => {
      if (cancelled) return;
      // [v1.3] 전사 단일 웹 알림 = 귀신비서 채팅 노크 (대답할 때까지 하루 1회만)
      const curStoreForCare = useSaySeeStore.getState();
      const mobileSumForCare = isMobileOrStore
        ? computeLocalPhotoCleanupSummary(
            curStoreForCare.photos || [],
            curStoreForCare.duplicateGroups || [],
            { isRealDeviceModeOverride: true }
          )
        : undefined;
      const briefing = await evaluateDualProactiveCareEngine({
        isStoreAppMode: isMobileOrStore,
        mobilePhotoSummary: mobileSumForCare
          ? {
              totalLocalPhotoCount: mobileSumForCare.totalLocalPhotoCount,
              totalCandidateCount: mobileSumForCare.totalCandidateCount,
              dupPhotoCount: mobileSumForCare.dupPhotoCount,
              memoAndScreenCount: mobileSumForCare.memoAndScreenCount,
              blurryCount: mobileSumForCare.blurryCount,
              totalCandidateBytes: mobileSumForCare.totalCandidateBytes,
            }
          : undefined,
      });
      if (!briefing || cancelled) return;
      // Track A(20% 실시간 과부하 10분 지속)는 정기 노크와 별개로 즉시 안내하되, 이미 미실행 브리핑 카드가 있으면 중복 방지
      if (briefing.triggerType !== 'TRACK_A_20PCT_OVERLOAD' && !canKnockToday(loadGhostSecretaryState())) return;
      saveGhostSecretaryState({ ...loadGhostSecretaryState(), lastKnockDate: todayKey() });
      setSharedMonsterMessages((prev) => {
        if (prev.some((m) => m.cardKind === 'WEEKLY_CARE_BRIEFING' && !m.proactiveCareBriefing?.executed)) {
          return prev;
        }
        const proactiveMsg: MonsterChatMessage = {
          id: `proactive_care_${Date.now()}`,
          role: 'assistant',
          timestamp: new Date().toLocaleTimeString('ko-KR', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
          sourceTab,
          text: `[${briefing.badgeLabel}]\n• ${briefing.headlineLine1}\n• ${briefing.schedulePromptLine2}`,
          cardKind: 'WEEKLY_CARE_BRIEFING',
          proactiveCareBriefing: briefing,
          followUpSuggestions: [
            '응, 지금 바로 손봐줘',
            '정기 검진 요일 금요일 오후 4시로 바꿔줘',
          ],
        };
        return [...prev, proactiveMsg];
      });
    };

    // 첫 진입 2.5초 후 1회 점검 + 이후 60초마다 슬라이딩 윈도우(10분 지속 조건) 점검 (백그라운드 탭 숨김 상태에서는 크롬 리소스 절약)
    const initTimer = window.setTimeout(() => void runProactiveCheck(), 2500);
    const pollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void runProactiveCheck();
    }, 60_000);
    // [모바일 남은 옛날 사진 '저녁에 쉴 때 조용히 해줘' 재진입 자동 기동]
    let eveningTimer: number | undefined;
    if (isMobileOrStore) {
      try {
        if (
          localStorage.getItem('ghosti_mobile_evening_scan_pending') === '1' &&
          new Date().getHours() >= 20
        ) {
          localStorage.removeItem('ghosti_mobile_evening_scan_pending');
          eveningTimer = window.setTimeout(() => {
            void useSaySeeStore
              .getState()
              .syncMobileNativeGalleryAuto({ promptPermission: false, maxTargetCount: 2500 });
          }, 4000);
        }
      } catch {
        /* ignore */
      }
    }
    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      window.clearInterval(pollTimer);
      if (eveningTimer) window.clearTimeout(eveningTimer);
    };
  }, [isMobileOrStore, sourceTab]);

  useEffect(() => {
    return subscribeSharedMonsterChat(() => {
      setTick((t) => t + 1);
    });
  }, []);

  const shared = getSharedMonsterChatState();
  const { messages, literacyLevel, ttsEnabled, busy } = shared;

  const lastAutoProjectedCardMsgIdRef = useRef<string>('');
  useEffect(() => {
    if (isMobileOrStore || sourceTab !== 'trash') return;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (!m || m.role === 'user') continue;
      const targetTab = resolveStageProjectionSubTab(m.cardKind, Boolean(m.healthRecordIssued));
      if (targetTab) {
        if (lastAutoProjectedCardMsgIdRef.current !== m.id) {
          lastAutoProjectedCardMsgIdRef.current = m.id;
          focusProjectedSecretaryCard(m.id, targetTab);
        }
        break;
      }
    }
  }, [messages, isMobileOrStore, sourceTab]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, busy]);

  /**
   * [멀린님 확정 명세 ④ — 음성 입출력(TTS) 엄격 미러링 & 사전 승낙 원칙]
   * - PC 환경: 음성 모드 없음 (100% 무음 텍스트 전용)
   * - 모바일 환경:
   *   1) 유저가 음성(마이크, inputMode === 'voice')으로 말했을 때만 ➔ 성우 음성(TTS) + 텍스트 응답
   *   2) 유저가 채팅(타자, inputMode === 'text')으로 입력했을 때 ➔ 똑같이 채팅(무음 텍스트)으로만 응답!
   *      (단, 따라 해야 하는 설정 가이드인 경우 MonsterInteractiveCards에서 [🔊 음성으로 안내받기] 사전 승낙 버튼 노출)
   */
  const activeChoiceSticksRef = useRef<Array<{ label: string; query: string }>>([]);

  const handleSend = async (
    overrideQuery?: string,
    inputMode: 'text' | 'voice' = 'text',
    sendOpts?: { skipUserBubble?: boolean }
  ) => {
    let raw = (overrideQuery ?? inputText).trim();
    if (!raw || getSharedMonsterChatState().busy) return;
    if (overrideQuery) {
      resetOffTopicGuard();
    } else {
      setInputText('');
    }

    // 유저가 숫자만 입력("1", "2", "3", "1번" 등)해도 현재 떠 있는 선택 스틱 자동 선택·실행
    const numPickMatch = raw.match(/^([1-9])\s*번?$/);
    if (numPickMatch && activeChoiceSticksRef.current.length > 0) {
      const picked = activeChoiceSticksRef.current[Number(numPickMatch[1]) - 1];
      if (picked) {
        raw = picked.query;
      }
    }

    // [온보딩 출시 후 스틱 클릭 ➔ 본 앱으로 데리고 이동 + 직전 대화 자동 이어가기]
    if (ghostScope === 'showroom' && raw === '🚀 본 앱으로 가서 바로 해보기') {
      const prevMsgs = getSharedMonsterChatState().messages;
      const lastUserMsg = [...prevMsgs].reverse().find((m) => m.role === 'user');
      const carryQuery = (lastUserMsg?.text || '').trim();
      if (typeof window !== 'undefined' && carryQuery) {
        (window as unknown as { __ghostiPendingJumpUtterance?: { query: string; ts: number } }).__ghostiPendingJumpUtterance = {
          query: carryQuery,
          ts: Date.now(),
        };
      }
      if (onEnterWorkspace) {
        onEnterWorkspace();
      } else if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ghosti:teleport-to-workspace'));
      }
      return;
    }

    // 새 답변/선택이 올라오면 이전 선택 스틱들은 즉시 사라지게 정리
    setWelcomeChipsDismissed(true);
    activeChoiceSticksRef.current = [];
    setSharedMonsterMessages((prev) =>
      prev.map((m) =>
        m.followUpSuggestions && m.followUpSuggestions.length > 0
          ? { ...m, followUpSuggestions: [] }
          : m
      )
    );

    // 새 질문을 보낼 때 아직 순차 등장 중이던 이전 귀신비서 말풍선은 즉시 완료 처리하여 다음 답변이 가려지지 않게 보장
    for (const m of getSharedMonsterChatState().messages) {
      if (m.role !== 'user') {
        completedSecretaryAnimIds.add(m.id);
      }
    }

    if (!sendOpts?.skipUserBubble) {
      const userMsg: MonsterChatMessage = {
        id: `user_${Date.now()}`,
        role: 'user',
        timestamp: new Date().toLocaleTimeString('ko-KR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        text: raw,
        sourceTab,
      };
      setSharedMonsterMessages((prev) => [...prev, userMsg]);
    }
    setSharedMonsterBusy(true);

    // [2026-12-03 멀린님 확정 — 고스티 3단 권한 분리 & 데리고 점핑 대화 인계(Seamless Jump)]
    const isSecretaryActionUtterance =
      /손\s*봐|손보기|느려|속도\s*(?:점검|진단|높이)|보안\s*앱|보안\s*프로그램|광고\s*앱|악성\s*앱|절전|캐시\s*(?:정리|비워|삭제)|묵은\s*앱|안\s*쓰는\s*앱|바탕\s*화면\s*(?:정리|정돈)|시작\s*프로그램|삭제\s*해\s*줘|제거\s*해\s*줘|사진\s*(?:정리|정돈|청소|중복|연사|흐린)|얼굴\s*인식키|인물\s*인식키|가족\s*얼굴|내\s*얼굴\s*등록|복원\s*기록|되돌리/i.test(
        raw
      );

    // 1) 온보딩 체험관(showroom): 엔진이 설치돼 있어도 실제 OS/사진/얼굴 작업 100% 하드 차단 — 가이드 전용!
    if (ghostScope === 'showroom' && isSecretaryActionUtterance) {
      const showroomReply: MonsterChatMessage = {
        id: `monster_showroom_guard_${Date.now()}`,
        role: 'assistant',
        timestamp: new Date().toLocaleTimeString('ko-KR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        text: isPreLaunchView
          ? '여기는 귀신같이 기능을 미리 둘러보는 온보딩 체험관이에요! 😊\n실제 내 PC 손보기·사진 정리·얼굴 인식키 등록은 정식 출시 후 본 앱에서 바로 해드릴 수 있어요. 지금은 화면의 샘플 체험을 먼저 구경해 보세요!'
          : '여기는 기능을 미리 구경하는 체험관이에요! 😊\n실제 작업은 본 앱으로 제가 데리고 가서 바로 이어서 해드릴게요.',
        sourceTab,
        followUpSuggestions: isPreLaunchView ? [] : ['🚀 본 앱으로 가서 바로 해보기'],
      };
      setSharedMonsterMessages((prev) => [...prev, showroomReply]);
      setSharedMonsterBusy(false);
      return;
    }

    // 2) 본진 2~5번 도킹 고스티(page_dock): 자기 페이지 범위 밖(1. 귀신비서 소관) 요청은
    //    제자리에서 처리하지 않고, 귀신이 유저를 해당 화면으로 데리고 자동 점핑한 뒤 대화를 그대로 이어감!
    if (ghostScope === 'page_dock' && currentPageKey !== 'secretary' && isSecretaryActionUtterance) {
      const targetSubTab = /얼굴\s*인식키|인물\s*인식키|가족\s*얼굴|내\s*얼굴/.test(raw)
        ? 'passport'
        : /복원\s*기록|되돌리/.test(raw)
        ? 'restore'
        : /사진\s*(?:정리|정돈|청소|중복|연사|흐린)/.test(raw)
        ? 'photo'
        : 'care';
      const targetLabel =
        targetSubTab === 'passport'
          ? '나와 가족·지인 얼굴 인식키'
          : targetSubTab === 'restore'
          ? '복원 · 되돌리기'
          : targetSubTab === 'photo'
          ? '사진 정리'
          : 'PC 손보기';
      const escortMsg: MonsterChatMessage = {
        id: `monster_escort_${Date.now()}`,
        role: 'assistant',
        timestamp: new Date().toLocaleTimeString('ko-KR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        text: `네! [${targetLabel}] 화면으로 바로 모시고 갈게요. 도착해서 이어서 바로 해드릴게요 👻`,
        sourceTab,
      };
      setSharedMonsterMessages((prev) => [...prev, escortMsg]);
      setSharedMonsterBusy(false);
      if (typeof window !== 'undefined') {
        (window as unknown as { __ghostiPendingJumpUtterance?: { query: string; subTab?: string; ts: number } }).__ghostiPendingJumpUtterance = {
          query: raw,
          subTab: targetSubTab,
          ts: Date.now(),
        };
        window.setTimeout(() => {
          const st = useSaySeeStore.getState();
          st.setActiveLoungeType('personal');
          st.setDesktopTab('trash');
          st.setMobileTab('trash');
          try {
            window.sessionStorage.setItem('ghosti_stage1_subtab_v1', targetSubTab);
          } catch {
            // ignore
          }
          window.dispatchEvent(new CustomEvent('ghosti_secretary_subtab', { detail: { subTab: targetSubTab } }));
        }, 450);
      }
      return;
    }

    if (/^(🏠\s*)?(온보딩\s*체험관|온보딩\s*쇼룸|온보딩\s*페이지).*?(이동|나가|구경|열어|갈래)/i.test(raw)) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ghosti_navigate_showroom'));
      }
      setSharedMonsterBusy(false);
      return;
    }

    const isExplicitPhonePhotoCmd =
      /^(📱\s*)?(?:내\s*폰|스마트폰|휴대폰|폰)\s*사진\s*(?:불러와|자동\s*점검|점검\s*결과(?:\s*볼래)?|(?:1분\s*)?정리(?:\s*시작|\s*해\s*줘|\s*할래)?)/i.test(
        raw
      );
    const isPurePhotoCleanupCmd =
      !/바탕\s*화면|데스크탑|찾아\s*줘|검색/i.test(raw) &&
      (/^(📸\s*|🖼️\s*|📱\s*)?(?:내\s*|pc\s*|컴퓨터\s*)?(?:(?:중복|연사|흔들린|흐린|스크린샷|캡처|영수증|주차|메모)\s*)?(?:사진|스크린샷|캡처\s*사진)\s*(?:불러와\s*)?(?:1분\s*)?(?:정리|정돈|청소)(?:\s*후보)?(?:\s*(?:시작|해\s*줘|해\s*주세요|할래|보여\s*줘|알려\s*줘|확인|몇\s*장[가-힣]*|얼마나[가-힣]*|있어|있나|있니))?[.!?~]*$/i.test(
        raw
      ) ||
        /^(?:정리\s*(?:후보|할)\s*사진|(?:중복|연사|흔들린|흐린)\s*사진)\s*(?:몇\s*장[가-힣]*|얼마나[가-힣]*|있어|있나|보여\s*줘|알려\s*줘)[.!?~]*$/i.test(
          raw
        ));

    if (isExplicitPhonePhotoCmd || isPurePhotoCleanupCmd) {
      const storeSnap = useSaySeeStore.getState();
      const targetTrashTab =
        /흔들린|흐린/.test(raw)
          ? 'blurry'
          : /스크린샷|캡처/.test(raw)
          ? 'screenshot'
          : /영수증|주차|메모/.test(raw)
          ? 'memo'
          : /중복|연사/.test(raw)
          ? 'duplicate'
          : null;

      if (isMobileOrStore) {
        void storeSnap.syncMobileNativeGalleryAuto({ promptPermission: true });
        const summary = computeLocalPhotoCleanupSummary(
          storeSnap.photos || [],
          storeSnap.duplicateGroups || [],
          { isRealDeviceModeOverride: true }
        );
        if (targetTrashTab) {
          storeSnap.setActiveTrashCategoryFilter(targetTrashTab);
        }
        const mbStr = (summary.totalCandidateBytes / 1024 / 1024).toFixed(1);
        setSharedMonsterMessages((prev) => [
          ...prev,
          {
            id: `secretary_mobile_pick_${Date.now()}`,
            role: 'assistant',
            timestamp: nowTimeKo(),
            sourceTab,
            text:
              summary.totalLocalPhotoCount > 0
                ? summary.totalCandidateCount > 0
                  ? `현재 내 폰 사진 전체 **${summary.totalLocalPhotoCount}장** 중 **정리 후보 ${summary.totalCandidateCount}장**(${mbStr} MB)이 분류되어 있습니다.\n• 중복·연사 **${summary.dupPhotoCount}장**(${summary.dupSetCount}세트) · 메모·캡처 **${summary.memoAndScreenCount}장** · 흔들림 **${summary.blurryCount}장**\n\n임의로 삭제하지 않으니 **아래 정리 탭**에서 직접 확인하고 선택해 주세요.`
                  : `현재 내 폰 사진 **${summary.totalLocalPhotoCount}장**을 확인했으며, 정리할 중복·흔들림·캡처 후보가 없습니다(0장).`
                : '스마트폰 사진첩을 확인하고 있습니다.\n사진 접근 권한을 허용해 주시면 기기 안에서 자동으로 분류·검색됩니다.',
          },
        ]);
        setSharedMonsterBusy(false);
        return;
      }

      // 데스크톱(PC) 환경: "내 폰 사진"으로 오안내하지 않고 좌측 사진 정리 워크스페이스와 100% 동일한 SSOT 수치를 안내
      const pcSummary = computeLocalPhotoCleanupSummary(
        storeSnap.photos || [],
        storeSnap.duplicateGroups || [],
        { isDesktopWebMode: true, zConnected: zCoreBridge.isConnected }
      );
      if (isExplicitPhonePhotoCmd) {
        const pcTail =
          zCoreBridge.isConnected && pcSummary.totalCandidateCount > 0
            ? `\n\n참고로 현재 연결된 **내 PC 사진 전체 ${pcSummary.totalLocalPhotoCount}장** 중에는 **정리 후보 ${pcSummary.totalCandidateCount}장**(중복·연사 ${pcSummary.dupPhotoCount}장 · 메모·캡처 ${pcSummary.memoAndScreenCount}장 · 흔들림 ${pcSummary.blurryCount}장)이 왼쪽 화면에 준비되어 있습니다.`
            : '';
        setSharedMonsterMessages((prev) => [
          ...prev,
          {
            id: `secretary_pc_phone_guide_${Date.now()}`,
            role: 'assistant',
            timestamp: nowTimeKo(),
            sourceTab,
            text: `지금은 **PC 화면**에 접속해 계십니다. 스마트폰 갤러리 사진 정리는 스마트폰의 **귀신같이 앱**에서 실행하실 수 있어요.${pcTail}`,
          },
        ]);
        setSharedMonsterBusy(false);
        return;
      }

      storeSnap.setDesktopTab('trash');
      if (targetTrashTab) {
        storeSnap.setActiveTrashCategoryFilter(targetTrashTab);
      } else if (pcSummary.dupPhotoCount > 0) {
        storeSnap.setActiveTrashCategoryFilter('duplicate');
      } else if (pcSummary.totalCandidateCount > 0) {
        storeSnap.setActiveTrashCategoryFilter('all');
      }
      const pcMbStr = (pcSummary.totalCandidateBytes / 1024 / 1024).toFixed(1);
      setSharedMonsterMessages((prev) => [
        ...prev,
        {
          id: `secretary_pc_photo_cleanup_${Date.now()}`,
          role: 'assistant',
          timestamp: nowTimeKo(),
          sourceTab,
          text: !zCoreBridge.isConnected
            ? '내 PC의 정리 후보 사진을 확인하려면 먼저 **내 컴퓨터 연결(PC 엔진)**이 필요합니다. 연결 즉시 중복·연사·캡처·흔들림 후보를 분류해 보여드릴게요.'
            : pcSummary.totalCandidateCount > 0
            ? `현재 내 PC 사진 전체 **${pcSummary.totalLocalPhotoCount}장** 중 **정리 후보 ${pcSummary.totalCandidateCount}장**(${pcMbStr} MB)이 준비되어 있습니다.\n• 중복·연사 **${pcSummary.dupPhotoCount}장**(${pcSummary.dupSetCount}세트) · 메모·캡처 **${pcSummary.memoAndScreenCount}장** · 흔들림 **${pcSummary.blurryCount}장**\n\n임의로 지우지 않으니 **왼쪽 사진 정리 화면**에서 직접 확인하고 선택해 주세요.`
            : `현재 내 PC 사진 전체 **${pcSummary.totalLocalPhotoCount}장**을 확인했으며, 정리할 중복·캡처·흔들림 후보가 없습니다(0장).`,
        },
      ]);
      setSharedMonsterBusy(false);
      return;
    }

    if (
      isMobileOrStore &&
      !zCoreBridge.isConnected &&
      /(복원\s*기록|복원\s*지점|정리한\s*사진\s*복원)/i.test(raw)
    ) {
      const mobileQuarantined = (useSaySeeStore.getState().photos || []).filter((p) => p.quarantined);
      if (mobileQuarantined.length > 0 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ghosti_open_mobile_quarantine_drawer'));
      }
      setSharedMonsterMessages((prev) => [
        ...prev,
        {
          id: `secretary_mobile_restore_info_${Date.now()}`,
          role: 'assistant',
          timestamp: nowTimeKo(),
          sourceTab,
          text:
            mobileQuarantined.length > 0
              ? `방금 정리한 사진 **${mobileQuarantined.length}장**이 시스템 휴지통에 보관되어 있습니다.\n아래 펼쳐진 **[정리한 사진 복원 (${mobileQuarantined.length}장)]** 목록(아이폰은 사진 앱 [최근 삭제된 항목])에서 언제든 되돌리실 수 있습니다.`
              : '아직 휴지통으로 옮긴 사진이 없습니다.\n아이폰은 사진 앱의 **[최근 삭제된 항목]**에서 복원할 수 있고, 안드로이드·PC는 정리 후 여기서 바로 되돌리실 수 있습니다.',
          followUpSuggestions:
            mobileQuarantined.length === 0
              ? ['내 폰 사진 자동 점검 결과 볼래']
              : undefined,
        },
      ]);
      setSharedMonsterBusy(false);
      return;
    }

    if (
      /^(🔍\s*)?((?:맨\s*위\s*검색창으로|방금\s*불러온\s*사진\s*맨\s*위\s*검색창에서|맨\s*위\s*검색창에서)\s*(?:방금\s*불러온\s*사진\s*)?(?:바로\s*)?(?:찾아볼래|찾아볼게)(?:요)?|귀신검색으로\s*내\s*파일\s*(?:찾아볼래|찾아볼게)(?:요)?|사진\s*검색\s*바로\s*(?:해볼래|해볼게)(?:요)?)$/i.test(
        raw
      )
    ) {
      setSharedMonsterMessages((prev) => [
        ...prev,
        {
          id: `secretary_jump_search_${Date.now()}`,
          role: 'assistant',
          timestamp: nowTimeKo(),
          sourceTab,
          text: isMobileOrStore
            ? '상단 통합 검색창으로 이동해 드렸습니다. 찾고 싶은 사진이나 서류를 글자나 음성으로 검색해 보세요.'
            : '귀신검색 화면을 열어드렸습니다. 찾고 싶은 사진이나 서류를 검색해 보세요.',
        },
      ]);
      setSharedMonsterBusy(false);
      onJumpToSearch('');
      return;
    }

    // [v1.3] 귀신비서 대본집 우선 응답 (별명 등록 → 매운맛 점괘 / 구매처 거절 / 급한 유저 / 홀림 퀘스트 / 로드맵 희망 답변)
    // 단, 직전 대화에 승인 대기 중인 손보기 카드(정리·바로가기·복구·사양진단·수리)나 복원 목록이 있을 때의 긍정/승인/확인 발화는 손보기 라우터가 직접 처리!
    const hasPendingCareApproval = [...getSharedMonsterChatState().messages]
      .reverse()
      .some(
        (m) =>
          (m.cleanupPreview && !m.cleanupPreview.approved) ||
          (m.shortcutPreview && !m.shortcutPreview.approved) ||
          (m.missingFilePayload && !m.missingFilePayload.restored) ||
          (m.cardKind === 'PC_SPEC_CONSULTATION' && m.pcSpecPayload && !m.pcSpecPayload.bloatwareCleaned) ||
          (m.cardKind === 'DEVICE_REPAIR_GATE' && m.deviceRepairPayload && !m.deviceRepairPayload.executed) ||
          (m.cardKind === 'WEEKLY_CARE_BRIEFING' && m.proactiveCareBriefing && !m.proactiveCareBriefing.executed) ||
          (m.cardKind === 'DEEP_UNINSTALL_GATE' && m.deepUninstallPayload && !m.deepUninstallPayload.executed) ||
          (m.cardKind === 'AGENT_CARE_BATCH_CARD' && m.agentCareCardPayload && !m.agentCareCardPayload.executed) ||
          m.cardKind === 'RESTORE_POINTS_LIST' ||
          /은행·관공서\s*보안프로그램.*?깨워드릴까요|(?:숨은\s*초능력|편의\s*기능).*?알려드릴까요|1초\s*스마트\s*(?:ZIP\s*)?압축/.test(m.text || '')
      );
    const isLongExternalBatonQuery = raw.trim().length > 400;
    const isPcKakaoShareQuery = !isMobileOrStore && /카톡|카카오톡/i.test(raw) && /(?:전달|보내|전송|올려)/i.test(raw);
    const isPcSpecAdviceBatonQuery =
      /(?:배그|배틀그라운드|롤|발로란트|사이버펑크|게임|포토샵|프리미어|블렌더|영상\s*편집|4k|로컬\s*ai|올라마|ollama|스테이블\s*디퓨전).*?(?:돌아가|가능|될까|충분|추천|원활|어때)|(?:업그레이드|증설|바꾸|교체|견적).*?(?:뭐부터|뭘|좋을까|추천|그래픽|글카|램|ram|cpu|ssd)|(?:그래픽|글카|램|ram|cpu|ssd).*?(?:업그레이드|증설|바꾸|교체|뭐부터)/i.test(
        raw
      );
    const isDirectCareOrStatusCommand =
      !isLongExternalBatonQuery &&
      !isPcKakaoShareQuery &&
      !isPcSpecAdviceBatonQuery &&
      (parseConversationalCareScheduleCommand(raw).matched ||
        detectAgentCareIntent(raw, getLastCareScanContext()).matched ||
        /(진행해|실행해|정리해|치워\s*(?:줘|주세요)|복구해|복원\s*기록|복원\s*지점|복원해|되돌려|원복|원래대로|휴지통|비워|진행된|진행한|정리된|정리한|다\s*된|완료된|개선된|빨라졌|1초\s*건강|건강\s*검진|임시\s*설치|바탕화면|다운로드|기본\s*압축\s*앱|압축|저장\s*(?:못|안)\s*하|미저장|살릴\s*수|살려\s*줘|사라졌|사라진|없어졌|없어진|날아갔|날아간|읽어\s*(?:줘|주세요)|낭독해|문장.*?읽어|요약해서.*?읽어|카톡.*?(?:전달|보내|전송)|(?:보증금|월세|위약금|총액|공급가액).*?(?:얼마|알려|확인)|(?:계약서|견적서|명세서|영수증|세금계산서).*?(?:찾아|확인|읽어|얼마|보증금|위약금|총액)|[c-zC-Z]\s*드라이브|(?:저장\s*)?(?:용량|공간|하드|디스크)(?:이|가|은|는|도)?\s*(?:너무\s*|많이\s*)?(?:부족|모자라|꽉|없|확보|도둑|주범|정리|스캔|분석|늘려)|파일(?:이|가)?\s*안\s*(?:받아|열려|깔려|저장)|캐시\s*(?:정리|청소|삭제|지워|스캔)|최대\s*절전|hiberfil|capcut|캡컷|wd\s*(?:폴더|아이콘)|(?:이상한|수상한|광고)\s*(?:창|팝업|배너|알림|화면|폴더|아이콘|거|게|앱|프로그램)|자꾸.*?(?:떠|뜨|돌아|켜져|나와)|쓸데없는\s*(?:거|게|앱|프로그램)|뭐\s*(?:지우면|삭제하면|정리하면)|무거워|답답|렉\s*걸|멈칫|(?:컴퓨터|컴터|피씨|pc|노트북|부팅|속도).*?가볍게|가볍게\s*(?:해|만들|돌아|바꿔)|청소\s*(?:좀|하자)|손\s*좀\s*보|손보자|지워도\s*(?:돼|되|괜찮)|이게\s*뭐야|뭐\s*하는\s*(?:앱|프로그램)|쥐새끼|스파이웨어|몰래|숨은|수동\s*전환|예스파일|mspcmanager|사용자\s*폴더|전원\s*(?:옵션|모드)|고성능\s*(?:모드|전원)|빼고|제외하고|놔두고|나머지\s*다|빨간색|옮겨\s*(?:줘|주세요)|사양|스펙|상태\s*봐|손봐\s*(?:줘|주세요)|느려|느린|버벅|부팅|재부팅|경과\s*시간|켜\s*둔\s*지|안\s*끄고|진단해|점검해|시작\s*프로그램|자동\s*실행|애드웨어|보안\s*모듈|보안\s*프로그램|보안\s*쓰레기|백신|디펜더|바이러스|랜섬웨어|알아서\s*재우고|숨은\s*초능력|비서\s*실적|실적\s*보고서|우클릭\s*0\.35초|은행\s*업무.*?깨워|강제\s*종료|지워\s*(?:줘|주세요)|삭제해\s*(?:줘|주세요)|적출|언인스톨|뿌리째|뿌리\s*뽑|유령\s*앱|온보딩\s*[123]\s*탭|스튜디오\s*문의방|복사\s*기록.*?(보관|바꿔)|상용구|cleanx|클린\s*x|클린엑스|청소\s*앱|클리너|(?:구독|정기\s*구독|정기\s*결제|자동\s*결제|주간\s*결제)\s*(?:해지|취소|확인|관리|알려|어디|어떻게|방법)|해지\s*(?:알려|어디|어떻게|방법))/i.test(
          raw
        ));
    const preStForPlaybook = loadGhostSecretaryState();
    const lastAssistantBubble = [...getSharedMonsterChatState().messages]
      .reverse()
      .find((m) => m.role === 'assistant');
    const isLastBubbleAskingNickname =
      /(?:어떤|무슨|새|새로|바꾸실|변경하실|원하시는)\s*(?:별명|이름|닉네임|호칭)|(?:별명|닉네임|호칭)(?:을|으로|로)?\s*(?:말씀|입력|알려|적어)|뭐라고\s*불러\s*드리면|어떻게\s*불러\s*드릴까/i.test(
        lastAssistantBubble?.text || ''
      );
    const isNickOrStoreSpecial =
      Boolean(parseNicknameSettingIntent(raw, preStForPlaybook.nickname)) || isStoreLinkIntent(raw);
    const isAnsweringInitialNickname =
      (Boolean(preStForPlaybook.awaitingNickname) || isLastBubbleAskingNickname) &&
      raw.length <= 36 &&
      !isDirectCareOrStatusCommand &&
      !/(진단해|점검해|정리해|치워|지워|삭제해|복구해|복원해|손봐|알려\s*줘|보여\s*줘|찾아\s*줘|깨워|재워|구독|해지|결제|청소\s*앱|클리너|컴퓨터|컴터|피씨|용량|공간|모자라|답답|버벅|느려|이상한|팝업)/i.test(raw);
    const isExplicitQuestConsentChip =
      raw === '좋아, 알려줘' || raw === '좋아, 예쁘게 바꿔줘';
    const isFaqOrWhyExplanationQuery =
      /(?:\.gsheet|\.gdoc|구글\s*(?:스프레드)?시트|구글\s*문서|구글\s*독스|스프레드시트|\bnas\b|나스|시놀로지|synology|사내\s*서버)/i.test(raw) ||
      (/(구글\s*드라이브|g\s*:\s*드라이브|네이버\s*마이박스|마이박스|mybox|원드라이브|onedrive)/i.test(raw) &&
        /(s\s*:|업무\s*공유|업무\s*폴더|공유로?\s*쓸|연결|연동|같이\s*쓸|검색|인덱싱)/i.test(raw)) ||
      (/(c\s*드라이브|용량|공간)/i.test(raw) && /(왜|안\s*늘|그대로|안\s*줄|안\s*바뀌|차지|비우려면|영구\s*삭제)/i.test(raw)) ||
      /(왜\s*(?:안\s*늘|그대로|필요해|써야)|차이점|장점이\s*뭐)/i.test(raw);
    const shouldBypassSecretaryPlaybook =
      !isExplicitQuestConsentChip &&
      !isNickOrStoreSpecial &&
      !isAnsweringInitialNickname &&
      !isFaqOrWhyExplanationQuery &&
      (isDirectCareOrStatusCommand ||
        (hasPendingCareApproval &&
          /^(응|네|넹|예|좋아|좋아요|ㅇㅇ|ㅇㅋ|오케이|ok|그래|해\s*(?:줘|주세요)|알려\s*(?:줘|주세요)|뭔데|진행|실행|승인|동의|콜|고고|원위치|원래\s*(?:자리|위치)|바탕화면으로\s*복|복구|복원|되살려|살려|#?\d+\s*번?)/i.test(raw)));

    // [v1.3 필수 통과의례 게이트]: PC에서 첫 진입 또는 연결 유도 단계일 때,
    // 별명 등록 전후를 불문하고 '싫어 / 구경만 할래' 거절 발화와 '[🔍 응, 내 컴퓨터 연결하고 누가 속도 잡아먹는지 분석해줘]' 동의 발화를 정직하게 처리!
    // [서브메뉴 자동 전환]: 엔진 미연결 오프라인 안내로 return되기 전에도 발화 주제에 맞게 좌측 4대 서브메뉴 탭을 동기화!
    if (sourceTab === 'trash' && !isLongExternalBatonQuery) {
      routeSecretarySubTabByUtterance(raw, isMobileOrStore);
    }
    if (sourceTab === 'trash' && !isMobileOrStore && !zCoreBridge.isConnected && hasActiveGhostiLoginSession()) {
      await zCoreBridge.checkHealth(false);
    }
    if (sourceTab === 'trash' && !isMobileOrStore) {
      const preSt = preStForPlaybook;

      if (!isNickOrStoreSpecial) {
        const nickLabel = preSt.nickname ? `${preSt.nickname}님` : '회원님';
        const isExplicitEngineTarget = /(엔진|제트\s*코어|z[\s-]*core|멀린\s*코어|내\s*컴퓨터\s*연결)/i.test(raw);
        const isEngineOffCommand =
          isExplicitEngineTarget &&
          /(꺼\s*줘|꺼\s*주세요|끄\s*기|끄\s*고|연결\s*해제|연결\s*끊|종료\s*해|중단\s*해|\boff\b)/i.test(raw);
        const isEngineOnCommand =
          /(엔진|제트\s*코어|z[\s-]*core|멀린\s*코어)/i.test(raw) &&
          /(켜\s*줘|켜\s*주세요|키\s*기|켜\s*기|실행\s*해|\bon\b)/i.test(raw);

        if (isEngineOffCommand) {
          const liveNow = zCoreBridge.isConnected ? true : await zCoreBridge.checkHealth(true);
          if (liveNow || zCoreBridge.isConnected) {
            try {
              await fetch(getZCoreUrl('/__merlin/shutdown'), { method: 'POST' }).catch(() => {});
            } catch {
              /* ignore */
            }
            zCoreBridge.isConnected = false;
            try {
              window.dispatchEvent(new CustomEvent('zCoreDisconnected'));
            } catch {
              /* ignore */
            }
            setSharedMonsterMessages((prev) => [
              ...prev,
              {
                id: `secretary_engine_off_${Date.now()}`,
                role: 'assistant',
                timestamp: nowTimeKo(),
                sourceTab,
                text: `🔌 ${nickLabel}, 내 컴퓨터 연결(멀린 Z-코어)을 껐습니다.\n다시 켜시려면 **"엔진 켜줘"**라고 말씀해 주세요.`,
                followUpSuggestions: ['엔진 켜줘'],
              },
            ]);
          } else {
            setSharedMonsterMessages((prev) => [
              ...prev,
              {
                id: `secretary_engine_already_off_${Date.now()}`,
                role: 'assistant',
                timestamp: nowTimeKo(),
                sourceTab,
                text: `이미 내 컴퓨터 연결(멀린 Z-코어)이 꺼져 있습니다, ${nickLabel}.`,
                followUpSuggestions: ['엔진 켜줘'],
              },
            ]);
          }
          setSharedMonsterBusy(false);
          return;
        }

        if (isEngineOnCommand) {
          let ok = await zCoreBridge.checkHealth(true);
          if (ok || zCoreBridge.isConnected) {
            try {
              void fetch(getZCoreUrl('/__merlin/ping-toast')).catch(() => {});
            } catch {
              /* ignore */
            }
            setSharedMonsterMessages((prev) => [
              ...prev,
              {
                id: `secretary_engine_on_${Date.now()}`,
                role: 'assistant',
                timestamp: nowTimeKo(),
                sourceTab,
                text: `✅ ${nickLabel}, 내 컴퓨터 연결(멀린 Z-코어)이 이미 켜져 있습니다!\n이제 PC 점검이나 사진 정리를 바로 말씀해 주세요.`,
              },
            ]);
            setSharedMonsterBusy(false);
            return;
          }
          // 꺼진 PC 엔진을 merlinzcore://start 커스텀 프로토콜로 자동 재기동 시도
          try {
            const protoLink = document.createElement('a');
            protoLink.href = 'merlinzcore://start';
            protoLink.style.display = 'none';
            document.body.appendChild(protoLink);
            protoLink.click();
            document.body.removeChild(protoLink);
          } catch {
            /* ignore */
          }
          await new Promise((resolve) => window.setTimeout(resolve, 2200));
          ok = await zCoreBridge.checkHealth(true);
          if (ok || zCoreBridge.isConnected) {
            setSharedMonsterMessages((prev) => [
              ...prev,
              {
                id: `secretary_engine_on_woke_${Date.now()}`,
                role: 'assistant',
                timestamp: nowTimeKo(),
                sourceTab,
                text: `✅ ${nickLabel}, 꺼져 있던 PC 엔진(멀린 Z-코어)을 다시 켰습니다!\n이제 PC 점검이나 사진 정리를 바로 말씀해 주세요.`,
              },
            ]);
          } else {
            setSharedMonsterMessages((prev) => [
              ...prev,
              {
                id: `secretary_engine_on_need_install_${Date.now()}`,
                role: 'assistant',
                timestamp: nowTimeKo(),
                sourceTab,
                text:
                  `${nickLabel}, PC 엔진(멀린 Z-코어) 실행을 요청했습니다.\n` +
                  `브라우저 상단에 확인 창이 떴다면 **[열기]**를 눌러주시고, 아직 PC에 엔진을 설치하지 않으셨다면 아래 **PC 엔진 내려받기**를 눌러 설치·실행해 주세요.`,
                followUpSuggestions: [
                  'PC 엔진(Merlin_Z_Core.zip) 내려받기',
                  '내 컴퓨터 연결 다시 확인',
                ],
              },
            ]);
          }
          setSharedMonsterBusy(false);
          return;
        }
        const awaitingRite =
          typeof sessionStorage !== 'undefined' &&
          sessionStorage.getItem('ghosti_awaiting_engine_rite') === '1';
        const isExplicitBrowseOrRefuse =
          /(구경\s*부터|구경\s*만|눈으로\s*구경|둘러\s*보|둘러\s*볼|안\s*깔|설치\s*안|연결\s*안|엔진\s*싫|깔기\s*싫)/i.test(raw) ||
          /^(싫어|싫어요|안\s*할래|안\s*해|됐어)(\s*[,!.~]*\s*(구경|둘러).*)?$/i.test(raw) ||
          (awaitingRite && isNo(raw));
        const isExplicitConnectAndAnalyzeChip =
          /(내\s*컴퓨터\s*연결하고\s*누가\s*속도\s*잡아먹는지|마음\s*바꿨어.*내\s*컴퓨터\s*연결|엔진\s*연결하고\s*1초\s*건강검진)/i.test(
            raw
          );
        if (isExplicitConnectAndAnalyzeChip && !zCoreBridge.isConnected) {
          await zCoreBridge.checkHealth(true);
        }
        const isAgreeOrCareOrImpatient =
          !zCoreBridge.isConnected &&
          !isAnsweringInitialNickname &&
          (/(?:내\s*)?컴퓨터\s*연결|pc\s*연결|엔진\s*(?:연결|설치|다운|내려받)|제트\s*코어|z[\s-]*core|연결\s*해|연결하고|누가\s*속도\s*잡아먹는지|분석\s*해\s*(?:줘|주세요)|설치\s*해|깔아|깔래|마음\s*바꿨/i.test(
            raw
          ) ||
            isDirectCareOrStatusCommand ||
            isImpatientIntent(raw) ||
            (awaitingRite && isYes(raw)));

        if (isExplicitBrowseOrRefuse) {
          try {
            sessionStorage.removeItem('ghosti_awaiting_engine_rite');
          } catch {
            /* ignore */
          }
          setSharedMonsterMessages((prev) => [
            ...prev,
            {
              id: `secretary_browse_only_${Date.now()}`,
              role: 'assistant',
              timestamp: nowTimeKo(),
              sourceTab,
              text:
                `네 ${nickLabel}, 위쪽 메뉴를 눌러 화면 구성을 둘러보실 수 있습니다.\n` +
                `실제 내 사진·문서를 검색하거나 정리하려면 **내 컴퓨터 연결**이 필요하며, 연결 없이 샘플 데이터로 체험해 보시려면 **온보딩 체험관**을 이용해 주세요.`,
              followUpSuggestions: [
                '온보딩 체험관으로 나가서 구경하기',
                '응, 내 컴퓨터 연결하고 누가 속도 잡아먹는지 분석해줘',
              ],
            },
          ]);
          setSharedMonsterBusy(false);
          return;
        }

        if (raw === 'PC 엔진(Merlin_Z_Core.zip) 내려받기') {
          try {
            const a = document.createElement('a');
            a.href = '/Merlin_Z_Core.zip';
            a.download = 'Merlin_Z_Core.zip';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
          } catch {
            try {
              window.open(Z_CORE_ZIP_URL, '_blank', 'noopener,noreferrer');
            } catch {
              /* ignore */
            }
          }
          setSharedMonsterMessages((prev) => [
            ...prev,
            {
              id: `secretary_download_zcore_${Date.now()}`,
              role: 'assistant',
              timestamp: nowTimeKo(),
              sourceTab,
              text:
                `${nickLabel}, PC 엔진(\`Merlin_Z_Core.zip\`) 다운로드를 시작했습니다.\n` +
                `다운로드한 압축 파일을 풀고 \`Merlin_Z_Core.exe\`를 실행한 뒤 아래 **내 컴퓨터 연결 다시 확인**을 눌러주세요.`,
              followUpSuggestions: ['내 컴퓨터 연결 다시 확인'],
            },
          ]);
          setSharedMonsterBusy(false);
          return;
        }

        if (isExplicitConnectAndAnalyzeChip && zCoreBridge.isConnected) {
          try {
            sessionStorage.removeItem('ghosti_awaiting_engine_rite');
            sessionStorage.setItem('ghosti_one_stop_agreed', '1');
            localStorage.setItem('ghosti_secretary_engine_agreed', '1');
          } catch {
            /* ignore */
          }
          const routerReply = await processUnifiedMonsterChatQuery({
            query: SECRETARY_FIRST_CARE_QUERY,
            sourceTab,
            literacyLevel,
            ttsEnabled: false,
          });
          setSharedMonsterMessages((prev) => [...prev, routerReply]);
          setSharedMonsterBusy(false);
          return;
        }

        if (isAgreeOrCareOrImpatient) {
          if (!zCoreBridge.isConnected && !isExplicitConnectAndAnalyzeChip) {
            await zCoreBridge.checkHealth(true);
          }
          if (zCoreBridge.isConnected) {
            try {
              sessionStorage.removeItem('ghosti_awaiting_engine_rite');
              sessionStorage.setItem('ghosti_one_stop_agreed', '1');
              localStorage.setItem('ghosti_secretary_engine_agreed', '1');
            } catch {
              /* ignore */
            }
            const routerReply = await processUnifiedMonsterChatQuery({
              query:
                isDirectCareOrStatusCommand && !/마음\s*바꿨|엔진\s*연결|내\s*컴퓨터\s*연결|누가\s*속도\s*잡아먹는지|연결\s*다시\s*확인/.test(raw)
                  ? raw
                  : SECRETARY_FIRST_CARE_QUERY,
              sourceTab,
              literacyLevel,
              ttsEnabled: false,
            });
            setSharedMonsterMessages((prev) => [...prev, routerReply]);
            setSharedMonsterBusy(false);
            return;
          }
          try {
            sessionStorage.removeItem('ghosti_awaiting_engine_rite');
            sessionStorage.setItem('ghosti_one_stop_agreed', '1');
            localStorage.setItem('ghosti_secretary_engine_agreed', '1');
            // [1귀신-116 근본 수정]: 파일·날짜 검색 문장('어제 파일 찾아줘' 등)을 재연결 대기 큐에 저장하지 않고,
            // 순수 PC 손보기 명령만 2분 TTL 타임스탬프와 함께 저장하여 새로고침 후 유령 재실행을 원천 차단합니다.
            const isSearchLikeOfflineQuery = /어제|오늘|최근|찾아|파일|문서|계약서|명세서|영수증|사진|영상/.test(raw);
            const nextPendingQuery =
              isDirectCareOrStatusCommand &&
              !isSearchLikeOfflineQuery &&
              !/마음\s*바꿨|엔진\s*연결|내\s*컴퓨터\s*연결|누가\s*속도\s*잡아먹는지|연결\s*다시\s*확인/.test(raw)
                ? raw
                : SECRETARY_FIRST_CARE_QUERY;
            sessionStorage.setItem(
              'ghosti_pending_secretary_care_query',
              JSON.stringify({ q: nextPendingQuery, ts: Date.now() })
            );
          } catch {
            /* ignore */
          }
          const isBootOrStartupDiagOffline = /부팅|켜\s*둔|경과\s*시간|시작\s*프로그램/i.test(raw);
          const isAdOrSecurityOffline = /광고|팝업|백신|보안|알약|v3|노턴|멀웨어/i.test(raw);
          const isStorageOrOldAppOffline = /용량|묵은\s*앱|안\s*쓰는\s*앱|임시\s*캐시|임시\s*파일|큰\s*파일/i.test(raw);
          const isDesktopCleanOffline = /바탕\s*화면|정돈/i.test(raw);
          const isPhotoCleanOffline = /사진|중복|흔들린/i.test(raw);
          const isRestoreOffline = /복원|되돌|지웠던|타임머신/i.test(raw);
          const installGuideSuffix =
            `\n\n아래 **PC 엔진(Merlin_Z_Core.zip) 내려받기**를 눌러 압축을 풀고 \`Merlin_Z_Core.exe\`를 실행해 주세요. 이미 실행 중이라면 **내 컴퓨터 연결 다시 확인**을 눌러주세요.`;
          const riteText = (isImpatientIntent(raw)
            ? `${nickLabel}, 실제 내 사진·문서를 찾으시려면 먼저 **PC 엔진(내 컴퓨터 연결)**이 필요합니다.`
            : isBootOrStartupDiagOffline
            ? `${nickLabel}, 시작프로그램 목록 점검과 자동실행 정리는 내 PC 1대에서 무료로 이용할 수 있습니다.`
            : isAdOrSecurityOffline
            ? `${nickLabel}, 연결하셔도 임의로 백신이나 프로그램을 지우지 않습니다. 중복 백신과 광고·상주 앱을 먼저 분석해 목록부터 보여드리겠습니다.`
            : isStorageOrOldAppOffline
            ? `${nickLabel}, 연결하셔도 임의로 파일이나 앱을 삭제하지 않습니다. 임시캐시와 묵은 앱·큰 파일 목록을 분석해 확보 가능 용량부터 보여드리겠습니다.`
            : isDesktopCleanOffline
            ? `${nickLabel}, 연결하셔도 임의로 바탕화면 파일을 지우지 않습니다. 바탕화면의 설치파일·임시파일 정돈 후보를 먼저 보여드리겠습니다.`
            : isPhotoCleanOffline
            ? `${nickLabel}, 중복·흔들린 사진 정리는 원본을 임의로 삭제하지 않고 후보만 먼저 추려드립니다.`
            : isRestoreOffline
            ? `${nickLabel}, 지웠거나 정리한 항목은 언제든 되돌릴 수 있습니다.`
            : `${nickLabel}, 연결하셔도 임의로 프로그램을 지우거나 설정을 바꾸지 않습니다. 속도 저하 원인을 분석해 목록부터 먼저 보여드리겠습니다.`) + installGuideSuffix;

          setSharedMonsterMessages((prev) => [
            ...prev,
            {
              id: `secretary_open_engine_${Date.now()}`,
              role: 'assistant',
              timestamp: nowTimeKo(),
              sourceTab,
              text: riteText,
              followUpSuggestions: [
                'PC 엔진(Merlin_Z_Core.zip) 내려받기',
                '내 컴퓨터 연결 다시 확인',
              ],
            },
          ]);
          setSharedMonsterBusy(false);
          return;
        }
      }
    }

    // [귀신 순간이동]: 2~5번 도킹 패널이나 온보딩에서 얼굴 인식키·PC 손보기·사진 정리·복원 명령을 받으면
    // 유저를 데리고 1. 귀신비서 해당 탭으로 자동 점프해 대화를 그대로 이어감!
    const teleportToSecretaryIfDocked = () => {
      try {
        const st = useSaySeeStore.getState();
        if (st.activeLoungeType !== 'personal' || st.desktopTab !== 'trash') {
          window.dispatchEvent(new CustomEvent('ghosti:teleport-to-workspace'));
          st.setActiveLoungeType('personal');
          st.setDesktopTab('trash');
          st.setMobileTab('trash');
        }
      } catch {
        /* ignore */
      }
    };

    if (sourceTab === 'trash') {
      routeSecretarySubTabByUtterance(raw, isMobileOrStore);
      // [D-35] 얼굴 인식키 등록·슬롯 확인 명령("얼굴 인식키 등록", "등록된 얼굴 슬롯 보여줘", "가족 얼굴 등록하자" 등)·카드 선택지는
      // shouldBypassSecretaryPlaybook 여부와 무관하게 최우선 가로채어 귀신검색으로 튕기지 않고 왼쪽 [나와 가족·지인 얼굴 인식키] 탭을 즉시 오픈!
      const passportReply = resolvePassportCommandReply(raw, sourceTab, lastAssistantBubble?.text || '');
      if (passportReply) {
        teleportToSecretaryIfDocked();
        setSharedMonsterMessages((prev) => [...prev, passportReply]);
        setSharedMonsterBusy(false);
        return;
      }
    }

    // [합일안 2단 라우팅]: 버튼·스틱 클릭(overrideQuery) 또는 초기 별명 등록 대기 중일 때만 0토큰 플레이북을 타며,
    // 유저가 직접 타이핑한 자유 자연어는 구 플레이북 키워드('저녁', '가격' 등)에 가로채이지 않고 Gemini 라우터로 직행!
    if (
      sourceTab === 'trash' &&
      !shouldBypassSecretaryPlaybook &&
      (Boolean(overrideQuery) || isAnsweringInitialNickname)
    ) {
      const secretaryState = loadGhostSecretaryState();
      const turn = resolveGhostSecretaryTurn(raw, secretaryState, {
        passportClusterCount: (useSaySeeStore.getState().faceClusters || []).filter((c) => !c.excludedAsPasserby).length,
        isMobileEnv: isMobileOrStore,
        lastAssistantText: lastAssistantBubble?.text,
      });
      if (turn) {
        let nextState = turn.nextState;
        const replies: MonsterChatMessage[] = [
          {
            id: `secretary_${Date.now()}`,
            role: 'assistant',
            timestamp: nowTimeKo(),
            sourceTab,
            text: turn.text,
            followUpSuggestions: turn.followUps,
            passportViralFamilyName: turn.passportViralFamilyName,
          },
        ];
        if (turn.clipboardText) {
          void navigator.clipboard?.writeText(turn.clipboardText).catch(() => {});
        }
        let shouldSyncHubNickname = false;
        if (nextState.nickname) {
          saveGhostPassportBook(setPassportSelf(loadGhostPassportBook(), nextState.nickname));
          try {
            localStorage.setItem('userNickname', nextState.nickname);
            localStorage.setItem('ghosti_hub_user_nickname', nextState.nickname);
          } catch {
            /* ignore */
          }
          if (
            nextState.nickname !== secretaryState.nickname ||
            turn.scenarioId === 'nickname_registered' ||
            turn.scenarioId === 'profile_change_nickname'
          ) {
            shouldSyncHubNickname = true;
          }
        }
        setAwaitingNickname(Boolean(nextState.awaitingNickname));
        if (turn.needsColdReading && nextState.nickname) {
          const ctx = await collectColdReadingContext();
          const isMobileReading = isMobileOrStore || ctx.device === 'mobile';
          const reading = buildColdReadingText(
            nextState.nickname,
            isMobileReading ? { ...ctx, device: 'mobile' } : ctx
          );
          const hasExplicitlyAgreedInWeb =
            typeof localStorage !== 'undefined' &&
            localStorage.getItem('ghosti_secretary_engine_agreed') === '1' &&
            typeof sessionStorage !== 'undefined' &&
            sessionStorage.getItem('ghosti_one_stop_agreed') === '1';
          const needsEngineRite = !isMobileReading && (!zCoreBridge.isConnected || !hasExplicitlyAgreedInWeb);
          if (needsEngineRite) {
            try {
              sessionStorage.setItem('ghosti_awaiting_engine_rite', '1');
            } catch {
              /* ignore */
            }
          }
          replies.push({
            id: `secretary_reading_${Date.now()}`,
            role: 'assistant',
            timestamp: nowTimeKo(),
            sourceTab,
            text: reading.text,
            followUpSuggestions: isMobileReading
              ? [
                  '내 폰 사진 자동 점검 결과 볼래',
                  '맨 위 검색창으로 바로 찾아볼래',
                ]
              : needsEngineRite
              ? [
                  '응, 내 컴퓨터 연결하고 누가 속도 잡아먹는지 분석해줘',
                  '일단 눈으로 구경부터 할래',
                ]
              : [
                  '부팅할 때 켜지는 시작프로그램 목록도 보여줘',
                  '컴퓨터 켜둔 지 얼마나 지났는지 부팅 경과 시간 진단해줘',
                ],
          });
          nextState = { ...nextState, coldReadingShownAt: new Date().toISOString() };
        }
        if (turn.scenarioId === 'quest_done' || turn.scenarioId === 'quest_mobile_voice_search') {
          const entry = buildPassportEntryTurn(
            nextState.passportStep === 'done' || nextState.passportStep === 'skipped'
              ? { ...nextState, passportStep: undefined }
              : nextState,
            isMobileOrStore
          );
          nextState = entry.nextState;
          replies.push({
            id: `secretary_passport_${Date.now()}`,
            role: 'assistant',
            timestamp: nowTimeKo(),
            sourceTab,
            text: entry.text,
            followUpSuggestions: entry.followUps,
          });
          if (isMobileOrStore && nextState.passportStep === 'skipped') {
            const pcBridge = buildMobileToPcBridgePrompt(nextState.nickname);
            replies.push({
              id: `secretary_mobile_pc_bridge_${Date.now()}`,
              role: 'assistant',
              timestamp: nowTimeKo(),
              sourceTab,
              text: pcBridge.text,
              showMobileToPcBridgeButton: true,
            });
          }
        }
        if (turn.scenarioId === 'passport_manual_open_guide') {
          useSaySeeStore.getState().setDesktopTab('trash');
          openPassportRegistration('self', { forceManualOpen: true });
        }
        if (turn.scenarioId === 'mobile_scan_choice_now') {
          try {
            localStorage.removeItem('ghosti_mobile_evening_scan_pending');
          } catch {
            /* ignore */
          }
          void useSaySeeStore
            .getState()
            .syncMobileNativeGalleryAuto({ promptPermission: false, maxTargetCount: 2500 });
        } else if (turn.scenarioId === 'mobile_scan_choice_evening') {
          try {
            localStorage.setItem('ghosti_mobile_evening_scan_pending', '1');
          } catch {
            /* ignore */
          }
          if (new Date().getHours() >= 20) {
            void useSaySeeStore
              .getState()
              .syncMobileNativeGalleryAuto({ promptPermission: false, maxTargetCount: 2500 });
          }
        }
        saveGhostSecretaryState(nextState);
        if (shouldSyncHubNickname && nextState.nickname) {
          await Promise.race([
            syncSecretaryNicknameToHubProfile(nextState.nickname),
            new Promise<void>((r) => window.setTimeout(r, 2500)),
          ]);
        }
        setSharedMonsterMessages((prev) => [...prev, ...replies]);
        setSharedMonsterBusy(false);
        return;
      }
    }

    // 음성 입출력 엄격 미러링: 모바일에서 마이크로 말했을 때만 TTS 자동 발화 허용!
    const mirroredTtsEnabled =
      inputMode === 'voice' && isMobileVoiceEnvironment() && Boolean(ttsEnabled);

    try {
      const assistantMsg = await processUnifiedMonsterChatQuery({
        query: raw,
        sourceTab,
        literacyLevel,
        ttsEnabled: mirroredTtsEnabled,
        isSpokenVoice: inputMode === 'voice',
      });
      setSharedMonsterMessages((prev) => [...prev, assistantMsg]);
      if (sourceTab === 'trash' && !assistantMsg.cardKind) {
        // 대본집·손보기 라우터 어디에도 정형 매칭되지 않은 자유 질문 → 주간 대본집 편입 후보로 포집 + 비차단 클라우드 전송
        logUnmatchedQuestion(raw, 'no_playbook_match');
        try {
          const curEmail = (localStorage.getItem('ghosti_hub_user_email') || '').trim().toLowerCase();
          if (curEmail) {
            void flushUnmatchedQuestionsToCloud(curEmail, loadUnmatchedQuestions().slice(-5)).then((r) => {
              if (r.ok) localStorage.removeItem('ghosti_unmatched_questions_v1');
            });
          }
        } catch {
          /* non-blocking */
        }
      }
      // [UX 점검 #3] 엔진 연결 직후 자동 실행되는 첫 분석 질문(SECRETARY_FIRST_CARE_QUERY)도 '첫 건강검진'으로 인정 —
      //  깨끗한 PC(정리할 상주 모듈 0건 → 복원 기록 미발급)에서도 홀림 퀘스트(손없는 날 알림 → 음성검색 → 여권)가 끊기지 않게 이어간다
      const isExplicitFirstCareQuery = /(1초\s*건강\s*검진|건강\s*검진\s*(해\s*줘|해\s*주세요|실행|시작))/i.test(raw);
      // [UX 점검 #3] 엔진 연결 직후 자동 첫 분석에서 정리할 거리가 없는 깨끗한 PC(복원 기록 미발급)여도
      //  홀림 퀘스트(손없는 날 알림 → 음성검색 → 여권)가 끊기지 않게 이어간다. 정리 승인 질문이 떠 있으면 그 답을 먼저 기다린다.
      const spec = assistantMsg.pcSpecPayload;
      const awaitingSpecApproval = Boolean(
        spec && !spec.bloatwareCleaned &&
          ((spec.detectedBloatwareLabels?.length || 0) > 0 || (spec.cpuLoadPercent ?? 0) >= 50)
      );
      const isAutoFirstCareQuery =
        raw.trim() === SECRETARY_FIRST_CARE_QUERY && !loadGhostSecretaryState().questStep && !awaitingSpecApproval;
      if (assistantMsg.healthRecordIssued) {
        onHealthRecordAdded(assistantMsg.healthRecordIssued);
      }
      if (assistantMsg.healthRecordIssued || isExplicitFirstCareQuery || isAutoFirstCareQuery) {
        const storeNow = useSaySeeStore.getState();
        const pendingShare = storeNow.pendingReturnShareRoom;

        // 공유 사진방(가족방/모임방)에서 '내 사진 추가'를 위해 귀신비서로 우회해 온 경우: 점검 직후 끊김 없이 복귀 안내 말풍선 제공
        if (sourceTab === 'trash' && pendingShare) {
          window.setTimeout(() => {
            setSharedMonsterMessages((prev) => [
              ...prev,
              {
                id: `secretary_return_shared_room_${Date.now()}`,
                role: 'assistant',
                timestamp: nowTimeKo(),
                sourceTab,
                text: `내 컴퓨터 새 사진 색인과 점검이 완료되었습니다.\n아래 **[아까 보던 '${pendingShare.roomTitle}'으로 가서 내 사진 올리기]** 버튼을 누르면 사진방으로 돌아가 사진을 올리실 수 있습니다.`,
              },
            ]);
          }, 800);
        } else {
          // [v1.3] 일반 진입 시 첫 손보기 완료 직후 → 정기 검진(손없는 날) 알림 제안부터 시작 (귀신 라벨러는 [2. 👻 귀신검색] 유료 티어 소속으로 이관됨)
          const st = loadGhostSecretaryState();
          if (sourceTab === 'trash' && (!st.questStep || isExplicitFirstCareQuery)) {
            const quest = questPromptFor('son_free', st.nickname || '');
            if (quest) {
              saveGhostSecretaryState({
                ...st,
                questStep: 'son_free',
                ...(isExplicitFirstCareQuery ? { passportStep: undefined } : {}),
              });
              window.setTimeout(() => {
                setSharedMonsterMessages((prev) => [
                  ...prev,
                  {
                    id: `secretary_quest_${Date.now()}`,
                    role: 'assistant',
                    timestamp: nowTimeKo(),
                    sourceTab,
                    text: quest.text,
                    followUpSuggestions: quest.followUps,
                  },
                ]);
              }, 900);
            }
          }
        }
      }
      if (assistantMsg.repairSymptomQuery) {
        onTriggerOsRepair?.(assistantMsg.repairSymptomQuery);
        onRepairSymptomDetected?.(assistantMsg.repairSymptomQuery);
      }
    } catch {
      setSharedMonsterMessages((prev) => [
        ...prev,
        {
          id: `secretary_err_fallback_${Date.now()}`,
          role: 'assistant',
          timestamp: nowTimeKo(),
          sourceTab,
          text: '요청을 확인하는 중 일시적인 통신 지연이 있었습니다. 다시 한 번 말씀해 주시면 바로 이어서 처리해 드릴게요!',
          followUpSuggestions: ['설치된 프로그램 목록 보여줘', '내 PC 점검해줘'],
        },
      ]);
    } finally {
      setSharedMonsterBusy(false);
    }
  };

  const cleanupMediaRecorderFallback = () => {
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        mediaRecRef.current.stop();
      }
    } catch {
      /* ignore */
    }
    mediaRecRef.current = null;
    try {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      /* ignore */
    }
    mediaStreamRef.current = null;
  };

  const startMediaRecorderChatFallback = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setIsMicListening(false);
      onToast?.('마이크 권한이 없거나 음성 입력이 차단된 브라우저입니다.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      mediaStreamRef.current = stream;
      setIsMicListening(true);

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      let selectedMime = '';
      if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
        for (const t of preferredTypes) {
          if (MediaRecorder.isTypeSupported(t)) {
            selectedMime = t;
            break;
          }
        }
      }
      const chunks: Blob[] = [];
      const rec = selectedMime
        ? new MediaRecorder(stream, { mimeType: selectedMime })
        : new MediaRecorder(stream);
      mediaRecRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = async () => {
        setIsMicListening(false);
        try {
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          /* ignore */
        }
        mediaStreamRef.current = null;
        mediaRecRef.current = null;

        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (blob.size < 100 || submittedOnceRef.current) return;
        setInputText('음성을 텍스트로 변환하고 있습니다...');
        const transcribed = await transcribeAudioBlobViaCloud(blob);
        if (transcribed && !submittedOnceRef.current) {
          submittedOnceRef.current = true;
          setInputText('');
          void handleSend(normalizeSpokenKoreanQuery(transcribed), 'voice');
        } else {
          setInputText('');
          onToast?.('음성이 잘 들리지 않았습니다. 마이크 가까이에서 다시 말씀해 주세요.');
        }
      };
      rec.start(200);
      window.clearTimeout(silenceAutoTimerRef.current);
      silenceAutoTimerRef.current = window.setTimeout(() => {
        if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
          try {
            mediaRecRef.current.stop();
          } catch {
            /* ignore */
          }
        }
      }, 4200);
    } catch {
      setIsMicListening(false);
      onToast?.('마이크 권한을 허용해 주시거나 아래 입력창에 입력해 주세요.');
    }
  };

  const finalizeAndSubmitSpokenText = () => {
    window.clearTimeout(silenceAutoTimerRef.current);
    notifyMicSessionEndedForTts();
    const spoken = latestTranscriptRef.current.trim();
    if (spoken && !submittedOnceRef.current) {
      submittedOnceRef.current = true;
      latestTranscriptRef.current = '';
      setInputText('');
      void handleSend(normalizeSpokenKoreanQuery(spoken), 'voice');
    }
  };

  const toggleChatMicRecording = () => {
    unlockMobileAudioOnUserGesture();

    if (isMicListening) {
      window.clearTimeout(silenceAutoTimerRef.current);
      try {
        speechRecRef.current?.stop();
      } catch {
        /* ignore */
      }
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        cleanupMediaRecorderFallback();
      } else {
        setIsMicListening(false);
        finalizeAndSubmitSpokenText();
      }
      return;
    }

    latestTranscriptRef.current = '';
    submittedOnceRef.current = false;
    window.clearTimeout(silenceAutoTimerRef.current);

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      void startMediaRecorderChatFallback();
      return;
    }

    try {
      const srStartedAt = Date.now();
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = 'ko-KR';
      recognition.interimResults = true;
      recognition.continuous = false;
      speechRecRef.current = recognition;

      recognition.onstart = () => {
        setIsMicListening(true);
      };
      recognition.onresult = (event: any) => {
        const resultsArr = Array.from(event.results) as any[];
        const fullText = resultsArr
          .map((r: any) => String(r?.[0]?.transcript || ''))
          .join('')
          .trim();
        if (fullText) {
          latestTranscriptRef.current = fullText;
          setInputText(fullText);
        }
        const lastResult = resultsArr[resultsArr.length - 1];
        window.clearTimeout(silenceAutoTimerRef.current);
        if (lastResult?.isFinal && fullText) {
          silenceAutoTimerRef.current = window.setTimeout(() => {
            try {
              recognition.stop();
            } catch {
              /* ignore */
            }
            setIsMicListening(false);
            finalizeAndSubmitSpokenText();
          }, 650);
        } else if (fullText) {
          silenceAutoTimerRef.current = window.setTimeout(() => {
            try {
              recognition.stop();
            } catch {
              /* ignore */
            }
            setIsMicListening(false);
            finalizeAndSubmitSpokenText();
          }, 1600);
        }
      };
      recognition.onerror = (ev: any) => {
        window.clearTimeout(silenceAutoTimerRef.current);
        const errCode = String(ev?.error || '');
        if (latestTranscriptRef.current.trim()) {
          setIsMicListening(false);
          finalizeAndSubmitSpokenText();
          return;
        }
        if (errCode && errCode !== 'aborted' && errCode !== 'no-speech') {
          void startMediaRecorderChatFallback();
          return;
        }
        setIsMicListening(false);
      };
      recognition.onend = () => {
        if (!latestTranscriptRef.current.trim() && Date.now() - srStartedAt < 1400) {
          void startMediaRecorderChatFallback();
          return;
        }
        setIsMicListening(false);
        finalizeAndSubmitSpokenText();
      };
      recognition.start();
    } catch {
      void startMediaRecorderChatFallback();
    }
  };

  useEffect(() => {
    if (
      externalQueryTrigger &&
      externalQueryTrigger.id !== lastHandledTriggerIdRef.current &&
      externalQueryTrigger.query.trim()
    ) {
      lastHandledTriggerIdRef.current = externalQueryTrigger.id;
      void handleSend(externalQueryTrigger.query, 'text');
    }
  }, [externalQueryTrigger]);

  // [2026-12-03 멀린님 확정 — 데리고 점핑 후 대화 자동 이어가기]:
  // 타 페이지(2~5번 도킹 또는 온보딩 출시 후 스틱)에서 귀신이 유저를 1. 귀신비서로 데리고 넘어온 직후,
  // 방금 유저가 요청했던 대화를 중복 말풍선 없이 자연스럽게 이어서 바로 실행합니다.
  useEffect(() => {
    if (ghostScope !== 'secretary' || typeof window === 'undefined') return;
    const winAny = window as unknown as {
      __ghostiPendingJumpUtterance?: { query: string; subTab?: string; ts: number };
    };
    const pending = winAny.__ghostiPendingJumpUtterance;
    if (!pending || !pending.query) return;
    if (Date.now() - pending.ts > 15_000) {
      delete winAny.__ghostiPendingJumpUtterance;
      return;
    }
    delete winAny.__ghostiPendingJumpUtterance;
    const tid = window.setTimeout(() => {
      void handleSend(pending.query, 'text', { skipUserBubble: true });
    }, 280);
    return () => window.clearTimeout(tid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ghostScope]);

  // [v1.3 통과의례 완결]: 『1. 👻 귀신비서』 안에서 엔진이 연결된 순간, 탭 이탈 없이 뒤에서 조용히 내 진짜 파일을 인덱싱하면서
  // 채팅창에서는 축하 인사와 함께 실제 PC 1초 건강검진 → 홀림 퀘스트 → 얼굴 인식키 대화를 즉시 이어간다!
  useEffect(() => {
    if (sourceTab !== 'trash') return;
    // [1귀신-116 근본 수정]: 브라우저 새로고침(F5/재진입) 시 이전에 남아 있던 대기 질문이
    // 테스터가 아무 말도 안 했는데 갑자기 자동 실행되는 현상을 원천 차단합니다.
    const readFreshPendingCareQuery = (): string | null => {
      try {
        const navEntry = performance.getEntriesByType?.('navigation')?.[0] as
          | PerformanceNavigationTiming
          | undefined;
        if (navEntry?.type === 'reload') {
          sessionStorage.removeItem('ghosti_pending_secretary_care_query');
          return null;
        }
        const rawSaved = sessionStorage.getItem('ghosti_pending_secretary_care_query');
        if (!rawSaved) return null;
        const parsed = JSON.parse(rawSaved) as { q?: string; ts?: number };
        if (!parsed?.q || !parsed?.ts || Date.now() - Number(parsed.ts) > 120_000) {
          sessionStorage.removeItem('ghosti_pending_secretary_care_query');
          return null;
        }
        return String(parsed.q).trim() || null;
      } catch {
        try {
          sessionStorage.removeItem('ghosti_pending_secretary_care_query');
        } catch {
          /* ignore */
        }
        return null;
      }
    };

    let handledInThisMount = false;
    const onConnectedInSecretary = () => {
      if (
        handledInThisMount ||
        getSharedMonsterChatState().messages.some((m) =>
          m.id.startsWith('secretary_engine_rite_complete_')
        )
      ) {
        return;
      }
      handledInThisMount = true;
      const freshPending = readFreshPendingCareQuery();
      const pendingCare = freshPending || SECRETARY_FIRST_CARE_QUERY;
      try {
        sessionStorage.removeItem('ghosti_awaiting_engine_rite');
        sessionStorage.removeItem('ghosti_pending_secretary_care_query');
      } catch {
        /* ignore */
      }
      const curSt = loadGhostSecretaryState();
      const nickLabel = curSt.nickname ? `${curSt.nickname}님` : '회원님';
      setSharedMonsterMessages((prev) => {
        if (prev.some((m) => m.id.startsWith('secretary_engine_rite_complete_'))) return prev;
        return [
          ...prev,
          {
            id: `secretary_engine_rite_complete_${Date.now()}`,
            role: 'assistant',
            timestamp: nowTimeKo(),
            sourceTab: 'trash',
            text:
              `내 컴퓨터 연결이 완료되었습니다 ${nickLabel}. 백그라운드에서 내 사진·동영상·문서를 읽어두고 있습니다.\n` +
              `잠시 후 귀신검색에서 내 파일로 바로 검색하실 수 있습니다. 먼저 **내 컴퓨터 상태 분석표**를 보여드리겠습니다.`,
          },
        ];
      });
      window.setTimeout(async () => {
        if (
          getSharedMonsterChatState().messages.some((m) => m.cardKind === 'PC_SPEC_CONSULTATION')
        ) {
          return;
        }
        setSharedMonsterBusy(true);
        try {
          const routerReply = await processUnifiedMonsterChatQuery({
            query: pendingCare,
            sourceTab: 'trash',
            literacyLevel,
            ttsEnabled: false,
          });
          setSharedMonsterMessages((prev) => [...prev, routerReply]);
        } finally {
          setSharedMonsterBusy(false);
        }
      }, 1100);
    };

    const onZCoreConnectedBackup = () => {
      if (readFreshPendingCareQuery()) {
        onConnectedInSecretary();
      }
    };

    window.addEventListener('ghosti_engine_connected_in_secretary', onConnectedInSecretary);
    window.addEventListener('zCoreConnected', onZCoreConnectedBackup);
    return () => {
      window.removeEventListener('ghosti_engine_connected_in_secretary', onConnectedInSecretary);
      window.removeEventListener('zCoreConnected', onZCoreConnectedBackup);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTab]);

  useEffect(() => {
    const consumePendingToss = () => {
      try {
        const pending = sessionStorage.getItem('ghosti_pending_monster_query');
        if (pending && pending.trim()) {
          sessionStorage.removeItem('ghosti_pending_monster_query');
          void handleSend(pending.trim(), 'text');
        }
      } catch {
        /* ignore */
      }
    };
    consumePendingToss();

    const onTossEvent = (e: Event) => {
      const custom = e as CustomEvent<{ query?: string }>;
      const q = custom.detail?.query?.trim();
      if (q) {
        try {
          sessionStorage.removeItem('ghosti_pending_monster_query');
        } catch {
          /* ignore */
        }
        void handleSend(q, 'text');
      }
    };
    window.addEventListener('ghosti_toss_to_monster_chat', onTossEvent);
    return () => window.removeEventListener('ghosti_toss_to_monster_chat', onTossEvent);
  }, []);

  const currentRollingPlaceholder =
    activePlaceholderPool[placeholderIndex % activePlaceholderPool.length] ||
    activePlaceholderPool[0];

  return (
    <aside
      data-keep-dark="true"
      style={{
        background: 'linear-gradient(165deg, #0b1324 0%, #0f1b33 48%, #0a1426 100%)',
      }}
      className="relative flex flex-col h-[545px] min-h-[500px] sm:h-[calc(100dvh-92px)] sm:min-h-[700px] rounded-2xl border border-teal-400/25 shadow-[0_18px_48px_-14px_rgba(15,23,42,0.55)] overflow-hidden text-slate-100"
    >
      {/* 밤하늘 네온 오로라 & 반딧불 포인트 장식 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-14 -right-12 w-52 h-52 rounded-full blur-3xl opacity-35"
        style={{
          background: 'radial-gradient(circle, #2dd4bf 0%, #38bdf8 55%, transparent 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-20 -left-14 w-40 h-40 rounded-full blur-3xl opacity-20"
        style={{
          background: 'radial-gradient(circle, #34d399 0%, transparent 70%)',
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none ghosti-star-twinkle absolute top-5 right-14 w-1.5 h-1.5 rounded-full bg-teal-300 shadow-[0_0_8px_#5eead4]"
      />
      <span
        aria-hidden="true"
        style={{ animationDelay: '1.1s' }}
        className="pointer-events-none ghosti-star-twinkle absolute top-11 right-7 w-1 h-1 rounded-full bg-sky-300"
      />

      {/* 상단 헤더 */}
      <div className="relative z-10 px-4 pt-3.5 pb-3 bg-white/[0.03] backdrop-blur-md border-b border-white/10 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* 밤하늘에 빛나는 둥둥 애기귀신 아바타 */}
            <div className="relative shrink-0">
              <div
                aria-hidden="true"
                className="ghosti-halo-pulse absolute -inset-1.5 rounded-full blur-md"
                style={{
                  background: 'radial-gradient(circle, rgba(45,212,191,0.62) 0%, transparent 72%)',
                }}
              />
              <div
                className={`${
                  busy ? 'ghosti-avatar-thinking' : 'ghosti-avatar-float'
                } relative w-10 h-10 rounded-2xl bg-slate-900/90 border border-teal-400/45 shadow-[0_0_18px_rgba(45,212,191,0.3)] flex items-center justify-center overflow-hidden`}
              >
                <img
                  src={GHOST_SECRETARY_AVATAR_SRC}
                  alt=""
                  aria-hidden="true"
                  className="w-8 h-8 object-contain drop-shadow-[0_0_8px_rgba(94,234,212,0.6)]"
                />
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-teal-400 ring-2 ring-slate-900 shadow-[0_0_8px_#2dd4bf]" />
            </div>
            <span className="text-[14.5px] font-extrabold text-white tracking-tight whitespace-nowrap">
              귀신비서 Ghosti
            </span>
          </div>
          {isMobileOrStore && (
            <div className="flex items-center justify-end gap-1.5 shrink-0">
              {messages.length > 1 && ghostScope !== 'showroom' && (
                <button
                  type="button"
                  onClick={() => {
                    resetSharedMonsterChatToWelcome();
                    onToast?.('대화 기록을 깔끔하게 비웠습니다.');
                  }}
                  title="대화 비우기"
                  aria-label="대화 비우기"
                  className="inline-flex items-center justify-center w-6 h-6 rounded-full text-teal-100 hover:text-white hover:bg-white/15 transition cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <VoiceActorControlPill compact />
            </div>
          )}
        </div>
        {!isMobileOrStore && ghostScope === 'showroom' && (
          <div className="flex items-center justify-end gap-1 min-w-0">
            <span className="text-[11.5px] font-medium text-teal-100 truncate leading-snug text-right">
              {isPreLaunchView ? '정식 출시 전 · 기능 안내 전용' : '체험관 안내 · 궁금한 점을 물어보세요'}
            </span>
          </div>
        )}
        {!isMobileOrStore && ghostScope !== 'showroom' && (
          <div className="flex items-center justify-end gap-1 min-w-0">
            <span className="text-[11.5px] font-medium text-teal-100 truncate leading-snug text-right">
              {careScheduleSummary}
            </span>
            {messages.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  resetSharedMonsterChatToWelcome();
                  onToast?.('대화 기록을 깔끔하게 비웠습니다.');
                }}
                title="대화 비우기"
                aria-label="대화 비우기"
                className="inline-flex items-center justify-center w-5 h-5 rounded-full text-teal-100 hover:text-white hover:bg-white/15 transition cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={openCareSettingsModal}
              title="정기 손보기 일정 설정"
              aria-label="정기 손보기 일정 설정"
              className="inline-flex items-center justify-center w-5 h-5 rounded-full text-teal-100 hover:text-white hover:bg-white/15 transition cursor-pointer shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 정기 손보기 설정 팝업 모달 (Portal + React.memo 격리: 뷰포트 정중앙 · GPU 블러 경합 0ms) */}
      <WeeklyCareSettingsModal
        isOpen={careSettingsOpen}
        onClose={closeCareSettingsModal}
        onSaved={handleSavedCareSchedule}
      />

      {/* 대화 본문 */}
      <div
        ref={scrollContainerRef}
        className="relative z-10 flex-1 overflow-y-auto ghosti-dark-scroll px-3.5 sm:px-4 py-4 space-y-3.5 bg-transparent"
      >
        {(() => {
          const activePendingId =
            messages.find((m) => m.role !== 'user' && !completedSecretaryAnimIds.has(m.id))?.id ??
            null;
          let foundActive = false;
          return messages.map((msg, msgIdx) => {
            const isUser = msg.role === 'user';
            if (!isUser && activePendingId) {
              if (msg.id === activePendingId) {
                foundActive = true;
              } else if (foundActive && !completedSecretaryAnimIds.has(msg.id)) {
                return null;
              }
            }
            return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div className="flex items-center gap-1.5 mb-1 px-1">
                {isUser ? (
                  <>
                    <span className="text-[10.5px] text-slate-300">{msg.timestamp}</span>
                    <span className="text-[11px] font-semibold text-white flex items-center gap-1">
                      <span>나</span> <User className="w-3 h-3 text-teal-200" />
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[11px] font-semibold text-teal-200 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-lg bg-slate-900/90 border border-teal-400/40 shadow-[0_0_10px_rgba(45,212,191,0.22)] flex items-center justify-center overflow-hidden shrink-0">
                        <img
                          src={GHOST_SECRETARY_AVATAR_SRC}
                          alt=""
                          aria-hidden="true"
                          className="w-4 h-4 object-contain"
                        />
                      </span>
                      <span>고스티</span>
                    </span>
                    <span className="text-[10.5px] text-slate-300">{msg.timestamp}</span>
                  </>
                )}
              </div>

              <div
                className={`max-w-[95%] rounded-2xl px-3.5 py-2.5 text-[12px] leading-relaxed whitespace-pre-line break-words [overflow-wrap:anywhere] overflow-hidden ${
                  isUser
                    ? 'bg-gradient-to-r from-teal-400 to-cyan-400 text-slate-950 rounded-tr-sm font-semibold shadow-md'
                    : 'bg-white/[0.11] backdrop-blur-md border border-teal-400/25 text-white rounded-tl-sm shadow-lg'
                }`}
              >
                {isUser ? (
                  <span>{String(msg.text ?? '').replace(/\*\*/g, '')}</span>
                ) : (
                  <AnimatedSecretaryText
                    messageId={msg.id}
                    text={
                      !isMobileOrStore &&
                      sourceTab === 'trash' &&
                      Boolean(resolveStageProjectionSubTab(msg.cardKind, Boolean(msg.healthRecordIssued)))
                        ? summarizeProjectedChatMent(msg.text)
                        : msg.text
                    }
                    onProgressScroll={() => {
                      const el = scrollContainerRef.current;
                      if (el) el.scrollTop = el.scrollHeight;
                    }}
                    onComplete={() => setTick((t) => t + 1)}
                  />
                )}

                {!isUser && (() => {
                  const projectedTab =
                    !isMobileOrStore && sourceTab === 'trash'
                      ? resolveStageProjectionSubTab(msg.cardKind, Boolean(msg.healthRecordIssued))
                      : null;
                  if (projectedTab) {
                    const tabLabel =
                      projectedTab === 'restore' ? '복원 · 되돌리기' : 'PC 손보기';
                    return (
                      <div className="mt-2 pt-2 border-t border-white/15 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => focusProjectedSecretaryCard(msg.id, projectedTab)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-teal-400/20 hover:bg-teal-400/30 border border-teal-300/40 text-teal-100 text-[11.5px] font-semibold transition cursor-pointer"
                        >
                          <span>← 왼쪽 [{tabLabel}] 화면에서 결과 보기</span>
                        </button>
                      </div>
                    );
                  }
                  return (
                    <ChatBubbleCardErrorBoundary resetKey={msg.id}>
                      <MonsterInteractiveCardView
                        message={msg}
                        literacyLevel={literacyLevel}
                        onChangeLiteracyLevel={setSharedMonsterLiteracyLevel}
                        onUpdateMessage={(updated) =>
                          setSharedMonsterMessages((prev) =>
                            prev.map((m) => (m.id === updated.id ? updated : m))
                          )
                        }
                        onHealthRecordAdded={onHealthRecordAdded}
                        onJumpToSearch={onJumpToSearch}
                        onToast={onToast}
                      />
                    </ChatBubbleCardErrorBoundary>
                  );
                })()}

                {!isUser && msg.passportViralFamilyName && (
                  <div className="mt-2.5 pt-2 border-t border-white/15 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const famName = msg.passportViralFamilyName || '';
                        const st = useSaySeeStore.getState();
                        st.setActiveLoungeType?.('family');
                        st.setDesktopTab?.('share');
                        st.setMobileTab?.('share');
                        const guestPreviewUrl = `https://ghosti.sundreamer.app/?preview=guest&invite=family_${encodeURIComponent(famName)}`;
                        const shareText = `[귀신같이] 『${famName}』 가족 사진방 미리보기 링크입니다.\n${guestPreviewUrl}`;
                        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
                          try {
                            await navigator.share({
                              title: `『${famName}』 가족 사진방 미리보기`,
                              text: `『${famName}』 사진방을 확인해 보세요.`,
                              url: guestPreviewUrl,
                            });
                            return;
                          } catch {
                            /* Web Share 취소 시 클립보드 복사로 폴백 */
                          }
                        }
                        try {
                          await navigator.clipboard?.writeText(shareText);
                        } catch {
                          /* ignore */
                        }
                        onToast?.(
                          `『${famName}』 가족 사진방 미리보기 링크가 복사되었습니다.`,
                        );
                      }}
                      className="px-3 py-1.5 rounded-full bg-teal-400 hover:bg-teal-300 text-slate-950 text-[12px] font-bold transition cursor-pointer text-left"
                    >
                      『{msg.passportViralFamilyName}』 가족 사진방 링크 공유
                    </button>
                  </div>
                )}

                {!isUser &&
                  !isMobileOrStore &&
                  !isZCoreLive &&
                  !(
                    msg.followUpSuggestions &&
                    msg.followUpSuggestions.some((s) => /PC\s*엔진\(Merlin_Z_Core\.zip\)\s*내려받기/i.test(s))
                  ) &&
                  (msg.id.startsWith('secretary_open_engine_') ||
                    msg.id.startsWith('secretary_engine_on_need_install_') ||
                    msg.id.startsWith('secretary_download_zcore_') ||
                    /내\s*컴퓨터\s*연결\s*\(PC\s*엔진\)|PC\s*엔진.*필요합니다|컴퓨터\s*엔진\s*연결을\s*바로\s*시작|Merlin_Z_Core/i.test(
                      msg.text || ''
                    )) && (
                    <div className="mt-2.5 pt-2 border-t border-white/15 flex flex-wrap gap-1.5">
                      <a
                        href="/Merlin_Z_Core.zip"
                        download="Merlin_Z_Core.zip"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-teal-400 hover:bg-teal-300 text-slate-950 text-[12px] font-bold transition cursor-pointer no-underline"
                      >
                        ⬇️ PC 엔진(Merlin_Z_Core.zip) 내려받기
                      </a>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSend('내 컴퓨터 연결 다시 확인', 'text')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[12px] font-semibold transition cursor-pointer"
                      >
                        🔄 내 컴퓨터 연결 다시 확인
                      </button>
                    </div>
                  )}

                {!isUser && msg.showMobileToPcBridgeButton && (
                  <div className="mt-2.5 pt-2 border-t border-white/15 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await useSaySeeStore.getState().sharePcMasterUrlToKakao();
                        onToast?.(
                          '카카오톡(나에게 보내기) 및 클립보드에 PC 실행 링크를 저장했습니다.',
                        );
                      }}
                      className="px-3 py-1.5 rounded-full bg-teal-400 hover:bg-teal-300 text-slate-950 text-[12px] font-bold transition cursor-pointer text-left"
                    >
                      카카오톡에 PC 실행 링크 저장 / 주소 복사
                    </button>
                  </div>
                )}

              </div>

              {/* 고스티 말풍선과 분리된 유저 답변 선택 스틱 (항상 마지막 고스티 말풍선 아래에만 통일 스타일 + 1, 2, 3 번호 표시) */}
              {!isUser && msgIdx === messages.length - 1 && !busy && (() => {
                const sticks: Array<{ label: string; query: string }> = [];

                if (msg.followUpSuggestions && msg.followUpSuggestions.length > 0) {
                  let precedingUserText = '';
                  for (let k = msgIdx - 1; k >= 0; k--) {
                    if (messages[k]?.role === 'user') {
                      precedingUserText = messages[k].text || '';
                      break;
                    }
                  }
                  const rawSuggestions =
                    msg.cardKind === 'MISSING_FILE_EXONERATION'
                      ? msg.followUpSuggestions.filter(
                          (s) =>
                            !/^(?:응\s*|네\s*)?(?:원위치(?:로)?\s*|원래\s*(?:자리|위치)(?:로)?\s*|바탕화면(?:으로)?\s*)?(?:복구|복원|되살려|살려)(?:해\s*)?(?:줘|주세요|할래)?[.!~]*$/i.test(
                              String(s || '').trim()
                            )
                        )
                      : msg.followUpSuggestions;
                  const visibleSuggestions =
                    normalizeSuggestionChips(rawSuggestions, {
                      recentUserQuery: precedingUserText,
                      assistantReplyText: msg.text,
                    }) || [];
                  for (const s of visibleSuggestions) {
                    sticks.push({ label: s, query: s });
                  }
                } else if (
                  !isMobileOrStore &&
                  !awaitingNickname &&
                  messages.length === 1 &&
                  !/별명\(닉네임\)/.test(msg.text) &&
                  (msg.id === 'monster_welcome_init' || msg.id.startsWith('secretary_welcome_')) &&
                  !isZCoreLive
                ) {
                  // PC 엔진 미연결 시에만 대화형 단답 선택지 제공 (엔진 연결 후엔 왼쪽 본문 스틱으로 통합)
                  sticks.push(
                    {
                      label: '내 컴퓨터 연결하고 상태 분석하기',
                      query: '응, 엔진 연결하고 1초 건강검진 해줘',
                    },
                    {
                      label: '일단 둘러보기',
                      query: '일단 눈으로 구경부터 할래',
                    }
                  );
                } else if (
                  isMobileOrStore &&
                  messages.length === 1 &&
                  msgIdx === 0 &&
                  !awaitingNickname
                ) {
                  sticks.push(
                    { label: '사진 정리', query: '중복·연사 사진 정리해줘' },
                    { label: '얼굴 인식키', query: '나와 가족 얼굴 인식키 보여줘' }
                  );
                }

                activeChoiceSticksRef.current = sticks;
                if (sticks.length === 0) return null;

                return (
                  <div className="w-full flex flex-wrap justify-end gap-1.5 mt-2.5 pl-4">
                    {sticks.map((stick, sIdx) => (
                      <button
                        key={`${msg.id}-stick-${sIdx}`}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSend(stick.query, 'text')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.11] hover:bg-teal-400/20 border border-teal-400/35 text-[11.5px] font-semibold text-white transition cursor-pointer text-left break-words [overflow-wrap:anywhere]"
                      >
                        <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                          {sIdx + 1}
                        </span>
                        <span>{stick.label}</span>
                      </button>
                    ))}
                  </div>
                );
              })()}
            </div>
          );
          });
        })()}

        {busy && (
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-teal-300 px-2 py-1.5">
            <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse shadow-[0_0_8px_#2dd4bf]" />
            <span>고스티가 확인하고 있습니다...</span>
          </div>
        )}
      </div>

      {/* 공유방 복귀 바 */}
      {pendingReturnShareRoom && (
        <div className="relative z-10 px-3.5 py-2.5 border-t border-white/10 bg-white/[0.04] flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[12px] font-semibold text-teal-200 break-words leading-snug">
              『{pendingReturnShareRoom.roomTitle}』 사진 추가 대기 중
            </span>
            {!isZCoreLive && (
              <button
                type="button"
                onClick={() => void returnToSharedRoomAndOpenUpload()}
                className="text-[11px] font-medium text-slate-400 hover:text-white underline shrink-0 cursor-pointer"
              >
                그냥 방으로 돌아가기
              </button>
            )}
          </div>
          {isZCoreLive ? (
            <button
              type="button"
              onClick={() => void returnToSharedRoomAndOpenUpload()}
              className="w-full py-2 px-3.5 rounded-xl bg-gradient-to-r from-teal-400 to-cyan-400 hover:from-teal-300 hover:to-cyan-300 text-slate-950 font-bold text-[12.5px] transition-colors cursor-pointer flex items-center justify-center"
            >
              &lsquo;{pendingReturnShareRoom.roomTitle}&rsquo;으로 가서 내 사진 올리기
            </button>
          ) : (
            <p className="text-[11.5px] text-slate-400 leading-snug">
              위 채팅에서 내 컴퓨터 연결을 마치면 사진 올리기 버튼이 활성화됩니다.
            </p>
          )}
        </div>
      )}

      {/* 하단 네온 글래스 입력 독 */}
      <div className="relative z-10 px-3.5 py-3 border-t border-white/10 bg-[#091121]/85 backdrop-blur-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            unlockMobileAudioOnUserGesture();
            void handleSend(undefined, 'text');
          }}
          className={`flex ${
            isMobileOrStore ? 'items-center gap-1.5' : 'items-end gap-1.5 sm:gap-2'
          } w-full min-w-0`}
        >
          {isMobileOrStore ? (
            <input
              id="ghosti-secretary-chat-input"
              type="text"
              enterKeyHint="send"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (busy || !inputText.trim()) return;
                  unlockMobileAudioOnUserGesture();
                  void handleSend(undefined, 'text');
                }
              }}
              onFocus={() => {
                if (
                  typeof navigator !== 'undefined' &&
                  !/iPhone|iPad|iPod/i.test(navigator.userAgent || '')
                ) {
                  window.setTimeout(() => {
                    const el = scrollContainerRef.current;
                    if (el && el.scrollHeight - el.scrollTop - el.clientHeight > 8) {
                      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
                    }
                  }, 80);
                }
              }}
              placeholder={isMicListening ? '듣고 있습니다...' : currentRollingPlaceholder}
              style={{ height: 38, minHeight: 38, maxHeight: 38 }}
              className="flex-1 min-w-0 h-[38px] min-h-[38px] max-h-[38px] px-3 py-0 m-0 box-border appearance-none rounded-xl bg-white/[0.11] border border-teal-400/35 focus:border-teal-300 focus:ring-2 focus:ring-teal-400/35 focus:outline-none text-[12px] leading-[36px] text-white placeholder:text-[11px] placeholder:text-slate-300 transition-colors"
            />
          ) : (
            <textarea
              id="ghosti-secretary-chat-input"
              rows={2}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (busy || !inputText.trim()) return;
                  unlockMobileAudioOnUserGesture();
                  void handleSend(undefined, 'text');
                }
              }}
              placeholder={`예) ${currentRollingPlaceholder}`}
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white/[0.11] border border-teal-400/35 focus:border-teal-300 focus:ring-2 focus:ring-teal-400/35 focus:outline-none text-[12px] leading-snug text-white placeholder:text-[11px] placeholder:text-slate-300 resize-none transition-colors shadow-[0_6px_20px_-8px_rgba(45,212,191,0.22)]"
            />
          )}
          {isMobileOrStore && (
            <button
              type="button"
              onClick={toggleChatMicRecording}
              disabled={busy}
              title="음성으로 말하기"
              style={{ height: 38, minHeight: 38, maxHeight: 38 }}
              className={`h-[38px] min-h-[38px] max-h-[38px] px-2.5 sm:px-3 py-0 m-0 box-border rounded-xl text-[12px] leading-none font-semibold flex items-center justify-center gap-1 transition shrink-0 cursor-pointer border ${
                isMicListening
                  ? 'bg-rose-500 text-white border-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.4)]'
                  : 'bg-white/10 hover:bg-white/15 text-teal-200 border-teal-400/30'
              }`}
            >
              {isMicListening ? <MicOff className="w-4 h-4 shrink-0" /> : <Mic className="w-4 h-4 shrink-0" />}
              <span className="shrink-0">{isMicListening ? '듣는중' : '음성'}</span>
            </button>
          )}
          <button
            type="submit"
            disabled={busy || !inputText.trim()}
            aria-label="전송"
            style={isMobileOrStore ? { height: 38, minHeight: 38, maxHeight: 38 } : undefined}
            className={`${
              isMobileOrStore
                ? `h-[38px] min-h-[38px] max-h-[38px] ${
                    !inputText.trim() ? 'px-2.5' : 'px-3'
                  } py-0 m-0 box-border leading-none border border-transparent`
                : 'px-3.5 py-2.5'
            } rounded-xl bg-gradient-to-r from-teal-400 to-cyan-400 hover:from-teal-300 hover:to-cyan-300 disabled:opacity-40 text-slate-950 text-[12.5px] font-extrabold shadow-[0_0_16px_rgba(45,212,191,0.35)] flex items-center justify-center gap-1 transition shrink-0 cursor-pointer`}
          >
            <Send className="w-4 h-4 shrink-0" />
            {(!isMobileOrStore || Boolean(inputText.trim())) && <span className="shrink-0">전송</span>}
          </button>
        </form>
      </div>
    </aside>
  );
};

interface WeeklyCareSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (saved: { enabled: boolean }, summary: string) => void;
}

const WeeklyCareSettingsModal: React.FC<WeeklyCareSettingsModalProps> = React.memo(
  ({ isOpen, onClose, onSaved }) => {
    const [draftCareEnabled, setDraftCareEnabled] = useState<boolean>(true);
    const [draftCareFreq, setDraftCareFreq] = useState<CareScheduleFrequency>('weekly');
    const [draftCareDayOfWeek, setDraftCareDayOfWeek] = useState<number>(3);
    const [draftCareMonth, setDraftCareMonth] = useState<number>(1);
    const [draftCareDayOfMonth, setDraftCareDayOfMonth] = useState<number>(1);
    const [draftCareHour, setDraftCareHour] = useState<number>(13);

    useEffect(() => {
      if (!isOpen) return;
      const cur = loadWeeklyCareSchedule();
      setDraftCareEnabled(Boolean(cur.enabled));
      setDraftCareFreq(cur.frequency || 'weekly');
      setDraftCareDayOfWeek(typeof cur.dayOfWeek === 'number' ? cur.dayOfWeek : 3);
      setDraftCareMonth(cur.monthOfYear || 1);
      setDraftCareDayOfMonth(cur.dayOfMonth || 1);
      setDraftCareHour(typeof cur.hour === 'number' ? cur.hour : 13);

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen || typeof document === 'undefined') return null;

    const handleSave = () => {
      const saved = saveWeeklyCareSchedule({
        enabled: draftCareEnabled,
        frequency: draftCareFreq,
        dayOfWeek: draftCareDayOfWeek,
        monthOfYear: draftCareMonth,
        dayOfMonth: draftCareDayOfMonth,
        hour: draftCareHour,
        minute: 0,
      });
      const summary = formatCompactScheduleLabelKo(saved);
      onSaved(saved, summary);
    };

    return createPortal(
      <div
        data-keep-dark="true"
        role="dialog"
        aria-modal="true"
        aria-label="정기 손보기 일정 설정"
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/70 p-4"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            background: 'linear-gradient(165deg, #0d172b 0%, #111f38 100%)',
          }}
          className="w-full max-w-[340px] rounded-2xl border border-teal-400/30 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.75)] p-4 text-slate-100 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <div className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-teal-300" />
              <span className="text-[14px] font-bold text-white">정기 손보기 일정 설정</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* ON / OFF 토글 */}
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/[0.06] border border-white/10">
            <div>
              <div className="text-[13px] font-semibold text-white">정기 손보기 자동 알림</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {draftCareEnabled ? '설정한 일정에 맞춰 자동으로 알려드려요' : '꺼짐 (원할 때 직접 호출 가능)'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draftCareEnabled}
              onClick={() => setDraftCareEnabled((prev) => !prev)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                draftCareEnabled ? 'bg-teal-400' : 'bg-slate-600'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-slate-950 shadow transition-transform ${
                  draftCareEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* 주기 선택 (주 1회 / 월 1회 / 연 1회) */}
          <div className={`space-y-3 transition-opacity ${draftCareEnabled ? 'opacity-100' : 'opacity-45 pointer-events-none'}`}>
            <div className="space-y-1.5">
              <label className="text-[11.5px] font-semibold text-teal-200">반복 주기</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { key: 'weekly', label: '주 1회' },
                    { key: 'monthly', label: '월 1회' },
                    { key: 'yearly', label: '연 1회' },
                  ] as const
                ).map((item) => {
                  const active = draftCareFreq === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setDraftCareFreq(item.key)}
                      className={`py-2 rounded-xl text-[12.5px] font-bold border transition cursor-pointer ${
                        active
                          ? 'bg-gradient-to-r from-teal-400 to-cyan-400 text-slate-950 border-teal-300 shadow-[0_0_12px_rgba(45,212,191,0.35)]'
                          : 'bg-white/[0.06] hover:bg-white/10 text-slate-200 border-white/15'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 주 1회: 요일 선택 */}
            {draftCareFreq === 'weekly' && (
              <div className="space-y-1.5">
                <label className="text-[11.5px] font-semibold text-teal-200">요일</label>
                <div className="grid grid-cols-7 gap-1">
                  {['일', '월', '화', '수', '목', '금', '토'].map((dLabel, dIdx) => {
                    const active = draftCareDayOfWeek === dIdx;
                    return (
                      <button
                        key={dLabel}
                        type="button"
                        onClick={() => setDraftCareDayOfWeek(dIdx)}
                        className={`py-1.5 rounded-lg text-[12px] font-bold border transition cursor-pointer ${
                          active
                            ? 'bg-teal-400 text-slate-950 border-teal-300'
                            : 'bg-white/[0.06] hover:bg-white/10 text-slate-200 border-white/15'
                        }`}
                      >
                        {dLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 월 1회 / 연 1회: 월·일 선택 */}
            {(draftCareFreq === 'monthly' || draftCareFreq === 'yearly') && (
              <div className={`grid ${draftCareFreq === 'yearly' ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                {draftCareFreq === 'yearly' && (
                  <div className="space-y-1">
                    <label className="text-[11.5px] font-semibold text-teal-200">월</label>
                    <select
                      value={draftCareMonth}
                      onChange={(e) => setDraftCareMonth(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-teal-400/30 text-[12.5px] text-white focus:outline-none focus:border-teal-300"
                    >
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                        <option key={m} value={m} className="bg-slate-900 text-white">
                          매년 {m}월
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="space-y-1">
                  <label className="text-[11.5px] font-semibold text-teal-200">날짜</label>
                  <select
                    value={draftCareDayOfMonth}
                    onChange={(e) => setDraftCareDayOfMonth(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-teal-400/30 text-[12.5px] text-white focus:outline-none focus:border-teal-300"
                  >
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d} className="bg-slate-900 text-white">
                        {d}일
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* 시간 선택 */}
            <div className="space-y-1">
              <label className="text-[11.5px] font-semibold text-teal-200">시간</label>
              <select
                value={draftCareHour}
                onChange={(e) => setDraftCareHour(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-teal-400/30 text-[12.5px] text-white focus:outline-none focus:border-teal-300"
              >
                {[8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22].map((h) => (
                  <option key={h} value={h} className="bg-slate-900 text-white">
                    {h < 12 ? `오전 ${h}시` : h === 12 ? '오후 12시 (정오)' : `오후 ${h - 12}시`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 하단 버튼 */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-[12.5px] font-semibold transition cursor-pointer"
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-teal-400 to-cyan-400 hover:from-teal-300 hover:to-cyan-300 text-slate-950 text-[12.5px] font-extrabold shadow-[0_0_14px_rgba(45,212,191,0.35)] transition cursor-pointer"
            >
              저장
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }
);
