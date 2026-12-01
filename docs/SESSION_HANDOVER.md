# 📋 귀신같이 (Ghosti) 1~4귀신 통합 세션 인계장 (`SESSION_HANDOVER.md` — 자동 합본)

> ⚠️ **[자동 합본 안내 — 직접 수정 금지]**: 본 파일은 `z_core_watcher.py`가 `SESSION_HANDOVER_1.md` ~ `SESSION_HANDOVER_4.md` 4개 파일을 기계적으로 이어붙여 생성합니다. 체크아웃 시 각 창은 **오직 자기 번호 파일(`docs/SESSION_HANDOVER_N.md`)만 수정**하세요.

---

# 🟢 `[1귀신]` 세션 인계장 (`SESSION_HANDOVER_1.md` — 온보딩 · 귀신비서 · 얼굴 인식키)

- **최종 갱신 일시**: 2026-12-01 10:41 (KST · 작업 진행 중)
- **담당 역할**: `[1귀신]` (온보딩 · `1. 귀신비서` · 사진 정리 · 얼굴 인식키 · 전 영역 FAQ · `3대 모드 전환기` · Z-코어 총괄)
- **세션 창 제목**: `1귀신`
- **최신 커밋 & 버전**: **`Z-Core v2.14.79`** (무음 자동 업데이트 동반사·`.exe` 증발 근본 수정 및 MS 코드서명 빌드·GitHub Releases `z-core-latest` 업로드), **`3대 모드 전환기 v1.6.1`**
- **노션 QA 상태**: `[1귀신]` 발견 버그 실시간 수정 및 `[재테스트 대기]` 전환 완료

---

## 🚀 완료 내역 (2026-12-01)

### 0. `Z-Core v2.14.79` 무음 자동 업데이트(`_bg_swap_worker`) 엔진 동반사 · `.exe` 증발 2대 버그 근본 수정 (`[즉시실행]` 완결)
- **Job Object 동반사 차단 핸드오버 (`_spawn_detached_zcore_replacement`)**: Windows `CREATE_BREAKAWAY_FROM_JOB | DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW` 우선 분리 기동 + Job breakaway 거부 시 작업 스케줄러 단발 실행(`MerlinZCoreHandover`) 폴백 + `0.15초` 맹목 종료 대신 포트 `5199/__merlin/health` 생존 확인 후 종료 및 `MERLIN_ZCORE_HANDOVER_FROM_PID` 보호 반영.
- **원자적 `Rename-Aside` 100% 롤백 & 정식 폴더(`MerlinFamily`) 동기화 락 보호**: `_internal` 잠금 시 `current_exe` 이동 전 즉시 폴백 및 모든 단계 `OSError` 시 `zombie_exe`/`zombie_int` 즉시 원복 보장, `core_win32.INSTALL_SYNC_LOCK`으로 `ensure_persistent_frozen_install()`과 `_self_purge_legacy_conflicts()` 간 경합(`.zombie_*.tmp`·`_internal.staging` 방치) 원천 제거.

### 0-1. 온보딩 쇼룸 `PC 손보기 (4대 점검)` 3번 칸 전 항목 조치 선택 드롭다운 토글 제공 & 얼굴 인식키 무결성 완결 (`d3b81a6b`, `5c65e93a`)
- **온보딩 쇼룸 `③ 용량 · 묵은 앱` 1·3번째 항목 조치 선택 드롭다운 추가 (`ShowroomSecretaryDemo.tsx`)**: 기존 단일 정적 배지로만 표시되던 `크롬 · 엣지 · 카카오톡 임시 캐시`(`임시파일만 비우기` ↔ `브라우저 캐시만 비우기` ↔ `건드리지 않고 유지`)와 `윈도우 최대절전 예약 파일`(`용량 바로 회수` ↔ `절반만 줄이기` ↔ `끄지 않고 그대로 유지`)에도 우측 조치 변경 선택 토글을 완비하고 선택 옵션별 확보 용량(`+3.1GB` / `+3.2GB`) 및 체크박스 연동 반영.
- **타인 얼굴 오병합 원천 차단 (`validateClusterMergeCompatibility`)**: 가족 얼굴 후보에서 `[👤 내 사진이에요 (내 얼굴 인식키에 합치기)]` · `[이미 등록한 같은 분과 합치기]` 또는 동일 이름 입력 시, 같은 사진 동시 등장(`Cannot-Link`) 또는 `SFace 128D` 코사인 유사도 미달(`일반 < 0.42`, `선글라스·정면 상호보완 < 0.38`)인 타인 얼굴은 합쳐지지 않도록 즉시 차단하고 별도 가족 등록을 안내.
- **좌측 패널 등록 가족 목록(`현재 등록된 가족 얼굴 인식키 N명`) 상시 확인 & 비서 선택지 개선**: `PassportRegistrationPanel.tsx` 상단에 `👤 내 얼굴 인식키` / `👨‍👩‍👧 가족 얼굴 인식키` 전환 탭과 등록된 가족별 확정 사진·개별 `🗑` 삭제·`+ 독사진 1장 추가` 섹션을 제공하고, 가족 등록 완료 후 새 후보가 0명일 때는 비서 선택지를 `[등록된 가족 얼굴 확인·추가]`로 전환해 중복 등록 권유를 제거.
- **관계 호칭(`'엄마·아드님·따님'` 등) 실명 검증 & 독립 `귀신검색창` 0.001초 다중 창 검색 동기화**: `RELATION_TAG_RE`에 `'아드·따'` 등 존칭 변형을 보강하고 미입력 카드는 유령 확정 대신 건너뛰기로 처리하며, 수동 독사진 업로드의 `__폴더_해시6` 원본 파일명 매칭 + `ontologyPrimaryTags` 폴더명 노이즈 면역 + `storage` 이벤트 실시간 동기화로 이미 열려 있는 독립 `👻 귀신검색창`(`?ghostSearchWindow=1`)에서도 새로고침 없이 등록된 모든 실명·별명이 100% 검색 적중하도록 완결.

### 1. `Z-Core v2.14.58` 카톡 순수 `CF_HDROP` 파일 전송 픽스 · `sw.js` `ERR_FAILED` 근본 제거 (`f3ba28f4`, `4d07bc2b`, `48dff807`)
- **카톡 파일 붙여넣기 충돌 해결 (`v2.14.58`)**: PC 카카오톡 `RICHEDIT50W` 입력창이 클립보드에 텍스트(`CF_UNICODETEXT`)와 파일(`CF_HDROP`)이 공존할 때 텍스트만 우선 붙여넣고 파일을 버리던 문제를 해결하기 위해 순수 `CF_HDROP`(`label_text=None`) 단독 장전 및 `'나'·'나에게'·'나와의 채팅'` 열린 창 직접 타겟팅 반영 후 `deploy_z_core_cluster.py`로 배포 완료.
- **PWA `public/sw.js` 네비게이션 가로채기 철거**: `sw.js`(`ghosti-pwa-v20261201-v31`)의 `fetch` 이벤트 가로채기를 제거하여 새로고침 시 간헐적 `ERR_FAILED` 오류를 근본 차단.
- **얼굴 인식키 수동 업로드 1인 독사진 전용 정책 & 무한 로딩 해소 (`48dff807`)**: 2명 이상 얼굴이 검출된 단체·커플 사진 수동 업로드를 즉시 차단하고 백그라운드 전체 스캔 비블로킹화로 `'얼굴 확인 중...'` 멈춤을 제거.

### 1. `Merlin Z-Core` 포트 5199 커널 좀비 잠금 근본 방어 (`v2.14.52` ➔ `v2.14.56`)
- **원인 규명 및 근본 수정**: `GoogleDriveFS.exe` (`G:` 가상 드라이브) 커널 I/O 대기 스레드로 인해 프로세스 종료 시 포트 `5199`가 커널에 묶이던 현상을 차단하기 위해, `--replace` 재기동 및 `os._exit(0)` 직전에 `_release_active_http_server_socket()`으로 리스닝 소켓을 명시적으로 `shutdown(SHUT_RDWR)` + `close()`하도록 양쪽 데몬(`os_agent` · `core_power_agent`)에 반영하고, `G:` 가상 드라이브 초기 스캔 상한을 `90.0s ➔ 12.0s`로 단축.
- **3호컴(달나라 QA) 복구 및 자동 업데이트**: 재부팅 후 `v2.14.51` 기동 확인 및 `z_core_watcher.py` `expected_ver` 버그 수정 완료.

### 2. 얼굴 인식키 4대 근본 해결 & 수동 1장 추가 무결성 강화 (`49eeac46`, `d0147752`)
- **진입점 일원화 & 귀신검색 납치 원천 차단**: `"등록된 얼굴 슬롯 보여줘"`, `"가족 얼굴 등록"`, `"얼굴 인식키 확인"` 발화가 `2. 귀신검색`으로 튕기지 않고 `1. 귀신비서` 좌측 `PassportRegistrationPanel`을 즉시 열도록 `MonsterStandardChatColumn.tsx` · `monsterChatRouter.ts` · `shortformCurationEngine.ts` · `ghostSecretaryEngine.ts` 통합 수정.
- **방해 팝업 영구 해제**: `PassportRegistrationPanel.tsx` · `FaceMemberRegistryModal.tsx` 전체 루트에 `data-allow-secretary-jump="true"` 적용.
- **본인·가족 공통 1인 독사진 수동 직접 등록 + 2명 이상 단체사진 차단 + 타인 차단 + 5장 상한 강제**: 자동 후보(3장+)가 없어도 독사진 1장으로 직접 등록 가능하며, 2명 이상 얼굴이 함께 나온 사진은 즉시 차단하고 독사진 선택을 안내. 이미 등록된 인물과 다른 얼굴(코사인 유사도 `< 0.42`)도 즉시 차단하며 시기 바구니(성인 10년 / 미성년 5년 주기)당 최대 5장 상한을 수동 추가·조회·삭제 모두에 엄격 적용.
- **노션 카드 `'여권'` ➔ `'얼굴 인식키'` 일원화**: 카드 `422f9ffd-2c1d-8195-9fae-fe90140ffb6e` 제목·본문 전면 수정 후 완료.

### 3. 카톡 실물 파일 보내기 클립보드 보존 (`2f758b93`, `f3ba28f4`, `v2.14.58`)
- **원인 및 조치**: `/api/senstalk/dispatch` 친구 검색 중 클립보드가 덮어써지던 문제를 해결하고, 카톡 `RICHEDIT50W`가 텍스트만 우선 소비하지 않도록 순수 실물 파일(`CF_HDROP` 단독)을 Windows 클립보드에 장전(`plugin_senstalk.py`, `merlin_z_core_daemon.py`, `plugin_ghosti_os.py`).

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

- **최종 갱신 일시**: 2026-12-01 10:25 (KST · 운영 중)
- **담당 역할**: `[2귀신]` (귀신검색 · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구)
- **세션 창 제목**: `2귀신`
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.14.54`** (MS 코드서명 빌드 · `Merlin_Z_Core.zip` & GitHub Releases `z-core-latest` 업로드 완료)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 배포 완료
  - **모바일 양대 스토어**: **`v1.0.132 (132)`** 기준 동기화 유지

## 최근 완료 내역 (2026-11-30 ~ 2026-12-01)
1. **Layer 0 한국어 형태·필드범위 통합 분석기 + 코퍼스 동적 BM25-IDF + `EmbeddingGemma 2` 하이브리드 검색 전면 교체 & 6대 레이어 문서 동기화 (`aiSharedRuntime.ts`, `aiPhotoFaceEngine.ts`, `aiDocumentEngine.ts`, `aiVideoEngine.ts`, `searchSlice.ts`, `docAndVideoFormatUtils.tsx`, `koreanPhotoOntology.json`)**
   - 멀린님 승인 정공법으로 파일별 파편화된 불용어 세트·수동 한국어 문법 정규식을 전면 폐기하고 `aiSharedRuntime.ts` 단일 SSOT(`analyzeKoreanSearchQuery`, `expandUnifiedSearchTokenVariants`, `computeBm25TokenIdf`, `areTokensSemanticSiblings`)로 사진·동영상·문서·1ms 프리뷰·하이라이터를 100% 일원화.
   - `'파일명에 파일이 들어간 거 찾아줘'` 등 `[필드명]+에` 슬롯을 `fieldScope='filename'|'body'`로 분리하고 포함 관계절 목적어(`'파일'`)를 보호해 본문 `'파일명'` 오검색 원천 차단 + `.gsheet` 웹 문서 기본 안내문(`'파일명으로 즉시 검색되며...'`) 및 오촬영 이미지 캡션 내 `'파일'`/ `'손상파일'` 메타 표현을 `'화면'`/`'화면손상'`으로 전면 정제.
   - `'썬글라스'`↔`'선글라스'` 외래어 경음 정규화 및 콜드스타트 인코더 타임아웃 보완, `'웃는 사진'` 동의어(`웃는·웃고·미소·웃음`) 통합 및 무표정·옆모습·헬멧 가림 배제 대조 비전 앵커 적용, `'나무 사진'`에서 목재 구조물(`나무 데크·선착장·벤치` 등) 및 바다·해변·수영장 배경 혼입 원천 차단(`청라 보트` 0건 · `코타키나발루 보트` 등 회귀 기준 100% 통과).
   - `AGENTS.md`, `docs/검색엔진_온톨로지_아키텍처.md`, `docs/기능명세.md`, `docs/README.md`, `docs/SESSION_HANDOVER_2.md` 동시 In-Place 업데이트 완료.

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
     - P2P 백업 터널: `cloudflared.exe` 미설치 시 60초 다운로드 대기 없이 Windows 10/11 기본 내장 OpenSSH(`*.lhr.life`) 1초 즉시 우선 개통 + 엣지 워밍업 + 서버 터널 캐시 0ms + 모바일 3회 자동 재시도 적용.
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

- **최종 갱신 일시**: 2026-12-01 02:03 (KST · 체크아웃 완료)
- **담당 역할**: `[4귀신]` (`5. 업무 공유 (S:)` 전담 + 귀신비서 제미니 에이전트 PC 자가케어 1·2차 고도화)
- **QA 담당 테스터**: **달나라님** (`담당 = 달나라` 고정)
- **최신 배포 버전**: **`Merlin Z-Core v2.14.80`** (MS 공인 코드서명 `CN=썬드림주식회사` · 1~6호컴 자동 업데이트 배포 완료) · Netlify 웹 배포 실시간 최신 번들 반영 완료 · 양대 모바일 스토어 **`v1.0.151 (151)`**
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
2. **웹사이트·모바일 웹·모바일 앱 `사용 중` 배지·웹 팝업 전면 제거(오직 탐색기·귀신검색창 Z-코어 네이티브 팝업만 작동) · 모바일 업로드 완료 배너 & PC웹·모바일앱 0.3초 즉시 동시 반영 · `Zero-Cloud 0 Byte` 원안 복원 (`428f9ffd-2c1d-8078-8907-eef1324d8a72`)**
   - **원인 & 근본 수정**: ① `WorkLoungeB2BHub.tsx`가 우측 미리보기(`activePeekRelPath`) 선택만으로 가짜 잠금을 전파해 아무도 안 연 파일에 `사용 중` 배지가 뜨던 경로를 제거하고, 확정 기획대로 **웹사이트·모바일 웹·모바일 앱 화면의 `OOO님 사용 중` 배지 및 웹 우측 충돌 안내 박스(`WorkLoungeDocListAndSidePeek.tsx`)와 구버전 노션 카드 7장을 전면 교정**하여 오직 **파일탐색기(`S:\`)·`Ctrl+0` 귀신검색창에서 열 때만 `Z-코어` 네이티브 엔진이 `[창 닫기] / [읽기 전용으로 열기] / [다른 이름으로 새로 만들기]` 3버튼 토스트**를 띄우도록 일원화 (`_open_work_file_readonly_safe`: OS `FILE_ATTRIBUTE_READONLY` 읽기 전용 사본 열기로 원본 덮어쓰기 `0%`). ② 모바일 업로드 완료 시 `[+ 업무 파일 추가]` 바로 아래 초록색 완료 안내 바(`work-upload-success-banner`)를 6.5초간 뚜렷하게 표시하고, `0 Byte` 순수 동기화 신호(`work_notify_room_sync` ➔ `WORK_ROOM_SYNC_SIGNAL`)로 방장 PC 웹사이트(`syncRealWorkFiles`)와 모바일 앱(`resolveCleanHostTunnelRefresh`) 모두 0.3초 내 목록이 즉시 갱신되도록 연결(`Zero-Cloud 0 Byte` 원안 100% 복원).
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
