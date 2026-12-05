# 📋 귀신같이 (Ghosti) 1~4귀신 통합 세션 인계장 (`SESSION_HANDOVER.md` — 자동 합본)

> ⚠️ **[자동 합본 안내 — 직접 수정 금지]**: 본 파일은 `z_core_watcher.py`가 `SESSION_HANDOVER_1.md` ~ `SESSION_HANDOVER_4.md` 4개 파일을 기계적으로 이어붙여 생성합니다. 체크아웃 시 각 창은 **오직 자기 번호 파일(`docs/SESSION_HANDOVER_N.md`)만 수정**하세요.

---

# 🟢 `[1귀신]` 세션 인계장 (`SESSION_HANDOVER_1.md` — 온보딩 · 귀신비서 · 구독/인증키 총괄 · Z-코어)

- **최종 갱신 일시**: 2026-12-05 20:28 (KST · 체크아웃 완료 · 감시병 종료 `0 task running`)
- **담당 역할**: `[1귀신]` (온보딩 · `1. 귀신비서` · `6대 정리 탭(무료 사진 4 + Pro 영상·문서 2)` · 인앱 홍보/알림 단일 컨트롤 타워 · 얼굴 인식키 · 전 영역 FAQ · **`Ghosti 구독·권한 총괄(MerlinHub 연동 · PricingModal · VIP 베타 12/14~12/31 자동 Pro 개방)`** · **`오프라인 업무 PC용 Ed25519 Pro 인증키 & 공공/기관 무료 보증서 PDF`** · `4대 모드 전환기` · `SilentIndexingStatusBar` · Z-코어 총괄) *(※ 2026-12-05 멀린님 확정 1~5귀신 재편성: `1귀신=1.귀신비서+구독/인증키 총괄`, `2귀신=2.귀신검색`, `3귀신=3.내기통합`, `4귀신=4.사진공유`, `5귀신=5.업무공유[동면]`)*
- **세션 창 제목**: `1귀신`
- **최신 커밋 & 버전**: 웹(Netlify) 최신 푸시 `825ca079`, **`Z-Core v2.17.60`**, **모바일 앱 `v1.0.191` (자체 무료 웹 OTA ~1.81MB 탑재)**
- **노션 QA 상태**: `[1귀신]` **발견된 버그 `0건`** · 노션 미완료 `[3귀신]`/`[4귀신]` 카드 12장 `3·4·5귀신` 무사고 이관 완료 (`12/12`)

---

## 🚀 완료 내역 (2026-12-05)

### 0-0T. `[멀린님 확정 · 비서 크로스체크 0건 종결]` Wave 1 `SSOT v5.2 ➔ v5.3` 전 문서 In-Place 동기화 · `PricingModal.tsx` 4대 메뉴 비교표 & 10년 특판 배너 반영 · `1~5귀신` 역할 재편성 및 메뉴 순서(`3. 내 기기 통합` ➔ `4. 사진 공유`) 완결 (`825ca079`)
- **SSOT v5.3 / v2.19 전 문서 0건 정화**: `docs/` 원본 문서 전체(`README.md`, `귀신같이_기획서.md`, `기능명세.md`, `귀신같이_통합_가격표_마스터.md`, `귀신같이_가치명세서.md`, `정책_및_핵심원칙.md`, `상황별_슬로건_20261124_0110_Ghosti.md`, `귀신비서_FAQ_원본.md`, `손보기_최종기획안.md`, `카톡_인앱_무가입_1초_프리뷰_기획서.md` 등)에서 개인 30일 체험·손실회피 성적표·구 `13KB` 썸네일·구 `원본 무료 소장`·과장어(`초능력`) 등 구버전 잔재 `0건` 완전 정화 및 비서 3차 크로스체크 종결.
- **PC 웹 구독 안내 모달 개편 (`PricingModal.tsx`)**: 상단 **`🔥 1차 선착순 100명 한정 — 1년 가격(39,000원)으로 10년(120개월) 귀신 Pro 보장 특판`** 배너 + **`4대 메뉴 좌/우(🆓 평생 무료 vs 👑 귀신 Pro) 한눈 비교 도표`**(`1. 귀신비서 · 2. 귀신검색 · 3. 내 기기 통합 · 4. 사진 공유`) 반영, Wave 3 `업무 공유 Team` 결제 카드 비노출, 모바일 스토어 앱 `isStoreAppMode` Anti-Steering `0%` 비노출 100% 유지.
- **1~5귀신 역할 재편성 & UI 메뉴 순서 변경 (`DesktopSidebarAndHeader.tsx`, `MobileAppView.tsx`, `OnboardingModal.tsx`, `GhostiShowroomLanding.tsx`, `monsterChatRouter.ts`, `ghostSecretaryEngine.ts`, `AGENTS.md`)**:
  - PC 좌측 메뉴를 **`1. 귀신비서 ➔ 2. 귀신검색 ➔ 3. 내 기기 통합 ➔ 4. 사진 공유`** 4단으로 재정렬하고 **`5. 업무 공유`는 UI 완전 비노출**(모바일 상단 탭에서도 제외).
  - 기존 `4귀신(업무 공유)` ➔ **`5귀신`(`SESSION_HANDOVER_5.md`, 기상 시 자각 지침 각인, 동면 보관)**, 기존 `3귀신` ➔ **`3귀신`(`3. 내 기기 통합` 전담, `SESSION_HANDOVER_3.md`)** + **`4귀신`(`4. 사진 공유` 전담, `SESSION_HANDOVER_4.md` 신설 + 백엔드 `photoRoomBridgeOps.mjs` 물리 분리)**, `구독·권한 총괄 + 오프라인 Ed25519 Pro 인증키` ➔ **`1귀신` 이관 완료**.
  - `z_core_watcher.py` · `notion_qa.py` · `zcore_board.py` 1~5귀신 확장 및 노션 미완료 카드 12장(`업무 공유 5장 ➔ [5귀신-*]`, `사진 공유 4장 ➔ [4귀신-*]`, `내 기기 통합 3장 ➔ [3귀신-*]`) 무사고 이관 완료 + 비서(`Secretary`) 공유 공문 발송(`6d921ff`).

## 🎯 다음 체크인 시 1순위 과제 (`1귀신` Wave 1 본 개발 — 멀린님 확정 기준)
- [ ] **`1. 귀신비서` 6대 정리 탭 구현**: 기존 무료 사진 4대 탭 + **`🎬 5탭: 대용량·불량 동영상 정리`**(2초↓ 오촬영 / 480p↓ 저화질 / 500MB↑ 대용량) + **`📄 6탭: 중복·구버전·깨진 문서 정리`**(해시 동일 중복 / `0바이트` / 같은 폴더 `최종_진짜최종` 구버전 최신 1개 자동 보호) — 발견 용량·건수 진단은 무료 노출, `[휴지통으로 정리하기]` 실행만 `👑 귀신 Pro` 게이팅.
- [ ] **구독·VIP 베타 권한 플래그 정합화**: 현재 개발 중에는 기본 Pro 잠금 유지, **`2026-12-14 ~ 12-31` 베타 기간 링크 진입 유저 전원 자동 Pro 오픈**(별도 계정 플래그 불필요).
- [ ] **오프라인·폐쇄망 업무 PC용 `Ed25519` Pro 인증키(`Z-Core` 로컬 검증 + 웹 발급 UI) & `🟢 로컬 실행 중 · 파일 외부 전송: 0 bytes` 표시기 + `개인·기업·교육기관·국가·지자체·공공기관` 무료 보증서 PDF 확장 반영**.

---

## 🚀 완료 내역 (2026-12-04)

### 0-0S. `[멀린님 확정]` 귀신비서 고객센터 제안·분류 선택 · 고객 계정 대행 접수/수정(`PATCH`) · 답변 알림/답글 표시 완결
- **무조건 등록 금지 ➔ 먼저 제안·분류 선택 (`monsterChatRouter.ts`, `MonsterInteractiveCards.tsx`)**: 유저가 불편·버그·아이디어를 말하면 바로 등록하지 않고 Gemini(`gemini-3.5-flash-lite`) 정리 초안과 함께 **`🐛 버그·오류 접수` vs `💡 아이디어 제안 접수`** 선택을 먼저 제안(비로그인 시 고객 이메일 계정 로그인 안내).
- **고객 계정 대행 접수 + 링크 확인 + 접수 후 수정 (`blackbox.ts` `updateStudioSupportTicket`)**: 유저 승인 시 고객 실제 이메일 계정으로 스튜디오에 접수 대행 후 등록 게시물 직통 링크(`studioJumpUrl`)를 바로 표시하며, 수정 요청 시 동일 접수번호(`#ticketId`)를 `PATCH`로 수정 업데이트.
- **스튜디오 답글 푸시·채팅 대신 보여주기 + 링크 (`checkStudioSupportFeedbackLoop`)**: 스튜디오 처리 후 답글(`reply`)이 달리면 이메일 안내에 더해 귀신비서가 푸시 알림 및 채팅창에 답글 전문 + 게시물 링크 + 확인 피드백 버튼을 자동 표시. 노션 미션카드도 해당 흐름에 맞춰 갱신 완료.
- **귀신비서 대화 세션 계정별 로컬 영구 저장 (`monsterChatRouter.ts`, `MonsterStandardChatColumn.tsx`)**: 로그인 이메일 계정별 키(`ghosti_secretary_chat_history_v1::<email>`)로 최근 `60개` 말풍선·최대 `7일` 슬라이딩 경량 보관 및 새로고침 시 `0ms` 재타이핑 없이 즉시 복원(스튜디오 접수·답변 카드 링크 100% 보존 + 계정 전환 시 완전 격리 + 헤더 `[대화 비우기]` 버튼 추가).
- **모바일 웹 ➔ 정식 앱 스마트 배너 (`index.html`, `MobileWebSmartAppBanner.tsx`, `App.tsx`)**: iOS `Safari` 공식 스마트 앱 배너(`apple-itunes-app`, App ID `6836307976`) 및 안드로이드/인앱브라우저 상단 슬림 `[앱에서 열기]` 바(`intent://`/`ghosti://` 1탭 전환 · 스토어 폴백 · PC/정식 앱 내 `0px` 비노출) 추가.
- **비로그인 온보딩 크롬 로컬 네트워크(LNA) 권한 팝업 차단 (`zCoreBridge.ts`)**: 비로그인 온보딩 진입 시 `127.0.0.1:5199` 자동 탐지를 차단(`MerlinHub` 요청 완결).
- **VIP 베타 참여자 자동 로그 집계 & 귀신같이 어드민 (`betaMilestoneTracker.ts`, `GhostiAdminBetaDashboard.tsx`, `beta-participants-proxy.mjs`, `App.tsx`)**: 중복 폴백 제거 후 `MerlinHub` 단일 API(`POST /api/beta/ghosti-milestone` ➔ `public.ghosti_beta_milestones`)로 100% 단일화 완료, `https://ghosti.sundreamer.app/?admin=beta` 귀신같이 전용 어드민 페이지(서버 프록시 경유 `GET /api/beta/ghosti-participants` 실시간 표 + 기간/완주 필터 + 이메일 일괄 복사) 신설 및 4대 문서(`AGENTS.md`, `기능명세.md`, `귀신같이_기획서.md`, `SESSION_HANDOVER_1.md`) 동기화 완료.
- **온보딩 기관·기업 무료 보증서(PDF) 자동 발급 폼 (`InstitutionalCertModal.tsx`, `ShowroomLowerSections.tsx`, `GhostiShowroomLanding.tsx`)**: 소속 기관명·부서명·PC 대수·업무 이메일·관심 기능 4종 입력 시 대표이사 백은숙 직인 날인 공식 보증서(PDF 인쇄/저장) 즉시 발급 및 `studio` Supabase 리드(`b2g_certificate_leads` + 폴백) 자동 저장.
- **모바일 `1. 귀신비서` 음성(운전모드) vs 손타자 검색 엄격 분리 및 `2. 귀신검색` 직행 (`MonsterStandardChatColumn.tsx`, `monsterChatRouter.ts`, `Stage1MinimalCarePreview.tsx`, `DockedMiniGhostiPanel.tsx`)**: `isSpokenVoice` 플래그로 마이크 음성 발화 시에만 0토큰 로컬 검색·요약·카톡 전송을 실행하고, 모바일 손타자 채팅 검색은 `[2. 귀신검색]` 이동 카드(`SEARCH_ROUTING`)로 안내 + `ghosti:open-mobile-explorer` 이벤트로 방금 친 검색어를 자동 주입해 직행(`2귀신` 지적 완결).
- **긴 자연어 음성 검색 `0토큰` 온디바이스 키워드 추출 & 고난도 추론 전용 단골 AI 바통터치 (`voiceSearchAndAiBatonEngine.ts`, `monsterChatRouter.ts`, `MonsterInteractiveCards.tsx`)**: 말이 길어도 서버 Gemini 호출 0원으로 `analyzeKoreanSearchQuery` 핵심 키워드 추출 직결 + 독소조항 분석·반박 메일 작성 등 고난도 추론 질문만 유저 클릭 시 `[ChatGPT/Gemini 복사·열기]` 0원 바통터치(민감 비밀번호 시트 차단 유지).

### 0-0R. `[MerlinHub 즉시실행 완결]` Gemini 3.5 대응 및 고스티 비서 프롬프트 자동 캐싱(`4,200+` 토큰 정적/동적 분리) 정비
- **백엔드·엔진 Gemini 3.5 규격 일원화 (`monster-llm-chat.js`, `monsterChatRouter.ts`, `ghostCareAgentEngine.ts`)**: 레거시 `gemini-2.5-flash*` 및 `thinkingBudget: 0`을 전면 제거하고 `gemini-3.5-flash-lite` + `thinkingConfig: { thinkingLevel: 'minimal' }` + `thought` 추론 파트 필터링 + `cachedTokens` 메타 반환으로 통일.
- **보관료 `$0` 자동 캐싱(Implicit Caching · 90% 할인) 최적화**: 100% 불변 정적 `STATIC_SYSTEM_INSTRUCTION`(전 기능 SSOT + 실전 FAQ 16종 + Few-Shot 12종, 실측 `~6,500 토큰` > `4,096 토큰` 최소 기준)을 `systemInstruction` 필드로 완전 분리하고, 매 호출 바뀌는 동적 정보(유저명·현재 페이지·PC 실측 스펙·최근 4턴·현재 발화)만 `contents`(`userPrompt`)로 분리 전달. 허브 실서버 3연속 실측(`HTTP 200` · JSON 파싱 `3/3 PASS`) 및 6대 레이어(`AGENTS.md`, `기능명세.md`, `귀신같이_기획서.md`, `SESSION_HANDOVER_1.md`) 동기화 완료.

### 0-0P. `[전 귀신 필독 · 2026-12-04 멀린님 확정]` 모바일 네이티브 엔진 vs 자체 무료 웹 OTA(~1.8MB) 완전 분리 (`v1.0.191`)
- **아키텍처 분리 확정**:
  - **네이티브 엔진(알맹이 — OS 기능 변경 시에만 스토어 업데이트)**: 갤러리·문서 OS 접근 및 휴지통(`MediaStore`/`PhotoKit`), 안드로이드 안 쓰는 앱·악성 클리너 177종, PC↔폰 클립보드·퀵타일·IME, 백그라운드 파일 동기화, 푸시 단말 수신(발송은 멀린허브), 기본 오프라인 번들 및 자체 무료 웹 OTA 갱신기(`GhostiWebOtaManager`).
  - **웹 UI·로직(무심사 1분 즉시 반영)**: `npm run build` 시 `scripts/build_mobile_web_ota.mjs`가 `dist/ota/web_bundle.zip`(**약 1.8MB**, 외부 패키지 0)과 `dist/ota/manifest.json`(SHA-256 + `bundleId` + `minNativeVersion`)을 자동 생성.
  - **Android (`GhostiWebOtaManager.java`, `MainActivity.java`, `GhostiMobileCarePlugin.java`) & iOS (`SceneDelegate.swift` `GhostiWebOtaManager`, `CryptoKit`+`zlib`)**:
    - SHA-256 무결성 검증 + Zip Slip 차단 + 정적 대형 에셋(`models/`, `hub_assets/`, `*.wasm`)은 기기 내장 번들에서 0바이트 로컬 복사/클론.
    - **3중 안전 롤백 가드**: React 마운트 시 `confirmMobileWebOtaBoot()` 호출 ➔ 2회 연속 부팅 확인 실패 시 즉시 내장 안전 번들로 자동 롤백, 스토어 네이티브 버전 상승 시 구형 OTA 자동 폐기.
  - **다른 귀신들(`2·3·4귀신`) 주의사항**: 앞으로 `v1.0.191` 이상이 설치된 모바일 앱에서는 **순수 웹(`src/`) 수정 시 APK/iOS 버전을 매번 올릴 필요 없이 웹 푸시만으로 자동 OTA 반영**됩니다. (네이티브 Java/Swift/권한/플러그인 변경 시에만 `versionCode`/`MARKETING_VERSION` 상향!)

### 0-0Q. 귀신비서 PC/모바일 역할 분리 · 크롬·엣지·웨일 통합 속도 높이기 · QA 전량 완결 (2026-12-04)
- **일반 외부 AI 바통터치 제거 & PC/모바일 귀신비서 역할 분리**: PC 및 모바일 손타자 채팅 검색은 `[2. 귀신검색]`/`Ctrl+0` 안내(0토큰), 모바일 마이크 음성(운전모드) 발화 시에만 0토큰 로컬 검색·낭독·카톡 전송 및 고난도 문서 추론 전용 0원 단골 AI 바통터치 지원.
- **크롬·엣지·웨일 통합 속도 높이기 (`Z-Core v2.17.53+`, `BrowserSpeedBoostCard.tsx`, `plugin_browser_speed_boost.py`)**: 로그인·쿠키·즐겨찾기 100% 보존 + 2~3초 재시작 탭 자동 복구 + 메모리 절약 모드 자동 ON + 탭 복구 완료(+3/+8/+15초) 실시간 RAM 자동 갱신(작업 관리자 일치).
- **노션 QA 완결**: `[1귀신-11]`(PC 날짜 검색 차단), `[1귀신-114]`(손상 영상·남겨둔 항목 재검토), `[1귀신-116]`(새로고침 재전송 차단), `[1귀신-5]`(악성 클리너 177종 통일), `[1귀신-8]`(PC 사양 복사 버튼 + Gemini 블로킹 제거로 느려짐 진단 <1초 고속화), `[1귀신-14]`(모바일 앱 TTS 클라우드 절대 URL 교정), `[1귀신-20]`(연타 삭제 버튼 명확화), `[1귀신-117]`(실시간 RAM 작업 관리자 일치).

---

## 🚀 이전 완료 내역 (2026-12-02~03)

### 0-0O. 온보딩 `정식 출시 준비 중 · 공식 체험관 안내` 3D 부유(Levitation) 팝업 카드 업그레이드 (`48683b72`)
- **3D 부유 팝업 카드 UI/UX 구현 (`src/components/GhostiShowroomLanding.tsx`, `src/index.css`)**:
  - 기존 평면 안내 박스를 `perspective(900px)` 기반 3D 미세 틸트(`rotateX`/`rotateY`) + 상하 부유(`ghostiLaunchFloat3D`) + 카드 높이에 연동되는 바닥 그림자(`ghostiLaunchShadowPulse`)로 업그레이드(마우스 호버 시 일시 정지 및 광채 강화, `prefers-reduced-motion` 접근성 대응 포함).
  - 상단 하이라이트 림 + 하단 3D 베벨 두께(`border-b-[3px]`) + 5.2초 주기 대각선 유리 광택 스위프(`ghostiLaunchShimmer`) + 우측 상단 글로우 오브 + 라이브 펄스 도트(`animate-ping`) 필 배지 적용 후 `tsc --noEmit && vite build` 검증 및 배포 완료.

### 0-0N. `[멀린님 확정 · MerlinHub/Studio 협업]` 구독 해지 vs 현금·카드 환불 2중 정산 구조 귀신비서 창구 · 귀신코인 충전소 직통 오픈 · 스튜디오 CS 현행화 (`b93a8c44` ~ 최신)
- **2중 정산 구조 귀신비서 창구 구현 (`monsterChatRouter.ts`)**:
  - **1단계(구독 해지)**: 스튜디오로 넘기지 않고 고스티 내부에서 `merlin-hub-sdk v2.27.3`의 `cancelHubSubscription`으로 직접 처리(`preview: true`로 예상 환급 코인·할인 배제 정상가 일할 차감·패밀리 앱 코인 사용처·2중 구조 고지 ➔ 유저 확정 시 `preview: false` 즉시 해지 & 지갑 코인 환급 ➔ 2단계 현금/카드 환불 선택지 오픈). `"구독 해지 어떻게 해?"` 같은 단순 문의 시 안내 카드 먼저 노출(`be3d80bd`).
  - **2단계(남은 코인 현금/카드 환불)**: 현행 스튜디오 Supabase(`https://uiaeaifenopagazepcng.supabase.co`, `blackbox.ts`)로 `submitStudioSupportTicket` 대리 접수(실패 시 가짜 `GH-xxxxx` 번호 생성 영구 제거, 정직한 실패 안내 + 직접 접수 링크 제공, `b93a8c44`).
  - **귀신코인 충전소 결제창 직통 오픈**: 채팅에서 `"코인 충전해줘"`·`"코인 결제창 열어줘"` 요청 시 PC/웹 로그인 상태에서 `openPurchaseModal` 즉시 오픈(비로그인 시 `openLoginModal`, 모바일 스토어 심사 모드 비노출 준수).
  - **신규 체크인 영구 공유 3대 문서 등재**: `AGENTS.md` 하단 고유 규칙, `docs/기능명세.md`, `docs/SESSION_HANDOVER_1.md` + `GHOSTI_SYSTEM_PROMPT` / `GHOSTI_INFO_DESK` FAQ 동기화 완료(`1~4귀신` 신규 체크인 시 자동 숙지).
- **오늘 오후 추가 완결된 주요 QA/UX (`485b4f93` ~ `c89094dd`)**:
  - `1귀신-110`: 가족 얼굴 인식키 목록·병합 대상 가나다순(`ko-KR`) 정렬 및 `(N명 · 이름순)` 헤더.
  - `1귀신-109`/`111`/`2.`: `Multi-Prototype v21` AI/유튜브 썸네일 원천 차단(`isNonPortraitOrAiPhoto`), 병합 드롭다운·수동 추가 SSOT 통일(`getConfirmedFamilyPassportViews`), 가족 카드별 즉시 `[✅ 등록]` 버튼.
  - `1귀신-9`/`12`/`15`/`16`/`112`: 사진 정리 `shouldAutoSelectTrashPhoto` 전구간 통일, 400자+ 외부 AI 바통터치 클립보드 선복사, 미연결 날짜 검색 엔진 연결 안내, 프로필 `[구독 관리]` 누락 이슈 `[4귀신]` 카드로 분리.
  - `1호컴` 새로고침 시 `SilentIndexingStatusBar`가 `전체 분석 완료` ➔ `99%`로 되돌아가던 현상 수정(`80224105`), `3호컴(달나라)` 은행 보안앱 15분 유예 자동 재절전 안내 문구 보강(`eeb253dd`).

### 0-0M. `[멀린님 확정]` 고스티 본업 결과 좌측 손보기 창 100% 투사 · 채팅 티키타카 전용 · 얼굴 인식키 선제 권유 가드 · `Multi-Prototype v20` 얼굴 인식키 & 심층 제거/사진정리 QA 완결 (`0b7006da` ~ `4a254c18`)
- **고스티 본업 결과 좌측 손보기 창 투사 & 채팅 티키타카 원칙 + UX 정돈 (`932d370e`, `e584baba`, `988054db`, `4a254c18`, `56dd395e`)**:
  - 보안프로그램 실시간 점검(`SECURITY_SLEEP_RESULT_CARD` + `securitySleepPayload`) 및 PC 4대 종합 점검(`AGENT_CARE_BATCH_CARD`) 결과를 예외 없이 왼쪽 손보기 창 도표/카드에 투사하고, 우측 채팅창은 괄호 군더더기·강제 말줄임(`...`)·생 마크다운(`**`, `` ` ``) 없는 1~2문장 티키타카만 유지(`MonsterStandardChatColumn.tsx`, `monsterChatRouter.ts`, `Stage1MinimalCarePreview.tsx`).
  - 왼쪽 손보기 창에 작업·결과 화면(`catProjectedMsg`)이 열려 있을 때 하단 기본 추천 카드 2개 자동 숨김(`✕ 닫기` 시 복원).
  - **얼굴 인식키 선제 등록 권유 UX 가드**: PC 손보기·보안앱·사진 정리 결과/승인 화면을 보고 결정 중인 상태이거나 최소 1회 실제 효용 체험(PC 손보기 완료·귀신검색·사진 정리) 이전에는 선제 권유 끼어들기 차단.
  - 다중 보안앱 심층 제거 대기 타임아웃 `360초(6분)` 상향 + Windows 공식 제거창 진행 안내 + 완료 리포트 생 마크다운(`**`, `` ` ``, `🔥`) 및 상·하단 중복 제거(`MonsterInteractiveCards.tsx`, `ghostCareAgentEngine.ts`).
  - `2~5페이지` 우하단 `아기귀신 고스티` 플로팅 버튼 다크 고대비(`data-keep-dark="true"`) 수정 및 도킹 패널 오픈 시 좌측 메뉴 사이드바 유지(`DockedMiniGhostiPanel.tsx`).
  - 실서버 `/.netlify/functions/monster-llm-chat` `gemini-3.5-flash-lite` 정상 가동(`HTTP 200`) 검증 완료.
- **얼굴 인식키 특허 원안 다중 대표 벡터(`Multi-Prototype v20`) + 배타 경쟁(`Winner-Takes-All`) & 가족 삭제/재업로드 무결성 (`0b7006da` ~ `c1d819d6`)**:
  - 컷별 `embedding128` 및 인물별 `prototypeVectors` 독립 보존(수동 추가 평균 뭉개기 제거), 2인+ 배타 마진 `+0.05` / 단독 등록 고순도 `0.48` / 이질 벡터 자가 정화(`>= 0.36`), ONNX 워커 타임아웃 `30s` 상향, 가족 삭제 시 클라우드(`ghost_passports`)·로컬 벡터 캐시 실제 `DELETE` 및 재업로드 시 `rejectedKeys` 자동 해제.
- **사진 정리 정교화 & 프로필 구독 배지 복구 (`bd9cf523`, `4cf0b8ac`, `b340302d`)**:
  - 백색 문서·스크린샷 시트 중복 분류 초정밀 가드(`dHash<=1`, `RGB mean<=1.8`, `maxBlock<=8.0`, 파일크기차 `<=15%`), PC 로컬 영수증·메모 파일명 분류 및 30일 이내 기본 체크 해제 전구간 통일, `deviceEntitlement` 폴백으로 프로필 옆 `PRO/체험/팀` 배지 상시 표기 및 클릭 시 요금제 창 직결.

### 0-0L. 귀신비서 `gemini-3.5-flash-lite` 전면 라우팅 · `[1귀신]` 홍보/알림 컨트롤 타워 · 전 페이지 우측 슬림 고스티 도킹 패널 & 귀신 순간이동 · 교차 QA 완결 (`3280d365` ~ `b5bd56d5`)
- **초저원가 Gemini 전면 라우팅 & 딥리서치 6대 규칙 완결 (`e1d06008`, `6bfc73cb`, `fda1d4df`, `65fa8ffa`, `367a2522`, `45d04855`)**:
  - 백엔드(`netlify/functions/monster-llm-chat.js`): 1순위 `gemini-3.5-flash-lite`(`thinkingLevel: 'minimal'` · `systemInstruction` 정적 분리) ➔ 2순위 `gpt-4o-mini` 폴백 + IP·디바이스 하드 레이트리밋(게스트 일 5회·분당 2회 / 로그인 일 40회·분당 8회) + `GHOSTI_AI_ROUTER_MODE=legacy_fallback` 무중단 킬스위치.
  - 프론트 라우터(`monsterChatRouter.ts`, `MonsterStandardChatColumn.tsx`): 버튼·번호 스틱 = `0토큰` 직결, 자유 타이핑 = `Structured Outputs`(`replyKo` 140자 상한) + 정적 프리픽스 캐싱 + 최근 `4턴` 기억 + `3.5초` 타임아웃 4스틱 비상 폴백 + 미연결 시 2.6초 Z-코어 재시도 제거 + `appAction`(별명 동기화·프로필·요금제·메뉴 이동·귀신검색 이관·`switchTab`) 립서비스 0%.
  - 장난·무관 발화 `1회 친절 안내 ➔ 2회 연속 30분 0토큰 차단`(버튼·정상 명령 즉시 해제), Aha Moment 유료 전환 피로도 코드 강제(세션 1회·72h 간격·2회 무시 14일 휴지·에러/미연결/iOS/`사진 공유` 상황 0% 영구 차단), `injectZeroTokenSecretaryNotice` 0토큰 로컬 알림 타임라인 통합 및 **`[1귀신]` 인앱 홍보·알림 전담 SSOT**(`AGENTS.md`, `docs/기능명세.md`, `docs/귀신같이_기획서.md`) 명문화.
  - 2차 대화 QA + 3귀신 교차 QA 숨은 버그 5건(`f619afba`) + 셀프 테스트 가로채기 4건(`저녁`/`가격`/`환불 CS 오접수`/`메뉴 열기 검색 오인`) 전부 수정 후 `6 / 6 ALL PASS` 검증 완료.
- **온보딩 & `2~5번` 전 페이지 우측 슬림 고스티 도킹 패널(`336px`) + 좌측 사이드바 유지 + 대화 기반 귀신 순간이동 (`388c6716`, `c2bbd841`, `b5bd56d5`, `56dd395e`)**:
  - `DockedMiniGhostiPanel.tsx` 신규 구현 및 `DesktopDashboard.tsx` · `GhostiShowroomLanding.tsx`(`1280px+` 도킹 / 미만 드로어) 마운트, `currentPage` 맥락 자동 주입, 수동 `[크게]` 버튼 제거 후 얼굴 인식키·PC 손보기·사진 정리·복원 발화 시 `1. 귀신비서` 해당 탭으로 자동 순간이동 & 대화 연속 완결.
- **교차 버그헌팅 · 구독 감사 · `zCoreBridge` 백오프 · 노션 QA 정비**:
  - `[3귀신]` 영역 무인 버그헌팅 5건 리포트 발송 ➔ `[3귀신]` 수정·배포(`396088d5`) 회신 완료.
  - 허브 중앙 구독 연동 정밀 감사에서 치명적 버그 4건(`entitlement_v1.json` 27개 API 문지기 등) 적발 ➔ 멀린님 지시로 구독 관리 `[4귀신]` 담당 이관 및 `[4귀신]` 전수 수정·`MerlinHub` 협업 발송 완료.
  - `[4귀신]` 제안 `zCoreBridge.ts` 미연결 `loopback` CORS 폭주 지수 백오프(`5s ➔ 15s ➔ 30s`, 단일 프로브) 반영 및 회신 완료.
  - 노션 `[1귀신]` 보드: 무인 검증 완료 3장 `완료` 이동 + 2장 1번 항목 삭제 + `테스트 중(1) ➔ 재테스트 대기(2~5, 105 보존) ➔ 테스트 미션(6~20)` 순서 정렬 완료.

### 0-0K. 2026-12-02 집중 QA 및 근본 구조 개선 완결 (`fba53b51`, `Z-Core v2.16.84`, `4대 모드 전환기 v2.0.4`)
- **수동 `[조용한 정리 | 빠른 정리]` 토글 전면 제거 & 100% 자동 속도조절 전환 (`edda163e`, `SilentIndexingStatusBar.tsx`, `silentIndexingBrake.ts`, `aiPhotoFaceEngine.ts`)**: 8초 유휴 시 자동 고속 · 작업 중 자동 양보 + 진행 숫자 역행 단조 고정 + 클라우드 썸네일 타임아웃 단축(`2.5s/6s`).
- **4각도(`180° · 90° · 270°`) 정방향 자동 복원 & 화면 표시 동기화 (`onDeviceFacePassportEngine.ts` v18 · `photoOrientationStore.ts` · `plugin_ghosti_os.py` `v2.16.84`)**: 정상 `0°` 사진은 0ms 즉시 통과, EXIF 없는 180°/90°/270° 사진만 정방향 복원 + 검색 결과·크게보기·모바일 카드까지 원본 무손상 정방향 자동 동기화 + Z-Core `im.draft` ➔ `ImageOps.exif_transpose` 충돌 순서 교정.
- **인위적 인덱싱·얼굴 스캔 상한 전면 철폐 (`plugin_ghosti_os.py`, `onDeviceFacePassportEngine.ts`)**: PC 사진(6,000)·문서(12,000)·동영상(2,000)·로컬폴더·얼굴 스캔(260/4,000) 상한을 모두 해제해 수만 장도 전수 처리.
- **안전 캐시 정리 휴지통 `f_000xxx` 대량 오염 제거 & 개인 파일 3중 방어 (`plugin_ghosti_agent_care.py` `v2.16.58`, `MonsterInteractiveCards.tsx`)**: 화이트리스트 안전 캐시만 휴지통 오염 없이 즉시 직접 정리하고, 개인 폴더·파일 오삭제를 3중 차단.
- **외부 AI 바통터치 클립보드 오염 근본 제거 (`monsterChatRouter.ts`, `voiceSearchAndAiBatonEngine.ts`, `plugin_ghosti_os.py` `v2.16.77`)**: 일반 질문에 PC 문서를 임의 추측 첨부하던 동작 전면 제거, 5대 PC 사양 의존 고난도 상담일 때만 내 PC 실측 사양을 첨부하도록 정합화.
- **비로그인 첫 접속 PC 엔진 다운로드·연결·수동설치 인덱싱 정상화 (`MonsterStandardChatColumn.tsx`, `PassportRegistrationPanel.tsx`, `zCoreBridge.ts`)**: 엔진 미설치 안내 전 말풍선에 `/Merlin_Z_Core.zip` 즉시 다운로드 + 재확인 버튼 배치, 비로그인·미설치 시 얼굴 인식키 등록 잠금, 수동설치 개인무료 모드 로컬 엔진 연결 차단 해소(`canAccessLocalZCore` SSOT).
- **귀신비서 엔진 온오프(`merlinzcore://start` · `/__merlin/shutdown` · 중복실행 풍선알림 `v2.16.54`) & 모바일 로그아웃 시 내 폰 사진·인덱싱 100% 보존 (`GhostiHubInfraBridge.tsx`)**.
- **얼굴 인식키 동일 인물 통합·1장 삭제 버그·직접 등록 버튼·SFace 정밀 임계치(`0.45/0.46/0.44`) 교정 (`searchSlice.ts`, `passportRegistrationFlow.ts`, `PassportRegistrationPanel.tsx`, `ghostPassportSync.ts`)**.
- **4대 모드 전환기 `v2.0.4` 안정화 (`tools/ghosti_mode_switcher.py`, `index.html`)**: 프로모드 경유 시 팀모드 금고 덮어쓰기·페이지 복구 팝업·프로→팀 오전환·CSS 404 백지 원천 해결(1·2·4·5·6호컴 배포 완료, 3호컴만 당시 SSH 타임아웃).

### 0-0J. 귀신비서 실서버 무인 헤드리스 QA(파트 A/B/C 11종) · 라우팅 버그 3건 수정 및 11/11 PASS (`21fdc6e6`, `95901303`)
- **Playwright 헤드리스 배치 QA & 3건 즉시 수정 (`monsterChatRouter.ts`, `MonsterStandardChatColumn.tsx`)**: ① 일상 인사(`A1`)가 오프라인 엔진 안내 문구를 따라 말하던 컨텍스트 문구 교정, ② `"오늘"` 등 일상 단어 포함 시 날짜 파일 검색으로 오인하던 `hasDateFileSearchIntent` 조건 강화, ③ PC 미연결 상태의 획일적 `"속도 저하 원인"` 멘트를 광고·보안앱/용량·묵은 앱/바탕화면/사진 정리/복원 기록별 맞춤 안내로 분기 → 배포 후 재검증 **11/11 ALL PASS** 및 `docs/MORNING_QA_REPORT_20261202.md` 기록.

### 0-0I. `[멀린님 확정]` `1. 귀신비서` 전면 UX 개편 — 미드나잇 고스트 라운지 · PC 손보기 4대 폴더형 탭 · 중앙 풀폭 결과 투사 · Gemini 3갈래 지능 분기 & 일일 한도 · 시작프로그램 신규 등록 (`Z-Core v2.16.25`)
- **미드나잇 고스트 라운지 채팅창 & 번호 선택 스틱 (`MonsterStandardChatColumn.tsx`, `index.css`, `weeklyCareAndPlaceholderEngine.ts`)**: 네온 민트 다크 테마(`data-keep-dark="true"`) + 둥둥 애기귀신 아바타 + 헤더 정기 손보기 요약(`PC 손보기 좋은 매주 수요일 오후 1시`) 우측 정렬 및 작은 `⚙️` 설정 팝업(`주/월/연 1회 · ON/OFF`) + 말풍선 외부 분리 통일 스틱(`1/2/3` 번호 입력 자동 선택 · 선택 시 즉시 소멸) + 중복 헤더 `복원 기록` 버튼 제거.
- **PC 손보기 4대 폴더형 하위 탭 & 중앙 풀폭 결과 투사 (`Stage1MinimalCarePreview.tsx`, `MonsterInteractiveCards.tsx`, `passportRegistrationFlow.ts`)**: 온보딩 쇼룸과 동일한 `① 속도 높이기 / ② 광고·보안앱 / ③ 용량·묵은 앱 / ④ 바탕화면 정돈` 4대 폴더 탭(`React.memo` 분리로 0.001초 즉각 전환) + 비클릭 카드 & 하단 번호 스틱 + `[전체 한 번에 점검]` + 전 13종 손보기·복원 결과 중앙 풀폭 투사(`SECURITY_SLEEP_RESULT_CARD` 도표형 개편 + 우측 채팅창 핵심 1~2줄 요약 SSOT `summarizeProjectedChatMent`) + 정기 점검 카드 가짜 완료(`#1`) 근본 수정.
- **초저원가 Gemini 전면 라우팅(`gemini-3.5-flash-lite` 1순위) · 칼같은 3갈래 경계 · `[1귀신]` 홍보/알림 컨트롤 타워 + 시작프로그램 신규 등록 (`monsterChatRouter.ts`, `monster-llm-chat.js`, `plugin_ghosti_care_suite.py`, `Z-Core v2.16.25+`)**: 버튼·번호 스틱은 0토큰 직결, 자유 자연어는 백엔드 1순위 `gemini-3.5-flash-lite`(`Structured Outputs` · `thinkingLevel: 'minimal'` · 정적 `systemInstruction` 분리 · `replyKo` 140자 상한 · 최근 4턴 · `3.5초` 타임아웃 4스틱 비상 폴백 · IP 레이트리밋 게스트 일 5회/로그인 일 40회)로 처리하며, 무관 발화 1회 친절 안내 & 2회 연속 30분 0토큰 차단, `appAction`(별명·프로필·요금제·메뉴이동·귀신검색이관) 립서비스 0%, Aha Moment 젠틀 후킹(세션 1회·72h 간격·2회 무시 14일 휴지·사진공유 상황 영구 금지) 및 `/api/care/startup-add` 구현 완결.
- **3대 방 공통 `SilentIndexingStatusBar` `[1귀신]` 소관 통합 & 개발 폴더 제외 안내 (`Stage1MinimalCarePreview.tsx`)**: `1. 귀신비서` 본문 최하단에 `SilentIndexingStatusBar` 배치 + `🧹 사진 정리` 탭에 `excludedDevFolders` 1줄 안내 연동 및 `[3귀신]` 우체국 공식 회신 완료.

### 0-0H. `[멀린님 확정]` `1. 귀신비서` 중앙 본문 4대 서브메뉴(`🛠️ PC 손보기` · `🧹 사진 정리` · `🪪 나와 가족·지인 얼굴 인식키` · `🕰️ 복원 · 되돌리기`) 개편 & 비서 대화 주제별 자동 탭 전환 동기화 (`[2귀신]` 공동 반영)
- **`[내 프로필]` 내 숨은 버튼 철거 ➔ `1. 귀신비서` `[🪪 나와 가족·지인 얼굴 인식키]` 단일 통합 (`Stage1MinimalCarePreview.tsx`, `PassportRegistrationPanel.tsx`, `GhostiHubInfraBridge.tsx`, `passportRegistrationFlow.ts`)**: 우측 채팅창을 고정한 채 좌·중앙 작업 영역을 4대 서브메뉴(모바일/스토어 모드는 `PC 손보기` 제외 3탭)로 정리하고, 우측 비서 대화 주제에 따라 해당 서브메뉴 페이지를 자동 전환(`routeSecretarySubTabByUtterance`, `sessionStorage` 유지)하며 인물 옆 `[🔍 검색 결과 보기]` 클릭 시 독립 `👻 귀신검색창`에 해당 인물 사진만 즉시 표시되도록 완결.

### 0-0G. 얼굴 인식키 동일 인물 분할 서브 묶음 전수 흡수(`0.38` + `Cannot-Link` + 타인 배타 마진 `+0.04`) 및 다른 각도·날짜 사진 누락 근본 해결 (`2372ac5b`, `v1.0.165`)
- **클라우드·로컬 얼굴 인식키 동기화 2단계 서브 묶음 전수 흡수 (`ghostPassportSync.ts`, `passportRegistrationFlow.ts`, `onDeviceFacePassportEngine.ts`)**: `reconcileCloudPassportsWithFaceClusters`가 가장 유사한 딱 1개 묶음만 매칭하고 동일 인물의 나머지 분할 서브 묶음(다른 날·다른 표정·각도)을 누락하던 결함을 수정하고, OpenCV SFace 128D 공식 동일인 기준(`0.363`)에 맞춘 `0.38` 하한 + `Cannot-Link`(같은 사진 동시 등장 차단) + 타 등록 인물 대비 `+0.04` 배타 마진(`matchesExclusiveRegisteredPerson`)을 적용해 타 가족 혼입 없이 동일 인물 사진 전수를 검색 적중하도록 개선.

### 0-0F. 운전·이동 중 스마트폰 전용 ‘말로 찾아 카톡 자동 올리기 & 상대방 이름 클립보드 자동 복사’ 구현 및 불필요한 PC 카톡 자동 장전 제거 (`9e3f230a`, `73ea3574`, `v1.0.164`)
- **모바일 네이티브 즉시 자동 오픈 (`GhostiMobileCarePlugin.java`, `SceneDelegate.swift`, `ghostiMobileCareBridge.ts`, `mobileDocumentImportService.ts`)**: 스마트폰에서 말/글로 카톡 전달을 요청하면 비서가 갤러리 원본 사진(`MediaStore` / `PHAsset` 무변환 원본) 또는 내 폰 문서 원본 바이너리(`IndexedDB doc_blobs`)를 찾아 **중간 버튼 대기 없이 곧바로 카카오톡 전송 화면을 자동 오픈**하고, 상대방 이름(`김 대리님` 등)도 클립보드에 자동 복사해 유저가 대화방 선택 후 전송만 누르도록 완결.
- **PC 환경 불필요한 카톡 파일 장전·`Ctrl+V` 안내 완전 제거 (`voiceSearchAndAiBatonEngine.ts`, `monsterChatRouter.ts`, `searchSlice.ts`, `ghostSecretaryEngine.ts`)**: 마우스·탐색기를 바로 쓸 수 있는 PC에서 억지로 카톡 창을 제어하거나 클립보드 붙여넣기를 안내하던 구 분기와 PC용 카톡 전달 추천 칩·구 노션 미션 카드를 전수 소거하고, 스마트폰 전용 기능 안내 및 파일 위치 확인으로 정합화.

### 0-0E. 귀신비서 사진 정리 후보·중복 연사 세트 수(`4세트 / 136장` 역행) 불일치 재발 근본 해결 (`assistantOnboardingSlice.ts`, `mobilePhotoPicker.ts`)
- **정적 코퍼스 비동기 보강(`pendingStaticCorpusHydration`) 시 광학 감사 결과 덮어쓰기 경합 제거**: 첫 화면 즉시 렌더링 직후 백그라운드 정적 코퍼스(`hydratedDs`)가 도착할 때, 이미 IndexedDB 광학 캐시(`applyCachedPcOpticalAuditInstant`)로 계산된 전체 실제 연사(`56세트`)와 `trashCategory`·`selectedTrashIds`를 정적 JSON 임시 값(`4세트`)으로 덮어쓰고 `sessionStorage` 스냅샷까지 오염시키던 레이스 컨디션을 제거(보강 직후 `applyCachedPcOpticalAuditInstant` 즉시 재적용 + `Stage 1` 직렬 대기 + `sessionStorage` 키 `v4` 갱신).

### 0-0D. 귀신비서 프로그램 심층 제거(`안랩 V3` 등) 미실행 및 거짓 `'제거 완료'` 보고 근본 해결 (`Z-Core v2.15.29`)
- **레지스트리 `UninstallString` 따옴표 없는 공백 경로(`C:\Program Files\...`) 정밀 파싱 & `ShellExecuteExW` 공식 제거창 완료 대기 (`plugin_ghosti_care_suite.py`, `plugin_ghosti_agent_care.py`)**: 기존 `shlex.split`이 따옴표 없는 `C:\Program Files\AhnLab\...`를 `C:\Program`으로 잘라 공식 언인스톨러가 실행되지 않던 버그를 `_split_uninstall_exe_and_args`로 해결하고, 커널 자가보호 백신(`AhnLab V3`·`Safe Transaction`·`알약` 등)은 무소음(`/S`) 대신 대화형 공식 제거창을 관리자 권한으로 띄워 프로세스·레지스트리 소멸까지 실시간 대기하도록 개선.
- **사후 재스캔(`post_scan`) 진실 검증 게이트 탑재 (`0%` 거짓 완료 보고 차단)**: 커널 자가보호로 인해 실제 제거가 아직 완료되지 않았거나 UAC가 취소되었을 때 `0개 / 0.0MB`인 채 초록색 `'제거 완료'`로 거짓 표시하던 문제를 원천 차단하고(`ok: False`), 커널 자가보호 사유와 화면에 뜬 공식 제거창 클릭 안내를 정직하게 표시하도록 완결(`MonsterInteractiveCards.tsx`, `monsterChatRouter.ts`).

### 0-0C. 귀신비서 은행·관공서 보안프로그램(`INISAFE CrossWeb EX Client` 등) 트레이·백그라운드 미종료 및 자가보호(`AhnLab Safe Transaction`) 탐지 근본 해결 (`Z-Core v2.15.9`)
- **표준 권한 프로세스 경로 조회(`QueryFullProcessImageNameW`) & 보안 벤더 폴더 매칭 (`plugin_ghosti_care_suite.py`, `security_services_whitelist.json`)**: 관리자(`High IL`) 권한으로 떠 있는 `INISAFE CrossWeb EX Client Tray`(`CWEXClient.exe` 등) 및 `AhnLab Safe Transaction`(`StSess.exe`/`StSess32.exe`)에서 `psutil` `exe` 경로가 비어 누락되던 문제를 `OpenProcess(0x1000) + QueryFullProcessImageNameW` 및 보안사 설치 경로 매칭으로 100% 포착.
- **최고권한 헬퍼 트레이 동반 종료 + `WM_CLOSE` 트레이 아이콘 회수 + SCM 자동 복구(`sc failure`) 차단**: 서비스만 중지되고 관리자 권한 트레이 프로세스가 살아남거나 SCM `FailureActions`로 되살아나던 결함을 `WM_CLOSE(0x0010)` 선행 전송(트레이 아이콘 자진 제거) + 승격 헬퍼 Zero-Trust `bridgePids` 종료 + `sc failure reset= 0 actions= ""`로 근본 차단하고, `AhnLab Safe Transaction` 등 커널 자가보호 상주 사유 안내를 명확화(`monsterChatRouter.ts`).

### 0-0A. 안드로이드 모바일 앱 `[1. 귀신비서]` 악성 클리너·광고앱 상시 점검 안내 통합 및 iOS 구독 안내 정합화 (`v1.0.153`)
- **Android `[안 쓰는 앱 솎아내기 · 악성 클리너 점검]` 카드 인라인 점검 섹션 탑재 (`MobileUnusedAppsCleanerCard.tsx`, `MobileCleanerRescueBanner.tsx`)**: 평시 0건일 때 상단 0층 배너는 `0px` 비노출 원칙을 유지하면서도, 안드로이드 전용 카드 내부 최상단에 `[사용 정보 접근 허용]` 전에도 즉시 작동하는 **`악성 클리너 · 광고앱 점검 (178종 기준)`** 상태 안내와 `[Play 정기구독 확인]`·`[구글 계정 권한 확인]`·`[다시 점검]` 버튼을 상시 노출(감지 시 3단 구출 전환, iOS는 `return null` 영구 비노출 유지).
- **모바일 비서 채팅 `광고앱·악성앱 점검` 의도 보강 (`ghostSecretaryEngine.ts`, `monsterChatRouter.ts`)**: `"광고앱 점검해줘"`, `"악성앱 확인"` 발화 시 안드로이드는 클리너 3단 구출 스캔으로 직결하고 아이폰은 `[아이폰 설정 > 내 이름(Apple 계정) > 구독]` 경로만 안내하도록 동기화 후 양대 스토어 **`v1.0.153 (153)`** 빌드·배포.

### 0-0. 귀신비서 대화 중 화면 표시 오류(`v3 삭제해줘` 등) 4중 근본 해결 (`HubErrorBoundary` · 카드 격리 · DOM 변조 방어 · `V3 Lite` 정밀 타겟팅)
- **`HubErrorBoundary` 누적 카운터 리셋 & 클린 서브트리(`remountKey`) 자동 복구**: 과거 일시적 글리치로 `autoRetryCount`가 누적된 뒤 다음 DOM/렌더 글리치 시 재시도 없이 즉시 화면 표시 오류 창을 띄우던 결함을 해결하기 위해 4초 안정 유지 시 카운터를 `0`으로 초기화하고 `remountKey` 증가로 변조된 DOM 서브트리를 깨끗이 교체하도록 개선.
- **비서 말풍선 단위 `ChatBubbleCardErrorBoundary` 격리 & Bare Text Node 제거 (`MonsterStandardChatColumn.tsx`, `MonsterInteractiveCards.tsx`)**: 개별 카드 렌더링 예외가 전체 앱 에러 화면으로 번지지 않도록 격리하고, 한국어 입력기·보안 확장프로그램의 텍스트 노드 래핑(`removeChild`/`insertBefore`) 충돌을 막기 위해 `AnimatedSecretaryText` 문장·완료 DOM 구조를 단일화 및 비정형 배열·문자열 필드를 전수 방어.
- **`v3 삭제해줘` 정밀 라우팅 (`ghostCareAgentEngine.ts`, `monsterChatRouter.ts`)**: 직전 스캔 컨텍스트가 있을 때도 단일 앱 명시 삭제 명령은 심층 제거(`DEEP_UNINSTALL_GATE`)로 직결하고, 단독 `'v3'` 질의를 `'V3 Lite'`로 정규화해 공동인증서 모듈(`CROSSCERT UniCRSV3`) 오매칭을 원천 차단.

### 0. `Z-Core v2.14.79` 무음 자동 업데이트(`_bg_swap_worker`) 엔진 동반사 · `.exe` 증발 2대 버그 근본 수정 (`[즉시실행]` 완결)
- **Job Object 동반사 차단 핸드오버 (`_spawn_detached_zcore_replacement`)**: Windows `CREATE_BREAKAWAY_FROM_JOB | DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW` 우선 분리 기동 + Job breakaway 거부 시 작업 스케줄러 단발 실행(`MerlinZCoreHandover`) 폴백 + `0.15초` 맹목 종료 대신 포트 `5199/__merlin/health` 생존 확인 후 종료 및 `MERLIN_ZCORE_HANDOVER_FROM_PID` 보호 반영.
- **원자적 `Rename-Aside` 100% 롤백 & 정식 폴더(`MerlinFamily`) 동기화 락 보호**: `_internal` 잠금 시 `current_exe` 이동 전 즉시 폴백 및 모든 단계 `OSError` 시 `zombie_exe`/`zombie_int` 즉시 원복 보장, `core_win32.INSTALL_SYNC_LOCK`으로 `ensure_persistent_frozen_install()`과 `_self_purge_legacy_conflicts()` 간 경합(`.zombie_*.tmp`·`_internal.staging` 방치) 원천 제거.

### 0-1. 온보딩 쇼룸 `PC 손보기 (4대 점검)` 3번 칸 전 항목 조치 선택 드롭다운 토글 제공 & 얼굴 인식키 무결성 완결 (`d3b81a6b`, `5c65e93a`)
- **온보딩 쇼룸 `③ 용량 · 묵은 앱` 1·3번째 항목 조치 선택 드롭다운 추가 (`ShowroomSecretaryDemo.tsx`)**: 기존 단일 정적 배지로만 표시되던 `크롬 · 엣지 · 카카오톡 임시 캐시`(`임시파일만 비우기` ↔ `브라우저 캐시만 비우기` ↔ `건드리지 않고 유지`)와 `윈도우 최대절전 예약 파일`(`용량 바로 회수` ↔ `절반만 줄이기` ↔ `끄지 않고 그대로 유지`)에도 우측 조치 변경 선택 토글을 완비하고 선택 옵션별 확보 용량(`+3.1GB` / `+3.2GB`) 및 체크박스 연동 반영.
- **타인 얼굴 오병합 원천 차단 (`validateClusterMergeCompatibility`)**: 가족 얼굴 후보에서 `[👤 내 사진이에요 (내 얼굴 인식키에 합치기)]` · `[이미 등록한 같은 분과 합치기]` 또는 동일 이름 입력 시, 같은 사진 동시 등장(`Cannot-Link`) 또는 `SFace 128D` 코사인 유사도 미달(`일반 < 0.42`, `선글라스·정면 상호보완 < 0.38`)인 타인 얼굴은 합쳐지지 않도록 즉시 차단하고 별도 가족 등록을 안내.
- **좌측 패널 등록 가족 목록(`현재 등록된 가족 얼굴 인식키 N명`) 상시 확인 & 비서 선택지 개선**: `PassportRegistrationPanel.tsx` 상단에 `👤 내 얼굴 인식키` / `👨‍👩‍👧 가족 얼굴 인식키` 전환 탭과 등록된 가족별 확정 사진·개별 `🗑` 삭제·`+ 독사진 1장 추가` 섹션을 제공하고, 가족 등록 완료 후 새 후보가 0명일 때는 비서 선택지를 `[등록된 가족 얼굴 확인·추가]`로 전환해 중복 등록 권유를 제거.
- **관계 호칭(`'엄마·아드님·따님'` 등) 실명 검증 & 독립 `귀신검색창` 0.001초 다중 창 검색 동기화**: `RELATION_TAG_RE`에 `'아드·따'` 등 존칭 변형을 보강하고 미입력 카드는 유령 확정 대신 건너뛰기로 처리하며, 수동 독사진 업로드의 `__폴더_해시6` 원본 파일명 매칭 + `ontologyPrimaryTags` 폴더명 노이즈 면역 + `storage` 이벤트 실시간 동기화로 이미 열려 있는 독립 `👻 귀신검색창`(`?ghostSearchWindow=1`)에서도 새로고침 없이 등록된 모든 실명·별명이 100% 검색 적중하도록 완결.

### 1. PWA `sw.js` `ERR_FAILED` 근본 제거 및 얼굴 인식키 1인 독사진 정책 (`4d07bc2b`, `48dff807`)
- **PWA `public/sw.js` 네비게이션 가로채기 철거**: `sw.js`(`ghosti-pwa-v20261201-v32`)의 네비게이션 가로채기를 제거하여 새로고침 시 간헐적 `ERR_FAILED` 오류를 근본 차단.
- **얼굴 인식키 수동 업로드 1인 독사진 전용 정책 & 무한 로딩 해소 (`48dff807`)**: 2명 이상 얼굴이 검출된 단체·커플 사진 수동 업로드를 즉시 차단하고 백그라운드 전체 스캔 비블로킹화로 `'얼굴 확인 중...'` 멈춤을 제거.

### 1. `Merlin Z-Core` 포트 5199 커널 좀비 잠금 근본 방어 (`v2.14.52` ➔ `v2.14.56`)
- **원인 규명 및 근본 수정**: `GoogleDriveFS.exe` (`G:` 가상 드라이브) 커널 I/O 대기 스레드로 인해 프로세스 종료 시 포트 `5199`가 커널에 묶이던 현상을 차단하기 위해, `--replace` 재기동 및 `os._exit(0)` 직전에 `_release_active_http_server_socket()`으로 리스닝 소켓을 명시적으로 `shutdown(SHUT_RDWR)` + `close()`하도록 양쪽 데몬(`os_agent` · `core_power_agent`)에 반영하고, `G:` 가상 드라이브 초기 스캔 상한을 `90.0s ➔ 12.0s`로 단축.
- **3호컴(달나라 QA) 복구 및 자동 업데이트**: 재부팅 후 `v2.14.51` 기동 확인 및 `z_core_watcher.py` `expected_ver` 버그 수정 완료.

### 2. 얼굴 인식키 4대 근본 해결 & 수동 1장 추가 무결성 강화 (`49eeac46`, `d0147752`)
- **진입점 일원화 & 귀신검색 납치 원천 차단**: `"등록된 얼굴 슬롯 보여줘"`, `"가족 얼굴 등록"`, `"얼굴 인식키 확인"` 발화가 `2. 귀신검색`으로 튕기지 않고 `1. 귀신비서` 좌측 `PassportRegistrationPanel`을 즉시 열도록 `MonsterStandardChatColumn.tsx` · `monsterChatRouter.ts` · `shortformCurationEngine.ts` · `ghostSecretaryEngine.ts` 통합 수정.
- **방해 팝업 영구 해제**: `PassportRegistrationPanel.tsx` · `FaceMemberRegistryModal.tsx` 전체 루트에 `data-allow-secretary-jump="true"` 적용.
- **본인·가족 공통 1인 독사진 수동 직접 등록 + 2명 이상 단체사진 차단 + 타인 차단 + 5장 상한 강제**: 자동 후보(3장+)가 없어도 독사진 1장으로 직접 등록 가능하며, 2명 이상 얼굴이 함께 나온 사진은 즉시 차단하고 독사진 선택을 안내. 이미 등록된 인물과 다른 얼굴(코사인 유사도 `< 0.42`)도 즉시 차단하며 시기 바구니(성인 10년 / 미성년 5년 주기)당 최대 5장 상한을 수동 추가·조회·삭제 모두에 엄격 적용.
- **노션 카드 `'여권'` ➔ `'얼굴 인식키'` 일원화**: 카드 `422f9ffd-2c1d-8195-9fae-fe90140ffb6e` 제목·본문 전면 수정 후 완료.

### 4. 은행·관공서 보안절전 실제 제품명 표기 & 자식 트레이 종료 (`0b359c0f`, `v2.14.56`)
- **제품명 투명 표기**: `security_services_whitelist.json`을 익명 문구 대신 실제 제품명(`INISAFE CrossWeb EX`, `TouchEn nxKey`, `VeraPort` 등) + 중립 기능 설명으로 교체하고, 커널 자가보호 모듈(`AhnLab Safe Transaction` 등)은 `[안 쓰는 보안앱 완전 삭제]` 권장 대상으로 구분 안내.
- **관리자 권한 자식 트레이 동반 종료**: `_perform_direct_sc_operations`에서 보안 서비스 중지 시 연관 트레이 프로세스(`CrossEXService.exe` 등)를 `taskkill /F /T /IM`으로 함께 종료.
- **후속 질문 직결**: `"무슨 프로그램을 재운거야?"` 질문이 PC 사양 진단으로 튕기지 않고 절전 보안 모듈 명단을 즉시 답하도록 `monsterChatRouter.ts` 보강.

---

## 📌 다음 체크인 Todo
- [ ] **🛡️ [1귀신 매일 체크인 필수 의무] 1~6호컴 전 컴퓨터 Z-코어 엔진 버전(`v2.16.84`) 일치 및 3호컴 `4대 모드 전환기 v2.0.4` 미반영분 동기화 점검**.
- [ ] 노션 QA 보드 `[1귀신]` **`재테스트 대기 6건`**(`1귀신-2`, `1귀신-4`, `1귀신-5`, `1귀신-7`, `1귀신-21.멀린`, `1귀신-105`) 및 남은 **`테스트 미션 13건`** 실기기 검증 모니터링.
- [ ] Google Play Console 정식 심사 제출 시 `PACKAGE_USAGE_STATS` 권한 소명 자료(1회) 준비·제출 확인.

---

# 🔵 `[2귀신]` 세션 인계장 (`SESSION_HANDOVER_2.md` — 귀신검색 · OCR · 라벨러 · 동영상 · 스마트압축)

- **최종 갱신 일시**: 2026-12-04 23:35 (KST · 체크아웃 완료)
- **담당 역할**: `[2귀신]` (PC 리얼 `Ctrl+0`/`Ctrl+우클릭` WebView2 네이티브 귀신검색창 · PC 웹 `2. 귀신검색` 런처 · **모바일 `2. 귀신검색` 풀화면 탐색기(`MobileExplorerSearchPane.tsx`)** · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구 / **모바일 `1. 귀신비서` 채팅·음성 검색 라우터는 `[1귀신]` 전담 — 터치 금지**)
- **세션 창 제목**: `2귀신` *(고정 — 다른 문구 없이 `2귀신`만 표기)*
- **배포 버전 현황**:
  - **PC 엔진 (Z-코어)**: **`v2.17.60`** (WebView2 프리미엄 귀신검색창 전환 · MS 코드 서명 · GitHub Release `z-core-latest` 업로드)
  - **웹 화면 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 반영 (`cd638865` / `f1a5bacd`)
  - **모바일 앱 (양대 스토어 & 웹 OTA)**: **`v1.0.191`** (자체 무료 웹 OTA 탑재 · `src/` 웹 수정분 무심사 자동 반영)

## 오늘 완료 내역 (2026-12-04 · 핵심 요약)
1. **PC `Ctrl+0` 귀신검색창 핵심 QA 완료 (`[2귀신-104]`, `[2귀신-105]`, `[2귀신-4]` / Z-Core `v2.17.9`~`v2.17.51`)**
   - `[폴더]` 탭 탐색기 직행 및 공백 포함 경로 분리 처리.
   - 스크롤바 `scrollregion` 정밀 계산, 창 전체 마우스 휠 바인딩, 드래그/휠 조작 중 리렌더 유예 적용.
   - 동영상 썸네일 빈 아이콘 폴백 제거 및 OpenCV 실제 프레임 직접 추출 적용.
   - 최근 검색어 단일 저장소 통합, 1줄 대기 모드 슬림 최근 검색어 바 표시, 중복 2단 바 제거, 웹 신규 검색어 단건 실시간 동기화.
2. **모바일 `2. 귀신검색` 탐색기 신규 구축 및 QA 패치 (`[2귀신-5]`, `[2귀신-6]`, `[2귀신-105]` / 모바일 앱 `v1.0.190` 발사)**
   - 모바일 화면 내 `[👻 1. 귀신비서] / [🔍 2. 귀신검색]` 서브탭 분리 및 탐색기 UI(`MobileExplorerSearchPane.tsx`) 구현.
   - 빈 검색창 초기 상태 강제(시스템 안내 문구 자동 입력 차단), `[📄 원본 열기]` 버튼, 하단 플로팅 토스트, iOS WKWebView `sr-only` 파일 선택기 보강.
   - 양대 스토어 `v1.0.190 (190)` 무인 클라우드 빌드 동시 발사 완료.
3. **`[3귀신]` 협업 — `Ctrl+0` 귀신검색창에 `4. 내 기기 통합` 원격 P2P 카탈로그 연동 (`Z-Core v2.17.54`)**
   - `%LOCALAPPDATA%\Merlin_Z_Core\device_sync_p2p_catalog_<safe_acct>.json` mtime 캐시 로드, `thumbWebp` 썸네일 복원, 로컬 백업 원본 열기 및 원격 전용 클릭 가드 적용 후 우체국 회신 완료.
4. **PC3 탐색기 스마트 압축 해제 한글 깨짐 근본 수정 (`🟣 [2귀신] 귀신같이로 깔끔하기 풀기 비정상 작동` / `Z-Core v2.17.56`)**
   - macOS 표준 NFD뿐만 아니라 호환용 한글 자모(`U+3131~U+3163`)까지 완성형 한글 음절로 결합하는 `_compose_hangul_compat_jamo` 추가.
   - 압축 해제된 순수 UTF-8 `.txt`/`.csv` 파일(비ASCII 포함, 코드/바이너리 제외)에 UTF-8 BOM(`EF BB BF`) 자동 보정으로 워드패드·구형 메모장·엑셀 한글 깨짐 차단.
5. **멀린님 일상 채팅 보고 표준 포맷 숙지 (`[4귀신]` 우체국 공유 수신·회신 완료)**
   - 6항목 고정(`카드제목 / 증상 / 원인 / 수정 / 해결 완성도 / 배포 버전(실제 업로드 완료 확인분만 기재)`), 파일명·내부 함수명·커밋 해시 등 개발자용 군더더기 배제 + 핵심 기술 용어 정확 명시.
6. **PC 리얼 `Ctrl+0` 귀신검색창 WebView2 프리미엄 UI 전환 & PC 웹 중복 검색창 일원화 제거 (`Z-Core v2.17.60`)**
   - MS 공식 서명 `WebView2Loader.dll`(165KB) + 영구 상주 Win32 호스트(`SW_HIDE`↔`SW_SHOW` 0.008초 소환) 기반 `ghost_search_wv2_engine.py` · `ghost_search_wv2_ui_html.py` 구축(미지원 OS는 기존 Tkinter 자동 폴백).
   - 8방향(상·하·좌·우 + 4모서리) 무진동 틸그린 외곽선 가이드 리사이즈, 프로스티드 글래스 우클릭 메뉴(1줄 슬림 바 자동 높이 확장·복원 포함), 스플릿 라이브 프리뷰 ↔ 갤러리 그리드 2모드, 사진 라이트박스·영상 글자뽑기·커서 즉시 주입·인물 인식키·원격 기기 카탈로그 100% 계승.
   - PC 웹 `2. 귀신검색` 안의 중복 실제 검색창 및 크롬 `--app` 브라우저 팝업 폴백을 제거하여, `Ctrl+0`·웹 버튼·얼굴 인식키 어디서든 단일 WebView2 리얼 귀신검색창만 소환되도록 일원화.
7. **모바일 `2. 귀신검색` 탐색기(`MobileExplorerSearchPane.tsx`) 완전판 고도화 & 개인 홈 내 구형 중복 검색창 제거 + `[1귀신]` 기획 정렬 공문 발송**
   - 구형 모바일 검색창에 있던 연사 묶기/펼치기, 즐겨찾기(★), 얼굴 인식키 인물 배지, 사진 속 서류·영수증(`[문서]` 탭 통합), 확장자 컬러 배지, 검색어 형광펜 하이라이트, 계좌/아이디 인라인 복사, 동영상 구간 타임스탬프·화면 글자 미리보기, 사진 권한 미허용/일부 허용 원클릭 액션 배너, 최근 검색어 삭제(`×`/전체), 롤링 플레이스홀더를 `MobileExplorerSearchPane.tsx`에 100% 탑재.
   - `ghosti:open-mobile-explorer` 이벤트 및 `sessionStorage` 연동으로 `1. 귀신비서` 채팅창 링크 클릭 시 검색어를 자동 주입해 `2. 귀신검색` 화면으로 직행하도록 배선 개통 후 `1귀신` 앞으로 음성(운전모드) vs 채팅 타이핑 분리 가이드 공문 발송 완료.
   - `MobileAppView.tsx` 개인 홈(`personal`) 하단에 중복 노출되던 구형 `<VoiceHeroStage />` 및 구형 검색 결과 피드를 깨끗이 제거(공유방 라운지 전용으로만 격리).
8. **노션 QA 보드 정합성 교정·신규 미션 3건 출제 및 `[1귀신]` 코드·문서 크로스체크 완결**
   - 바뀐 음성/채팅 분리 규칙과 충돌하던 기존 카드 2건(`[1귀신-19]`, `[1귀신-14]`)을 모바일 마이크 음성 발화 기준으로 교정하고, PC WebView2 개편·8방향 크기조절/우클릭 메뉴·모바일 `2. 귀신검색` 완결 미션 3건을 `[테스트 미션]`에 신규 출제(`[테스트 중]` 3건 보호 유지).
   - `[1귀신]` 협업 코드(`isSpokenVoice` · `ghosti:open-mobile-explorer`) 정상 작동 확인 및 잔여 구문구 6곳(`기능명세.md`, `귀신같이_가치명세서.md`, `손보기_최종기획안.md` 직접 정화 + `monsterChatRouter.ts`·`SESSION_HANDOVER_1.md` 우체국 협업 정화 `f1a5bacd`) 잔존 `0건` 완결.

## 다음 체크인 / 대기 Todo
- [ ] **🚨 [멀린님 보류 지시 준수] PC 웹 내 기존 호출 버튼(`[실제 귀신검색창 열기]`, `[🔍 검색 결과 보기]`) 및 `Stage1MinimalSearchPreview.tsx` 코드는 임의 삭제 금지** — 멀린님이 직접 확인 후 제거 대상을 지정해 주실 때 정리 착수
- [ ] **🚨 노션 QA 버그 착수 전 반드시 `python tools/inspect_pc4_logs.py` (4호컴 / 3호컴 `--pc 3`)로 실구동 Z-Core 버전·프로세스·로그 선행 실측**
- [ ] 해나라님 신규 `[2귀신]` 미션 3건(PC WebView2 귀신검색창 · 모바일 `2. 귀신검색` 완결판) 및 기존 `[테스트 중]` 3건 결과 피드백 대응

---

# 🟠 `[3귀신]` 세션 인계장 (`SESSION_HANDOVER_3.md` — `3. 📱 내 기기 통합` 전담)

> 📌 **[2026-12-05 멀린님 확정 1~5귀신 재편성 안내]**
> - **메뉴 순서 & 역할 1:1 단일화**: 기존 `3귀신(사진 공유 + 내 기기 통합)`이 **`3귀신`(`3. 📱 내 기기 통합` 단독 전담)**과 **`4귀신`(`4. 📸 사진 공유` 단독 전담, `SESSION_HANDOVER_4.md`)**으로 완전 분리되었으며, 기존 `업무 공유`는 **`5귀신`(`SESSION_HANDOVER_5.md`, 동면 보관)**으로 이동했습니다.
> - **백엔드 충돌 0% 분리 완료**: 사진 공유 백엔드 핸들러(`photo_*`)는 `netlify/functions/lib/photoRoomBridgeOps.mjs`(`4귀신` 소관)로 물리 분리되었으므로, `3귀신`은 `src/domains/paid_device_sync/`, `src/store/slices/paidDeviceSyncSlice.ts`, `netlify/functions/lib/workAndDeviceBridgeOps.mjs`(`device_*` 영역)만 안전하게 전담합니다.

- **최종 갱신 일시**: 2026-12-05 20:10 (KST · 3·4귀신 역할 분리 완료)
- **담당 역할**: `[3귀신]` (**`3. 📱 내 기기 통합` 단독 전담** — 폰+PC 2대 기본 연결·단발 텍스트 1:1 직송·타 기기 `35~50KB WebP` 썸네일 1초 통합 검색/열람/낱장 전달 무료 마중물 개방 vs 타 기기 고화질 원본 끌어오기·사진/4K 영상 무화면 직송(`Ctrl+V`)·폰 원본 사진 PC 자동 백업 & 폰 비우기·3대+ 다기기 무제한 연결·7일 통합 클립보드 보관함 `👑 귀신 Pro` 익스포트 게이팅 · 모바일 QR 브릿지 · 양대 스토어 앱 내 기기 연동)
- **세션 창 제목**: `3귀신`
- **QA 담당 테스터**: **달나라님** (`노션 담당 = 달나라` 고정 · `[3귀신-*]` 내 기기 통합 카드 전담)
- **최신 배포 버전**: **Merlin Z-Core `v2.17.60`** · 양대 스토어 **`v1.0.191`** *(자체 무료 웹 OTA ~1.8MB 탑재 — 순수 웹 수정 시 네이티브 버전 상향 불필요)*

---

## 최근 완료 내역 (`3. 📱 내 기기 통합` 소관 핵심 요약)
1. **`[멀린님 확정]` `3. 내 기기 통합` `[백업 폴더 변경]` Win32 공용 탐색기 SSOT · `사진\·문서\·영상\` 자동 분류 · 모바일 PDF 백업 & 원격 미리보기 엑박 차단 (`[3귀신-105.멀린]`, `Z-Core v2.17.57`, 모바일 `v1.0.189`)**:
   - `POST /__sync/pick-backup-folder`를 Win32 네이티브 공용 탐색기(`_pick_folder_dialog_win32`)로 통일하고 `%LOCALAPPDATA%\Merlin_Z_Core\phone_backup_custom_dirs.json` 계정별 영속 저장 및 `사진\`·`문서\`·`영상\` 3종 하위 폴더 자동 분류 적용.
   - PC 로그인+Z-코어 연결 시 `[스마트폰 백업 폴더]`와 `[백업 폴더 변경]` 항시 노출, 모바일 PDF/문서 원본 백업 추가, 만료 `blob:` 캐시 정리로 엑박 0% 차단.
2. **`3. 내 기기 통합` 다중 PC(2호컴↔3호컴) 통합 검색·문서 누락 근본 해결 & `Ctrl+0` 귀신검색창 직결 (`[3귀신-5.멀린]`, `Z-Core v2.17.54+`)**:
   - 서버 다중 PC `peers` 터널 확장 + PC↔PC 직통 `catalog-exchange`, 120장 초과 썸네일 없는 원격 사진 누락 수정, 상대 PC 문서(`shadow-remote-doc-*`, 최근 1,200건 상한) 내 PC 로컬 Z-코어 카탈로그 JSON 직결.
3. **기기 간 중복 사진 정리 원장 단일화 (`[3귀신-6.멀린]`, `collectCrossDeviceTierATrashPhotoIds`)**:
   - `device_save_cleanup_ledger` / `device_get_cleanup_ledger` 서버 영구 동기화(`cleanup_ledger/`) + PC 중복 정리 후 모바일에서도 최고 화질 1장 보호 및 중복 `N-1`장 상단 1줄 배너(`CrossDeviceClipboardAndPairingBar.tsx`) 노출.
4. **계정 교대·모바일 로그아웃·동기화 완료 시점 일치 및 P2P 터널 안정화 (`v1.0.161+`)**:
   - 로그인/로그아웃 시 `lastPhoneBackupFolderPath` 계정 격리, `revokedDeviceId` 실시간 브로드캐스트, `cloudflared.exe` 1순위 + `os.sundreamer.app` 무저장 RAM 파이프 2순위 폴백 및 iOS `GhostKeyShareExtension` 안정화.

---

## 핵심 확정 원칙 (`3귀신` 필독 기억 유지)
- **SSOT v5.3 `3. 📱 내 기기 통합` 무/유료 세로 쪼개기 기준**:
  - **🆓 평생 무료 마중물**: `폰 + PC 2대 기본 연결` · `단발 텍스트 1:1 직송` · `타 기기 35~50KB WebP(720~800px) 썸네일 1초 통합 검색·선명 열람 & 낱장 전달(WebP➔JPG 로컬 변환)` · `고스트 캐스트`. (직통 터널 섀도우 카탈로그 교환으로 서버비 0원 유지)
  - **👑 귀신 Pro (`월 3,900원 / 연 39,000원`)**: `타 기기 고화질 원본 끌어오기(저장)` · `사진/4K 영상 무화면 직송(Ctrl+V)` · `폰 원본 사진 PC 자동 백업 & 폰 용량 비우기` · `3대 이상 다기기 무제한 연결` · `7일 통합 클립보드 보관함` *(개인 30일 Opt-in 무료체험은 전면 폐지됨! 모바일 스토어 앱 내 가격/결제 문구 0글자 Anti-Steering 엄수)*.
- **PC ⇄ 폰 복사·붙여넣기**: PC 웹에 입력창·전송 버튼·기록 게시판 **영구 금지**. PC는 `Ctrl+C`/`Ctrl+V`, 모바일은 Android 상단바 1탭 · iPhone `[공유... ➔ 귀신같이]` 및 `[📱 폰으로 보내기]` 알림 `[📋 복사]`.
- **Z-Core 공용 수정**: `universal_z_core/` 수정 시 `python zcore_board.py claim --role 3` ➔ 완료 즉시 `release --role 3`.

---

## 다음 체크인 시 1순위 대기 과제 (`Wave 1` 본 개발 — 멀린님 지시 시 착수)
- [ ] `python z_core_watcher.py --watch --role 3` 기동 및 달나라님 `[3귀신-*]` 내 기기 통합 노션 QA 카드 대응.
- [ ] `SSOT v5.3` 기준 `3. 📱 내 기기 통합` 무료 마중물(2대 기본 연결·`35~50KB WebP` 섀도우 카탈로그 검색/열람/낱장 전달·단발 텍스트 직송) 개방 및 `[원본 끌어오기]`·사진/4K 무화면 직송·폰 원본 자동 백업·3대+ 연결·7일 클립보드 `(Pro)` 익스포트 게이팅(30일 체험 제거 & 모바일 Anti-Steering 검증) 구현.

---

# 🟣 `[4귀신]` 세션 인계장 (`SESSION_HANDOVER_4.md` — `4. 📸 사진 공유` 전담)

> 📌 **[2026-12-05 멀린님 확정 1~5귀신 재편성 안내 — 나는 `업무 공유`가 아니라 `4. 📸 사진 공유` 전담 `4귀신`이다!]**
> - **정체성 자각**: 기존 `업무 공유(S:)` 에이전트는 `5귀신`(`SESSION_HANDOVER_5.md`, 동면 보관)으로 이동했고, 기존 `3귀신`에서 **`4. 📸 사진 공유` 도메인이 독립하여 지금의 `4귀신` (`--role 4`, 세션 창 제목: `4귀신`)**이 되었습니다!
> - **코드·백엔드 물리 분리 완료**: 프론트엔드는 `src/domains/free_photo_share/` 및 `src/store/slices/freePhotoShareSlice.ts`, 백엔드는 `netlify/functions/lib/photoRoomBridgeOps.mjs`(`photo_*` 전용 분리 모듈)를 전담하여 `3귀신(3. 내 기기 통합)`과 Git 충돌 `0%`로 독립 작업합니다.

- **최종 갱신 일시**: 2026-12-05 20:10 (KST · 3·4귀신 역할 분리 신설 완료)
- **담당 역할**: `[4귀신]` (**`4. 📸 사진 공유` 단독 전담** — 가족·동호회·동창회 탭당 5개(총 15개 방) 인원/장수 무제한 무료 공유 · `35~50KB WebP(720~800px)` 오브젝트 스토리지 14일 TTL 버퍼 · 썸네일 낱장 카톡 전달(`WebP➔JPG`) 무료 · `고스트 캐스트` & `다 같이 보기(앨범 싱크)` 평생 무료 · `[🔄 원본 동기화]` 및 고화질 원본 저장(낱장·일괄) `👑 귀신 Pro` 게이팅 · 방장 오프라인 영상 정직 안내 · 카톡 1초 무가입 프리뷰 & 모바일 웹 초대 브릿지)
- **세션 창 제목**: `4귀신`
- **QA 담당 테스터**: **달나라님** (`노션 담당 = 달나라` 고정 · `[4귀신-*]` 사진 공유 카드 전담)
- **최신 배포 버전**: **Merlin Z-Core `v2.17.60`** · 양대 스토어 **`v1.0.191`** *(자체 무료 웹 OTA ~1.8MB 탑재)*

---

## 최근 완료 내역 (`4. 📸 사진 공유` 소관 핵심 요약)
1. **사진 공유방 방장 전용 `[방 삭제]` 6대 표준 룰 & 탭별 내 방 최대 5개(총 15개 방) 확장 (`[4귀신-101.멀린]`, `Z-Core v2.17.48+`, `7b39f8b9`)**:
   - 가족·모임/동호회·동창회 각 탭당 자유 이름 공유방 최대 5개 개설(`[가족방 추가 +]` 등) 및 `[💌 초대받은 방]` 1:1 완전 격리.
   - 방장 전용 `[방 삭제]` 모달(200자 한마디 · `ghosti_room_invites` FK 선행 정리 · 슬롯 복구 · 기저장 원본 0% 삭제 및 기본 폴더 `_(방 삭제됨)` 안전 표기) + 방원 1회 작별 안내 배너 완결.
2. **사진 공유 원본 자동 동기화 P2P 터널(`readStorageJson`/`writeStorageJson`) & `[저장 폴더 변경]` Win32 네이티브 선택창 (`Z-Core v2.16.96`, `c669dcfe`)**:
   - 타 멤버가 올린 고화질 원본만 내 지정 폴더(`Pictures\Ghosti_Shared_Rooms\<방이름>`)에 보관하고 본인 업로드 원본은 제외(`POST /__club/pick-sync-folder`, `POST /__club/upload-original` 스마트폰 ➔ 동기화 PC 터널 직송).
3. **초대방 합류 2칸(`① 실명 (필수)` · `② 이 방에서 쓸 이름`) 라이트 UI 통일 & 만료 초대 링크 가드 (`3edbc138`, `3aa0d8ba`, `396088d5`)**:
   - 비로그인/로그인 초대 합류 모달 2칸(`1귀신` 얼굴 인식키 실명 자동 채움) 정합화, 잘못된/만료된 초대 링크 가짜 방 오픈 차단, 모바일 사진 공유 하단 서브탭 단일화.
4. **3대 방 시그니처 3색 SSOT (`photoShareTheme.ts`)**: 가족(딥 틸) · 모임/동호회(코발트 블루) · 동창회(딥 바이올렛) 및 미개설 방 실시간 분석 카운트 연동.

---

## 핵심 확정 원칙 (`4귀신` 필독 기억 유지)
- **SSOT v5.3 `4. 📸 사진 공유` 무/유료 세로 쪼개기 & 미디어 규격**:
  - **🆓 평생 무료**: 총 15개 방 · 인원/장수 무제한 업로드·열람·1초 검색 · **`35~50KB WebP(장변 720~800px)` 오브젝트 스토리지(14일 TTL 자동 소거 버퍼, Postgres Base64 적재 금지)** · **썸네일 낱장 카톡 전달(`WebP➔경량 JPG` 로컬 변환) 무료** · **`💻 고스트 캐스트(모니터 크게 보기)` & `📡 다 같이 보기(앨범 싱크)` 기본 무료** · 방장 온라인 시 영상 스트리밍 무료.
  - **👑 귀신 Pro (`월 3,900원 / 연 39,000원`)**: **고화질 원본 저장(낱장·일괄)** 및 **`[🔄 내 PC/폰 폴더 전체 원본 자동 동기화·백업]`** *(해지 후 기저장 원본 100% 보존 / 모바일 스토어 앱 내 가격·결제 문구 0글자 Anti-Steering 엄수)*.
  - **방장 기기 오프라인 시 영상 안내 가드**: 즉시 재생 기만 문구 엄금 ➔ *"원본 기기(PC)가 꺼져 있어 지금은 영상을 재생할 수 없어요. 원본 기기가 켜지면 바로 재생되며, 평소 `[Pro 원본 동기화]`를 켜두면 새 영상이 올라올 때 내 기기에 미리 저장해 두어 언제든 볼 수 있어요."* 정직 안내.
  - **공식 카피**: *"만료 없는 평생 무료 앨범 구경·1초 검색! 내 기기로 고화질 원본 저장·자동 동기화는 Pro"* + 카톡 무가입 프리뷰 3대 스위치(`[📸 내 폰 사진도 이 방에 올리기]` · `[🔍 이름·장소로 1초 만에 찾기]` · `[🔔 새 사진 올라오면 알림 받기]`).
- **Z-Core 공용 수정**: `universal_z_core/` 수정 시 `python zcore_board.py claim --role 4` ➔ 완료 즉시 `release --role 4`.

---

## 다음 체크인 시 1순위 대기 과제 (`Wave 1` 본 개발 — 멀린님 지시 시 착수)
- [ ] `python z_core_watcher.py --watch --role 4` 기동 및 달나라님 `[4귀신-*]` 사진 공유 노션 QA 카드 대응.
- [ ] `SSOT v5.3` 기준 `4. 📸 사진 공유` 열람 썸네일 `35~50KB WebP(720~800px)` 오브젝트 스토리지 분리 · 썸네일 낱장 전달(`WebP➔JPG`) 무료 · `고스트 캐스트`/`다 같이 보기` 무료 개방 · 원본 저장(낱장/일괄) 및 `[🔄 원본 동기화]` `(Pro)` 게이팅 · 방장 오프라인 정직 안내 · 카톡 프리뷰 3대 스위치 문구 정합화 구현.
