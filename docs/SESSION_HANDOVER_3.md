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
