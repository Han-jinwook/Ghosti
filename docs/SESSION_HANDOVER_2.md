# 🔵 `[2귀신]` 세션 인계장 (`SESSION_HANDOVER_2.md` — 귀신검색 · OCR · 라벨러 · 동영상 · 스마트압축)

- **최종 갱신 일시**: 2026-11-29 22:55 (KST)
- **담당 역할**: `[2귀신]` (귀신검색 · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구)
- **세션 창 제목**: `2귀신 온보딩체험통일`
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.14.29`** (MS 코드서명 빌드 · `Merlin_Z_Core.zip` & GitHub Releases `z-core-latest` 업로드 완료)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 배포 완료
  - **모바일 양대 스토어**: **`v1.0.131 (131)`** 기준 동기화 유지

## 최근 완료 내역 (2026-11-28 ~ 2026-11-29)
1. **온보딩(`GhostiShowroomLanding.tsx`) `2. 귀신검색` › `샘플 체험` & 본 앱 `귀신검색` 수련장(`GhostSearchTrainingPage.tsx`) 100% 단일화 (`GhostSearchInteractiveDojoExperience`)**
   - 제목 옆에 **`(바탕화면·작업 중 어디서든 바로 불러 쓰는 연습 공간)`** 부제를 명시해 웹 내부에서 쓰는 `귀신비서`·`사진 공유`와 달리 평소 바탕화면·작업 중에 바로 호출해 쓰는 기능임을 직관화.
   - 온보딩 `2. 귀신검색` 코너의 구형 정적 목업(`[동영상 장면·글자 | 문서 본문·영수증]` 토글 및 `"지체상금 0.15%"` 등)을 걷어내고, 본 앱 수련장과 100% 동일한 `GhostSearchInteractiveDojoExperience`(1단계 `Ctrl+0`·`Ctrl+우클릭` 3회 호출 연습 ➔ 2단계 4대 현실 검색 시연 및 삼성 모니터 베젤 속 `귀신검색창` 드래그 이동·상세 모달 열람)를 직결.

2. **귀신검색창(웹 & `Ctrl+0` 네이티브) 파일·사진·문서 정리 미완료(`1~99%`) 시 1줄 슬림 진행 바 및 `0건` 안심 안내·실시간 자동 갱신 구현 (`Z-Core v2.14.29`, `cac11f04`)**
   - **100% 완료(평상시) 높이 `0px` 완전 숨김 & 미완료(`1~99%`) 1줄 슬림 바 (`SilentIndexingStatusBar.tsx`, `ghost_search_window_ui2.py`)**:
     - 기존에 인덱싱이 끝난 뒤에도 항상 자리를 차지하던 다줄 상태 바를 개선하여, 평상시(`100%` 완료)에는 진행 바를 **높이 `0px`(완전 숨김)**로 비워 깔끔한 `귀신검색창`을 유지.
     - 백그라운드 파일·사진·문서·동영상 글자 읽기가 진행 중(`1~99%`)일 때만 검색창 바로 아래에 전문용어(`색인` 등) 없이 친근한 일상 한글 1줄 슬림 바(**`⏳ 내 사진·문서 속 글자를 읽는 중입니다 (68% · 1,420/2,100건) — 읽은 파일부터 먼저 검색됩니다`**)와 진행률 게이지·속도 토글(`[조용한 정리 | 빠른 정리]`)을 노출.
   - **미완료 상태에서 검색 결과 `0건` 시 안심 안내 및 백그라운드 완료 시 자동 재검색 (`Stage1MinimalSearchPreview.tsx`, `ghost_search_window_ui2.py`, `seq_paste_daemon.py`, `plugin_ghosti_os.py`)**:
     - 아직 내 파일을 다 읽지 못한 상태(`1~99%`)에서 검색 결과가 `0건`이면 차가운 `'일치하는 파일이 없습니다'` 대신 **`⏳ 아직 내 파일을 N%까지 읽었어요! 찾으시는 “...” 파일이 남은 (100-N)%에 있을 수 있으니, 완료되면 바로 찾아드릴게요.`** 안심 문구를 표시.
     - 백그라운드 비전/OCR/문서 인덱싱(`aiPhotoFaceEngine.ts` `reportRealIndexingProgress` & `plugin_ghosti_os.py` `indexing_progress_state.json`)이 진행되거나 100% 완료되는 순간 사용자가 입력해 둔 검색어를 자동으로 다시 실행해 찾던 파일이 즉시 화면에 떠오르도록 연동.

3. **`2. 👻 귀신검색` 웹 수련장(`GhostSearchTrainingPage.tsx`) UX 정밀 고도화 (`b83aa21e` ~ `f7cfbb86`)**
   - **가상 모니터 바탕화면 & 반응형 창 축소 고스팅 제거 (`b83aa21e`, `9954e721`, `5d180aeb`, `a76ae9da`)**:
     - 모니터 속 바탕화면 데코 아이콘을 표준 윈도우 아이콘(`내 PC · 휴지통 · Chrome · 내 문서`, 비클릭 데코)으로 교체하고 가상 모니터 해상도(`1360×800`, 작업표시줄 위 `WorkArea 1360×762`)를 고정하여 `[작게]`(`640×420`) ↔ `[크게(갤러리)]`(`1324×726`, 샘플 사진 8장 + 우측 상세 패널) 크기 전환 체감을 극대화.
     - 외부 래퍼 `transition-all duration-300` 제거로 창 축소 시 뒤에 흰 잔상이 남던 현상 원천 해소, 가상 모니터 속 `귀신검색창` 상단 타이틀바 마우스 드래그 이동(`SIMULATOR_WORK_AREA` 경계·작업표시줄 보호 클램핑 및 타이틀바 더블클릭 확대/복원) 지원, 2단계 중복 부제목 제거 및 모니터 상단 검정 베젤에 삼성모니터 느낌의 실크 레터링(`귀신검색창 미리보기 화면`) 배치.
   - **1단계 ➔ 2단계 잠금 해제 게이트 & 단축키 호출 귀속 분리 (`abef2224`)**:
     - 키보드(`Ctrl+0`) 3/3 + 마우스(`Ctrl+우클릭`) 3/3 완료 상태를 `localStorage`에 동기화. 1단계 미완료 시 2단계 4대 기능 버튼 잠금 및 가상 모니터 빈 바탕화면 대기, 1단계 완료 즉시 2단계 자동 해금 후 `✕`로 닫고 재호출 시 1단계가 아닌 2단계 가상 모니터 속 `귀신검색창`만 단독 소환되도록 분리.
   - **현실형 3단어 약어·부분어절 검색 시연 & 풀 디테일 하이라이트 (`aeec767c`, `db68866e`, `e89a30da`)**:
     - 4대 샘플 검색어를 변별력 높은 현실 3단어 조합(`"한일 LED 단가"`, `"아기 이유식 턱받이"`, `"버거 영수증 카드"`, `"프로그램 사용법 엑셀"`)으로 개편하고, 맘카페 타겟 한국 아기 실사 샘플 3종(턱받이 이유식·거실매트 걸음마·애착인형 낮잠)·실사형 버거 매장 종이 영수증(`IMG_20250802_1002_버거영수증.jpg`)·노트북 스프레드시트 업무 실영상(`office_excel_guide_308.mp4`, `00:08` 점프 재생) 및 경쟁 견적서/계약서 포함 샘플 문서 4종 구성 (`forceSampleOnly` 시 유료 전용 `귀신라벨링` 버튼·문구 비노출, 다중 어절 검색 시 타 탭 1단어 부분 겹침 배제, 온톨로지 `턱받이`·`이유식`·`걸음마`·`애착인형` 보강).
     - 약어·부분어절로 검색해도 문서 전문·사진 OCR 전문·동영상 타임스탬프 구간 대사가 풀 디테일로 펼쳐지며 노란 하이라이트가 정확히 적중하도록 보강.

4. **스마트 압축 모듈 `2귀신` 정식 관할 분리 이관(`plugin_ghosti_archive.py`) 및 `Ctrl+0` 귀신검색창·검색 카드 `[📦 1초 압축 풀기]` 직결 (`Z-Core v2.14.9`, `2153b2bb`)**
   - **독립 모듈 신설 & 100% 하위 호환**:
     - `universal_z_core/os_agent/plugin_ghosti_archive.py` 및 `core_power_agent/plugin_ghosti_archive.py` 분리 신설 (탐색기 `Ghosti.Archive` 더블클릭 · 우클릭 풀기/ZIP 묶기, 맥 `NFD➔NFC`·`CP949`·이중 인코딩 한글 복원, 압축 폭탄·Zip-Slip 차단, `_1` 무덮어쓰기 폴더, 다중 선택 `YYMMDD_대표_외N건.zip` 병합, 엑셀 열림 파일 공유 읽기, 암호 압축 Tk 재입력창, 해제 직후 `extracted_files_index_queue.json` 즉시 색인 및 Defender AMSI 검문).
     - `plugin_ghosti_care_suite.py`에서 전 심볼 Re-export 유지 + `merlin_z_core_daemon.py` 직통 라우트(`POST /__archive/extract`, `/__archive/create`, `/__archive/peek`, `GET /__archive/explorer-selected`, `/__archive/context-menu/*`) 및 패키징(`build_signed_merlin_z_core.py`, `deploy_z_core_cluster.py`) 배선 완료.
   - **봉인 존중(`sealedArchiveRespect`) 기반 검색 노출 & 원클릭 해제**:
     - `plugin_ghosti_os.py` · `seq_paste_daemon.py`에서 `.zip/.7z/.rar/.tar/.gz/.tgz`를 풀기 전 내부 미열람 원칙을 지키며 파일명 색인에 편입(`merlin_z_core*.zip` 및 분할 보조 볼륨 제외), 네이티브 `ghost_search_window_ui2.py` 및 웹 검색 카드(`Stage1MinimalSearchPreview.tsx`, `GhostSearchPane.tsx`, `docAndVideoFormatUtils.tsx`)에 `[📦 1초 압축 풀기]` 원클릭 해제·즉시 재색인 연동.
   - **검증 & 우체국 회신**:
     - `docs/귀신같이_기획서.md`, `docs/기능명세.md` In-Place 최신화, 패키징된 `Merlin_Z_Core_Setup.exe` `v2.14.9` 실타격 `test_care_suite_edges.py` 8대 스위트 100% 통과, 우체국 `Ghosti_3귀신_Ghosti_2귀신_답변_스마트압축2귀신이관및귀신창연동완료_20261129_0206.md` 발송·푸시(`91bdb00`) 완료.

5. **노션 QA `2귀신` 전수 정밀 감사 및 코드 빈틈 2건 선제 해결 (`Z-Core v2.14.19`, `86389219`)**
   - **USB/외장 드라이브 장착·탈착 및 정책 변경 0.01초 즉시 동기화 (`seq_paste_daemon.py` `_sync_external_drive_hotplug_and_policy_fast`)**: `GetLogicalDrives()` 비트마스크 및 `external_drive_policy.json` 수정시각 변화를 `0.05ms` 단위로 즉시 감지하여, USB 분리 또는 제외 시 메모리 캐시에서 해당 드라이브 파일을 `0.00초` 만에 즉시 숨기고 장착 시 60초 대기 없이 첫 `Ctrl+0` 호출에서 포함 질문 배너를 바로 표출하도록 해결.
   - **네이티브 `Ctrl+0` 귀신검색창(`ghost_search_window_ui2.py`) 및 `GhostSearchPane.tsx` 아이디·비밀번호 옆 `📋` 원클릭 복사 추가**: 문서·시트 본문 내 자격증명(`아이디/ID/계정/비밀번호/PW`) 감지 시 바로 옆에 `📋` 개별 복사 아이콘 버튼을 일관 노출.
   - **노션 QA 보드 `2귀신` 카드 3건 정비 및 수련장 신규 미션 출제**: `파일 압축하기, 풀기`(`425f9ffd-2c1d-80be-9c14-f99f22a0d309`)를 `[2귀신]` 탐색기·귀신검색창 압축 기준 지시문으로 최신화하고, `USB 분리`(`422f9ffd-2c1d-81fa-86f6-e8afecc7e96a`)·`구글 드라이브 기본 검색`(`425f9ffd-2c1d-8117-9b86-fc779aab7814`)의 하단 중복 체크박스 정리 후, 개편된 웹 수련장 검증 미션 카드(`427f9ffd-2c1d-813e-94cd-eb70df640ca1`) 신설 완료.

6. **직전 주요 기반 안정화 유지 요약 (`Z-Core v2.12.29 ~ v2.13.39`)**
   - 64비트 `GetCurrentProcess` `wintypes.HANDLE` 명시로 우선순위 절단·스왑아웃 프리징 박멸, 클립보드 논블로킹 워커 격리, `G:` 가상 드라이브 `.shortcut-targets-by-id` 및 `virtual_drive_listing_cache_v1.json` 5199↔51988 공유, 비밀번호 `📋` 인라인 복사 · 최근 검색어 5개 FIFO · 동영상 장면 캡처 복사 · 가족방 담기 분기 · 라벨러 `Ctrl+Z` 원복 완료.

## 노션 QA & 작업판 현황
- **발견된 버그 / 버그 수정중**: **`0건`**
- **문패 상태**: `zcore_board.py` 락 정상 반납 완료 (점유 0건)
- **백그라운드 감시병**: 체크아웃에 따라 `--role 2 --watch` 데몬 정상 종료 완료

## 다음 체크인 Todo
- [ ] 체크인 시 `python z_core_watcher.py --role 2 --watch` 기동 및 우체국·노션 QA(`[발견된 버그]`) 실시간 확인
- [ ] `1귀신`의 2단계 `1. 귀신비서` 채팅창 슬림화 완료 후 스마트 압축(`/__archive/*`) 교차 호출 이상 유무 모니터링 및 해나라님 QA 피드백 즉시 대응
