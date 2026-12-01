# 📋 귀신같이 (Ghosti) 1~4귀신 통합 세션 인계장 (`SESSION_HANDOVER.md` — 자동 합본)

> ⚠️ **[자동 합본 안내 — 직접 수정 금지]**: 본 파일은 `z_core_watcher.py`가 `SESSION_HANDOVER_1.md` ~ `SESSION_HANDOVER_4.md` 4개 파일을 기계적으로 이어붙여 생성합니다. 체크아웃 시 각 창은 **오직 자기 번호 파일(`docs/SESSION_HANDOVER_N.md`)만 수정**하세요.

---

# 🟢 `[1귀신]` 세션 인계장 (`SESSION_HANDOVER_1.md` — 온보딩 · 귀신비서 · 얼굴 인식키)

- **최종 갱신 일시**: 2026-12-01 14:55 (KST · 운영 중)
- **담당 역할**: `[1귀신]` (온보딩 · `1. 귀신비서` · 사진 정리 · 얼굴 인식키 · 전 영역 FAQ · `3대 모드 전환기` · Z-코어 총괄)
- **세션 창 제목**: `1귀신`
- **최신 커밋 & 버전**: **`Z-Core v2.15.99`**, **모바일 `v1.0.162 (162)`**, **`3대 모드 전환기 v1.6.1`**
- **노션 QA 상태**: `[1귀신]` 발견 버그 전건 수정 및 `[재테스트 대기]` 전환 완료

---

## 🚀 완료 내역 (2026-12-01)

### 0-0F. 운전·이동 중 스마트폰 전용 ‘버튼 1번’ 원탭 카카오톡 파일 보내기 구현 및 불필요한 PC 카톡 자동 장전 제거 (`v1.0.162`)
- **모바일 네이티브 원탭 카카오톡 파일 전송 (`GhostiMobileCarePlugin.java`, `SceneDelegate.swift`, `ghostiMobileCareBridge.ts`, `mobileDocumentImportService.ts`)**: 스마트폰 갤러리 원본 사진(`MediaStore` / `PHAsset` 무변환 원본) 및 내 폰 문서 원본 바이너리(`IndexedDB doc_blobs`)를 찾아 **`[💬 카카오톡으로 바로 보내기]` 대형 버튼 1개**만 띄우고, 버튼 1회 터치 즉시 Android `com.kakao.talk` 대화방 선택 화면(iOS `UIActivityViewController`)으로 실물 파일을 직결.
- **PC 환경 불필요한 카톡 파일 장전·`Ctrl+V` 안내 완전 제거 (`voiceSearchAndAiBatonEngine.ts`, `monsterChatRouter.ts`, `searchSlice.ts`, `ghostSecretaryEngine.ts`)**: 마우스·탐색기를 바로 쓸 수 있는 PC에서 억지로 카톡 창을 제어하거나 클립보드 붙여넣기를 안내하던 구 분기와 PC용 카톡 전달 추천 칩을 전수 소거하고, 스마트폰 전용 기능 안내 및 파일 폴더 위치 확인으로 정합화.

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
- [ ] **🛡️ [1귀신 매일 체크인 필수 의무] 1~6호컴 전 컴퓨터 Z-코어 엔진 버전 일치(`v2.14.56` 빌드·배포 확인 포함) 및 구버전 프로세스 충돌 유무 전수 점검**.
  - ⚠️ **참고**: 금일 `v2.14.55` ~ `v2.14.56` 소스(`merlin_z_core_daemon.py`, `plugin_senstalk.py`, `plugin_ghosti_care_suite.py`, `security_services_whitelist.json`)가 커밋되었으므로, 다음 체크인 시 **PyInstaller `.exe` 재빌드 및 GitHub Releases(`z-core-latest`) + 1~6호컴 배포**가 최신화되어 있는지 즉시 확인 필요!
- [ ] 노션 QA 보드 `[재테스트 대기]`로 넘긴 4건(얼굴 인식키 진입점·카톡 파일 보내기·은행 보안절전·얼굴 인식키 수동 추가) 테스터(해나라님·달나라님) 재테스트 결과 모니터링.
- [ ] Google Play Console 정식 심사 제출 시 `PACKAGE_USAGE_STATS` 권한 소명 자료(1회) 준비·제출 확인.

---

# 🔵 `[2귀신]` 세션 인계장 (`SESSION_HANDOVER_2.md` — 귀신검색 · OCR · 라벨러 · 동영상 · 스마트압축)

- **최종 갱신 일시**: 2026-12-01 15:56 (KST · 운영 중)
- **담당 역할**: `[2귀신]` (귀신검색 · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구)
- **세션 창 제목**: `2귀신`
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.15.39`** (클러스터 최신 동기화)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 배포 완료
  - **모바일 양대 스토어**: **`v1.0.156`** 기준 동기화 유지

## 최근 완료 내역 (2026-11-30 ~ 2026-12-01)
1. **노션 카드 `429f9ffd-806a` 3차 재테스트 (`'안경' 검색 시 안경 없는 `20240721_122820.jpg` 오탐 노출 및 미착용/벗은 안경·썬글라스 캡션 정화 · 병렬 커밋 인덱스 복원`) 근본 해결**
   - **원인**: ① 해나라님 첨부 스크린샷 실물 대조 결과, 정적 사전 코퍼스(`public/poc/results/corpus_550_semantic_index.json` · `poc/results/corpus_550_semantic_index.json`)의 `20240721_122820.jpg`(래시가드 단독 여성 맨얼굴 사진)에 환각 캡션(`"안경과 래시가드를 착용한..."`) 및 키워드(`["안경"]` → `#안경`)가 사전 기입되어 있었고, `20240719_182717.jpg`(`"선글라스를 벗은 남성"`)·`20240720_131338.jpg`(`"선글라스가 놓인 테이블"`)도 착용 여부가 구분되지 않았으며 `20260926_131225.jpg`(영문 캡션에만 `young man with glasses`)는 한글 캡션에 `'안경'`이 누락됨, ② `searchSlice.ts` 1차 즉시 프리뷰(`instantPhotoResults`)가 `Boolean(p.fullPath)`만으로 정적 캡션 가드를 건너뛰고 브라우저/부모창(`__GHOSTI_STATIC_CORPUS_CACHE__`)·`IndexedDB`·`localStorage` 캐시 잔존 가능성 존재, ③ 병렬 에이전트 커밋(`fbe22dec`·`73ea3574`) 시 공유 `.git/index` 드리프트로 직전 `[2귀신]` 커밋 일부가 되돌려짐.
   - **해결**: ① 양쪽 `corpus_550_semantic_index.json`에서 `20240721_122820.jpg` 환각 `'안경'` 캡션·태그 완전 제거 및 `20260926_131225.jpg` 실착용 한글 캡션·키워드 보강, ② `aiSharedRuntime.ts`(`sanitizeRuntimePhotoEyewearFields`·`sanitizeStaticCorpusBundleInPlace`·`NON_WORN_EYEWEAR_CAPTION_RX`·캐시 버스팅 `?v=20261201b`·미착용 테이블 위 안경 대조 앵커 보강)·`aiPhotoFaceEngine.ts`·`searchSlice.ts` 런타임 4중 정화로 브라우저/IndexedDB/스냅샷 구캐시가 남아 있어도 맨얼굴·벗은 선글라스·테이블 위 선글라스 오탐 `0건` 보장, ③ `[2귀신]` 전체 변경분을 최신 `origin/main` 위에 온전히 재통합 후 공유 `.git/index`까지 즉시 동기화.

2. **노션 카드 `427f9ffd-813a` 재테스트 (`1줄 진행 바 '71% · 959/1,343건' 숫자 정지 및 미소멸 오류`) 5중 근본 해결**
   - **원인**: ① `deferStaticCorpus: true` 시 `ensureLegacyPocPhotosHydratedForSearch`가 `202407*` 파일명만 필터링해 `172144*.jpg` 등 526건의 정적 코퍼스 벡터가 미복원된 채 `unindexedCandidates`(`384건`, `1,343 - 384 = 959`)로 유입됨, ② 구 `embeddingAiWorker.ts` 모델 ID 불일치 상태에서 1번째 사진 추론 대기로 `959/1,343`에 고정됨, ③ 읽기 실패(`!res.ok`/`!decoded`) 시 `continue`가 진행 카운터 갱신을 건너뛰고 미시도 상태로 무한 재유입됨, ④ Pass 2 OCR 루프가 `alreadyDone + ocrIdx + 1`로 진행 카운터를 역행시키고 데스크톱 워커 추론에도 장당 최대 2.2초 대기 + `hidden`/`priorityModalGalleryOpen` 무한 블로킹이 걸려 있었음.
   - **해결**: ① `startSilentRealMediaVisionIndexing` 시작 즉시 `ensureLegacyPocPhotosHydratedForSearch`로 전 코퍼스(942건) 사전 벡터·캡션 50ms 복원, ② 비가역 단조 증가 카운터(`emitMonotonicProgress`: Pass 1 +0.5/1.0, Pass 2 +0.5, 스킵 시에도 반드시 +1 진행 + `attemptedSessionPhotoKeys`/`attemptedSessionVideoKeys` 기록), ③ 단계별 타임아웃(`fetch 6s`·`비전 12s`·`영상 14s`·`OCR 8.5s`) 및 잔여 배치 자동 연쇄(`shouldChainRemainingBatch`) + 완료 즉시 `active: false`(`0px` 완전 숨김) 보장, ④ 포그라운드 새 파일 감지 주기 `3.5초` 단축 및 데스크톱 워커 경량 양보(`220ms`) 전환.

2. **노션 카드 `425f9ffd-81fb` (`라벨링 Ctrl+Z 되돌리기 · 체험 만료 기능별 성적표 검증` — 성적표 미노출 원천 수정 및 노출 위치·테스트 동선 안내) 완료**
   - **원인**: ① `GhostLabelerActionButton.tsx`(`vault_photo`·`gallery_photo`) 및 `GhostPhotoOcrTeleportModal.tsx`(`zCoreBridge.isConnected` 분기)에서 `recordProFeatureUsage` 호출이 누락되어 PC 실사용 시 사용 횟수가 `0`으로 유지됨, ② `proFeatureGate.ts` `evaluateProFeatureGate`가 로그인 계정의 `deviceEntitlement.trialExpired`를 확인하지 않아 동일 PC의 로컬 기기 원장 잔여일로 우회됨, ③ `[🏷️ 귀신라벨링]` 만료 클릭 시 토스트만 뜨고 성적표 모달이 열리지 않으며 `[OCR]` 만료 화면도 항목별 표 형태가 아니었음.
   - **해결**: ① 전 라벨러 변종·Z-코어 연결 OCR 및 이번 세션 OS `Ctrl+0` 실행 증분(`syncProFeatureUsageWithZCore`)까지 `recordProFeatureUsage` 누락 없이 기록(미사용 기능은 정확히 `0`회 유지·숨김), ② `ent?.trialExpired` 계정 시 즉시 `'expired'` 판정 및 `ExpiredTrialScorecardBox` / `ExpiredTrialScorecardModal`을 통해 `[OCR]` 클릭 시·`[🏷️ 귀신라벨링]` 클릭 시·`요금제 안내`(`PricingModal.tsx`) 상단 3곳 모두에서 `📊 무료체험 종료 · 나의 절약 성적표`(1회 이상 사용한 기능의 횟수·절약 시간만 표시, 안 써 본 기능 숨김) 즉시 노출, ③ 노션 카드에 정확한 확인 위치·순서 안내 반영.

2. **노션 카드 `429f9ffd-806a` 2차 재테스트 (`'안경'·'안경 쓴 사진' 검색 시 맨얼굴 오탐 노출 및 다수 안경 사진 중 1장만 뜨는 오류`) 5중 근본 해결**
   - **원인**: ① `embeddingAiWorker.ts`의 `MODEL_ID`가 `'onnx-community/gemma-4-E2B-it-ONNX'`(생성형 LLM, `sentence_embedding` 미출력)로 오기재되어 워커 경유 텍스트·비전 임베딩이 빈 배열/예외를 반환, ② `getContrastiveEyewearAnchorVecs`가 `'안경이나 선글라스를 쓰지 않은... without glasses'`를 `encodeMultimodalSearchQueryVecs`로 인코딩해 부정어 역오염 및 `'안경'` 확장어 자기주입 발생 + 단문 `'안경'` 길이 편향으로 맨얼굴 초상화가 대조 게이트를 통과, ③ `executeTextSearch`에서 대조 `continue` 필터링 이후 생존자만으로 `medVisionSim`을 계산해 다수 안경 사진 중 2·3번째 중거리/2인 사진을 스스로 절단하고 콜드 스타트 시 대조 앵커 타임아웃(`700ms`)이 조기 만료됨, ④ 무캡션 로컬 사진의 간판·화면 `OCR:` 텍스트 내 `'안경'` 단어가 시각 착용물 검색에 어휘 오탐 유발.
   - **해결**: ① `embeddingAiWorker.ts` `MODEL_ID`를 `'onnx-community/embeddinggemma-2-ONNX'` SSOT로 바로잡고 `image_token_id`·비어있지 않은 `sentence_embedding` 검증 보강, ② `aiSharedRuntime.ts`에 `encodeDirectAnchorPrompts` 및 실측 보정된 9종 무부정어·대칭 길이 프로브(`getContrastiveEyewearProbePack`: `eyeglasses`·`sunglasses`·`bareFace`·`otherNonEyewear`) 탑재, ③ `aiPhotoFaceEngine.ts`에서 전체 무캡션 코퍼스 기준 분포(`allCorpusVisionEvals`·`corpusMedVisionSim`) 분리 계산 + `verifiedEyewearAdmitThreshold` 및 콜드 타임아웃(`vecTimeoutMs`) 일원화로 클로즈업·반신·2인·중거리 안경 사진 전량 검출 및 맨얼굴·선글라스 오탐 `0건` 달성, ④ `aiPhotoFaceEngine.ts`·`searchSlice.ts`에서 시각 안경/선글라스 일반 검색 시 로컬 `OCR:` 문자열 어휘 오탐 차단.

2. **노션 카드 `427f9ffd-813a` (`파일 읽기 진행 중(1~99%) 1줄 슬림 진행 바 & 100% 완료 시 자동 숨김 검증` — 새 사진 추가 무반응·검색 직후 일시 0건 표시·1줄 바 미점등) 근본 해결**
   - **원인**: ① `refreshLiveLocalFilesInSearchWindow`가 `REUSE_WINDOW` 채널에서만 호출되고 창 포커스(`focus`/`visibilitychange`)나 열려 있는 귀신검색창 포그라운드 감시에 연결되지 않아 탐색기에서 새 사진·문서를 추가해도 무반응이었고, 독립 귀신검색창(`isStandaloneSearchWin`) 초기 부팅 분기에 `startSilentRealMediaVisionIndexing` 호출이 누락됨, ② `startSilentRealMediaVisionIndexing` 실행 중 신규 파일 추가 시 후속 큐잉 없이 조기 반환되고 모델 준비 전까지 1줄 진행 바가 켜지지 않음, ③ 검색 실행 중(`isSearchPending`) 3대 탭 카운트가 일시적으로 `0`으로 찍혔다가 본 결과로 바뀌는 착시 발생.
   - **해결**: ① `Stage1MinimalSearchPreview.tsx`에 창 포커스·가시성 복귀 및 무변동 무부하 포그라운드 실시간 감지(`refreshLiveLocalFilesInSearchWindow` 델타 비교)와 초기 유휴 인코더 선로딩 연결 + `assistantOnboardingSlice.ts` 독립 귀신검색창에서도 미색인 파일 존재 시 `startSilentRealMediaVisionIndexing` 자동 기동(평상시 100% 완료 상태는 1ms 즉시 종료·0px 완전 숨김 유지), ② `aiPhotoFaceEngine.ts` 미색인 사진 발견 즉시 `1~99%` 1줄 바 점등·OCR 단계 진행 반영·실행 중 추가분 후속 큐잉·`finally` 100% 자동 숨김 보장, ③ `isSearchPending` 동안 탭 배지 가짜 `0` 노출 차단(`…`) 및 `1~99%` 진행 중 0건 검색 시 `'⏳ 아직 내 파일을 N%까지 읽었어요!'` 안심 안내 노출 후 완료 즉시 자동 소거.

2. **노션 카드 `429f9ffd-80bd` 재테스트 (`'공'·'문'·'해'·'꽃' 및 '1글자+사진' 입력 시 초반 무관 사진 대량 점멸 후 본 결과로 바뀌는 오류`) 근본 해결**
   - **원인**: ① `searchSlice.ts`의 `0.001초` 1차 즉시 프리뷰(`instantPhotoResults` · `instantVaultMap`)와 `Stage1MinimalSearchPreview.tsx` `scoreSampleItems`가 어간 경계 매칭 대신 단순 부분 문자열 `.includes(v)`를 사용해, `'공 사진'` 입력 즉시 `#공원` 36장이 먼저 뜨고 `'문'` 입력 즉시 `문제3`·`틀린문`·`#창밖·풍경`·`#문서·설명서`가 먼저 뜬 뒤 ONNX 텍스트 인코더 콜드 로딩(약 1.5~2.2초) 완료 후 `executeTextSearch` 정밀 결과로 뒤늦게 교체됨, ② `extractKoStems`에서 `KO_PARTICLE_RX` 용언 어미(`다/한/할/된`) 절단이 1음절 어간(`산다→산`, `차다→차`)까지 허용됨.
   - **해결**: ① `searchSlice.ts`(`instantPhotoResults`·`instantVaultMap`) 및 `Stage1MinimalSearchPreview.tsx`에서도 본 검색과 100% 동일한 `extractKoStems` + `matchKoTokenInStems` 경계 매칭으로 일원화해 1글자 부분 문자열 오탐 점멸을 `0건`으로 원천 차단, ② 검색창 포커스(`onFocus`) 시점 `ensureTextQueryEncoderLoaded()` 선로딩 + `isSearchPending` 전환 가드로 체감 지연을 제거, ③ `aiSharedRuntime.ts` 1음절 어간 분리를 순수 격조사(`KO_MONOSYLLABLE_SAFE_PARTICLE_RX`)로 제한하고 `'문'→출입문/현관문/대문`·`'해'→태양/햇빛` 동의어 및 시각 프롬프트·1음절 비전 임계치 보강.

2. **노션 카드 `429f9ffd-809c` (`귀신검색창의 연사, 전후 촬영 사진 관련` — 단독·캡처 파일 허위 연사 배지 및 전후 촬영 날짜 역순·점프 정렬 오류) 근본 해결**
   - **원인**: ① `searchSlice.ts` `setSelectedPhoto`의 `selectedBurstGroup ?? get().selectedBurstGroup` Nullish 병합 버그로 인해 `null` 전달 시(화살표 이동·하단 스트립 클릭·단독 사진 열람) 이전 사진의 연사 그룹이 그대로 잔류해 PC에 1장뿐인 사진에도 `[연사 2장]`이 표시되고, `groupBurstSearchResults`가 화면 캡처(`캡처*.JPG`·`Screenshot_*`) 및 타 폴더 압축 해제 사본(`Downloads` ↔ 하위폴더)까지 연사로 병합, ② `PhotoDetailModal.tsx` `sameDayPhotos`(`전후 촬영 사진`)가 `[당일, 같은달, 전체 최신순 폴백]`을 단순 이어 붙여 `10-14 ➔ 10-11 ➔ 10-07 ➔ 12-01 ➔ 11-30`처럼 날짜 순서가 뒤죽박죽 섞임.
   - **해결**: ① `searchSlice.ts` `setSelectedPhoto`에서 `selectedPhoto`가 실제 포함된 유효 연사 묶음이 아니면 즉시 `null` 초기화 + `aiPhotoFaceEngine.ts`(`isEligibleCameraBurstPhoto`·`areValidCameraBurstPair`·`groupBurstSearchResults`) 및 `PhotoDetailModal.tsx`(`resolvedBurstPhotos`)에서 오직 **같은 폴더 내 60초 이내 연속 촬영된 서로 다른 실사 사진(2장 이상)**만 연사 배지를 부여하도록 엄격 격리(화면 캡처·문서·타 폴더 복사본·단독 파일 원천 제외), ② `PhotoDetailModal.tsx` `전후 촬영 사진`을 **선택 사진의 촬영 일시 중심점 기준 당일 우선 + 직전·직후 최근접 사진 균형 선발 후 `이전 ➔ 기준일(당일) ➔ 이후` 시간 오름차순 100% 정렬**(`getPhotoCaptureSortMs`)로 개편하고 기준 안내 문구(`촬영 일시 기준 이전 ➔ 이후 시간순`) 명시.

2. **노션 카드 `429f9ffd-806a` (`귀신검색창 검색어 외의 파일들도 뜨는 오류 2` — `"웃는 사진"`·`"주차장 기둥 번호..."`·`"안경 vs 썬글라스"` 구분·허위 연사 배지) 근본 해결**
   - **원인**: ① 2025 합성 샘플(`PET_20250610_1091.jpg`)과 2024 실코퍼스(`1721441387545.jpg` 노을 바다 실루엣) 간 `clusterId: 201` 네임스페이스 충돌 + `PhotoDetailModal.tsx` `resolvedBurstPhotos`의 무조건적 `clusterId` 묶음 폴백으로 무관한 강아지·바다 사진이 `연사 2장`으로 병합, ② `"웃는 사진"`에서 입 다문 은은한/무표정성 미소 캡션·반려견 사진·바다 실루엣이 허용됨, ③ `koreanPhotoOntology.json` `place.parking_pillar` 및 `CONCEPT_SIBLING_BUCKETS`가 `'주차장'`과 `'기둥'`을 동의어로 뭉개고 정적 코퍼스의 구 `ontologyCaptionTags`에 `'주차장'`이 역상속된 데다 다중 절 질의에서 `isStaticCap` 벡터 우회가 열려 리조트 석조 기둥(`20240721_123014.jpg`) 혼입, ④ `clothing.eyewear` 단일 노드가 `'안경'`(투명 알)·`'선글라스'`(색 알)·`'물안경'`을 하나로 묶어 구분 불가.
   - **해결**: ① `PhotoDetailModal.tsx` 허위 `clusterId` 연사 폴백 제거(실제 `selectedBurstGroup`·`duplicateGroups`만 연사 표시) + `aiPhotoFaceEngine.ts` 합성 샘플 `clusterId` 네임스페이스 분리(`100000+`) 및 동일 촬영일 조건 추가, ② `"웃는 사진"`에서 비동물 질의 시 반려견 제외·입 다문 은은한/무표정성 미소 캡션 배제·해변/풍경 대조 비전 마진 상향(`getContrastiveNonSmileAnchorVecs`), ③ 온톨로지 `place.parking_pillar`에서 단독 `'기둥'` 분리 + `sanitizeStaticCorpusOntologyTags` 오염 태그 정화 + 다중 절/정식 적중 존재 시 정적 코퍼스 무적중 벡터 우회 차단으로 실제 주차장 기둥·영수증만 100% 반환, ④ 온톨로지 `clothing.sunglasses`·`clothing.eyeglasses`·`clothing.goggles` 3분할 + `'안경'` 부분문자열 착시 차단(`물안경/보안경/망원경`) + `getContrastiveEyewearAnchorVecs` 대조 검증으로 투명 알 `'안경'`과 색이 들어간 `'선글라스/썬글라스'` 정밀 분리 완료.

2. **노션 카드 `429f9ffd-ed4c` 2차 재테스트 (`연사·연관 스트립 내 S: 드라이브 이미지 403 깨짐 및 미존재 유령 사진 잔존`) 근본 해결**
   - **원인**: ① `S:\` 가상드라이브(`AppData\Local\Merlin\업무공유폴더_S` 마운트)의 사진(`캡처.JPG`, `캡처2.JPG`, `캡처3.JPG`)이 `/__photos/file` 호출 시 `resolve()` 경로의 `\appdata\local\` 가드에 걸려 403 반환, ② 디스크에서 삭제·이동된 과거 캐시 항목이나 미고정 클라우드 0바이트 플레이스홀더가 모든 URL 재시도 실패 후에도 연사 비교(`#1`)·하단 연관 스트립·검색 목록에 검은 깨진 박스로 잔존.
   - **해결**: ① `zCoreBridge.ts`에 `extractWorkSDriveRelPath`·`resolveWorkSDriveDownloadUrl`·`handleLocalPhotoImgError` SSOT를 구축해 `S:\` 사진을 `/__work/download?relPath=...&inline=1` 직통 서빙으로 연결(`aiPhotoFaceEngine.ts`, `PhotoDetailModal.tsx`, `Stage1MinimalSearchPreview.tsx`), ② `searchSlice.ts`에 `pruneUnreachableLocalPhoto`(Z-코어 정상 연결 상태에서만 동작, 자가 업데이트 유예 구간 제외)를 신설해 실물이 존재하지 않는 유령 사진을 `photos`·`duplicateGroups`·`searchResults`·세션 스냅샷에서 즉시 자동 정화.

2. **노션 카드 `429f9ffd-80bd` (`귀신검색창 검색어 입력 후 1% 로딩 고착 오류` — `"공 사진"`) 3중 근본 해결**
   - **원인**: ① `aiPhotoFaceEngine.ts` `startSilentRealMediaVisionIndexing`에서 이미 인덱싱 완료된 로컬 동영상(`12건`)을 제외하지 않은 채 비전 모델 준비 전에 `isIndexingActive=true`(`1% · 1/12건`)를 먼저 켜고 `callEmbeddingWorker`에 타임아웃이 없어 진행 바가 `1%`에 영구 고착, ② `Stage1MinimalSearchPreview.tsx`가 검색 완료 후 0건 상태를 모래시계(`⏳ 아직 내 파일을 1%까지 읽었어요!`)로 덮어써 무한 로딩처럼 오인 유발, ③ `aiSharedRuntime.ts` `extractKoStems`가 `next.length >= 2`만 보존해 `'공을'`·`'꽃이'`·`'산에'` 등 1음절 한국어 명사(`'공 사진'`) 어간이 탈락하고 구체어 확장이 부재.
   - **해결**: ① `isLocalVideoAlreadyVisionIndexed` 사전 필터링 + 비전 인코더 실준비 완료 시점에만 진행 바 활성화 + `callEmbeddingWorker` 28초 타임아웃 추가, ② 검색 0건 시 모래시계 로딩 문구 대신 즉시 결과 안내 후 실진행 중(`processed > 0`)일 때만 보조 안내 노출, ③ `CORE_KO_MONOSYLLABLE_NOUNS` 조사 분리 보존 및 `'공'→'축구공/농구공/야구공/비치볼'` 등 1음절 구체 명사 동의어·시맨틱 프롬프트 보강.

2. **노션 카드 `429f9ffd-ed4c` 재테스트 피드백 (`귀신검색창 상세보기 이미지 미표시`) 4중 근본 해결**
   - **원인**: ① `assistantOnboardingSlice.ts` 독립 귀신검색창(`isStandaloneSearchWin`) 초기 부팅에서 캐시 전용 복원(`applyCachedPcOpticalAuditInstant`) 대신 전체 재감사(`auditRealPcPhotosAndCluster`)가 호출되어 최대 2,000건의 `127.0.0.1:5199` 썸네일 요청이 크롬 6소켓 풀을 점유, ② `PhotoDetailModal.tsx` 메인 프리뷰 `<img>`에 불필요한 `crossOrigin="anonymous"`(PNA 프리플라이트·CORS 캐시 불일치 유발)가 걸려 있고 `onError` 복구·캐시 썸네일 선표시가 전무하여 Z-코어 자가 업데이트 재시작 구간이나 HEIC·특수 코덱·클라우드 미고정 파일 열람 시 깨진 이미지 아이콘이 그대로 노출, ③ `index.css` `.bg-zinc-950` 라이트 테마 예외 누락.
   - **해결**: ① `PhotoDetailModal.tsx`에 `resolvePhotoPreviewCandidates` SSOT 및 `0ms` 캐시 썸네일 선표시(Layer A) + 고해상도 원본 무결성 승격(Layer B: 원본 ➔ 380ms 소켓 재시도 ➔ `&thumb=1` JPEG 변환 ➔ 캐시 썸네일 폴백 + `zCoreConnected` 자동 고화질 재승격) 탑재 및 불필요 `crossOrigin` 제거(`GhostPhotoOcrTeleportModal.tsx` 동시 적용), ② `assistantOnboardingSlice.ts` 귀신검색창 부팅 시 `applyCachedPcOpticalAuditInstant` 직결로 불필요 백그라운드 소켓 점유 0건화, ③ `App.tsx` 유휴 시점 `PhotoDetailModal` 청크 선로드 및 `index.css` 다크 프리뷰 프레임 보존 반영.

2. **전 코드베이스 잔존 땜빵 정규식·불용어 전수 박멸 & Layer 0 단일 SSOT 완전 일원화 + 귀신검색창 초기 로딩 0초 비차단 즉시 렌더링 (`Z-Core v2.14.82`)**
   - **전수 조사 및 6곳 잔존 땜빵 정규식 완전 통합**: ① `aiSharedRuntime.ts` `encodeQueryVectors`의 비경계 부분치환 정규식(`'동영상강의'`·`'부분합'`·`'검색엔진'` 훼손 위험) 제거 ➔ `analyzeKoreanSearchQuery` 직결 및 구어체 붙여쓰기(`'웃는거'`, `'들어간거'`, `'찍어둔거'`) 형태 분리 추가, ② `voiceSearchAndAiBatonEngine.ts` 중복 `DOC_QUERY_STOP_WORDS`(55단어)·한글 무효 `\b` 정규식·빈 토큰 1점 반환 버그 제거 ➔ Layer 0 SSOT + `fieldScope` 직결, ③ `shortformCurationEngine.ts` 6개 고정 어미 정규식 ➔ 한국어 용언 어간+생산적 어미 형태 인식 전환, ④ `Stage1MinimalSearchPreview.tsx`·`GhostSearchTrainingPage.tsx` 인라인 `conversationalStop` 폐기 ➔ Layer 0 SSOT 직결, ⑤ `vite.config.ts` `SOFT_WORDS` 내 `'웃는'` 오분류 제거 및 경음/동의어 확장 동기화, ⑥ PC 엔진 `ghosti_setup_parity.py`·`ghost_search_window_ui2.py`를 웹 Layer 0와 1:1 정합(`_analyze_ko_query`: `fieldScope`, 관계절 목적어 보호, 단독 `'파일'` 전체 문서 노출 버그 제거).
   - **노션 카드 `429f9ffd-80f7` (`귀신검색창 예시 검색 문장 문맥·절 단위 정밀 매칭`) 근본 해결**: ① 절(Clause) 단위 DNF 논리 분해(`clauseSlots` + `matchesAnalyzedClauseGroups`)로 `'맛집 음식 사진이나 카드 영수증 내역 사진'`에서 단독 `'카드'` 파일(`캡컷카드불가.JPG`) 오탐 차단, ② 명시적 매체·확장자 범위(`mediaScope`: `photo/video/doc`, `fileExtScope`: `PDF/엑셀/한글/워드`) 및 문서 1단어 부분합 폴백 제거 + 외래어 브랜드 접미사(`아이마켓` 등) 가드로 `'바닷가에서 아이가 뛰어노는 동영상'` 검색 시 무관한 문서(`여름수면조사.hwp`, `아이마켓코리아.docx`) 및 성인 서핑/보트 사진 노출 원천 차단, ③ 3대 쓰레기 독립 게이트(`allowBlurry`/`allowScreenshot`/`allowMemoAndVault`) 및 아동↔성인 대조 비전 앵커(`getContrastiveAdultOnlyAnchorVecs`) + 개념별 합성 비전 검증(`encodeConceptTokenVecs`) 적용.
   - **노션 카드 `429f9ffd-ed4c` (`귀신검색창 결과에 아무것도 뜨지 않는 오류`) 근본 해결**: `corpus_550_semantic_index.json` 경량화(`17.98MB` ➔ `8.25MB`) + `loadInitialPhotoDataset({ deferStaticCorpus: true })` 비차단 즉시 렌더링(정적 코퍼스 다운로드 대기 제거, 로컬 사진·영상·문서 `0.1초` 내 첫 화면 즉시 표시 후 백그라운드 보강) + `assistantOnboardingSlice.ts` `instantSnap` F5 새로고침 시 `searchResults`·`matchedVaultPhotos` 동시 복원 + `Stage1MinimalSearchPreview.tsx` 초기 적재 중 허위 `'0장 / 일치하는 사진을 찾지 못했습니다'` 표시 차단.

2. **스마트 압축 다중 파일 분할 생성 레이스 컨디션 박멸 & `Ctrl+0` 미니바 1초 압축 풀기 직결 (`Z-Core v2.14.34 ~ v2.14.49`, `ffcc78b7`, `f0cfc0cb`, `3533a711`)**
   - `universal_z_core/os_agent/plugin_ghosti_archive.py` (`_cli_smart_zip_coalesced`): 안정화 대기 창 `0.8초` 확대 + `get_explorer_selected_paths_non_destructive()` 합집합 병합 + `smart_zip_done_*.json` 4.5초 중복 차단으로 이미지 3장 이상 드래그 ZIP 묶기 시 2개 분할 생성·누락 버그 원천 해결.
   - `universal_z_core/seq_paste_daemon.py` (SSOT 원본 직접 수정): `.zip/.7z/.rar/.tar/.gz/.tgz` 선택/복사 후 `Ctrl+0` 시 즉시 스마트 압축 해제 창 직행 및 미니바 `[📦 1초 압축 풀기]` 클릭 시 그 자리에서 `smart_extract_archive(fp)` 즉시 실행·새 폴더 열기 반영.

2. **웹 `내 기기 검색` 드라이브 다중 선택·제외 필터 드롭다운 구축 (`Stage1MinimalSearchPreview.tsx`, `docs/기능명세.md`, `31b0be60`, `e0fabc6f`, `96291050`)**
   - 멀린님 1안 승인 정공법으로 검색어 입력창 바로 밑 왼쪽(`사진` 탭 왼쪽)에 **`[전체 드라이브 ▾]`** 체크박스 팝오버를 신설해 여러 드라이브 묶음 선택·특정 드라이브만 체크 해제 제외·상단 `[전체 선택]` 1클릭 복귀를 지원하고, 검색창 `"G: 계약서"`·`"구글드라이브 근로"` 자연어 드라이브 필터링도 동시 연동.

3. **검색 속도·정확도 전면 고도화 (`0c426659`, `fd106fb9`, `7ee211f0`, `f45127ef`, `0b6ed567`)**
   - **3대 탭 개수 `0.001초` 즉시 반영 & 썸네일 점진적 고속 로딩**: `searchSlice.ts` 1차 즉시 반영에 `searchResults`(사진)·`matchedLocalDocs`(문서)·`matchedVideoScenes`(동영상) 3대 탭 전부 포함 + `aiPhotoFaceEngine.ts` ONNX 타임아웃 단축(`320ms/900ms`) + `ghost_search_window_ui2.py` 4장/120ms 점진적 썸네일 갱신 + 현재 탭 0건 시 결과가 있는 탭으로 자동 전환.
   - **폴더명·시스템 배지·단독 `"파일"` 오매칭 원천 차단**: `plugin_ghosti_os.py` `kw_tokens`에서 부모 폴더명(`d.name`) 제거, `aiDocumentEngine.ts`·`aiVideoEngine.ts`에서 시스템 배지(`로컬 문서 파일`, `로컬 동영상 파일`) 및 `"파일"` 단독 검색 시 불용어 빈 토큰 폴백 제거.

4. **귀신비서 ↔ 귀신검색창 전체 사진 수 SSOT 무제한 정공법 통일 & UI 정리 (`Z-Core v2.14.51`, `2aef1936`, `529b3ec4`, `3d16170a`, `3b4c446f`)**
   - `mobilePhotoPicker.ts` `CachedPcCleanupSnapshot`에 원본 `totalLocalPhotoCount` 무제한 보존 + `plugin_ghosti_os.py` `/__photos/list`에서 `G:` 가상 클라우드 공유 폴더 수천 장 이미지 제외 + `Stage1MinimalSearchPreview.tsx`·`storeSharedRefs.ts`에서 정리 후보 제외 필터 제거로 두 화면 전체 사진 수 100% 일치.
   - `HubErrorBoundary.tsx` 배포 직후 청크/CSS 불일치(`Unexpected token '<'`, `Unable to preload CSS`) 무소음 자동 새로고침 복구, `SilentIndexingStatusBar.tsx` 검색창 평상시 `시기별 얼굴 인식키 등록` 박스 제거(`0px` 완전 숨김), `Stage1MinimalCarePreview.tsx` 잔존 수동 PC 엔진 버전업 노란 배너 완전 삭제(`grep` 0건 검증).

5. **4호컴 Z-Core 5분 자동 업데이트 동기화 (`Z-Core v2.14.54`, `cff0a9f5`, `b688e2be`)**
   - `merlin_z_core_daemon.py` `_is_internal_dev_or_qa_machine()`에 4호컴 윈도우 계정명(`"user"`) 추가해 1시간이 아닌 디펜더 안전 주기 **5분(`300초`)** 적용, `zCoreBridge.ts` 웹 브릿지 쿨다운도 **5분**으로 통일.

6. **온보딩·본 앱 `2. 귀신검색` 수련장 아코디언 단일화 & 인덱싱 `1~99%` 1줄 슬림 바 (`f2a13fd0`, `cac11f04`)**
   - 온보딩·본 앱 수련장 `1·2·3단계 아코디언 전환` + 3단계 가상 모니터 바탕화면 1초 압축 풀기/묶기 시연 및 미완료 인덱싱 시 1줄 슬림 바·0건 안심 안내 유지.

## 노션 QA & 작업판 현황
- **발견된 버그 / 버그 수정중 (`[2귀신]`)**: **`0건`** (금일 접수된 `[2귀신]` 버그 전량 수정·배포·`[재테스트 대기]` 전환 완료)
- **백그라운드 감시병**: 체크아웃에 따라 `--role 2 --watch` 데몬 100% 종료 완료 (`0 task running`)

## 다음 체크인 Todo
- [ ] 체크인 시 `python z_core_watcher.py --role 2 --watch` 기동 및 우체국·노션 QA(`[발견된 버그]`) 실시간 확인
- [ ] 해나라님 `[재테스트 대기]` 카드(드라이브 다중 필터·`"파일"` 단독 검색·사진 개수 즉시 반영·비서/검색창 사진 수 일치·`Z-Core v2.14.54` 4호컴 5분 자동업데이트) 피드백 모니터링 및 즉시 대응

---

# 🟠 [3귀신] 세션 인계장 (SESSION_HANDOVER_3.md — 사진 공유 · 내 기기 통합 · 모바일 앱)

- **최종 갱신 일시**: 2026-12-01 02:08 (KST)
- **담당 역할**: `[3귀신]` (`3. 사진 공유` · `4. 내 기기 통합 Pro` · 모바일 웹 브릿지 · 양대 스토어 앱)
- **QA 담당 테스터**: **달나라님** (`노션 담당 = 달나라` 고정 · 3·4귀신 테스터는 해나라님이 아닌 달나라님으로 호칭)
- **최신 배포 버전**: **Merlin Z-Core `v2.14.41`** · 양대 스토어 **`v1.0.143 (143)`** (Google Play & Apple TestFlight 동시 출시)
- **세션 창 제목**: `3귀신`

## 최근 완료 내역 (최근 5건 핵심 요약)
1. **`3. 사진 공유` 작동 안내 다이어그램 일반인 눈높이 전면 개편 & 실전 테스트 안내 통일 (`484888cf`) (2026-12-01)**
   - **엔지니어링 용어 전수 박멸**: `0B` ➔ `사생활 제외/용량 걱정 없음`, `인덱싱` ➔ `1초 검색`, `13KB 미리보기` ➔ `초경량 썸네일 & 태그 목록`, `최고화질` ➔ `원본`, `1,000장` ➔ `수천 장`으로 일반인 눈높이 전면 교정.
   - **다이어그램 순서 및 팩트 강화**:
     - `STEP 2`: 방장의 초대를 수락했을 때의 최초 동기화(원본 전송 없이 초경량 썸네일/태그만 즉시 쏙)를 최우선 배치.
     - `STEP 3`: 회원도 사진 추가 & 원본 선별 정돈(모임방은 `회원`, 동창방은 `동창`, 가족방은 `가족` 동적 호칭 분기).
     - `STEP 5`: 10장으로 바로 실전 테스트 탭 신설 및 하단 중복 띠지 멘트 깔끔 단일화 통일.
   - **2중 스크롤 결함 원천 해결**: `[가족방 작동 안내 ▴]` 접기 시 최상단 카드(`#photo-share-main-top`)로 정확 복귀 및 사이드바 라운지 전환 시 스크롤 위치 불변 고정.
2. **`3. 사진 공유` 정식 합류 시 `실명(필수 · 1귀신 얼굴 인식키 자동 채움)` + `방 닉네임(앱 닉네임 기본 채움)` + 방장 괄호 표시 구현 & 노션 미션 출제 (`7b584b26`) (2026-11-30)**
   - **서버 (`workAndDeviceBridgeOps.mjs`)**: `photo_list_room_members`에서 `ghosti_lounge_members.real_name` 및 `ghost_passports(is_self=true).real_name`을 병렬 조회·반환하고, `photo_update_member_profile` 액션 추가.
   - **프론트 (`sharedPhotoRoomSupabase.ts` · `FreePhotoShareOverlays.tsx` · `LoungeCustomSettingsHeader.tsx`)**: 합류 모달에 `실명(필수 · 1귀신 얼굴 인식키 등록 시 자동 채움)` + `이 방에서 쓸 이름(앱 닉네임 자동 채움 · 수정 가능)` 2칸 배치, 방장 멤버 목록에 `방 닉네임 (실명)` 괄호 병기(동일 시 중복 생략).
   - **실DB 마이그레이션 SQL 제공**: `ghosti_lounge_members(real_name, job_title, approval_status)` + `ghosti_lounge_rooms(require_host_approval)` 무파괴 `ALTER TABLE` SQL 멀린님께 제공.
   - **노션 QA 미션 카드 출제 (`달나라`)**: `🟣 [3귀신] 사진 공유방 정식 합류 시 실명(필수) · 방 닉네임 입력 및 방장 괄호 표시 확인` (`428f9ffd-2c1d-8130-bced-ecf7d64a7a4d`).
   - **우체국 협업 (`6aecc41`)**: `4귀신`에 `5. 업무 공유` 실명·직책 2칸 강제 + 방장 합류 알림 + `[🔒 방장 승인 후 열람]` 토글 `[즉시실행]` 통보 ➔ 4귀신 구현 완료 회신 접수.
2. **PC 웹 클립보드 게시판 완전 철거 · 모바일 OS 1탭 양방향(`PC ⇄ 폰`) 행동 통일 · 접기형 사용법 가이드 UI 배포 (`b6b5e019`~`6f613993`, `v1.0.140`) (2026-11-30)**
   - **PC 웹 게시판 철거**: `CrossDeviceClipboardAndPairingBar.tsx`에서 입력창·전송 버튼·로그 게시판 완전 삭제, 평소 1줄 접기 버튼(`[📋 폰 ↔ PC 복사·붙여넣기 사용법 보기 ▾]`) + iOS `[10초 설정법 보기 ▾]` 토글 탑재, 쇼룸·Before/After·기획서 구버전 잔재 `0건` 박멸.
   - **Android / iOS 양방향 OS 1탭 통일 (`v1.0.142`)**:
     - Android: 상단 빠른 설정 타일 `[PC에서 가져오기]`(`GhostiPcClipboardTileService`) + `[PC로 보내기]`(`GhostiSendToPcTileService`) + 0ms 투명 브릿지(`GhostiClipboardReadBridgeActivity`) + 앱 내 2열 그리드 원탭 타일 추가 버튼.
     - iOS: `[공유... ➔ 귀신같이]`(폰➔PC 글자·사진 무화면 직송) 및 `[📱 폰으로 보내기]` 알림 `[📋 복사]`(PC➔폰) 정식 지원. 제어센터 단축어(`AppIntents`)는 Apple OS 백그라운드 클립보드 차단 정책으로 홀딩(**향후 재논의 필요**) 및 등록 제거 완료.
     - P2P 백업 터널: `cloudflared.exe`를 Z-코어(`_internal/bin/cloudflared.exe`)에 기본 내장하여 0초 즉시 `*.trycloudflare.com` 1순위 개통 ➔ 사무실 공유 IP `HTTP 429` 시 2순위 `os.sundreamer.app/api/p2p-pipe/<pipeId>` 무저장(RAM) WebSocket 스트림 파이프(`0.3초` 연결 · `2.5MB+` 무제한 · 서버 저장 `0 Byte`) 자동 폴백 + 서버 터널 캐시 `0ms` + 모바일 3회 자동 재시도 적용 *(구 `localhost.run` OpenSSH `4KB/s` 폴백 전면 폐기)*.
   - **기획서 로그인 선행 원칙 정정 (`eebbd68c`)**: `docs/귀신같이_기획서.md` L60·L184·L201을 현행 확정 스펙(비로그인 시 웹 샘플 구경·사진 공유방 초대 링크 읽기 구경만 허용 / 내 PC 연결·Z-코어 설치부터 로그인 필수)으로 정정.
3. **`4. 내 기기 통합` 구버전 클라우드(`mirror_blobs` · `shadow_catalog`) 전면 제거 & 100% Zero-Cloud Z-코어 직통 터널 전환 (`98c679d3`~`47b8e0bd`, `Z-Core v2.14.41`) (2026-11-30)**
   - `plugin_paid_sync_ghostwin.py` · `merlin_z_core_daemon.py`(`v2.14.41` GitHub Releases 업로드)에 `POST /__sync/tunnel` · `/__sync/catalog-exchange` · `/__sync/push-original`(`X-Ghosti-Device-Key` 256-bit) 구축.
   - `workAndDeviceBridgeOps.mjs`에서 구 클라우드 230줄 삭제 ➔ 주소 중매(`0 Byte`) 전환, 단일 단조 증가(`0% ➔ 100%`) 진행률, `F5` 이탈 경고 및 2.4초 자동 이어받기, `<canvas>` 인라인 썸네일 120장 제한(5분 43% 병목 ➔ 1~2초 완료) 완결.
4. **폰 ➔ PC 사진 2탭 직송 안정화 및 자연어 교정 (`1fb44fe5`, `v1.0.133`) (2026-11-30)**
   - Android `GhostiQuickClipActivity.java` 1920px/2.2MB 압축 가드 및 iOS `ShareViewController.swift` 자연어 문구 교정 완료.
5. **`3. 사진 공유` 첫 화면 개편 · `0 Byte` 하드링크 · 스마트폰 ➔ 방장 PC 터널 원본 직송(`POST /__club/upload-original`) (2026-11-29~30)**
   - `3. 사진 공유`는 14일 TTL 경량 썸네일 Supabase 버퍼 + 고화질 원본 방장 PC 직통 터널(`/__club/*`) 구조 유지(절대 변경 금지).

## 핵심 확정 원칙 (기억 유지)
- **PC ⇄ 폰 복사·붙여넣기**: PC 웹에 입력창·전송 버튼·기록 게시판 **영구 금지**. PC는 평소대로 `Ctrl+C`/`Ctrl+V`만, 모바일은 Android 상단바 `[PC에서 가져오기]`/`[PC로 보내기]` 1탭 · iPhone `[공유... ➔ 귀신같이]`(폰➔PC 글자·사진) 및 `[📱 폰으로 보내기]` 알림 `[📋 복사]`로 통일 *(iOS 제어센터 단축어는 홀딩 · 향후 재논의 필요)*.
- **비로그인 허용 경계**: 웹 샘플 구경 + `3. 사진 공유` 초대 링크 읽기 구경만 비로그인 허용. 내 PC 연결(Z-코어 설치) 및 `5. 업무 공유`는 100% 로그인 필수.
- **모바일 스토어 출시**: `git push`만으로 스토어에 올라가지 않으며, 네이티브 수정 시 반드시 `python D:\Secretary\tools\release_mobile_stores.py --version X.Y.Z --build N --cloud-android --notes "..."` 실행.
- **Z-Core 공용 수정**: `universal_z_core/` 수정 시 `zcore_board.py claim --role 3` ➔ 완료 즉시 `release --role 3`.

## 다음 체크인 시 바로 이어할 1순위 과제
- [ ] `python d:\Ghosti\z_core_watcher.py --watch --role 3` 기동 후, 멀린님이 실행한 실DB SQL(`ghosti_lounge_members.real_name` 등 4개 컬럼) 정상 반영 여부 1초 확인.
- [ ] 달나라님 노션 QA 보드(`role=3`, 현재 `'발견된 버그'` `0건`)에서 `'재테스트 대기'` 카드(`v1.0.140` 클립보드 OS 1탭 · `Z-Core v2.14.41` 직통 사진 정리) 및 신규 미션 카드(`428f9ffd-2c1d-8130-bced-ecf7d64a7a4d`) 피드백 수신 즉시 대응.

---

# 🟣 `[4귀신]` 세션 인계장 (`SESSION_HANDOVER_4.md` — 업무 공유 `S:` · 1PC 1업무방 · 직통 터널)

- **최종 갱신 일시**: 2026-12-01 14:58 (KST · 운영 중)
- **담당 역할**: `[4귀신]` (`5. 업무 공유 (S:)` 전담 + 귀신비서 제미니 에이전트 PC 자가케어 1·2차 고도화)
- **QA 담당 테스터**: **달나라님** (`담당 = 달나라` 고정)
- **최신 배포 버전**: **`Merlin Z-Core v2.16.9`** (MS 공인 코드서명 `CN=썬드림주식회사` · 1~6호컴 자동 업데이트 배포 완료) · Netlify 웹 배포 실시간 최신 번들 반영 완료 · 양대 모바일 스토어 **`v1.0.158 (158)`**
- **세션 창 제목**: `4귀신`

## 1. 금일(2026-12-01) 주요 확정 정책 및 해결 내역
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

## 3. 노션 QA 현황 및 대기 항목
- `[발견된 버그]` (`[4귀신]`): **`0건`**
- `428f9ffd-2c1d-816a-8107-fee6b384b445` (`테스트 미션` · 신규 출제): 첫 입장 실명·직책 2칸 필수 입력 · 신규 합류 방장 알림 · `[🔒 방장 승인 후 열람]` 토글 검증.
- `428f9ffd-2c1d-80e6-acbd-c95cf8085f83` (`재테스트 대기`): PC·모바일 `업무 공유 (S:)` UI/UX 시각 위계 분리 · 모바일 중복 서브탭 제거 & 2탭 역할 분리 · iOS 하단 잘림 해소.
- `428f9ffd-2c1d-8078-8907-eef1324d8a72` (`재테스트 대기`): LTE 모바일 업로드 시 `04_현장시공_도면_미디어` 임의 폴더 자동 생성 제거(`S:\` 최상단 저장).
- `428f9ffd-2c1d-802a-ab1d-ce4011c8eb9a` (`재테스트 대기`): 방장 PC `S:` 휴지통 복원 파일 재삭제 무한 루프·목록 미노출 4중 근본 해결 & 탐색기/귀신검색창 동시열기 선택 토스트 검증.
