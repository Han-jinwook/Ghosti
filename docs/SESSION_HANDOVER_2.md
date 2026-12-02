# 🔵 `[2귀신]` 세션 인계장 (`SESSION_HANDOVER_2.md` — 귀신검색 · OCR · 라벨러 · 동영상 · 스마트압축)

- **최종 갱신 일시**: 2026-12-02 15:52 (KST)
- **담당 역할**: `[2귀신]` (귀신검색 · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구)
- **세션 창 제목**: `2귀신` *(고정 — 다른 문구 없이 `2귀신`만 표기)*
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.16.82`** (화이트·틸그린 `Ctrl+0` 귀신검색창 · 최근 검색어 개별 `×`/`전체 지우기` · 초경량 틸그린 외곽선 가이드 8방향 무진동 리사이즈 + 인메모리/`Ghosti\data` 크기 기억 이중화 · 표 OCR 세로 격자선/셀 정렬 · 트레이 `[종료]` 소켓·Mutex·자식 워커 완전 해제 · OCR 워커 `BELOW_NORMAL` + 메모리 아레나 해제 + 80건 자가 리사이클 · 서버 `device_get_state` 기반 Pro 원장 검증)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 반영 (제미니 스타일 우상단 프로필 등급 배지 `Pro` / `Pro 체험 D-30` / `Team` / `무료`, SQL 구독 원장 `ghosti_product_subscriptions` 실시간 통합, 동영상 캡처 버튼 실시간 재생시간 연동, 체험박스 마우스존 가드·이중 카운트 제거, Z-Core 연결 구독 기반 인물 태그 자동 동기화)
  - **4대 모드 전환기**: **`v2.0.5`** (`device_qa_sync_mode_entitlement`로 2/3/4모드 전환 시 QA 테스터 DB 30일 체험 자동 ON/OFF 연동 · 1·3·4호컴 배포 완료)

## 최근 완료 내역 (2026-12-02 · 핵심 요약)
1. **네이티브 `Ctrl+0` 귀신검색창 화이트·틸그린 UI 전면 통일 & 무진동 리사이즈/크기 기억 완결 (`Z-Core v2.16.41`~`v2.16.82`)**
   - 웹 실제 검색창과 동일한 화이트(`#FFFFFF`)·틸그린(`#0D9488`) UI로 전면 개편하고, 최근 검색어 칩별 `×` 개별 삭제·`[전체 지우기]` 추가.
   - `deploy_z_core_cluster.py`가 루트(`universal_z_core/ghost_search_window_ui2.py`, `seq_paste_daemon.py`)를 `os_agent/`에 덮어쓰며 다크 UI로 되돌리던 빌드 롤백 원인을 3단 정본 통일 커밋(`1139d497`)으로 영구 차단.
   - 8방향 크기 조절 드드득 진동을 **초경량 틸그린 외곽선 가이드(83Hz 추적) → 드롭 시 1회 원자 적용**으로 교체하고, 크기 기억을 인메모리 + `%LOCALAPPDATA%\Ghosti\data\ui2_window_state.json` 이중 저장으로 보강.
2. **Pro 권한·구독 원장 정공법 통합 & 제미니 스타일 프로필 배지 & 전환기 DB 연동 (`37f6f6f4`, `bb075413`, `eaff15ed`)**
   - `public.ghosti_product_subscriptions` SQL 원장을 `workAndDeviceBridgeOps.mjs`(`loadMergedEntitlementRaw`)에 실시간 통합하고, Z-Core가 호출하던 `device_get_state` 엔드포인트 누락을 개통해 무료/Pro 체험/Pro 유료 권한이 웹·엔진에서 100% 일치하도록 복구.
   - 우상단 `HubProfileWidget` 옆에 제미니 스타일 실시간 등급 배지(`Pro` / `Pro 체험 D-N` / `Team` / `무료`) 추가.
   - 4대 모드 전환기(`v2.0.5`)에 QA 테스터 전용 DB 자동 전환(`device_qa_sync_mode_entitlement`) 연동 및 1·3·4호컴 배포 완료.
   - 멀린허브(`MerlinHub`) 앞으로 Ghosti 구독·등급 시스템 현황 공유 및 중앙 원장 통합 상의 공문 발송 완료.
3. **표 사진 OCR 격자 정렬 · 동영상 캡처 실시간 시간 · USB 초기화/인물 검색 · 엔진 안정성 보강**
   - `ppocr_v5_worker.py`·`plugin_ghosti_os.py` 표 세로 격자선 감지·셀 정렬 + `BELOW_NORMAL_PRIORITY_CLASS`·스레드 상한 4·메모리 아레나 해제·80건 자가 리사이클 적용 (비서 점검 공문 완료 회신).
   - `VideoScenePreviewModal.tsx` `crossOrigin="anonymous"` + `/__videos/thumb` 폴백 + 캡처 버튼 실시간 재생시간(`onTimeUpdate`/`onSeeked`) 연동.
   - `merlin_z_core_daemon.py` 트레이 `[종료]` 시 `5199` 소켓·Mutex·자식 워커 명시 해제로 커널 좀비 재발 영구 차단.
   - `GhostSuperpowerDojo.tsx` 1단계 체험박스 마우스존 한정 및 이중 카운트 제거.

## 노션 QA & 작업판 현황 (2026-12-02 15:52 기준)
- **`발견된 버그` / `버그 수정중`**: **`0건`**
- **`완료`**: **5장** (`[2귀신-1]` 동영상 점프·캡처, `[2귀신-2]` 무료 `(Pro)` 회색 표기, `[2귀신-3]` 최근 검색어 삭제 ×2, `[2귀신]` 캡처 납치 해제)
- **`테스트 중`**: **2장** (`[2귀신-4]` 표 사진 엑셀 복사·진행 바, `[2귀신-5]` USB 제외 초기화·인물 검색)
- **`재테스트 대기`**: **2장** (`[2귀신-6]` 8방향 무진동 리사이즈·크기 기억, `[2귀신-100]` 프로 모드 OCR·라벨링)
- **백그라운드 감시병**: `python z_core_watcher.py --role 2 --watch` 가동 중
