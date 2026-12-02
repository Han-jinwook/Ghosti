# 🔵 `[2귀신]` 세션 인계장 (`SESSION_HANDOVER_2.md` — 귀신검색 · OCR · 라벨러 · 동영상 · 스마트압축)

- **최종 갱신 일시**: 2026-12-02 16:28 (KST · 체크아웃 완료 · 감시병 종료 `0 task running`)
- **담당 역할**: `[2귀신]` (귀신검색 · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구)
- **세션 창 제목**: `2귀신` *(고정 — 다른 문구 없이 `2귀신`만 표기)*
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.16.85`** (화이트·틸그린 `Ctrl+0` 귀신검색창 · 최근 검색어 개별 `×`/`전체 지우기` · 초경량 틸그린 외곽선 가이드 8방향 무진동 리사이즈 + 인메모리/`Ghosti\data` 크기 기억 이중화 · 표 OCR 세로 격자선/셀 정렬 · 트레이 `[종료]` 소켓·Mutex·자식 워커 완전 해제 · OCR 워커 `BELOW_NORMAL` + 메모리 아레나 해제 + 80건 자가 리사이클 · MerlinHub `GET /api/subscriptions/me?app_id=ghosti` 1-hop 직결 검증)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 반영 (`merlin-hub-sdk v2.27.0` 공식 `showTierBadge` 일원화 · MerlinHub `public.family_subscriptions` 중앙 원장 단일화 · 동영상 캡처 버튼 실시간 재생시간 연동 · 체험박스 마우스존 가드·이중 카운트 제거 · Z-Core 연결 구독 기반 인물 태그 자동 동기화)
  - **4대 모드 전환기**: **`v2.0.6`** (`POST https://os.sundreamer.app/api/subscriptions/qa-sync` 직결로 2/3/4모드 전환 시 QA 테스터 DB 자동 전환 · 1·3·4호컴 배포 완료)

## 최근 완료 내역 (2026-12-02 · 핵심 요약)
1. **MerlinHub 중앙 구독 원장(`public.family_subscriptions`) & `SDK v2.27.0` 완전 통합 (`f84f59c4`, `af5572c3`)**
   - `useHubSubscription.ts`, `HubProfileWidget.tsx`, `react.ts`를 Ghosti SDK로 이식하고 `GhostiHubInfraBridge.tsx` 자체 배지 제거 → SDK 공식 `showTierBadge={true}`, `subscriptionAppId="ghosti"`(무료 미표시 · `Pro 체험 D-N` / `Pro` / `팀장` / `팀원`) 일원화.
   - `workAndDeviceBridgeOps.mjs`에서 중복 로컬 구독 원장·분산 결제 코드(~340줄) 제거 후 허브 `/api/subscriptions/*` 단일 연동, `plugin_ghosti_superpowers.py`(`v2.16.85`) 및 `tools/ghosti_mode_switcher.py`(`v2.0.6`) 허브 API 직결, Ghosti Supabase 구 `public.ghosti_product_subscriptions` 테이블 `DROP` 완료 및 멀린허브 완료 회신(`8371ac9`).
2. **네이티브 `Ctrl+0` 귀신검색창 화이트·틸그린 UI 전면 통일 & 무진동 리사이즈/크기 기억 완결 (`Z-Core v2.16.41`~`v2.16.82`)**
   - 웹 실제 검색창과 동일한 화이트(`#FFFFFF`)·틸그린(`#0D9488`) UI 개편 + 최근 검색어 개별 `×`/`[전체 지우기]` 추가 + 루트 정본 3단 통일(`1139d497`)로 빌드 롤백 영구 차단.
   - 8방향 크기 조절 드드득 진동을 초경량 틸그린 외곽선 가이드(83Hz) → 드롭 시 1회 원자 적용으로 교체하고, 크기 기억을 인메모리 + `%LOCALAPPDATA%\Ghosti\data\ui2_window_state.json` 이중 저장으로 보강.
3. **표 사진 OCR 격자 정렬 · 동영상 캡처 실시간 시간 · USB 초기화/인물 검색 · 엔진 안정성 보강**
   - `ppocr_v5_worker.py`·`plugin_ghosti_os.py` 표 세로 격자선 감지·셀 정렬 + `BELOW_NORMAL_PRIORITY_CLASS`·스레드 상한 4·메모리 아레나 해제·80건 자가 리사이클 적용 (비서 점검 공문 완료 회신).
   - `VideoScenePreviewModal.tsx` `crossOrigin="anonymous"` + `/__videos/thumb` 폴백 + 캡처 버튼 실시간 재생시간(`onTimeUpdate`/`onSeeked`) 연동.
   - `merlin_z_core_daemon.py` 트레이 `[종료]` 시 `5199` 소켓·Mutex·자식 워커 명시 해제로 커널 좀비 재발 영구 차단.
   - `GhostSuperpowerDojo.tsx` 1단계 체험박스 마우스존 한정 및 이중 카운트 제거.

## 노션 QA & 작업판 현황 (2026-12-02 16:28 체크아웃 기준)
- **`발견된 버그` / `버그 수정중`**: **`0건`**
- **`완료`**: **5장** (`[2귀신-1]`, `[2귀신-2]`, `[2귀신-3]` ×2, `[2귀신]`)
- **`테스트 중`**: **2장** (`[2귀신-4]`, `[2귀신-5]`)
- **`재테스트 대기`**: **2장** (`[2귀신-6]`, `[2귀신-100]`)
- **백그라운드 감시병**: 체크아웃에 따라 완전 종료 (`0 task running`)

## 다음 체크인 Todo
- [ ] 체크인 시 `python z_core_watcher.py --role 2 --watch` 기동 및 우체국·노션 QA(`[발견된 버그]`) 실시간 확인
- [ ] MerlinHub 중앙 구독 API + `SDK v2.27.0` + `Z-Core v2.16.85` + 전환기 `v2.0.6` 실환경 QA 재테스트 결과(`[2귀신-6]`, `[2귀신-100]`, `[2귀신-4]`, `[2귀신-5]`) 대응
