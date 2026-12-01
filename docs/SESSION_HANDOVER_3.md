# 🟠 [3귀신] 세션 인계장 (SESSION_HANDOVER_3.md — 사진 공유 · 내 기기 통합 · 모바일 앱)

- **최종 갱신 일시**: 2026-12-02 01:53 (KST · 야간 자가검증·노션 정리·체크아웃 완료 · 감시병 종료 `0 task running`)
- **아침 리포트**: [`docs/3GH_NIGHT_QA_REPORT_20261202.md`](./3GH_NIGHT_QA_REPORT_20261202.md) (자가검증 `10/10 PASS` · 노션 4건 제거 · 실기기 미션 정리)
- **담당 역할**: `[3귀신]` (`3. 사진 공유` · `4. 내 기기 통합 Pro` · 모바일 웹 브릿지 · 양대 스토어 앱)
- **QA 담당 테스터**: **달나라님** (`노션 담당 = 달나라` 고정 · 3·4귀신 테스터는 해나라님이 아닌 달나라님으로 호칭)
- **최신 배포 버전**: **Merlin Z-Core `v2.16.27+`** · 양대 스토어 **`v1.0.161 (161)`** (Google Play & Apple TestFlight 동시 출시)
- **세션 창 제목**: `3귀신`

## 최근 완료 내역 (2026-12-01 ~ 12-02 핵심 요약)
1. **전 드라이브(`C:`, `D:` 등) 개발 프로젝트 폴더(`.git`/`package.json` 등) 사진 스캔 자동 제외 & 발견 시 1줄 안내 (`60f9d594`) + `1귀신` 공유**:
   - `plugin_ghosti_os.py`(`os_agent`·`core_power_agent`)에서 `C:`에만 한정되었던 `_is_code_repo_dir` 제외를 전 드라이브로 확장하고, `/__zcore/external-drives`의 `excludedDevFolders`로 반환해 개발자 PC에서만 1줄 안내(일반 고객 PC 0px 비노출).
   - `SilentIndexingStatusBar.tsx` 공용 진행 바 유지·관리는 멀린님 지시로 **`[1귀신]` 소관 일원화** 확정(향후 수정 필요 시 우체국으로 `[1귀신]` 전달).
2. **클라우드 사진(`G:` 구글 드라이브 · `N:` MYBOX) 셸 썸네일 AI 비전 개방 + 3대 안전장치 & 4단계 분석 순서 고정 (`v2.16.27`, `e00c85a8`, `62c9ea4d`, `9a6e3136`)**:
   - **안전장치 ① (원본 하이드레이션 원천 차단)**: `plugin_ghosti_os.py`(`os_agent`·`core_power_agent`)에서 `thumbnail_only=True`일 때 `SIIGBF_THUMBNAILONLY | SIIGBF_INCACHEONLY (0x09)` 최우선 적용 + `OFFLINE/RECALL` 속성은 `0x09`만 허용, `aiPhotoFaceEngine.ts`에서 `cloudOnly`는 오직 `thumbUrl`만 fetch(원본 `fullUrl` 폴백 차단).
   - **안전장치 ② (256px 썸네일 얼굴 품질 컷오프)**: `onDeviceFacePassportEngine.ts`에서 `cloudOnly` 사진은 `minFacePx >= 56px` · 프레임 비율 `>= 16%` · 신뢰도 `>= 0.88`인 선명한 독사진·중거리만 얼굴 인식키에 등록(장면·사물 검색 100% 실행).
   - **안전장치 ③ & 4단계 순차 큐**: `silentIndexingBrake.ts` & `aiPhotoFaceEngine.ts`에서 **`로컬 최근 90일` → `C: 전체` → `D: 전체` → `클라우드(G:, N:)`** 4단계 순서 및 `cloudOnly` 저속 축소 배치(PC 40장·120ms 양보) 적용.
2. **진행 바(`SilentIndexingStatusBar.tsx`) 2단 슬림 고정 & `MYBOX (N:)` USB 오탐 박멸 & 미개설 방 리얼 카운트 (`312b4959`~`c92300dd`)**:
   - `3. 사진 공유` 및 순수 웹에서 `문서·글자` 오표기 제거, 2단 고정 높이(`flex-nowrap`·`tabular-nums`)로 하단 박스 튐 0% 차단.
   - 드라이브별 진행률(`C: 84%`, 완료 시 `C: 완료 ✓`), `MYBOX (N:)` USB 오탐 제거 및 `클라우드(N: MYBOX)` 정상 분리, `조용한 정리 | 빠른 정리` 기본 툴팁 제거 및 버튼 상단 우측 정렬 구체적 정식 안내, `VoiceHeroStage.tsx` 미개설 방 `사진 N`/`동영상 M` 실시간 분석 카운트 연동.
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

## 다음 체크인 시 바로 이어할 1순위 과제
- [ ] `python d:\Ghosti\z_core_watcher.py --watch --role 3` 기동 후, 멀린님이 실행한 실DB SQL(`ghosti_lounge_members.real_name` 등 4개 컬럼) 정상 반영 여부 1초 확인.
- [ ] 달나라님 노션 QA 보드(`role=3`, 현재 `'발견된 버그'` `0건`)에서 `'재테스트 대기'` 카드(`v1.0.140` 클립보드 OS 1탭 · `Z-Core v2.14.41` 직통 사진 정리) 및 신규 미션 카드(`428f9ffd-2c1d-8130-bced-ecf7d64a7a4d`) 피드백 수신 즉시 대응.
