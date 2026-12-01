# 🟢 `[1귀신]` 세션 인계장 (`SESSION_HANDOVER_1.md` — 온보딩 · 귀신비서 · 얼굴 인식키)

- **최종 갱신 일시**: 2026-12-01 02:04 (KST · 체크아웃 완료)
- **담당 역할**: `[1귀신]` (온보딩 · `1. 귀신비서` · 사진 정리 · 얼굴 인식키 · 전 영역 FAQ · `3대 모드 전환기` · Z-코어 총괄)
- **세션 창 제목**: `1귀신`
- **최신 커밋 & 버전**: `1193220d` 이후 체크아웃 커밋, **`Z-Core v2.14.57`** (MS 코드서명 빌드 & GitHub Releases `z-core-latest` 업로드 & 1·3·4·5·6호컴 `v2.14.57` 동기화 완료), **`3대 모드 전환기 v1.6.1`**
- **노션 QA 상태**: `[1귀신]` `[발견된 버그]` **0건**, `'완료'` 컬럼 티켓 25건 전량 아카이브(삭제) 완료

---

## 🚀 완료 내역 (2026-11-30 ~ 2026-12-01)

### 0. `Z-Core v2.14.57` 교대 폴더 자폭 버그 근본 해결 · 웹 무새로고침 `60초(1분)` 실시간 버전 감지 · 사이드바/온보딩 UI 고도화 (`a0b689ad`, `b98d622e`, `c2cbc673`, `b15b67a5`, `1193220d`)
- **교대 폴더(`MerlinFamily_live`) 자가 보호**: 기존 `_internal` 폴더 잠금으로 인해 교대 폴더(`MerlinFamily_live`)로 업데이트 기동될 때 `_self_purge_legacy_conflicts()`가 자기 자신의 활성 경로(`active_exe_norm`)를 구버전 타 경로로 오판해 종료시키던 버그를 근본 수정하여 1·3·4·5·6호컴 `v2.14.57` 자동 업데이트 완결 (2호컴도 `v2.14.57` 바이너리 배치 완료, 아침 08:30 재부팅 시 클린 기동).
- **웹 활성 탭 무새로고침 `60초` 버전 감지 (`zCoreBridge.ts`)**: 테스터·유저가 귀신같이 웹을 새로고침(`F5`)하지 않고 띄워놓고만 있어도 `60초(1분)`마다 `/z_core_version.json`을 실시간 감지하여 새 릴리즈 업로드 후 1분 이내에 즉시 로컬 엔진 자동 업데이트를 트리거하도록 구현 (백그라운드 데몬은 Windows Defender 오탐 방지를 위해 사내 `5분` / 일반 유저 `1시간` 주기 유지 및 6대 레이어 문서 동기화 완료).
- **사이드바 `귀신팸` 70% 슬림화 & 사이드바/온보딩 상단 탭 엣지 업그레이드**: 사이드바 하단 `귀신팸` 캡슐 및 롤스크린 팝업을 70% 크기로 축소(`HubAppSwitcher.tsx`), 사이드바 메뉴에 온보딩 클리어파일 감성 오렌지 4px 좌측 엣지 바 + 인디케이터 도트 적용(`DesktopSidebarAndHeader.tsx`), 온보딩 상단 `귀신비서·귀신검색·사진 공유` 탭을 몽글몽글한 트렌디 필 캡슐 도크로 업그레이드(`GhostiShowroomLanding.tsx`).
- **노션 `'완료'` 카드 25건 일괄 정리**: 멀린님 지시에 따라 노션 보드 `'완료'` 컬럼 카드 25건 전량 아카이브(삭제) 완료.

### 1. `Merlin Z-Core` 포트 5199 커널 좀비 잠금 근본 방어 (`v2.14.52` ➔ `v2.14.56`)
- **원인 규명 및 근본 수정**: `GoogleDriveFS.exe` (`G:` 가상 드라이브) 커널 I/O 대기 스레드로 인해 프로세스 종료 시 포트 `5199`가 커널에 묶이던 현상을 차단하기 위해, `--replace` 재기동 및 `os._exit(0)` 직전에 `_release_active_http_server_socket()`으로 리스닝 소켓을 명시적으로 `shutdown(SHUT_RDWR)` + `close()`하도록 양쪽 데몬(`os_agent` · `core_power_agent`)에 반영하고, `G:` 가상 드라이브 초기 스캔 상한을 `90.0s ➔ 12.0s`로 단축.
- **3호컴(달나라 QA) 복구 및 자동 업데이트**: 재부팅 후 `v2.14.51` 기동 확인 및 `z_core_watcher.py` `expected_ver` 버그 수정 완료.

### 2. 얼굴 인식키 4대 근본 해결 & 수동 1장 추가 무결성 강화 (`49eeac46`, `d0147752`)
- **진입점 일원화 & 귀신검색 납치 원천 차단**: `"등록된 얼굴 슬롯 보여줘"`, `"가족 얼굴 등록"`, `"얼굴 인식키 확인"` 발화가 `2. 귀신검색`으로 튕기지 않고 `1. 귀신비서` 좌측 `PassportRegistrationPanel`을 즉시 열도록 `MonsterStandardChatColumn.tsx` · `monsterChatRouter.ts` · `shortformCurationEngine.ts` · `ghostSecretaryEngine.ts` 통합 수정.
- **방해 팝업 영구 해제**: `PassportRegistrationPanel.tsx` · `FaceMemberRegistryModal.tsx` 전체 루트에 `data-allow-secretary-jump="true"` 적용.
- **본인·가족 공통 1인 독사진 수동 직접 등록 + 2명 이상 단체사진 차단 + 타인 차단 + 5장 상한 강제**: 자동 후보(3장+)가 없어도 독사진 1장으로 직접 등록 가능하며, 2명 이상 얼굴이 함께 나온 사진은 즉시 차단하고 독사진 선택을 안내. 이미 등록된 인물과 다른 얼굴(코사인 유사도 `< 0.42`)도 즉시 차단하며 시기 바구니(성인 10년 / 미성년 5년 주기)당 최대 5장 상한을 수동 추가·조회·삭제 모두에 엄격 적용.
- **노션 카드 `'여권'` ➔ `'얼굴 인식키'` 일원화**: 카드 `422f9ffd-2c1d-8195-9fae-fe90140ffb6e` 제목·본문 전면 수정 후 완료.

### 3. 카톡 실물 파일 보내기 클립보드 보존 (`2f758b93`, `v2.14.55`)
- **원인 및 조치**: `/api/senstalk/dispatch` 친구 검색 중 클립보드가 빈 문자열로 덮어써지던 문제를 해결하여, 카톡 검색·장전 직후 항상 **실물 파일(`CF_HDROP`) + 안내 텍스트(`CF_UNICODETEXT`)**를 Windows 클립보드에 동시 복원(`plugin_senstalk.py`, `merlin_z_core_daemon.py`, `plugin_ghosti_os.py`, `voiceSearchAndAiBatonEngine.ts`, `searchSlice.ts`).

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
