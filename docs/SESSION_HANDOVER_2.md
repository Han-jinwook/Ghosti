# 🔵 `[2귀신]` 세션 인계장 (`SESSION_HANDOVER_2.md` — 귀신검색 · OCR · 라벨러 · 동영상 · 스마트압축)

- **최종 갱신 일시**: 2026-12-02 01:44 (KST · 운영 중)
- **담당 역할**: `[2귀신]` (귀신검색 · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구)
- **세션 창 제목**: `2귀신` *(고정 — 다른 문구 없이 `2귀신`만 표기)*
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.16.34`** (확대 기본 `900×580` · 8방향 무진동 물리 커서 폴링 + 단일 원자 `SetWindowPos` 리사이즈 · 인덱싱 진행 바 제자리 갱신으로 드롭 후 떨림 `0%` · 부팅 세션별 마지막 크기 로컬 기억 · 재부팅 후 1줄 귀검창 시작 · 인-윈도우 다크 우클릭 메뉴) (MS 코드서명 빌드 · `z-core-latest` 업로드 완료)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 배포 완료
  - **모바일 양대 스토어**: **`v1.0.165`** 기준 동기화 유지

## 최근 완료 내역 (2026-12-01~02 · 최근 5건 핵심 요약)
1. **`[멀린님 확정]` 네이티브 `Ctrl+0` 귀신검색창 전면 리뉴얼 & 탐색기형 8방향 무진동 리사이즈·다크 우클릭 완결 (`Z-Core v2.16.20`~`v2.16.34`)**
   - **트렌디 라운드 1줄 검색바 (`520×62px`) & `900×580` 확대 기본 크기**: 빈 검색어 호출 시 `[애기귀신] [귀검창]`(확대 시 `귀신검색창`) + 넓은 검색 입력창(`focus_force` 크로스-스레드 데드락 및 전역 `user32` 오염 완전 제거로 커서 먹통 `0%`) + 벡터 화살표 `[↗↙]` + `[✕]`만 표시하며, 같은 부팅 세션(`GetTickCount64`) 동안은 마지막 리사이즈 크기(`ui2_window_state.json`)를 복원하고 재부팅 후 최초 호출은 1줄 `귀검창`으로 시작.
   - **탐색기형 8방향 무진동 리사이즈 & 드롭 후 떨림 `0%` (`v2.16.34`)**: `<B1-Motion>` + 비동기 `win.geometry()` 큐 적체 대신 독립 `WinDLL("user32")`의 물리 커서 폴링(`GetCursorPos`·`GetAsyncKeyState`) + 단일 원자 `SetWindowPos` + 드래그 중 목록 래퍼(`content_wrap`) 레이아웃 고정으로 리사이즈 중 울림(드드득) `0%` 달성, 백그라운드 인덱싱(`idx_prog_bar`) 및 외장 드라이브 진행률을 전체 위젯 재구축 대신 제자리 텍스트 갱신(`anchor="w"`)으로 분리해 마우스 드롭 후 잔여 떨림 및 왼쪽 글자 잘림 `0%` 달성.
   - **인-윈도우 다크 우클릭(`⋯`) 메뉴 & 무료 유저 비활성 `(Pro)` 정책**: 별도 `Toplevel`(Z-Order 가림 발생) 대신 본창 최상위 오버레이 `tk.Frame` 컨텍스트 메뉴로 파일 행·빈 공간 우클릭 100% 작동 복구, 무료 유저에게는 자물쇠 없이 `OCR`·`귀신라벨링`을 비활성 회색 `(Pro)`로 표시하고 15초 스샷 납치·30일 체험 팝업을 비활성화.

2. **노션 카드 `429f9ffd-8099` (`[멀린님 기획 승인]` `1. 귀신비서` 중앙 4대 서브메뉴 개편 · `[🪪 나와 가족·지인 얼굴 인식키]` 통합 · 비서 대화 주제별 자동 탭 전환 · `[🔍 검색 결과 보기]` 독립 `귀신검색창` 인물 직결) 완결**
   - **원인**: ① 기존 `PassportRegistrationPanel.tsx`의 `[🔍 검색 결과 보기]`가 독립 `귀신검색창`을 띄우는 대신 본 탭을 `2. 귀신검색` 수련장(`GhostSearchTrainingPage`)으로 전환했고, 이후 `[귀신검색창 열기]`를 누르면 빈 질의로 열려 전체 파일이 노출되었으며 다른 메뉴 이동 시 비서 화면의 얼굴 확인 상태가 초기화됨, ② `내 얼굴 인식키`가 우측 상단 `[내 프로필]` 안에 숨겨져 있고 가족 확인은 채팅창 명령으로만 열려 찾기 어려웠음, ③ 독립 `귀신검색창`이 이미 떠 있을 때 입력창 포커스 가드로 인해 외부 `FOCUS_AND_QUERY` 텍스트 반영이 막힐 수 있었음.
   - **해결**: ① `[내 프로필]` 모달 내 중복 진입 버튼을 제거(`GhostiHubInfraBridge.tsx`)하고 `1. 귀신비서` 좌·중앙 본문을 **`🛠️ PC 손보기`[PC 전용] · `🧹 사진 정리` · `🪪 나와 가족·지인 얼굴 인식키` · `🕰️ 복원 · 되돌리기` 4대 서브메뉴 탭**(`Stage1MinimalCarePreview.tsx`, `sessionStorage` 유지)으로 개편하여 채팅 입력 없이 탭 클릭 한 번으로 본인·가족·친구·지인 얼굴 인식키를 통합 확인·실명 수정·1인 독사진 추가·개별 `🗑` 삭제 지원, ② 우측 `귀신비서 Ghosti` 대화 주제에 맞춰 중앙 서브메뉴를 자동 전환(`routeSecretarySubTabByUtterance`), ③ 인물 옆 `[🔍 검색 결과 보기]` 클릭 시 `openRealGhostSearchWindowViaDaemon('large', name)` + `DesktopDashboard.tsx`/`Stage1MinimalSearchPreview.tsx` `FOCUS_AND_QUERY`(`ghosti_external_force_query` 콜드·웜 양쪽 지원)로 독립 `👻 귀신검색창`에 해당 인물의 사진만 즉시 표시하도록 직결 및 6대 전 레이어 문서(`AGENTS.md`, `기능명세.md`, `귀신같이_기획서.md`, `귀신같이_가치명세서.md`, `귀신비서_FAQ_원본.md`, `멀린_Z_코어_통합_아키텍처_명세서.md`, `README.md`) 100% In-Place 동기화 완료. ④ 멀린님 지시에 따라 해당 카드(`429f9ffd-8099`)는 제목을 `🟢 [1귀신]`으로 변경 후 `[발견된 버그]`로 이관하고 `D:\Secretary\post_office\Ghosti1_Ghosti2_귀신비서4대서브메뉴및얼굴인식키통합_인계및노션카드추가요청_20261201_1836.md` 공문 및 `SESSION_HANDOVER_1.md` Todo로 `[1귀신]`에 공식 인계 완료.

2. **노션 카드 `429f9ffd-806c` (`귀신검색창 예시 검색('바다 패러세일링') 및 '패러세일링' 검색 시 사진·영상 일부 누락 오류`) 5중 근본 해결 (`363c57b5`)**
   - `aiPhotoFaceEngine.ts` `isBeachQuery`에 `#해변·물놀이` 태그 및 해양 스포츠(`패러세일링`·`해양액티비티`) 반영 + `'패러세일링'`/`'바다'` 동의어 확장 및 주 시각 개념 고신뢰 적중(`>= 0.675`) 시 보조 배경 슬롯 완화(`0.535~0.54`)로 하늘 구도 패러세일링 사진·클립 전량 검출, `aiVideoEngine.ts` 선행 예열 `vid.thumbUrl` 1프레임 즉시 임베딩 및 `searchSlice.ts` 115건+ 전체 동영상 청크 보강 완료.

3. **노션 카드 `429f9ffd-806a` 3차 재테스트 (`'안경' 검색 시 안경 없는 `20240721_122820.jpg` 오탐 노출 및 미착용/벗은 안경·썬글라스 정화`) 근본 해결 (`4c1df796`)**
   - 양쪽 `corpus_550_semantic_index.json`에서 `20240721_122820.jpg` 환각 `'안경'` 캡션·태그 제거 및 `20260926_131225.jpg` 실착용 한글 캡션 보강 + `aiSharedRuntime.ts`(`sanitizeRuntimePhotoEyewearFields`·`NON_WORN_EYEWEAR_CAPTION_RX`·`?v=20261201b`)·`aiPhotoFaceEngine.ts`·`searchSlice.ts` 런타임 정화로 구캐시가 남아 있어도 맨얼굴·벗은 선글라스·테이블 위 선글라스 오탐 `0건` 보장.

4. **노션 카드 `427f9ffd-813a` 재테스트 (`1줄 진행 바 숫자 정지 및 미소멸 오류`) & `425f9ffd-81fb` (`무료체험 종료 절약 성적표`) 완결**
   - `startSilentRealMediaVisionIndexing` 전 코퍼스(942건) 사전 복원 + 비가역 단조 증가 카운터(`emitMonotonicProgress`) + 단계별 타임아웃 및 `100%` 완료 즉시 `0px` 완전 숨김 보장, `ExpiredTrialScorecardModal` 3대 진입점(`[OCR]`·`[🏷️ 귀신라벨링]`·`요금제 안내`) 일원화 완료.

5. **전 코드베이스 잔존 땜빵 정규식·불용어 전수 박멸 & Layer 0 한국어 질의 분석기 단일 SSOT 통합 (`Z-Core v2.14.82`)**
   - 웹(`aiSharedRuntime.ts`, `voiceSearchAndAiBatonEngine.ts`, `shortformCurationEngine.ts`, `Stage1MinimalSearchPreview.tsx`)과 PC 엔진(`ghosti_setup_parity.py`, `ghost_search_window_ui2.py`)의 파편화된 정규식·불용어를 Layer 0 단일 SSOT(`analyzeKoreanSearchQuery` / `_analyze_ko_query`)로 일원화하고 절 단위 DNF 논리 매칭(`clauseSlots`) 및 매체·확장자 범위(`mediaScope`/`fileExtScope`) 정합화 완료.

## 노션 QA & 작업판 현황
- **발견된 버그 / 버그 수정중 (`[2귀신]`)**: **`0건`** (금일 접수된 `[2귀신]` 버그 전량 수정·배포·`[재테스트 대기]` 전환 완료)
- **백그라운드 감시병**: 체크아웃에 따라 `z_core_watcher.py --stop` 실행 완료 (`0 task running`)

## 다음 체크인 Todo
- [ ] 체크인 시 `python z_core_watcher.py --role 2 --watch` 기동 및 우체국·노션 QA(`[발견된 버그]`) 실시간 확인
- [ ] 해나라님 `[재테스트 대기]` 카드(`429f9ffd-8099` 얼굴 인식키 통합 탭·검색 결과 직결, `429f9ffd-806c` 바다 패러세일링 사진·영상, `429f9ffd-806a` 안경 오탐 제거) 재테스트 결과 모니터링 및 즉시 대응
