# 📋 귀신같이 (Ghosti) 1~4귀신 통합 세션 인계장 (`SESSION_HANDOVER.md` — 자동 합본)

> ⚠️ **[자동 합본 안내 — 직접 수정 금지]**: 본 파일은 `z_core_watcher.py`가 `SESSION_HANDOVER_1.md` ~ `SESSION_HANDOVER_4.md` 4개 파일을 기계적으로 이어붙여 생성합니다. 체크아웃 시 각 창은 **오직 자기 번호 파일(`docs/SESSION_HANDOVER_N.md`)만 수정**하세요.

---

# 🟢 `[1귀신]` 세션 인계장 (`SESSION_HANDOVER_1.md` — 온보딩 · 귀신비서 · 얼굴 인식키)

- **최종 갱신 일시**: 2026-12-03 08:01 (KST · 체크아웃 완료 · 감시병 종료 `0 task running`)
- **담당 역할**: `[1귀신]` (온보딩 · `1. 귀신비서` · 인앱 홍보/알림 단일 컨트롤 타워 · 사진 정리 · 얼굴 인식키 · 전 영역 FAQ · `4대 모드 전환기` · `SilentIndexingStatusBar` 3대 방 공통 소관 · Z-코어 총괄)
- **세션 창 제목**: `1귀신`
- **최신 커밋 & 버전**: **`b5bd56d5`**, **`Z-Core v2.16.84+`**, **모바일 `v1.0.165+`**, **`4대 모드 전환기 v2.0.5`**
- **노션 QA 상태**: `[1귀신]` **발견된 버그 `0건`** · 테스트 중 `1건`(`1귀신-1`) · 재테스트 대기 `5건`(`1귀신-2~5`, `105` 보존) · 테스트 미션 `15건`(`1귀신-6~20`, `17` AI 자연어 신규 추가 · `18~20` 모바일 묶음)

---

## 🚀 완료 내역 (2026-12-02~03)

### 0-0L. 귀신비서 `gemini-2.5-flash-lite` 전면 라우팅 · `[1귀신]` 홍보/알림 컨트롤 타워 · 전 페이지 우측 슬림 고스티 도킹 패널 & 귀신 순간이동 · 교차 QA 완결 (`3280d365` ~ `b5bd56d5`)
- **초저원가 Gemini 전면 라우팅 & 딥리서치 6대 규칙 완결 (`e1d06008`, `6bfc73cb`, `fda1d4df`, `65fa8ffa`, `367a2522`, `45d04855`)**:
  - 백엔드(`netlify/functions/monster-llm-chat.js`): 1순위 `gemini-2.5-flash-lite`(실측 `0.96s · 200 OK`, `thinkingConfig` 미포함 400 방지) ➔ 2순위 `gemini-2.5-flash`(`thinkingBudget: 0`) 폴백 + IP·디바이스 하드 레이트리밋(게스트 일 5회·분당 2회 / 로그인 일 40회·분당 8회) + `GHOSTI_AI_ROUTER_MODE=legacy_fallback` 무중단 킬스위치.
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
- **초저원가 Gemini 전면 라우팅(`gemini-2.5-flash-lite` 1순위) · 칼같은 3갈래 경계 · `[1귀신]` 홍보/알림 컨트롤 타워 + 시작프로그램 신규 등록 (`monsterChatRouter.ts`, `monster-llm-chat.js`, `plugin_ghosti_care_suite.py`, `Z-Core v2.16.25+`)**: 버튼·번호 스틱은 0토큰 직결, 자유 자연어는 백엔드 1순위 `gemini-2.5-flash-lite`(`Structured Outputs` · `replyKo` 140자 상한 · 최근 4턴 · `3.5초` 타임아웃 4스틱 비상 폴백 · IP 레이트리밋 게스트 일 5회/로그인 일 40회)로 처리하며, 무관 발화 1회 친절 안내 & 2회 연속 30분 0토큰 차단, `appAction`(별명·프로필·요금제·메뉴이동·귀신검색이관) 립서비스 0%, Aha Moment 젠틀 후킹(세션 1회·72h 간격·2회 무시 14일 휴지·사진공유 상황 영구 금지) 및 `/api/care/startup-add` 구현 완결.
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

- **최종 갱신 일시**: 2026-12-03 00:21 (KST · 체크아웃 완료 · 감시병 종료 `0 task running`)
- **담당 역할**: `[2귀신]` (귀신검색 · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구)
- **세션 창 제목**: `2귀신` *(고정 — 다른 문구 없이 `2귀신`만 표기)*
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.16.89`** (Pro 해지·만료 시 양방향 회수 & 오프라인 GhostKey 캐시 보호 · 미해금 구독 캐시 TTL `5초` 단축 · `Ctrl+0` 최근 검색어 단일 SSOT 통합 + `Enter`/파일열기/`1.8초` 유휴 1회 기록 + `.lower()` 중복 제거 · 자동업데이트 기본 URL `https://ghosti.sundreamer.app/Merlin_Z_Core.zip` 복구 · 화이트·틸그린 무진동 리사이즈/크기 기억 이중화 · 표 OCR 세로 격자선/셀 정렬 · OCR 워커 `BELOW_NORMAL`/80건 자가 리사이클)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 반영 (`Z_CORE_ZIP_URL` 404 해소 `241924f2` · `merlin-hub-sdk v2.27.0` 공식 `showTierBadge` 일원화 · MerlinHub `public.family_subscriptions` 중앙 원장 단일화 · 실서버 Playwright E2E 콘솔/페이지/HTTP 에러 `0건` 통과)
  - **4대 모드 전환기**: **`v2.0.6`** (`POST https://os.sundreamer.app/api/subscriptions/qa-sync` 직결)

## 최근 완료 내역 (2026-12-02 ~ 12-03 · 핵심 요약)
1. **노션 QA 보드 정리 및 우선순위 번호 재세팅**
   - `완료` 컬럼 카드 **37/37건** 전체 삭제(아카이브) 완료.
   - `[2귀신]` 활성 카드 우선순위 재번호(`100`번대 번호 유지 원칙 반영): `[테스트 중]` `[2귀신-1]`, `[2귀신-2]` / `[재테스트 대기]` `[2귀신-3]`, `[2귀신-100]` / `[테스트 미션]` 신규 `[2귀신-4]`.
2. **저녁 무인 자동 QA & 일반유저 무음 자동업데이트 `404` 장애 근본 해결 (`241924f2`, [EVENING_QA_REPORT_20261202_2GHOSTI.md](file:///d:/Ghosti/docs/EVENING_QA_REPORT_20261202_2GHOSTI.md))**
   - 실서버 Playwright E2E(`pageerror 0`, `console.error 0`, `HTTP 4xx/5xx 0`, 탭 5회 왕복 DOM `202` 고정) 및 로컬 Z-Core `/__merlin/query` 엣지케이스 4종(`14~15ms`) `ALL PASS`.
   - 6호컴 일반유저 자동업데이트(`v2.16.76` ➔ `v2.16.85`)가 `github.com/Han-jinwook/Ghosti/releases/download/z-core-latest/Merlin_Z_Core.zip` `404`로 실패하던 원인을 블랙박스 로그로 규명하고, `zCoreBridge.ts` 및 `merlin_z_core_daemon.py`를 정상 서빙 중인 `https://ghosti.sundreamer.app/Merlin_Z_Core.zip` (`200 OK`)으로 수정·배포.
   - `os.sundreamer.app/api/subscriptions/me` 404 발견 ➔ `MerlinHub` 우체국 공문 발송 ➔ 허브 Render 재배포(`3e16d3a`) 및 실서버 정상 가동(`401 인증 필요` 라우트 복구) 확인.
3. **`[4귀신]` 교차 감사 숨은 버그 3건 & `[즉시실행]` 미해금 캐시 5초 단축 완결 (`0a5b15ba`, `57a07826`, `Z-Core v2.16.87`~`v2.16.89`)**
   - `plugin_ghosti_superpowers.py` (`os_agent` · `core_power_agent` 동기화): `verified=True` 양방향 갱신(Pro 해지·만료 즉시 회수) + `verified=False` 오프라인 GhostKey 캐시 보존 + 동적 `CORE_VERSION` User-Agent + 미해금 상태 `_HUB_SUB_CACHE` TTL `120초 ➔ 5초` 단축 + `_verify_hub_subscription` 정합화 (`TTL_5S_AND_120S_UNIT_PASS`).
   - `ghost_search_window_ui2.py` (3단 정본 동기화): `75ms` 타이핑 중 최근 검색어 도배 제거(`Enter`/파일열기/`1.8초` 유휴 시만 저장) + `%LOCALAPPDATA%\Ghosti\data\ui2_recent_searches_v1.json` 단일 SSOT 통합 + `.lower()` 대소문자 중복 제거.
   - 수정 검증용 노션 `[테스트 미션]` 카드 **`🟢 [2귀신-4]`** 등록 및 `[4귀신]` 답변 회신 완료.
4. **`[4귀신]` 영역 교차 감사(Cross-QA) 1급 보안·권한 버그 4건 발굴 및 수정 확인**
   - 실서버 `/w/________` SQL `LIKE` 와일드카드(`_`) 0-Day 토큰 탈취(실측 302 재현), `work_notify_room_sync` `pending`/`viewer`/구독 만료 시 `hostAccessKey` 유출, `work_remove_member` 추방 시 `hostAccessKey` 미회전·`promotedMasterEmail` 미해제, `verifyInviteTokenForWorkRoom` `max_uses` 미검증 4건 발굴 ➔ `[4귀신]` 앞 우체국 리포트 발송 ➔ `[4귀신]` 4건 긴급 수정·배포 완료 답변 수신.

## 노션 QA & 작업판 현황 (2026-12-03 00:21 체크아웃 기준)
- **`발견된 버그` / `버그 수정중`**: **`0건`**
- **`테스트 중`**: **2장** (`[2귀신-1]`, `[2귀신-2]`)
- **`재테스트 대기`**: **2장** (`[2귀신-3]`, `[2귀신-100]`)
- **`테스트 미션`**: **1장** (`[2귀신-4]`)
- **백그라운드 감시병**: 체크아웃에 따라 완전 종료 (`0 task running`)

## 다음 체크인 Todo
- [ ] **🚨 [1~4귀신 전원 절대 필수] 노션 QA 버그 착수 전 반드시 `python tools/inspect_pc4_logs.py` (4호컴 `USER@100.114.100.24` / 3호컴 `--pc 3`)로 실구동 Z-Core 버전·프로세스·로그 선행 실측**
- [ ] 체크인 시 `python z_core_watcher.py --role 2 --watch` 기동 및 우체국·노션 QA(`[발견된 버그]`) 실시간 확인
- [ ] 노션 QA `[2귀신-1]`~`[2귀신-4]`, `[2귀신-100]`~`[2귀신-102]` 테스터 실기기 검증 결과 대응 (통과 확인된 개별 체크박스 항목만 정리)

---

# 🟠 [3귀신] 세션 인계장 (SESSION_HANDOVER_3.md — 사진 공유 · 내 기기 통합 · 모바일 앱)

- **최종 갱신 일시**: 2026-12-03 00:21 (KST · 체크아웃 완료 · 감시병 종료 `0 task running`)
- **담당 역할**: `[3귀신]` (`3. 사진 공유` · `4. 내 기기 통합 Pro` · 모바일 웹 브릿지 · 양대 스토어 앱)
- **QA 담당 테스터**: **달나라님** (`노션 담당 = 달나라` 고정 · 3·4귀신 테스터는 해나라님이 아닌 달나라님으로 호칭)
- **최신 배포 버전**: **Merlin Z-Core `v2.16.84+`** · 양대 스토어 **`v1.0.180 (180)`** · 최신 커밋 **`396088d5`** (`01144561`)
- **노션 QA 상태**: `[3귀신]` **발견된 버그 `0건`** · 완료 `6건` · 재테스트 대기 `2건`(`[3귀신-2]`, `[3귀신-101.멀린]`) · 테스트 중 `1건`(`[3귀신-1]` 2차) · 테스트 미션 `11건`(`[3귀신-3~13]`)
- **세션 창 제목**: `3귀신`

## 최근 완료 내역 (2026-12-02 ~ 12-03 핵심 요약)
1. **무인 Playwright QA 교차 검증 & `[3귀신]` 숨은 버그 7건 수정·배포 (`3aa0d8ba`, `396088d5`) + `[1귀신]` 숨은 버그 5건 리포트 전달**:
   - **자체 무인 QA 수정 2건 (`3aa0d8ba`)**: 잘못된/만료된 초대 링크(`?invite=invalid_...`) 진입 시 가짜 공유방 열림 차단 ➔ 안내 토스트 + 온보딩 `3. 사진 공유` 안내(`shareInviteDeepLinkBridge.ts`, `freePhotoShareSlice.ts`), 폴백 4곳 구 문구 `'우리집 가족 사진방'` ➔ `'가족 사진방'` 정리(`sharedPhotoRoomSupabase.ts`).
   - **`[1귀신]` 교차 QA 수신 버그 5건 전수 수정 (`396088d5`)**: ① 모바일 `사진 공유` URL(`?lounge=family&tab=share`) 백지 렌더링 차단(`MobileAppView.tsx`), ② 모바일 `사진 공유` 상·하단 서브탭 2중 중복 제거 ➔ 하단 고정 바 1곳 일원화, ③ 데스크톱 `4. 내 기기 통합 Pro` 비로그인 `[모바일 연결 QR]` 오작동 수정 & 미리보기 모달 `ESC` 닫기(`LoungeCustomSettingsHeader.tsx`, `GhostSecretaryFirstGuard.tsx`), ④ 비로그인 `[가족방 추가 +]` 방 만들기 전용 토스트 교정 & 로그인 모달 `ESC` 닫기(`freePhotoShareSlice.ts`, `GhostiHubInfraBridge.tsx`), ⑤ 비로그인 중복 CTA 정리 & `"이메일 계정 하나로 자동 연결"` 현행 문구 통일(`CrossDeviceClipboardAndPairingBar.tsx`) ➔ 노션 미션 카드 **`[3귀신-10]`, `[3귀신-11]`** 등록 및 `[1귀신]` 회신 완료.
   - **`[1귀신]` 영역 교차 QA 리포트 발송**: 400자 초과 전문 질문 납치 등 숨은 버그 5건 포착·우체국 발송 ➔ `[1귀신]` 전건 수정·배포(`f619afba`) 확인.
2. **노션 `[3귀신]` 카드 우선순위 리넘버링 & `[4귀신]` 허브 중앙 구독 원장 개편 숙지·미션 카드 추가**:
   - 내일 달나라님 테스트 동선에 맞춰 `100번대(101.멀린)` 유지 + 미완료 카드를 `1 ~ 9번`으로 우선순위 재정렬 후, 신규 미션 **`[3귀신-10~13]`** 추가.
   - `[4귀신]` `[즉시실행]` 공문(허브 중앙 구독 원장 `family_subscriptions` · `merlin-hub-sdk v2.27.2` 배지·체험 합산 연장) 숙지, `src/` 내 옛 `entitlement_v1.json` 잔존 `0건` 확인, 달나라님 검증용 **`[3귀신-12]`, `[3귀신-13]`** 등록 및 `[4귀신]` 회신 완료(`d692d0a`).
3. **사진 공유방 UI 스타일 통일 & 탭별 내 방 최대 5개 확장 + 유령 방/로딩 깜빡임 제거 (`1474ae81`, `b4de198b`, `27d2948e`, `v1.0.176~179`)**:
   - 가족·모임/동호회·동창회 3개 탭 모두 개설된 방 문패가 앞에 차곡차곡 쌓이고 뒤에 **`[가족방 추가 +]` / `[모임/동호회방 추가 +]` / `[동창회방 추가 +]`** 동일 스타일 버튼이 붙도록 통일, 각 탭당 자유 이름 공유방 **최대 5개**(`FamilyRoomId` 5슬롯 및 DB `동호회_2~5`/`동창회_2~5`) 확장.
   - 탭 전환 시 `paidDeviceSyncSlice.ts`(`setActiveLoungeType`)에서 `nextFamilyRoom` 미초기화로 발생하던 빈 유령 방 자동 생성 차단·기존 유령 방 정리 및 `freePhotoShareSlice.ts` `completedRoomSyncSigs` 도입으로 백그라운드 재동기화 로딩 화면 깜빡임 제거(`🟣 [3귀신-101.멀린]` `'재테스트 대기'` 전환).
2. **무료 `3. 사진 공유` 원본 동기화 정책 확정(타 멤버 원본 전용) & `[저장 폴더 변경]` 네이티브 Win32 선택창 (`7aa690a7`, `c376cdcd`, `v1.0.178`, Z-Core `v2.16.79`)**:
   - **멀린님 확정 정책**: 무료 `3. 사진 공유` 원본 동기화는 **내가 올린 사진(본인 계정) 제외, 오직 다른 멤버(타 계정)가 올린 원본 사진만** 내 지정 폴더에 자동 보관(내 폰↔내 PC 본인 원본 통합은 유료 `4. 내 기기 통합 Pro` 소관).
   - 상태 표시 vs 전원 스위치 분리, 수기 경로 입력칸 제거 ➔ 읽기 전용 경로 + **`[저장 폴더 변경]`** 네이티브 Win32 폴더 선택창(`POST /__club/pick-sync-folder`), F5 새로고침 시 초대방 이탈·프리징 차단, Z-Core `cacheOnly: true` 분리 및 기존 타 멤버 업로드 원본 자동 보충 직송(`backfillMyUploadedRoomOriginalsToPeerTunnels`) 반영(`🟣 [3귀신-1]` `'재테스트 대기'` 전환).
3. **로그인 회원 초대방 정식 합류 시 실명(필수)·방 닉네임 2칸 팝업 보강 (`1afb8e30`, `v1.0.180`) & 문서 In-Place 교정 (`78c38ae5`)**:
   - `FreePhotoShareOverlays.tsx`: 이미 로그인된 회원이 초대 링크로 타인 공유방에 정식 합류·첫 입장할 때도 반투명 팝업으로 **실명(필수 · 1귀신 얼굴 인식키 자동 채움)** + **이 방에서 쓸 이름(방 닉네임 · 수정 가능)** 2칸 입력창 표시 및 `ghosti_lounge_members` 저장(`🟣 [3귀신-4]` `'재테스트 대기'` 전환).
   - `docs/기능명세.md` 427·430·1174줄 구버전 문구(`최대 3개`, `내 원본 하드링크`) 전량 In-Place 정합성 교정 완료.
1. **전 드라이브(`C:`, `D:` 등) 개발 프로젝트 폴더(`.git`/`package.json` 등) 사진 스캔 자동 제외 & 발견 시 1줄 안내 (`60f9d594`) + `1귀신` 공유**:
   - `plugin_ghosti_os.py`(`os_agent`·`core_power_agent`)에서 `C:`에만 한정되었던 `_is_code_repo_dir` 제외를 전 드라이브로 확장하고, `/__zcore/external-drives`의 `excludedDevFolders`로 반환해 개발자 PC에서만 1줄 안내(일반 고객 PC 0px 비노출).
   - `SilentIndexingStatusBar.tsx` 공용 진행 바 유지·관리는 멀린님 지시로 **`[1귀신]` 소관 일원화** 확정(향후 수정 필요 시 우체국으로 `[1귀신]` 전달).
2. **클라우드 사진(`G:` 구글 드라이브 · `N:` MYBOX) 셸 썸네일 AI 비전 개방 + 3대 안전장치 & 4단계 분석 순서 고정 (`v2.16.27`, `e00c85a8`, `62c9ea4d`, `9a6e3136`)**:
   - **안전장치 ① (원본 하이드레이션 원천 차단)**: `plugin_ghosti_os.py`(`os_agent`·`core_power_agent`)에서 `thumbnail_only=True`일 때 `SIIGBF_THUMBNAILONLY | SIIGBF_INCACHEONLY (0x09)` 최우선 적용 + `OFFLINE/RECALL` 속성은 `0x09`만 허용, `aiPhotoFaceEngine.ts`에서 `cloudOnly`는 오직 `thumbUrl`만 fetch(원본 `fullUrl` 폴백 차단).
   - **안전장치 ② (256px 썸네일 얼굴 품질 컷오프)**: `onDeviceFacePassportEngine.ts`에서 `cloudOnly` 사진은 `minFacePx >= 56px` · 프레임 비율 `>= 16%` · 신뢰도 `>= 0.88`인 선명한 독사진·중거리만 얼굴 인식키에 등록(장면·사물 검색 100% 실행).
   - **안전장치 ③ & 4단계 순차 큐**: `silentIndexingBrake.ts` & `aiPhotoFaceEngine.ts`에서 **`로컬 최근 90일` → `C: 전체` → `D: 전체` → `클라우드(G:, N:)`** 4단계 순서 및 `cloudOnly` 저속 축소 배치(PC 40장·120ms 양보) 적용.
2. **진행 바(`SilentIndexingStatusBar.tsx`) 2단 슬림 고정 & `MYBOX (N:)` USB 오탐 박멸 & 미개설 방 리얼 카운트 (`312b4959`~`c92300dd`)**:
   - `3. 사진 공유` 및 순수 웹에서 `문서·글자` 오표기 제거, 2단 고정 높이(`flex-nowrap`·`tabular-nums`)로 하단 박스 튐 0% 차단.
   - 드라이브별 진행률(`C: 84%`, 완료 시 `C: 완료 ✓`), `MYBOX (N:)` USB 오탐 제거 및 `클라우드(N: MYBOX)` 정상 분리, `VoiceHeroStage.tsx` 미개설 방 `사진 N`/`동영상 M` 실시간 분석 카운트 연동.
3. **사진 공유 3대 방 시그니처 3색 SSOT & 미생성 `[...방 만들기 +]` 버튼 & 상단 잘림 수정 (`3b63acc7`~`0566715d`)**:
   - `photoShareTheme.ts` 신설(가족 딥 틸 · 모임/동호회 코발트 블루 · 동창회 딥 바이올렛), 사이드바 하위 3개 메뉴 박스 제거 + 컬러 밑줄 악센트, 미생성 상단 버튼 화이트+컬러 테두리 **`가족방 만들기 +` / `모임/동호회방 만들기 +` / `동창회방 만들기 +`**, `가족 사진방`(`우리집` 제거) + **`인원·장수 무제한, 모든 가족, 평생 0원`** 배지, `SampleSharedRoomExperienceCard.tsx` 중복 안내·CTA 제거, `dashboardNavState.ts` `scrollAppToTop()` 상단 잘림 근본 수정.
4. **Z-Core `1~5호컴` 사전 다운로드 + 헤더 `[🔄 엔진 업데이트]` 1~2초 수동 교체 & `6호컴`·외부 실유저 자동 유휴 교체 체계 확립 (`v2.16.19`, `e7d7c6f9`~`7be375f6`)**:
   - **데몬 (`merlin_z_core_daemon.py`)**: `_is_tester_manual_update_machine()`로 `1~5호컴`은 5분 주기 사전 스테이징(`stageOnly=True`)까지만 수행(자동 재기동 100% 차단)하고, `6호컴` 및 외부 실유저는 1시간 주기 + 3분 유휴 시 1초 무소음 자동 교체 유지.
   - **SSL 다운로드 실패 0% 차단**: `certifi.where()` CA 번들 SSL 우선 + 실패 시 Windows 내장 `curl.exe`(Schannel TLS) 자동 폴백 적용 (`1호컴`·`3호컴` `v2.16.19` 복구 기동 완료).
   - **프론트 (`zCoreBridge.ts` · `DesktopSidebarAndHeader.tsx`)**: 백그라운드 사전 다운로드·`--selftest` 검증 완료(`stagedUpdateVersion` 준비) 후에만 `[🔄 엔진 업데이트]` 버튼 노출(클릭 즉시 1~2초 교체, 실패 시 무한 로딩 차단).
2. **3호기 Z-Core RAM `5.67 GB` 과점유 경량화 패치 (`v2.15.89`, `bf83780c`)**:
   - `plugin_ghosti_os.py` 대용량 인메모리 캐시 상한 축소(`20,000 → 3,000~4,000`) + `trim_in_memory_caches_for_ram_guard()` 추가, `merlin_z_core_daemon.py` 60초 상시 메모리 워치독(`600MB` 강제 트림 · `300MB` 유휴 트림) 가동. (`studio` 3호기 복구 후 `385.6 MB` 실측)
3. **`4. 내 기기 통합` 계정 교대·모바일 로그아웃·동기화 완료 시점 일치 수정 (`v1.0.161`, `7a5faccd`)**:
   - 로그인/로그아웃 시 `lastPhoneBackupFolderPath` 초기화 및 계정 슬러그 불일치 경로 무시, `GhostiHubInfraBridge.tsx` 로그아웃 전 토큰 백업 + `revokedDeviceId` 실시간 브로드캐스트로 PC 즉시 연동 해제, `deviceIntegrationService.ts` 모바일 완료 ACK(`mobileSyncCompletedAtMs`) 대기 후 PC·모바일 동시 완료 안내.
4. **얼굴 인식키 계정 이메일 스코프 선행 동기화 (`v1.0.160`, `1ae93d9c`)**:
   - `GhostiHubInfraBridge.tsx` 로그인 직후 `ghosti_hub_user_email` + `setActiveFaceAccountScope(cleanUserEmail)` 동기 고정으로 F5·로그인 시 `__guest__` 빈 캐시 덮어쓰기 원천 차단.
5. **P2P 터널 `cloudflared.exe` 내장 + `os.sundreamer.app` 무저장 RAM 파이프 폴백 & iOS Share Extension (`v1.0.154`~`v1.0.159`)**:
   - iOS `GhostKeyShareExtension` 타임아웃 `2.8s → 9.5s` 및 텍스트 추출 보완(노션 카드 **`완료`** 통과), `localhost.run` 폐기 후 `cloudflared.exe` 1순위 + 허브 RAM 파이프 2순위 정립.

## 핵심 확정 원칙 (기억 유지)
- **PC ⇄ 폰 복사·붙여넣기**: PC 웹에 입력창·전송 버튼·기록 게시판 **영구 금지**. PC는 평소대로 `Ctrl+C`/`Ctrl+V`만, 모바일은 Android 상단바 `[PC에서 가져오기]`/`[PC로 보내기]` 1탭 · iPhone `[공유... ➔ 귀신같이]`(폰➔PC 글자·사진) 및 `[📱 폰으로 보내기]` 알림 `[📋 복사]`로 통일 *(iOS 제어센터 단축어는 홀딩 · 향후 재논의 필요)*.
- **비로그인 허용 경계**: 웹 샘플 구경 + `3. 사진 공유` 초대 링크 읽기 구경만 비로그인 허용. 내 PC 연결(Z-코어 설치) 및 `5. 업무 공유`는 100% 로그인 필수.
- **모바일 스토어 출시**: `git push`만으로 스토어에 올라가지 않으며, 네이티브 수정 시 반드시 `python D:\Secretary\tools\release_mobile_stores.py --version X.Y.Z --build N --cloud-android --notes "..."` 실행.
- **Z-Core 공용 수정**: `universal_z_core/` 수정 시 `zcore_board.py claim --role 3` ➔ 완료 즉시 `release --role 3`.
- **허브 중앙 구독 원장 (`4. 내 기기 통합 Pro` · `merlin-hub-sdk v2.27.2`)**: 모든 `Pro` 권한·30일 무료체험(`POST /api/subscriptions/trial/start`)·조기 유료 결제 잔여 체험일 합산 연장·우상단 배지(`Pro 체험 D-N`/`Pro`) 실시간 갱신(`ghosti:subscription-updated`)·계정 전환 잔상 0ms 차단·탈퇴 후 재체험 어뷰징 차단이 허브 중앙 원장(`family_subscriptions`)으로 100% 단일화됨 (`entitlement_v1.json` 폐기 `0건`).

## 다음 체크인 시 바로 이어할 1순위 과제
- [ ] `python z_core_watcher.py --watch --role 3` 기동 후, 달나라님 노션 QA 보드(`role=3`, 현재 `'발견된 버그'` `0건`)에서 `'테스트 중'`(`[3귀신-1]` 2차) 및 `'재테스트 대기'`(`[3귀신-2]`, `[3귀신-101.멀린]`) 통과 여부·신규 피드백 수신 즉시 대응.
- [ ] 남은 `3. 사진 공유`·`4. 내 기기 통합 Pro`·중앙 구독 배지 미션(`[3귀신-3~13]`, `9번`은 12/8 이후) 순차 검증 지원.

---

# 🟣 `[4귀신]` 세션 인계장 (`SESSION_HANDOVER_4.md` — 업무 공유 `S:` · 구독 총괄 · 직통 터널)

- **최종 갱신 일시**: 2026-12-03 00:21 (KST · 체크아웃 완료 · 감시병 종료 `0 task running`)
- **담당 역할**: `[4귀신]` (`5. 업무 공유 Team (S:)` 전담 + **Ghosti 구독·권한 총괄(`MerlinHub` 중앙 원장 연동)** + 귀신비서 제미니 에이전트 PC 자가케어)
- **QA 담당 테스터**: **달나라님** (`담당 = 달나라` 고정)
- **최신 배포 버전**: **`Merlin Z-Core v2.16.88+`** (MS 공인 코드서명 `CN=썬드림주식회사` · WebRTC 2단 직통 복구 & 추방 키회전 양단 동기화) · Netlify 웹 배포 최신(`9d61ff5c`, `merlin-hub-sdk v2.27.2`) · 양대 모바일 스토어 **`v1.0.180`** · **`4대 모드 전환기 v2.0.6`**
- **세션 창 제목**: `4귀신`

## 1. 금일(2026-12-02 ~ 2026-12-03 새벽) 주요 확정 정책 및 해결 내역
0-0A. **Ghosti 구독·권한 총괄 `[4귀신]` 이관 · `MerlinHub` 중앙 원장 단일화 및 유저 생애주기 7대 경계 완결 (`97e0a8a7`, `1fe28cae`, `022413f3`, `9d61ff5c`, `MerlinHub 79b8982`, `Z-Core v2.16.88`)**
   - **서버 문지기 2곳 허브 중앙 원장 단일화 (`workAndDeviceBridgeOps.mjs`)**: `assertDeviceSyncUnlocked`(11곳)·`assertWorkOwnerUnlocked`(16곳) 및 기기 페어링(`device_register`·`device_consume_pairing_code`)에서 폐기된 `entitlement_v1.json`과 `ghosti_product_subscriptions`를 100% 제거(`잔존 0건`), `MerlinHub` `/api/subscriptions/me`(이메일 단독 서버간 조회 포함)·`/trial/start`(`snake_case` 정합화)·`/purchase`(`subscription || summary` 양방향 수용)·`/team-seat`(합류·승인·추방 실시간 부여/회수)로 단일화 완료.
   - **우상단 프로필 배지 실시간 갱신 & 계정 전환 잔상 `0ms` 차단 (`useHubSubscription.ts` `v2.27.2`, `deviceIntegrationService.ts`, `workRoomSyncService.ts`)**: 체험 시작·유료 결제·팀 합류/추방 직후 `ghosti:subscription-updated` 즉시 발행, `focus`/`visibilitychange`(5초 쓰로틀) 및 `user.id`/`user.email` 기준 스코프 동기 초기화로 계정 전환 잔상 0% 및 동일 유저 토큰 롤링 깜빡임 방지 적용.
   - **MerlinHub 공동 완결 (`79b8982`)**: 무료체험 중 조기 유료 전환 시 잔여 체험일 합산 연장(`30+30=60일`), 본체(`ghosti`) `ghostkey` 배지 비노출 유지·자매 앱(`ghostkey`) 전용 배지 산출, `withdrawApp` 탈퇴 시 구독 해지·팀좌석 회수·`trial_started_at` 영구 보존(재가입 체험 리셋 차단).
   - **노션 QA 카드 정리 및 신규 등록**: `[4귀신]` 남은 10개 카드 우선순위 번호(`1`~`10`) 재세팅(`100`번대 미변경·`.멀린` 보존), `[4귀신-8]` 1번(5버전 타임머신) 실물 검증 PASS 후 해당 항목만 삭제, 신규 **`[4귀신-11]`**(보안·권한) 및 **`[4귀신-12]`**(팀 구독·배지) 등록 완료 + `[3귀신]`에 `Pro` 중앙 구독 공유 및 `[3귀신-12]`, `[3귀신-13]` 등록 회신 수신 완료.
0-0B. **무인 QA & `[2귀신]` 상호 교차 감사 — 0-Day 보안·WebRTC 1급 버그 전수 박멸 (`6d1bdb36`, `34d0ac14`, `8077e6db`, `Z-Core v2.16.86`~`v2.16.88`)**
   - **`Merlin_Z_Core` 2단 WebRTC 직통(`/__webrtc/offer`) 1급 버그 근본 수정 (`Z-Core v2.16.86`)**: PyInstaller `--exclude-module av --exclude-module pylibsrtp` 환경에서 `_DummySrtp` 스텁의 `SRTP_PROFILE_AEAD_AES_256_GCM` `AttributeError` 크래시 수정(실물 `.exe` `HANDLE_WEBRTC_OFFER_OK: True` 실측 확인).
   - **치명적 0-Day `/w/________` SQL `LIKE` 인젝션 차단 & 만료/오타 초대 링크 한글 안내 화면 (`work-short-invite.mjs`, `8077e6db`)**: 순수 영숫자(`^[a-zA-Z0-9]{8,64}$`) 강제 + `startsWith(code)` + `lounge_type=eq.work` + `max_uses` 차단 + 무효(`404`)/만료(`410`) 한글 안내 화면 반영(실서버 `GET /w/________` `HTTP 404` 실측 확인).
   - **권한·추방 보안 3건 완결 (`workAndDeviceBridgeOps.mjs`, `plugin_paid_work_sdrive.py`, `workRoomSyncService.ts`)**: `pending` 승인 대기·`viewer`·구독 만료 시 `hostAccessKey` 유출 차단, `verifyInviteTokenForWorkRoom` `max_uses` 소진 차단, 팀원 추방 시 `hostAccessKey` 256-bit 회전 + PC 웹 즉시 주입(`rotate-key`) + 모바일 추방 시 `previousHostAccessKey` 무인 인계 양단 동기화.
   - **타 귀신 협업 완료**: `[1귀신]` `zCoreBridge.ts` loopback CORS 백오프 반영 완료, `[2귀신]` 교차 감사 버그 3건(`Z-Core v2.16.87`) + `superpowers` 미해금 캐시 5초 단축(`v2.16.89`) 반영 완료, `z_core_watcher.py` `Ghosti1_`~`Ghosti4_` 접두사 감지 보강 완료.
0-0. **금일(2026-12-02 오후) `[4귀신]` 실전 QA 핵심 버그 7건 완결 & 4대 모드 전환기 `v2.0.0` 전 클러스터 배포 (`Z-Core v2.16.83`)**
   - **4대 모드 전환기 `v2.0.0` (`2890a1d7`)**: `1. 백지 / 2. 개인 / 3. 프로 / 4. 팀` 4모드 업그레이드 · `--selftest` 통과 · 1~6호컴 전 클러스터(`6/6 ALL PASS`) 배포 완료.
   - **신규 QA 운영 규칙 4종 문서화 & 1~3귀신 전파 (`26baced7`, `98fd13bc`, `a4eb3fc4`)**: ① 채팅창 노션 UUID 노출 금지(일일 번호 `[4귀신-N]`만 표기), ② 일일 우선순위 번호 부여(`[4귀신-1]`~`[4귀신-14]`), ③ `101`번대 카드(테스터 신규 발견 버그) 번호 보존, ④ `[,멀린]`/`[.멀린N]` 태그 시 코드 임의 수정 금지·읽기 전용 조사 후 멀린님 사전 상의.
   - **`[4귀신-1.멀린4]` (`완료`, `a4eb3fc4`)**: 팀원 PC `S:` 파일 깜빡임·증발 근본 해결 — 방장 정본 Tombstone 자가치유 + 1단 LAN 직통(`hostLanUrl`) + 0건 전량 삭제 가드 + 운전대 1개 단일화(웹 `mirrorAuthoritative` 삭제 차단).
   - **`[4귀신-2]` (`완료`, `6243fb9f`)**: 팀원 실명·직책 SQL 컬럼 영구 저장 및 `markMemberMutation()` 경합 차단 + 팀원 초대 링크 복사 0ms 프리페치·폴백 수정.
   - **`[4귀신-101]` (`완료`, `d9c5ee89`)**: 업무 공유방 최초 생성 시 팀 이름 입력란 및 PC/모바일 방장 인라인 `[✏️ 팀 이름 변경]` (`work_update_room_title`) 구현.
   - **`[4귀신-102]` (`완료`, `4bd969ea`)**: `/w/:code` 단축 초대 링크 첫 클릭 온보딩 튕김 수정(재시도 + `/?lounge=work&tab=work` 폴백).
   - **`[4귀신-5]` (`완료`, `df5b8a1a`, `3479550a`, `d69790c6`)**: 네이버 MYBOX 폴더 연결 시 중복 `Y:` 드라이브 생성 방지(`S:` 단일 교체) · 방장 웹 구 캐시 즉시 초기화 · 팀원 웹 하단 `'공유 문서 N건 동기화 중'` 배지 실시간 갱신 및 과거 삭제기록(Tombstone)이 기존 파일을 가리던 버그(30초 최근 삭제 가드) 완전 해결.
   - **`[4귀신-4.멀린]` (`재테스트 대기`, `37e6640e`, `Z-Core v2.16.81`)**: 모바일 LTE 2~3MB 사진 업로드 20초 멈춤·실패 해결 — LTE WebRTC 대칭 NAT 지연 생략 + 525KB 단위 HTTPS 직통 청크 업로드(`/__work/upload-chunk`) + `HTTP 530/502` 죽은 터널 즉시 재조회 + 네이버 MYBOX(`N:\`) `os.replace` 실패 시 직접 쓰기 폴백.
   - **`[4귀신-7]` (`재테스트 대기`, `a8e983c5`, `Z-Core v2.16.83`)**: 팀원 PC(2호컴) 탐색기 `S:\`에서 직접 새로 저장한 파일이 방장 PC로 역업로드되지 않고 15초 뒤 정리되던 버그 수정(1순위 LAN 0.01초 / 2순위 터널 자동 역업로드).
0-1. **`5. 업무 공유 (S:)` 대표 구독명 `Team` 확정 및 사이드바 배지·요금제·기능명세 동기화 (`411da1df`, 멀린님 확정)**
   - **UI & 명세 통일**: 좌측 사이드바(`DesktopSidebarAndHeader.tsx`)의 `내 기기 통합 [Pro]`와 대칭을 이루도록 `업무 공유 (S:)` 우측에 **`Team`** 배지 추가(스토어 모드 제외), `PricingModal.tsx` 섹션 제목(`업무 공유 Team (공용 폴더 S:)`) 및 플랜 라벨(`업무 공유 Team · 소호/소기업/중소기업`)과 `docs/기능명세.md` 5단 메뉴 공식 명칭 동기화 완료.
   - **5호컴 수동 업데이트 헤더 정책 & 일반 유저 무소음 검증**: 로그인된 대시보드 헤더에서만 `ZCoreManualUpdateHeaderButton` 노출 정책 유지 확정, 일반 유저 자동 무소음 업데이트(`triggerSilentSelfUpdate`) 경로에 토스트·모달 알림 `0건` 검증 완료.
0. **전사 표준 명칭 『멀린 3단 직통망』 확정 · 2단 `WebRTC DataChannel` 1:1 기기 직통(허브 `1KB` 중매 악수) 실구현 및 2.5MB E2E 완결 (`Z-Core v2.16.9`, 멀린님 승인)**
   - **『멀린 3단 직통망』 1·2·3단 명확 정의**: ① **1단(내부망)**: 동일 공유기·사내망 LAN 직통(`허브 0 Byte`), ② **2단(외부망 98~99% 주력)**: 아웃바운드 통로(`cloudflared` 또는 공유 IP `429` 시 `os.sundreamer.app` 무저장 RAM 파이프)로는 **`~1KB` 위치 악수(`POST /__webrtc/offer`)만 1회 중매**하고 실제 대용량 파일 본문은 **`WebRTC DataChannel`로 기기 간 1:1 직통 전송(`Render` 대역폭 `0 Byte`)**, ③ **3단(특수 방화벽 UDP 차단 1~2% 예외 안전망)**: `3.5초` 내 2단 직통이 막혔을 때만 2단에서 열려 있던 바로 그 통로(`cloudflared` / `os.sundreamer.app` 무저장 RAM 파이프)로 파일 본문까지 무저장(디스크·DB `0 Byte`) 통과 배달.
   - **PC Z-Core (`plugin_webrtc_p2p_bridge.py`, `POST /__webrtc/offer`) & 프론트엔드 (`src/services/webrtcP2pTransport.ts`)**: `aiortc` 영속 루프 + 공용 무료 STUN + `256-bit` 다중 키 인증 + 21바이트 바이너리 멀티플렉싱(`48KB` 청크 + SCTP 4MB 역압 제어) 및 `av`/`pylibsrtp` 미서명 DLL 배제로 Smart App Control 완전 통과.
1. **탐색기 `S:\` 동시열기 3버튼 토스트 무소음 미노출 근본 해결 (`429f9ffd-2c1d-802a-8d08-daeebeca5d2f`, `Z-Core v2.15.79`)**
   - **원인 2종 포렌식 적발**: ① `Merlin_Z_Core_Setup.exe` 패키지에 `_tkinter`가 미포함되어 토스트 생성이 100% 무소음 실패하던 문제, ② `plugin_paid_work_sdrive.py` 모듈 상단에 `from ctypes import wintypes`가 누락되어 한글(`.hwp`)·엑셀·메모장 열린 창 감지(`_collect_open_editor_windows_win32`)가 `NameError`로 매 틱 빈 배열을 반환하던 문제를 동시 적발.
   - **해결**: `tkinter`를 영구 폐기하고 무의존 순수 Win32 `CreateWindowExW` 3버튼 토스트(`[창 닫기]` · `[읽기 전용으로 열기]` · `[다른 이름으로 새로 만들기]` · `[✕]`)로 전면 교체, `from ctypes import wintypes` 복구, 전 편집기 창 제목 감지 확장 및 `/__work/peer-locks` `4.5초` 재시도 보강 완료.
1. **PC 웹 관리·설정 전용 심플화 · 탐색기 `S:\` 삭제 시 윈도우 `[휴지통]` 자동 구출 가드 · `2호컴` 4병렬 `SHA-256` 무결성 미러링 & 손상 사진 자가 치유 (`423f9ffd-2c1d-8193-bc71-f327c72660fe`, `Z-Core v2.15.69`, 멀린님 승인)**
   - **PC 웹 vs 모바일 역할 분리 확정 (멀린님 승인)**: PC 엔진 연결 PC 웹에서는 중복 웹 파일목록·웹 검색창·웹 삭제·웹 파일추가를 제거하고 `탐색기 S:\ 열기 · 귀신검색창 열기 · 팀원 초대/권한/승인 · 폴더(G:) · 백업 PC · 야간 초절전` 설정 전용으로 심플화. 탐색기·`Ctrl+0`가 없는 모바일(앱·모바일웹) 및 미설치 외부 PC에서만 마이박스형 검색·목록·업로드·미리보기·삭제 제공.
   - **탐색기 `S:\` 직접 삭제 시 윈도우 `[휴지통]` 미안착 근본 해결**: Windows `subst S:` 및 Google Drive(`G:\`)는 볼륨 자체 `$Recycle.Bin`이 없어(`SHQueryRecycleBinW == 0x80070003`) 탐색기 `Delete`가 휴지통을 우회함 ➔ `0 Byte` NTFS 하드링크 / 가상드라이브 변경분 스냅샷 가드(`_sync_and_rescue_host_explorer_vault`)가 `1.2초` 내 탐색기 삭제를 포착해 실제 윈도우 `[휴지통]`에 원본 파일명 그대로 안착시키고 서버 Tombstone + 실시간 동기화 신호를 즉시 전파(이름 변경 `MoveFile` 자동 판별).
   - **2호컴 `S:\` 5분 지연 & 깨진 이미지 근본 해결**: `dl_resp.read(amt)` 조기 EOF 무예외 절단 버그를 인자 없는 `.read()` + `Content-Length` + `SHA-256` 2중 검증으로 교체하고, `ThreadPoolExecutor(max_workers=4)` 4병렬 바이너리 직통 다운로드 + `1.8초` 주기 `&knownSig=...` 경량 폴링 + 기존 손상 이미지 `SHA-256` 자동 자가 치유 및 `WorkLoungeDocListAndSidePeek.tsx` `onError` 터널 폴백 반영.
1. **구 무료 SSH 터널(`4 KB/sec` 업로드 스로틀링) 전면 폐기 ➔ `os.sundreamer.app` 무저장(RAM) WebSocket 스트림 파이프 정공법 구축 (`429f9ffd-2c1d-8076-9d88-f36551d327f2`, `Z-Core v2.15.49`, 멀린님 승인)**
   - **실측 포렌식 원인**: 사무실 공유 공인 IP(`1~6호컴` 공유)에서 무계정 `trycloudflare.com`이 `HTTP 429`로 차단되어 구 무료 SSH 터널로 넘어갈 때, `GET /health`는 `200 OK`로 통과해 워밍업을 속이면서 `POST` 본문은 첫 `8KB` 이후 `2.0초당 8KB(4 KB/sec)`로 강제 스로틀링되어 `5. 업무 공유(S:)` LTE 모바일 업로드 및 `4. 내 기기 통합` 사진 백업이 타임아웃 실패함을 바이트 단위로 실측 확인.
   - **해결 정공법**: 구 무료 SSH 터널을 전 레이어에서 영구 폐기하고, **1순위 `cloudflared.exe(*.trycloudflare.com)` ➔ 공유 IP `HTTP 429` 차단 시 2순위 `os.sundreamer.app` 무저장(RAM, 서버 디스크·DB 파일 저장 `0 Byte`) RFC 6455 바이너리 WebSocket 멀티플렉스 파이프(`wss://os.sundreamer.app/api/p2p-pipe-ws` ↔ `https://os.sundreamer.app/api/p2p-pipe/p_<28hex>`, 자기검증 256-bit `secret` 파생 고정 주소)**로 `0.3초` 자동 연결되도록 구현(`plugin_paid_work_sdrive.py` · `merlin_z_core_daemon.py` · `workAndDeviceBridgeOps.mjs` · `workRoomSyncService.ts` 첫 시도 직행 전송).
1. **비방장 `WORK_SNAPSHOT` 오염 차단 · 팀원 PC 브라우저 종료 시 무인 `S:\` 전수 미러링 · Google Drive 가상드라이브 윈도우 휴지통 이동 · `Ctrl+0`/탐색기 3버튼 충돌 토스트 연결 & 첫 진입 로딩 가속 (`423f9ffd-2c1d-8193-bc71-f327c72660fe`, `Z-Core v2.14.83`, 앱 `v1.0.155`)**
   - **원인 1 (모바일 앱·방장 화면 파일 1개만 표시 & 2호컴 `S:\` 누락)**: `workRoomSyncService.ts`의 `REQUEST_WORK_SNAPSHOT`·`SUBSCRIBED`·`WorkLoungeB2BHub.tsx`의 `syncRealWorkFiles`에서 초대 팀원 PC(2호컴)도 자기 로컬 일부 파일 목록을 `WORK_SNAPSHOT`으로 방 전체에 브로드캐스트해 모바일 앱과 방장 캐시를 덮어쓰고 있었으며, 과거 상호 초대 테스트 방이 있는 방장 계정이 초기 로딩 시 초대방으로 오진입하던 레이스 확인 ➔ 오직 정본 방장 PC(`role === 'host'`)만 `WORK_SNAPSHOT`을 송신/수신 인정하고, 방장 해금 방(`hostedRoom.ownerUnlocked`) 최우선 고정 및 초대 수락 팀원 PC 캐시 단일화(`clearCachedMyWorkRoomMeta`), 팀원 Z-코어 자체 백그라운드 4.2초 무인 전수 미러링(`_autonomous_peer_mirror_sync_tick` + `work_resolve_tunnel_by_key` 서버 파일 저장 0 Byte)으로 브라우저 ON/OFF 무관 2호컴 탐색기 `S:\` 100% 일치 보장.
   - **원인 2 (방장 Google Drive `G:\` 폴더 `[휴지통으로 이동]` 시 탐색기 잔존)**: Google Drive 가상드라이브는 볼륨 자체 `$Recycle.Bin`이 없어 직접 `SHFileOperationW(ALLOWUNDO | WANTNUKEWARNING)`가 거부되고 프론트엔드가 성공 확인 전 선제 제거해 불일치 발생 ➔ 로컬 `C:\` 스테이징 경로로 실물 사본을 먼저 윈도우 `[휴지통]`에 안전 격리한 것이 검증된 직후에만 가상드라이브 원본을 제거하고, UI도 실제 삭제 성공 확인 후에만 목록 제거·전파하도록 원자화.
   - **원인 3 (`Ctrl+0` 귀신검색창·탐색기 3버튼 토스트 미작동 & 첫 진입 지연)**: 별도 프로세스인 `ghost_search_window_ui2.py`가 `127.0.0.1:5199/__work/check-open-conflict`를 호출하지 않았고 잠금 소유자 필터가 표시명 문자열 비교(`!= my_cur_nick`)라 동명이인 잠금이 누락됨 ➔ `ghost_search_window_ui2.py`·`merlin_z_core_os.py` 직결 + 고유 `peerId`(`excludePeerId`) 기준 구분 + 탐색기 감시 `0.6초` 단축으로 `[창 닫기] / [읽기 전용으로 열기] / [다른 이름으로 새로 만들기]` 3버튼 토스트 즉시 표시, `/__work/files?lite=1`(목록 인라인 이미지 Base64 생략·미리보기 클릭 시 직통 스트리밍)로 모바일·웹 첫 진입 응답을 대폭 단축.
1. **크롬 『브라우저 속도를 저하시키는 탭 수정』 경고 원천 박멸 — 백그라운드(`hidden`) 시 800ms Web Worker 종료 및 전 타이머 0% 휴면 (`deviceIntegrationService.ts` 외 9개 파일)**
   - **원인 & 근본 조치**: 탭이 `hidden`일 때도 깨어나던 `800ms` Web Worker와 백업 폴링 타이머를 `hidden` 전환 즉시 종료/휴면 처리하고(네이티브 `Z-코어` 데몬이 독립적으로 클립보드 동기화 유지), 탭 복귀(`visible`) 즉시 0.01초 내 재가동하도록 수정.
2. **업무 공유방 첫 입장 `[실명]`+`[직책]` 2칸 필수 입력 강제 · 신규 멤버 합류 즉시 방장 알림 · `[🔒 방장 승인 후 열람]` 토글 구현 (`[즉시실행]` 공문 완결)**
   - **SQL·서버·프론트 완결**: `ghosti_lounge_rooms.require_host_approval` 및 `ghosti_lounge_members.real_name`/`job_title`/`approval_status` 정식 컬럼 반영, 첫 입장 2칸 필수 입력 카드, 방장 상단 합류·승인 요청 배너 및 `[🔒 방장 승인 후 열람]` 토글 완결.
3. **웹·모바일 `사용 중` 배지·웹 팝업 전면 제거 · 탐색기/`Ctrl+0` 3버튼 네이티브 토스트 · 모바일 업로드 완료 배너 & `Zero-Cloud 0 Byte` 원안 복원 (`428f9ffd-2c1d-8078-8907-eef1324d8a72`)**
   - **근본 수정**: 웹·모바일 화면의 `사용 중` 배지·웹 안내창을 전면 제거하고 오직 탐색기(`S:\`)·`Ctrl+0` 귀신검색창에서만 `[창 닫기] / [읽기 전용으로 열기] / [다른 이름으로 새로 만들기]` 3버튼 네이티브 토스트(`FILE_ATTRIBUTE_READONLY` 격리 사본 열기)가 작동하도록 일원화, 모바일 업로드 완료 초록 배너 및 `0 Byte` 실시간 동기화 신호(`WORK_ROOM_SYNC_SIGNAL`) 적용.
1. **`1 PC = 1 업무공유방` 단일 원칙 확정 · 방 번호(`roomId`) 터널 결속 · 모바일 사진 읽기 경합 차단 · 디버그 전용 진단 기록 구축 (`76678fbc`)**
   - **정책 확정 (`1 PC = 1 업무공유방` & 과거 잔류 방 자동 무시)**: 한 대의 방장 PC에서는 정본 업무 공유방(`S:`) 1개만 운영하는 것으로 통일(복수 방 다중 드라이브 분리는 향후 실수요 발생 시 검토). 과거 테스트로 방장 중복 방이나 다중 초대방 기록이 남아 있어도 수동 정리 없이 활성 터널·최신 합류 방 1개로 자동 최우선 연결되도록 서버(`work_list_my_rooms`)·클라이언트 양단 정렬 적용.
   - **방 번호 터널 결속(`resolveHostTunnelForRoom`)**: 여러 방 목록을 불러올 때 마지막 방이 현재 방의 방장 PC 연결 주소를 덮어쓰던 현상과 초대 팀원의 방 번호 누락을 차단하여, 다운로드와 업로드가 항상 현재 방 번호의 방장 PC 주소만 일관되게 사용하도록 통일.
   - **모바일 사진 선택 즉시 읽기**: 스마트폰에서 사진 선택 직후 서버 주소를 기다리는 동안 파일 입력창이 먼저 비워져 임시 사진 권한이 끊기던 타이밍 문제를 해결(사진 선택 즉시 파일 읽기를 먼저 시작하고 전송 완료 후 입력창 초기화).
   - **무노출 디버그 진단 기록(`netlify/functions/work-client-diag.mjs`)**: 화면 토스트에는 개발 에러 코드를 띄우지 않고, 실패 시에만 정확한 단계·원인을 서버 비공개 버킷(`_diag/`)에 기록(`X-Ghosti-Diag-Key` 인증 조회 검증 완료).
2. **단축 초대 링크(`/w/코드`) · 초대 브릿지 미설치 1.2초 스토어 자동 이동 · `[✏️ 이름 변경]` 단일화 · `'편집 가능'` 배지 제거 & 동시열기 선택 안내 (`013b8319`, `f57d5b2d`)**
   - 긴 쿼리 초대 링크를 `https://ghosti.sundreamer.app/w/<10자리코드>`로 단축하고 `netlify.toml` `:splat` 경로 전달 수정 및 앱 미설치 폰 클릭 시 1.2초 후 스토어 자동 이동 폴백 적용.
   - 상단 중복 이름 버튼을 제거하고 `[팀원 관리]` 본인 카드의 **`[✏️ 이름 변경]`** 1개로 단일화 및 안내 문구 잘림 해소.
   - 평상시 불필요한 `'편집 가능'` 배지를 전면 삭제하고, 타인이 사용 중인 파일 열람 시 **`[창 닫기]` / `[다른 이름으로 새로 만들기]`** 선택 안내로 개편.
3. **‘방장 PC’ 전사 용어 통일 및 모바일 앱 로컬 서버 오인 수정 (`c95da83e`)**
   - 전 코드·데몬·서버·기획 문서 23개 파일에서 구 호칭을 `'방장 PC'`로 100% 통일(구버전 잔존 `0건` 실측 확인).

## 2. 이전 주요 완료 내역 요약
1. **백업 PC(예비 서버 1·2호) 5버전 타임머신 & 1클릭 수동 방장 승격 · 용량 무관 100% 실물 Undo · 우측 미리보기 라벨링/OCR 직결 · 최근 검색어 5개 FIFO (`v2.13.50`)**
2. **구글 드라이브 ➔ PC 로컬 폴더 원클릭 이전 및 가상 스텁 정리 (`0e87bbc`) · 소호/무료체험 정원(5인) 초과 미검증 선해금 차단 (`cac4792`)**

## 3. 노션 QA 현황 및 대기 항목 (2026-12-03 00:21 체크아웃 기준)
- **`[4귀신]` 전체 미완료 12건 (`발견된 버그` 0건)**: **`재테스트 대기` 2건** (`[4귀신-1.멀린]`, `[4귀신-2]`) · **`테스트 미션` 10건** (`[4귀신-3]`~`[4귀신-12]`, `100`번대 완료 보존)
- **다음 체크인 1순위**: `python z_core_watcher.py --watch --role 4` 기동 후 내일 달나라님 `1번 → 12번` 순차 QA 피드백 실시간 대응.
