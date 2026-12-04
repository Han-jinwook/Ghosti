# 🟠 [3귀신] 세션 인계장 (SESSION_HANDOVER_3.md — 사진 공유 · 내 기기 통합 · 모바일 앱)

- **최종 갱신 일시**: 2026-12-04 23:33 (KST · 체크아웃 완료)
- **담당 역할**: `[3귀신]` (`3. 사진 공유` · `4. 내 기기 통합 Pro` · 모바일 웹 브릿지 · 양대 스토어 앱)
- **QA 담당 테스터**: **달나라님** (`노션 담당 = 달나라` 고정 · 3·4귀신 테스터는 해나라님이 아닌 달나라님으로 호칭)
- **최신 배포 버전**: **Merlin Z-Core `v2.17.57`** · 양대 스토어 **`v1.0.189 (189)`** *(참고: `v1.0.191+` 자체 무료 웹 OTA 탑재 — 순수 웹 수정 시 네이티브 버전 상향 불필요)*
- **노션 QA 상태**: `[3귀신]` **`발견된 버그` 0건** · 2026-12-04 기준 전 귀신 `완료` 카드 **42건 요약 보고 및 전량 삭제(보관) 완료** (`ARCHIVED=42, SKIPPED=0` · 잔여 전체 미완료 34건: 재테스트 11 / 테스트 중 5 / 미션 18)

## 최근 완료 내역 (2026-12-04 핵심 요약)
0. **`[멀린님 확정]` `4. 내 기기 통합 Pro` `[백업 폴더 변경]` Win32 공용 탐색기 SSOT · `사진\·문서\·영상\` 자동 분류 · 모바일 PDF 백업 & 원격 미리보기 엑박 차단 (`[3귀신-105.멀린]`, `Z-Core v2.17.57`, 모바일 `v1.0.189`)**:
   - Z-Core(`v2.17.52` ➔ `v2.17.57`): `POST /__sync/pick-backup-folder`를 `3. 사진 공유`·`5. 업무 공유`와 동일한 Win32 네이티브 공용 탐색기(`_pick_folder_dialog_win32`)로 통일해 `'폴더 선택 중...'` 멈춤을 근본 해결하고, `%LOCALAPPDATA%\Merlin_Z_Core\phone_backup_custom_dirs.json` 계정별 영속 저장(기존 파일 0% 삭제) 및 `사진\`·`문서\`·`영상\` 3종 하위 폴더 자동 분류를 적용.
   - 프론트엔드: PC 로그인+Z-코어 연결 시 `[스마트폰 백업 폴더]`와 `[백업 폴더 변경]`을 항시 노출, 모바일 PDF/문서 원본 백업 추가, 하단 원격 사진 미리보기 유효 썸네일 우선 정렬·대체 아이콘 카드 및 만료 `blob:` 캐시 정리로 엑박 0% 차단.
   - 문서(`docs/기능명세.md`, `docs/귀신같이_기획서.md`) In-Place 반영 완료.
0-0. **`[멀린님 확정]` `4. 내 기기 통합` 다중 PC(2호컴↔3호컴) 통합 검색·문서 누락 근본 해결 & `Ctrl+0` 귀신검색창(UI2) 직결 (`[3귀신-5.멀린]`, `4af157fe`·`d67bcc6f`·`d5295220`)**:
   - 2·3호컴 SSH 실측으로 ① 120장 초과 썸네일 없는 원격 사진 누락, ② 초기 샘플 문서를 실제 PC 문서로 착각해 2호컴 문서 0건 전송되던 버그, ③ 새로고침·지연 로딩 시 상대 PC 문서(`shadow-remote-doc-*`) 증발 3건을 일괄 수정(문서 카탈로그 최근 1,200건 상한).
   - `[2귀신]`에 `Ctrl+0` 귀신검색창(UI2) 원격 카탈로그 연동 요청 공문 발송 ➔ `[2귀신]` `Z-Core v2.17.54` 구현 완료 회신 수신 ➔ PC↔PC 교환 시 상대 PC 목록을 내 PC 로컬 Z-코어 카탈로그 JSON에도 저장하도록 직결 완료.
0-1. **`[멀린님 확정]` `3. 사진 공유` 방장 전용 `[방 삭제]` · 방원 1회 작별 안내 배너 · DB 정식 컬럼(`sub_type`) & 초대장 FK 정리 (`[3귀신-101.멀린]`, `Z-Core v2.17.48`, `7b39f8b9`)**:
   - `photo_delete_shared_room`의 `ghosti_lounge_rooms` 정식 컬럼 `sub_type` 교정, 삭제 전 `ghosti_room_invites` FK 선행 정리, 방장 전용 팝업(`createPortal` + `z-[9999]`), 방원 1회 작별 안내 배너, Z-코어 `_(방 삭제됨)` 안전 변경(원본 0% 삭제) 완료.
   - `[4귀신]` 공문 2건 숙지 완료: 멀린님 채팅 보고 표준 포맷(증상·원인·수정·해결 완성도·배포 버전) 및 `.멀린` 태그 카드 선(先) 상의 원칙 준수.
0-1. **2026-12-04 오전 `[3귀신]` QA 전건 해결 (`76f86cd7` ~ `6cdd159d`, 모바일 `v1.0.183`~`186`)**:
   - **`[3귀신-1.멀린]`**: RAM 파이프 35초 타임아웃·순차 직송, Capacitor `https://localhost/` 원본 추출, 모바일 2열 배지(`크게 보기 · 다 같이 보기`) 레이아웃 통과, `sharedRoomAddedPhotos` 참조 수정으로 구형 사진 원본 보충 해결.
   - **`[3귀신-5]`**: 서버 다중 PC `peers` 터널 확장 + PC↔PC 직통 `catalog-exchange`, 실시간 수신 타 PC 카탈로그 오차단 해제, 새로고침 시 `shadow-remote-*` 보존(`searchSlice.ts` · `assistantOnboardingSlice.ts`), PC 단독 연동 시 `'스마트폰 백업 연결 중'` 오표시 제거, 타 PC 원격 사진 `[폴더 열기]` 오작동 차단(`PhotoDetailModal.tsx`).
   - **`[3귀신-6.멀린]`**: `collectCrossDeviceTierATrashPhotoIds` 단일 SSOT 신설로 PC 중복 정리 후 모바일에서도 최고 화질 1장 보호 + 중복 `N-1`장 상단 1줄 배너 노출.
   - **전사 노션 보드 `'UX'` 옵션 영구 삭제 & 4개 앱(`Secretary`, `MerlinHub`, `LumiNote`, `studio`) `[즉시실행]` 공문 발송 완료** (`Secretary`·`studio` 조치 완료 회신 수신).
   - **iOS TestFlight `409 DUPLICATE` 해결**: `project.pbxproj` 선상향·커밋 후 양대 스토어 `v1.0.183` `success` 실측 확인.
1. **`[3귀신]` 노션 QA 버그 전량 근본 수정·검증 & 완료 정리 (`7879e94f` ~ `dbbe83fc`, `Z-Core v2.16.96`, 모바일 `v1.0.181 (181)`)**:
   - **`[3귀신-1.멀린-2]` (사진 공유 원본 자동 동기화 킬러 버그 해결 — `c669dcfe`)**: `netlify/functions/lib/workAndDeviceBridgeOps.mjs`의 `loadPhotoRoomMetaJson`/`savePhotoRoomMetaJson`이 미정의 `storageDownloadJson`/`storageUploadJson`을 호출해 전 유저 `photoTunnelKey=NONE, peers=0, hostOnline=False`가 되던 근본 버그를 `readStorageJson`/`writeStorageJson`(`DEVICE_BUCKET`, `ttl=0`)로 수정. PC3(`office-designer`, SSH 유저 `chiuk` 교정) 실측 `hostOnline=True | peers=2~3` 확인, IndexedDB 선저장·3장 병렬 푸시·토글 스위치·Z-코어 빈 스템 삭제 차단 포함(`v2.16.96`).
   - **`[3귀신-102]`**: Supabase `HTTP 402 (exceed_cached_egress_quota)` 진단 ➔ 멀린님 Pro 업그레이드 후 `200 OK` 복구 실측 검증(`완료` 통과).
   - **`[3귀신-2]` (`3edbc138`, `ef1d9ccd`)**: 비로그인/로그인 초대방 합류 모달 2칸(`① 실명 (필수)` · `② 이 방에서 쓸 이름`) 고대비 라이트 UI 통일 및 내부 용어(`1귀신...`) 제거(`완료` 통과).
   - **`[3귀신-103]`**: `1. 귀신비서 > 사진 정리 > ④ 중복·연사` 소관으로 확인되어 `[1귀신-103]` 이관 완료.
   - **`[3귀신-6]` (`dbbe83fc`)**: `device_save_cleanup_ledger` / `device_get_cleanup_ledger` 서버 영구 동기화(`cleanup_ledger/`, `ttl=0`) + 삭제 지문 1줄 배너(`CrossDeviceClipboardAndPairingBar.tsx`) 구현(`재테스트 대기` 전환).
   - **모바일 양대 스토어 클라우드 빌드 (`v1.0.181 (181)`)**: Android Play Cloud + iOS TestFlight 트리거 완료.
   - **노션 QA 보드 `완료` 카드 34건 전량 삭제(보관) 완료** (`ARCHIVED=34, SKIPPED=0`).
2. **PC1 14,454장 프리징·AI 비전 인덱싱 가속·화면 멈춤·도깨비 재시작 근본 해결 (`8b863e89` ~ `07987060`) + `[1귀신]` 우체국 공유**:
   - `mobilePhotoPicker.ts` (`8b863e89`): 중복 그룹핑 12ms 비동기 타임슬라이싱 + `O(1)` 32비트 분할 dHash 버킷 + 10초 코퍼스 메모이제이션 + 250ms 스냅샷 디바운스.
   - `assistantOnboardingSlice.ts` · `aiSharedRuntime.ts` · `aiPhotoFaceEngine.ts` (`d93f8c15`, `a3333cd3`, `37eec444`): 스토어 리렌더 4초/40건 배치화, PC 로컬 `skipThumbDataUrl` + 다음 사진 fetch/decode 파이프라이닝, Pass 2 OCR 대기 사진 비전 벡터 즉시 영구 선저장(F5 되감기 차단).
   - `aiPhotoFaceEngine.ts` (`08957262`, `07987060`): 데스크톱 입력 시 2.5초 완전 양보 + GPU 프레임 숨 고르기(활성 120ms / 유휴 35ms) 복구로 크롬 화면 멈춤 차단, 일시적 워커/fetch 실패를 완료로 합산해 가짜 `100% 완료` 띄우다 재시작하던 도깨비 버그 근본 제거(5회 연속 실패 시 회로차단 + 12초 후 안전 자동 재시도).
3. **`G: Google Drive` 고정 디스크 클라우드 탐지 추가 (`82180c7b`, `Z-Core v2.16.108`)**:
   - `universal_z_core/os_agent/merlin_z_core_os.py`에 `_list_cloud_mounted_drives()` 추가(`DriveType 2/3/4` 중 `Google Drive · MYBOX · OneDrive` 등 클라우드 볼륨명 탐지 ➔ `defender_status.cloudDrives` 반환) + `SilentIndexingStatusBar.tsx` 연동으로 `클라우드(G: Google Drive, N: MYBOX)` 나란히 표시. `Z-Core v2.16.108` GitHub Releases 배포 및 문패 반납 완료.
4. **무인 Playwright QA 교차 검증 & `[3귀신]` 숨은 버그 7건 수정·배포 (`3aa0d8ba`, `396088d5`)**:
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
- **노션 미션·재테스트 카드 작성 (항상 적용)**: 개발 용어·커밋 해시·내부 코드명 빼고, 상단 콜아웃에 **새 규칙/변경 기준을 1~2줄 쉬운 한글**로 먼저 안내하고, 체크박스 항목도 테스터(달나라님)가 3초 만에 따라 할 수 있는 **아주 쉬운 일상 한글**로 작성.
- **PC ⇄ 폰 복사·붙여넣기**: PC 웹에 입력창·전송 버튼·기록 게시판 **영구 금지**. PC는 평소대로 `Ctrl+C`/`Ctrl+V`만, 모바일은 Android 상단바 `[PC에서 가져오기]`/`[PC로 보내기]` 1탭 · iPhone `[공유... ➔ 귀신같이]`(폰➔PC 글자·사진) 및 `[📱 폰으로 보내기]` 알림 `[📋 복사]`로 통일 *(iOS 제어센터 단축어는 홀딩 · 향후 재논의 필요)*.
- **비로그인 허용 경계**: 웹 샘플 구경 + `3. 사진 공유` 초대 링크 읽기 구경만 비로그인 허용. 내 PC 연결(Z-코어 설치) 및 `5. 업무 공유`는 100% 로그인 필수.
- **모바일 스토어 출시**: `git push`만으로 스토어에 올라가지 않으며, 네이티브 수정 시 반드시 `python D:\Secretary\tools\release_mobile_stores.py --version X.Y.Z --build N --cloud-android --notes "..."` 실행.
- **Z-Core 공용 수정**: `universal_z_core/` 수정 시 `zcore_board.py claim --role 3` ➔ 완료 즉시 `release --role 3`.
- **허브 중앙 구독 원장 (`4. 내 기기 통합 Pro` · `merlin-hub-sdk v2.27.2`)**: 모든 `Pro` 권한·30일 무료체험(`POST /api/subscriptions/trial/start`)·조기 유료 결제 잔여 체험일 합산 연장·우상단 배지(`Pro 체험 D-N`/`Pro`) 실시간 갱신(`ghosti:subscription-updated`)·계정 전환 잔상 0ms 차단·탈퇴 후 재체험 어뷰징 차단이 허브 중앙 원장(`family_subscriptions`)으로 100% 단일화됨 (`entitlement_v1.json` 폐기 `0건`).

## 다음 체크인 시 바로 이어할 1순위 과제
- [ ] **`[2귀신]` 모바일 `귀신검색` 별도 탭 분리 작업 완료 확인 후**: 새로 분리된 모바일 `귀신검색` 탭에서 `4. 내 기기 통합` PC 사진(`shadow-remote-*`)·문서(`shadow-remote-doc-*`) 검색 및 `[전체 보기 →]` 연동 상태 파악 ➔ 문제 유무 및 세팅 방향 멀린님께 보고/질문.
- [ ] `python z_core_watcher.py --watch --role 3` 기동 후, 달나라님 노션 QA 보드(`role=3`, 현재 `'발견된 버그'` `0건`)에서 `'테스트 중'`(`[3귀신-1.멀린-2]`, `[3귀신-5]`) 및 `'재테스트 대기'`(`[3귀신-6]`) 통과 여부·신규 피드백 수신 즉시 대응.
- [ ] 남은 `3. 사진 공유`·`4. 내 기기 통합 Pro`·중앙 구독 배지 미션(`[3귀신-4,7,8,9,10,11,12,13]`, `9번`은 12/8 이후) 순차 검증 지원.
- [ ] PC1 `Z-Core v2.16.108` 자동 업데이트 후 상태바 `클라우드(G: Google Drive, N: MYBOX)` 정상 표시 및 14,454장 분석 완료 안정성 확인.
