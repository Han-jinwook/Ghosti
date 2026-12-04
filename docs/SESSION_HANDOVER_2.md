# 🔵 `[2귀신]` 세션 인계장 (`SESSION_HANDOVER_2.md` — 귀신검색 · OCR · 라벨러 · 동영상 · 스마트압축)

- **최종 갱신 일시**: 2026-12-04 12:00 (KST · 문서/노션 보드 현행화 완료)
- **담당 역할**: `[2귀신]` (PC 웹 `2. 귀신검색` · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · **모바일 `2. 귀신검색` 탐색기(`MobileExplorerSearchPane.tsx`)** · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구 / **모바일 `1. 귀신비서` 채팅·음성 검색은 `[1귀신]` 전담 — 터치 금지**)
- **세션 창 제목**: `2귀신` *(고정 — 다른 문구 없이 `2귀신`만 표기)*
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.17.46`** (MS 코드 서명 · GitHub Release `z-core-latest` 업로드 완료 — `[폴더]` 탭 탐색기 직행 & `explorer.exe /select,` 공백 경로 분리 · 귀검창 `scrollregion` 실제 높이+여백 정밀 계산 & 창 전체 `<MouseWheel>` 통합 스크롤 & 드래그/휠 중 리렌더 유예 · 동영상 썸네일 `0x00` 빈 아이콘 폴백 제거 & OpenCV 실제 프레임 직접 추출 · 1줄 대기 모드 `⏱️ 최근:` 바(`96px`) & `[검색]`/Enter/창 닫힘 자동 저장 & 웹 `2. 귀신검색` ➔ Z-Core `/__merlin/sync-recent-searches` 최근 검색어 실시간 동기화)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 반영 (`f7833bfa` — `recentSearchHistory.ts` ➔ Z-Core 최근 검색어 자동 동기화 포함)
  - **4대 모드 전환기**: `tools/ghosti_mode_switcher.py` (`2. 개인 모드` 전환 시 로컬 Z-Core `FREE_LOCKED` 즉시 동기화 보강)

## 오늘 완료 내역 (2026-12-04 · 핵심 요약)
1. **`[2귀신-104]` 귀검창 `[폴더]` 탭 열기·상위 폴더 보기 근본 수정 (`Z-Core v2.17.9`, 커밋 `c4a92402`, 노션 `[완료]`)**
   - 입력창 컨텍스트(`is_input_context=True`)에서도 폴더 항목은 복사(`paste_to_target`) 대신 탐색기(`explorer.exe`)로 즉시 열리도록 수정(`_on_pick`/`_on_ret`/`_open_file_in_os`).
   - `_open_folder_in_explorer`의 인자를 `["explorer.exe", "/select,", norm_p]`로 분리해 공백 포함 경로에서 엉뚱한 기본 폴더가 열리던 Windows 버그 원천 차단.
2. **`[2귀신-104]` 귀검창 스크롤바 드래그 멈춤 & 마우스 휠 버벅임 해결 (`Z-Core v2.17.19`~`v2.17.29`, 커밋 `c83863f5`/`e6e04f10`, 노션 `[완료]`)**
   - `_sync_list_scrollregion`을 실제 `list_parent` 필요 높이+여백(`+18px`) 기준으로 정밀 계산하고 렌더 직후(`after_idle`) 및 리사이즈 시 즉시 동기화.
   - `win.bind("<MouseWheel>", ...)` 창 전체 휠 통합 바인딩(`yscrollincrement=20`, 3칸 부드러운 이동) 및 스크롤바 드래그/휠 조작 직후 `0.45초` 동안 `bg_ui_dirty` 리렌더 유예 적용.
3. **`[2귀신-105]` 귀검창 `[동영상]` 썸네일 깨짐 근본 해결 (`Z-Core v2.17.39`, 커밋 `2a81ffb7`, 노션 `[완료]`)**
   - `_extract_win32_shell_pil_image`에서 검은 배경+흰 빈 문서 아이콘을 유발하던 `0x00` 아이콘 폴백을 제거(`SIIGBF_THUMBNAILONLY=0x08` 전용)하고, 실패 시 내장 OpenCV(`_extract_video_frame_pil_image`, `0.5초`/첫 프레임)로 HEVC 등 실제 영상 프레임을 직접 추출하도록 보강.
4. **`[2귀신-4.멀린]` 귀검창 최근 검색어 미표시 & 웹⇄귀검창 동기화 완결 (`Z-Core v2.17.42`~`v2.17.46`, 커밋 `e07f8550`/`d622328a`/`f7833bfa`, 노션 `[테스트 중]`)**
   - `1줄 검색바 대기 모드`에서 최근 검색어가 있으면 하단 슬림 1줄 바(`96px`)를 즉시 표시하도록 모순 해소.
   - `[검색]` 버튼 클릭 · `s_entry` `<Return>` · `1.8초` 정지(결과 0건 포함) · 창 닫힘 직전(`_flush_pending_recent_query`) 자동 저장 보강 및 웹 `recentSearchHistory.ts` ➔ Z-Core `/__merlin/sync-recent-searches` 자동 동기화 연결.

## 노션 QA & 작업판 현황 (2026-12-04 12:00 기준)
- **`[2귀신]` 최근 카드 현황**: **5건 완료 (`[2귀신-100]`, `[2귀신-103.]`, `[2귀신-104]`×2, `[2귀신-105]`) · 잔여 1건**
  - **`발견된 버그` / `버그 수정중` / `재테스트 대기`**: **`0건`**
  - **`테스트 중` (1건)**: `[2귀신-4.멀린] 🛡️ [Ctrl+0 귀검창 · Pro 권한] 최근 검색어 통합·미완성 도배 방지 & 프로→무료 전환 시 권한 회수 확인`
- **문서 현행화**: [기능명세.md](file:///d:/Ghosti/docs/기능명세.md) 및 [SESSION_HANDOVER_2.md](file:///d:/Ghosti/docs/SESSION_HANDOVER_2.md) In-Place 반영 완료.

## 다음 체크인 / 대기 Todo
- [ ] **🚨 [1~4귀신 전원 절대 필수] 노션 QA 버그 착수 전 반드시 `python tools/inspect_pc4_logs.py` (4호컴 `USER@100.114.100.24` / 3호컴 `--pc 3`)로 실구동 Z-Core 버전·프로세스·로그 선행 실측**
- [ ] `[2귀신-4.멀린]` 해나라님 테스트 완료 여부 모니터링 (감시병 `--role 2 --watch` 가동 중)
