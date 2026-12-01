# 🟣 `[4귀신]` 세션 인계장 (`SESSION_HANDOVER_4.md` — 업무 공유 `S:` · 1PC 1업무방 · 직통 터널)

- **최종 갱신 일시**: 2026-12-01 14:58 (KST · 운영 중)
- **담당 역할**: `[4귀신]` (`5. 업무 공유 (S:)` 전담 + 귀신비서 제미니 에이전트 PC 자가케어 1·2차 고도화)
- **QA 담당 테스터**: **달나라님** (`담당 = 달나라` 고정)
- **최신 배포 버전**: **`Merlin Z-Core v2.16.9`** (MS 공인 코드서명 `CN=썬드림주식회사` · 1~6호컴 자동 업데이트 배포 완료) · Netlify 웹 배포 실시간 최신 번들 반영 완료 · 양대 모바일 스토어 **`v1.0.158 (158)`**
- **세션 창 제목**: `4귀신`

## 1. 금일(2026-12-01) 주요 확정 정책 및 해결 내역
0. **『3단 하이브리드 P2P』 2단 `WebRTC DataChannel` 1:1 직통 + 허브 `1KB` 악수 실구현 및 2.5MB E2E 완결 (`Z-Core v2.16.9`, 멀린님 승인)**
   - **PC Z-Core (`plugin_webrtc_p2p_bridge.py`, `POST /__webrtc/offer`)**: `aiortc` 기반 영속 이벤트 루프 + 무료 공용 STUN(`stun.cloudflare.com` · `stun.l.google.com`) + `256-bit` 다중 키 인증(`Work`/`Device`/`Photo`) + 21바이트 바이너리 멀티플렉싱(`48KB` 청크 + SCTP 4MB 역압 제어)으로 `127.0.0.1:5199` 직결.
   - **프론트엔드 (`src/services/webrtcP2pTransport.ts`, `workRoomSyncService.ts`)**: `fetchViaWebRtcOrHttpFallback`이 기존 터널·무저장 RAM 파이프로 `~1KB` SDP 악수만 1회 교환한 뒤 모든 대용량 업로드/다운로드를 **유저 기기 간 `WebRTC DataChannel` 1:1 직통(`Render` 대역폭 `0 Byte`)**으로 전송하고, 엄격한 UDP 차단 방화벽(1~2% 예외) 시 `3.5초` 내 자동으로 3단 HTTPS(`cloudflared` / `os.sundreamer.app` RAM 파이프)로 무중단 폴백.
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
