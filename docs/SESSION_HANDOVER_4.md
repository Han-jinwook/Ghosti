# 🟣 `[4귀신]` 세션 인계장 (`SESSION_HANDOVER_4.md` — 업무 공유 `S:` · 구독 총괄 · 직통 터널)

- **최종 갱신 일시**: 2026-12-03 16:00 (KST · 체크아웃 완료 · 감시병 종료 `0 task running`)
- **담당 역할**: `[4귀신]` (`5. 업무 공유 Team (S:)` 전담 + **Ghosti 구독·권한 총괄(`MerlinHub` 중앙 원장 연동)** + 귀신비서 제미니 에이전트 PC 자가케어)
- **QA 담당 테스터**: **달나라님** (`담당 = 달나라` 고정 · 1~5호컴 Windows 10 / 6호컴 Windows 11)
- **최신 배포 버전**: **`Merlin Z-Core v2.16.98`** (MS 공인 코드서명 `CN=썬드림주식회사` · 0.25초 충돌 즉시 닫기 & 64비트 읽기전용 뷰어 · 가상드라이브 휴지통 복원 1.2초 자동 `S:\` 회수) · Netlify 웹 배포 최신(`fc046041`, **`merlin-hub-sdk v2.27.3`**) · 양대 모바일 스토어 **`v1.0.180`** · **`4대 모드 전환기 v2.0.7`**
- **세션 창 제목**: `4귀신`

## 1. 금일(2026-12-03) 주요 확정 정책 및 해결 내역
0-00. **금일(2026-12-03) `[4귀신]` 실전 QA 4건 완결 & `merlin-hub-sdk v2.27.3` 공용 `[구독 관리 · 1클릭 해지]` 2중 정산 구축 (`ac7dee99` ~ `fc046041`, `Z-Core v2.16.98`)**
   - **`[4귀신-1.멀린]` (`4대 모드 전환기 v2.0.7`, `ac7dee99`)**: `tools/ghosti_mode_switcher.py` `_read_saved_qa_hub_token()`의 미정의 `VAULT_ROOT` NameError를 `get_vault_root()`로 교정·`SELFTEST_OK` 통과 후 1~6호컴 전 클러스터(3호컴 달나라님 PC 포함 6/6) 재배포 및 `재테스트 대기` 전환 완료.
   - **`[4귀신-2.멀린]` (`Z-Core v2.16.93` ➔ `v2.16.97`, `715670e7`, `699a2674`)**: 탐색기 동시열기 충돌 감지를 네트워크/미러링과 분리된 `0.25초` 전용 스레드로 분리하고, 충돌 감지 즉시 방금 연 원본 편집기 창(메모장·워드패드 등 Win10/11 공용)을 먼저 닫아 팝업 중 수정·저장 가능성을 `0%`로 차단. `.txt` 등 텍스트 파일은 `[읽기전용]` 새 파일 생성 없이 64비트 Win32 `argtypes`/`restype` 완벽 지정 + 실측 검증(`READONLY_VIEWER_HWND OK: True`)된 수정 불가 `ES_READONLY` 전용 읽기 창으로 개편 완료.
   - **`[4귀신-4]` (`Z-Core v2.16.98`, `032bcf39`)**: 3호컴 SSH 실측으로 네이버 MYBOX(`N:\`) 삭제 경유 브리지(`_recycle_bin_bridge\b80260e5ab00\delete_test.jpeg`)에 휴지통 복원 파일이 갇히는 근본 원인을 특정 ➔ `_manifest.json` 경로 기록 + 1.2초 자동 `S:\` 복귀(`_reclaim_restored_recycle_bridge_files`) + `deletedTombstones` 즉시 해제·팀원 PC 실시간 전파 구현·단위 검증(`RECLAIMED OK`)·배포 완료.
   - **`[4귀신.멀린]` `[내 프로필]` 공용 `[구독 관리 · 1클릭 해지]` 2중 정산 (`merlin-hub-sdk v2.27.3`, `5c2a7cd5`, `fc046041`, `MerlinHub` 협업 완결)**: [HubSubscriptionCard.tsx](file:///d:/Ghosti/src/services/merlin-hub-sdk/Session/HubSubscriptionCard.tsx) 및 [useHubSubscription.ts](file:///d:/Ghosti/src/services/merlin-hub-sdk/Session/useHubSubscription.ts)에 `POST /api/subscriptions/cancel` (`preview: true` 할인 배제 일할 환급 코인 사전 조회 ➔ `1클릭 해지 확정` ➔ 지갑 코인 자동 환급·프로필 배지 0ms 동시 갱신 + `[현금 환불 요청(1:1 고객센터)]`)을 구현·배포하고 `MerlinHub` 공식 SDK `v2.27.3` 편입 및 최종 회신(`2118a9a`) 완료.
   - **SSOT 문서 동기화**: `docs/기능명세.md` 동시열기(`v2.16.97`)·가상드라이브 휴지통 1.2초 자동 복귀(`v2.16.98`)·내 프로필 공용 구독 관리(`v2.27.3`) In-Place 반영 완료.

## 1-1. 전일(2026-12-02 ~ 2026-12-03 새벽) 주요 확정 정책 및 해결 내역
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
1. **멀티 업무공유방(최대 5개) · 상단 팀 문패(`👑 방장` / `🤝 팀원` + `[팀 추가 +]`) · 단일 `S:` 0.5초 전환 & 전 팀 24시간 동시 서빙 (`Z-Core v2.17.47`, 2026-12-04 멀린님 확정)**:
   - 한 계정이 여러 팀의 방장(최대 5개: 회사·가족·동창회 간부 등 완전 격리 폴더)과 타 팀의 팀원을 동시에 겸할 수 있도록 `work_ensure_room(createNew: true)` 및 `DesktopSidebarAndHeader.tsx` 상단 팀 문패(`👑 팀명` / `🤝 팀명` + `[팀 추가 +]`) 구현 완료.
   - 윈도우 탐색기 `S:` 드라이브는 1개 유지하면서 상단 문패 클릭 시 0.5초 전환 마운트하고, 백그라운드 Z-Core는 `targetDirByRoomId[roomId]` 매핑으로 내가 다른 팀을 보고 있어도 나머지 팀원 요청을 24시간 끊김 없이 동시 서빙.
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
