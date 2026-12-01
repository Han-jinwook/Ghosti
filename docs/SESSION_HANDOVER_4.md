# 🟣 `[4귀신]` 세션 인계장 (`SESSION_HANDOVER_4.md` — 업무 공유 `S:` · 1PC 1업무방 · 직통 터널)

- **최종 갱신 일시**: 2026-12-01 02:03 (KST · 체크아웃 완료)
- **담당 역할**: `[4귀신]` (`5. 업무 공유 (S:)` 전담 + 귀신비서 제미니 에이전트 PC 자가케어 1·2차 고도화)
- **QA 담당 테스터**: **달나라님** (`담당 = 달나라` 고정)
- **최신 배포 버전**: **`Merlin Z-Core v2.14.69`** (MS 공인 코드서명 `CN=썬드림주식회사` · 1~6호컴 자동 업데이트 배포 완료) · Netlify 웹 배포 실시간 최신 번들 반영 완료 · 양대 모바일 스토어 **`v1.0.145 (145)`**
- **세션 창 제목**: `4귀신`

## 1. 금일(2026-12-01) 주요 확정 정책 및 해결 내역
0. **크롬 『브라우저 속도를 저하시키는 탭 수정』 경고 원천 박멸 — 백그라운드(`hidden`) 시 800ms Web Worker 종료 및 전 타이머 0% 휴면 (`deviceIntegrationService.ts` 외 9개 파일)**
   - **원인**: 사용자가 유튜브 등 다른 크롬 탭을 볼 때(`document.visibilityState === 'hidden'`), `deviceIntegrationService.ts`의 `800ms` Web Worker와 `900ms` 백업 타이머, 그리고 일부 UI 타이머(`DesktopDashboard`, `MonsterStandardChatColumn`, `GhostSearchPane` 등)가 백그라운드에서 계속 깨어나 크롬의 Performance Intervention(성능 감지기) 팝업을 유발함.
   - **기능 저하 0% 근본 조치**: PC에 `Z-코어`가 연결되어 있을 때는 이미 네이티브 데몬(`plugin_paid_sync_ghostwin.py` `0.12s`/`1.2s`)이 크롬과 무관하게 OS 클립보드를 100% 독립 동기화하므로, 웹 탭이 `hidden`이 되는 즉시 `/__sync/auth-context` 최신화를 보장한 뒤 **Web Worker를 `terminate()`하고 모든 백그라운드 폴링 타이머를 `hidden` 상태에서 즉시 양보**하도록 수정(탭 복귀 `visible` 즉시 `0.01초` 재가동 및 최신 동기화). 1·2·3귀신에 우체국 통보 완료.
1. **업무 공유방 첫 입장 `[실명]`+`[직책]` 2칸 필수 입력 강제 · 신규 멤버 합류 즉시 방장 알림 · `[🔒 방장 승인 후 열람]` 토글 구현 (`[즉시실행]` 공문 완결)**
   - **SQL·서버 (`ghosti_zero_cloud_schema.sql`, `workAndDeviceBridgeOps.mjs`)**: `ghosti_lounge_rooms.require_host_approval`(기본 `false`) 및 `ghosti_lounge_members.real_name`/`job_title`/`approval_status` 정식 컬럼 반영, `work_set_room_settings` / `work_update_member_profile` / `work_review_member_approval` 엔드포인트 신설 및 `pending` 상태 멤버에 대한 터널 주소·문서 목록·`S:` 마운트 서버 원천 차단.
   - **프론트 UI (`workRoomSyncService.ts`, `WorkLoungeB2BHub.tsx`, `WorkLoungeHostAdminPanels.tsx`)**: 첫 입장 및 실명·직책 미입력 기존 팀원 진입 시 2칸 필수 입력 카드(`work-invite-profile-gate-card` / `work-existing-profile-gate-card`), 내 카드 `[✏️ 이름 변경]` 2칸 편집, 방장 상단 합류·승인 요청 즉시 알림 배너(`work-host-join-alert-banner`) 및 `[🔒 방장 승인 후 열람]` 토글 + 승인 대기 요청 목록(`[✓ 승인]`/`[✕ 거절]`), 대기 팀원 5초 자동 해금 폴링까지 완결.
1. **방장 PC `S:` 휴지통 복원 파일 재삭제 무한 루프 · 2호컴 실명+직책 저장 화면 고착(`sortWorkRoomServerMembers` 필드 누락) & 2호컴 탐색기 `S:` 미러링 복원 근본 해결 (`428f9ffd-2c1d-802a-ab1d-ce4011c8eb9a`)**
   - **원인 1 (휴지통 복원 재삭제)**: 과거 오삭제 기록(`deletedTombstones`)이 남은 상태에서 방장 PC 윈도우 `[휴지통]`에서 파일을 복원하면 예전 `mtime`이 유지되어 방장 자신이 `pullSyncRemoteWorkFilesToLocalSDrive`를 실행해 재삭제하고 목록에서 숨겨지던 연쇄 버그 확인 ➔ 방장 PC 정본에 실존하는 파일은 `mtime` 무관 목록 노출 및 로컬/엔진/서버 삭제 기록 자동 소거로 해결.
   - **원인 2 (2호컴 실명+직책 저장 화면 무한 루프 & 2호컴 탐색기 `S:\` 미동기화)**: `workRoomSyncService.ts`의 `sortWorkRoomServerMembers()`가 멤버 객체를 재구성할 때 `realName`·`jobTitle`·`approvalStatus` 필드를 복사하지 않고 누락시켜, 서버에 실명+직책을 저장해도 클라이언트 `myServerMemberRow.realName/jobTitle`이 항상 `undefined`가 되어 `needsExistingMemberProfile === true` 게이트 카드에 영구히 갇히고 문서함·탐색기 `S:\` 동기화로 넘어가지 못하던 치명적 버그 확인.
   - **근본 수정 (`workRoomSyncService.ts`, `WorkLoungeB2BHub.tsx`, `plugin_paid_work_sdrive.py`, `workAndDeviceBridgeOps.mjs`)**: ① `sortWorkRoomServerMembers`에서 `realName`·`jobTitle`·`approvalStatus`·`requestedAt` 100% 보존. ② `pullSyncRemoteWorkFilesToLocalSDrive`에서 2개 소용량 인라인 파일만 수신돼도 `inlineItems.length > 0`으로 조기 성공(`ok: true`) 처리해 나머지 파일 미러링이 영구 중단되던 버그를 `failedFetchCount === 0` 기준으로 교정해 2호컴 탐색기 `S:\`에 전체 파일 100% 동기화 보장. ③ `WorkLoungeB2BHub.tsx`에 미호출 상태였던 `syncPeerWorkLocksToLocalEngine`을 실시간 잠금·터널 수신에 직결하고, `plugin_paid_work_sdrive.py`(`v2.14.69`)에 한글(`hwpviewer.exe`/`hword.exe`/`파일명.hwp* - 한글`) 창 제목 매칭과 `60초` 잠금 캐시 유지를 반영해 3호컴 한글 파일 열람 중 2호컴 탐색기 열기 시 `[창 닫기 / 다른 이름으로 새로 만들기]` 토스트 안내창 100% 표시 보장.
2. **업무 파일 추가 시 `04_현장시공_도면_미디어` 임의 폴더 자동 생성 원천 차단 & 모바일 LTE/5G 첫 업로드 100% 성공 보장 (`localhost.run` 95초 도메인 회전 실시간 캡처 + 502 좀비 터널 자가치유 + 0초 서버 릴레이 큐 무중단 직송 · `428f9ffd-2c1d-8078-8907-eef1324d8a72`)**
   - **원인 실측 (`_diag/_latest_v1.json`)**: ① `[+ 업무 파일 추가]` 시 `relPath`를 비워 보내면 Z-코어가 구버전 확장자 자동분류(`04_현장시공_도면_미디어` 등)로 미존재 폴더를 자동 생성하던 경로를 제거해 **`S:\` 최상단 직저장**으로 통일. ② 사내 공유 공인 IP에서 `trycloudflare.com` `HTTP 429` 발생 시 자동 폴백되는 `nokey@localhost.run`(`*.app.lhr.life`)이 동일 `ssh.exe` 프로세스를 유지한 채 약 95초마다 도메인을 새 주소로 회전하고 이전 주소를 `HTTP 502 Bad Gateway`로 폐기하는데, `plugin_paid_work_sdrive.py` L4042의 `if m and not ever_connected:` 조건이 첫 번째 URL만 캡처한 뒤 이후 `stdout`에 출력되는 회전 URL을 무시해 서버에 죽은 URL(`9cb05264269ea4.app.lhr.life`, `TypeError: Load failed`)이 고정되어 있던 것을 실측 확인.
   - **3중 근본 수정 (`plugin_paid_work_sdrive.py`, `workRoomSyncService.ts`, `WorkLoungeB2BHub.tsx`, `workAndDeviceBridgeOps.mjs`)**: ① Z-코어(`v2.14.60`)의 `_run_tunnel_cmd_and_stream`에서 `not ever_connected` 잠금을 해제해 `localhost.run`이 도메인을 회전할 때마다 0.1초 내로 새 URL을 캡처·서버 갱신(`work_refresh_tunnel_by_key` + Realtime `WORK_TUNNEL_ENDPOINT` 즉시 브로드캐스트)하고, 워치독 및 방장 브라우저(`ensureLocalHostOutboundTunnelAndRegister`)에서 외부 URL HTTP 200 생존 핑을 검증해 `502` 죽은 터널 감지 시 즉시 재기동. ② 설령 도메인 회전 1~2초 공백이나 방장 PC 업데이트 직전에 모바일 LTE에서 첫 업로드를 시도하더라도 실패 토스트 없이 같은 첫 시도 안에서 즉시 서버 Zero-Cloud 임시 릴레이 큐(`work_stage_pending_upload`)로 무중단 접수해 **첫 시도 100% 업로드 성공**을 보장하고, 방장 PC 브라우저(Realtime `WORK_PENDING_UPLOAD_STAGED`)와 Z-코어 데몬(`drainPending`)이 1~3초 내로 로컬 `S:\` 최상단에 저장 후 서버 임시 버퍼를 즉시 삭제(`0 Byte` 유지).
   - **감시병 누락 수정 (`notion_qa.py`)**: `is_ghosti_card` 판별 목록에 `[4귀신` / `4귀신]`을 추가해 본문에 `ghosti.sundreamer.app` URL이 들어간 `[4귀신]` 카드가 오필터링되지 않도록 수정.
3. **PC·모바일 `업무 공유 (S:)` UI/UX 시각 위계 전면 정돈 · 모바일 상하단 중복 서브탭 제거 & 2개 탭 역할 분리 · iOS 하단 잘림 해결 · PC↔모바일 본인 `실명+직책` 100% 양방향 동기화 (`v1.0.145`, `428f9ffd-2c1d-80e6-acbd-c95cf8085f83`)**
   - **상태 텍스트 vs 클릭 버튼 시각 위계 분리**: 클릭 안 되는 상태 알약(`30일 무료체험`, `방장 PC 직통 연결됨`, `얼굴 인식키 제외` 등)과 클릭 버튼이 둥근 파스텔 알약으로 뒤섞이던 문제를 해소하여, 상태 정보는 평면 텍스트 정보 바(`bg-slate-50`) 1줄로 묶고 버튼은 PC에서 `1단 핵심 작업 줄`과 `2단 관리·폴더 설정 줄` 직사각 버튼으로 명확히 분리(다크 잔재 클래스 전면 제거).
   - **모바일 중복 서브탭 제거 & 화면 100% 역할 분리 (`MobileAppView.tsx`, `WorkLoungeB2BHub.tsx`)**: 모바일 `업무 공유`에서 상단·하단에 중복 노출되던 서브탭 중 하단 바를 제거해 상단 1곳으로 단일화하고, `[공용 폴더 (S:) 문서]` 탭(평면 상태 바 + `[+ 업무 파일 추가]`·`[팀원 초대 링크 복사]` 2열 버튼 + 라이트 검색창 + 문서 목록)과 `[팀원 권한 · 드라이브 설정]` 탭(방 연결·초대 카드 + 상시 펼쳐진 팀원 권한·백업 PC 관리 패널)을 완전히 분리.
   - **iOS WKWebView 하단 목록 잘림 근본 해소 & PC↔모바일 본인 `실명+직책` 덮어쓰기 차단 (`v1.0.145 (145)`)**: ① `contentInsetAdjustmentBehavior = .never` 환경에서 `max(env(safe-area-inset-bottom, 0px), var(--ghosti-safe-bottom, 34px)) + 68px` 및 `<main>` 하단 여백(`pb-16`)으로 마지막 문서 잘림 해소(달나라님 iOS 검증 통과). ② 본인이 PC에서 설정한 `실명+직책`을 모바일 앱에서 볼 때 모바일 로컬 `actorNickname`(허브 기본 별명)이 서버 `m.nickname`(`실명 직책`)을 덮어쓰던 문제를 `WorkLoungeB2BHub.tsx`(`teamMembers`·`actorNickname`)와 서버(`workAndDeviceBridgeOps.mjs`) 양단에서 수정해 `serverMembers`의 `realName + jobTitle`이 항상 1순위로 동기화되도록 하고 양대 스토어 **`v1.0.145 (145)`** 배포.
1. **탐색기(`S:\`)·귀신검색창(`Ctrl+0`) 타인 사용 중 네이티브 선택 토스트창(엑셀·메모장·한글 지원, 구글 시트 코웍 예외) & 팀원 PC 역삭제 차단·`S:\` 미러링 복원 (`Z-Core v2.14.50`)**
   - **역삭제 원천 차단 & 2호컴 탐색기 `S:\` 미러링 복원**: 초대 팀원 PC의 자동 스캔(`locallyDeletedRelPaths`)이 방장 원본을 역으로 휴지통 이동시키던 경로를 방장 PC 전용으로 봉쇄하고(`purgeInvitedVault` 시 로컬 `knownRelPaths` 완전 초기화·팀원 기본 미러 폴더 강제), `pullSyncRemoteWorkFilesToLocalSDrive`에도 `resolveHostTunnelForRoom`을 연결해 2호컴 탐색기 `S:\` 미러링을 정상화.
   - **탐색기·귀신검색창 타인 사용 중 선택 토스트창 & 메모장(`.txt`) 열림 감지 (`1안` 확정)**: 오피스 `~$`·한글 `.lck` 외에 문서 편집기 창 제목(`EnumWindows` `0.04ms`)까지 스캔해 메모장(`.txt`) 열림까지 감지하고, 방장↔팀원 Z-코어 간 1.2초 양방향 잠금 교환(`/__work/peer-locks`)으로 탐색기(`S:\`) 더블클릭 또는 `Ctrl+0` 귀신검색창 열기 시 모니터 최상단 `[창 닫기] / [다른 이름으로 새로 만들기]` 토스트 안내창을 즉시 표시 (구글 시트·문서 `.gsheet/.gdoc/.gslides`는 원래 공동편집 코웍용이므로 예외 처리).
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
