# 🔵 `[2귀신]` 세션 인계장 (`SESSION_HANDOVER_2.md` — 귀신검색 · OCR · 라벨러 · 동영상 · 스마트압축)

- **최종 갱신 일시**: 2026-12-03 00:21 (KST · 체크아웃 완료 · 감시병 종료 `0 task running`)
- **담당 역할**: `[2귀신]` (귀신검색 · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구)
- **세션 창 제목**: `2귀신` *(고정 — 다른 문구 없이 `2귀신`만 표기)*
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.16.89`** (Pro 해지·만료 시 양방향 회수 & 오프라인 GhostKey 캐시 보호 · 미해금 구독 캐시 TTL `5초` 단축 · `Ctrl+0` 최근 검색어 단일 SSOT 통합 + `Enter`/파일열기/`1.8초` 유휴 1회 기록 + `.lower()` 중복 제거 · 자동업데이트 기본 URL `https://ghosti.sundreamer.app/Merlin_Z_Core.zip` 복구 · 화이트·틸그린 무진동 리사이즈/크기 기억 이중화 · 표 OCR 세로 격자선/셀 정렬 · OCR 워커 `BELOW_NORMAL`/80건 자가 리사이클)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 반영 (`Z_CORE_ZIP_URL` 404 해소 `241924f2` · `merlin-hub-sdk v2.27.0` 공식 `showTierBadge` 일원화 · MerlinHub `public.family_subscriptions` 중앙 원장 단일화 · 실서버 Playwright E2E 콘솔/페이지/HTTP 에러 `0건` 통과)
  - **4대 모드 전환기**: **`v2.0.6`** (`POST https://os.sundreamer.app/api/subscriptions/qa-sync` 직결)

## 최근 완료 내역 (2026-12-02 ~ 12-03 · 핵심 요약)
1. **노션 QA 보드 정리 및 우선순위 번호 재세팅**
   - `완료` 컬럼 카드 **37/37건** 전체 삭제(아카이브) 완료.
   - `[2귀신]` 활성 카드 우선순위 재번호(`100`번대 번호 유지 원칙 반영): `[테스트 중]` `[2귀신-1]`, `[2귀신-2]` / `[재테스트 대기]` `[2귀신-3]`, `[2귀신-100]` / `[테스트 미션]` 신규 `[2귀신-4]`.
2. **저녁 무인 자동 QA & 일반유저 무음 자동업데이트 `404` 장애 근본 해결 (`241924f2`, [EVENING_QA_REPORT_20261202_2GHOSTI.md](file:///d:/Ghosti/docs/EVENING_QA_REPORT_20261202_2GHOSTI.md))**
   - 실서버 Playwright E2E(`pageerror 0`, `console.error 0`, `HTTP 4xx/5xx 0`, 탭 5회 왕복 DOM `202` 고정) 및 로컬 Z-Core `/__merlin/query` 엣지케이스 4종(`14~15ms`) `ALL PASS`.
   - 6호컴 일반유저 자동업데이트(`v2.16.76` ➔ `v2.16.85`)가 `github.com/Han-jinwook/Ghosti/releases/download/z-core-latest/Merlin_Z_Core.zip` `404`로 실패하던 원인을 블랙박스 로그로 규명하고, `zCoreBridge.ts` 및 `merlin_z_core_daemon.py`를 정상 서빙 중인 `https://ghosti.sundreamer.app/Merlin_Z_Core.zip` (`200 OK`)으로 수정·배포.
   - `os.sundreamer.app/api/subscriptions/me` 404 발견 ➔ `MerlinHub` 우체국 공문 발송 ➔ 허브 Render 재배포(`3e16d3a`) 및 실서버 정상 가동(`401 인증 필요` 라우트 복구) 확인.
3. **`[4귀신]` 교차 감사 숨은 버그 3건 & `[즉시실행]` 미해금 캐시 5초 단축 완결 (`0a5b15ba`, `57a07826`, `Z-Core v2.16.87`~`v2.16.89`)**
   - `plugin_ghosti_superpowers.py` (`os_agent` · `core_power_agent` 동기화): `verified=True` 양방향 갱신(Pro 해지·만료 즉시 회수) + `verified=False` 오프라인 GhostKey 캐시 보존 + 동적 `CORE_VERSION` User-Agent + 미해금 상태 `_HUB_SUB_CACHE` TTL `120초 ➔ 5초` 단축 + `_verify_hub_subscription` 정합화 (`TTL_5S_AND_120S_UNIT_PASS`).
   - `ghost_search_window_ui2.py` (3단 정본 동기화): `75ms` 타이핑 중 최근 검색어 도배 제거(`Enter`/파일열기/`1.8초` 유휴 시만 저장) + `%LOCALAPPDATA%\Ghosti\data\ui2_recent_searches_v1.json` 단일 SSOT 통합 + `.lower()` 대소문자 중복 제거.
   - 수정 검증용 노션 `[테스트 미션]` 카드 **`🟢 [2귀신-4]`** 등록 및 `[4귀신]` 답변 회신 완료.
4. **`[4귀신]` 영역 교차 감사(Cross-QA) 1급 보안·권한 버그 4건 발굴 및 수정 확인**
   - 실서버 `/w/________` SQL `LIKE` 와일드카드(`_`) 0-Day 토큰 탈취(실측 302 재현), `work_notify_room_sync` `pending`/`viewer`/구독 만료 시 `hostAccessKey` 유출, `work_remove_member` 추방 시 `hostAccessKey` 미회전·`promotedMasterEmail` 미해제, `verifyInviteTokenForWorkRoom` `max_uses` 미검증 4건 발굴 ➔ `[4귀신]` 앞 우체국 리포트 발송 ➔ `[4귀신]` 4건 긴급 수정·배포 완료 답변 수신.

## 노션 QA & 작업판 현황 (2026-12-03 00:21 체크아웃 기준)
- **`발견된 버그` / `버그 수정중`**: **`0건`**
- **`테스트 중`**: **2장** (`[2귀신-1]`, `[2귀신-2]`)
- **`재테스트 대기`**: **2장** (`[2귀신-3]`, `[2귀신-100]`)
- **`테스트 미션`**: **1장** (`[2귀신-4]`)
- **백그라운드 감시병**: 체크아웃에 따라 완전 종료 (`0 task running`)

## 다음 체크인 Todo
- [ ] **🚨 [1~4귀신 전원 절대 필수] 노션 QA 버그 착수 전 반드시 `python tools/inspect_pc4_logs.py` (4호컴 `USER@100.114.100.24` / 3호컴 `--pc 3`)로 실구동 Z-Core 버전·프로세스·로그 선행 실측**
- [ ] 체크인 시 `python z_core_watcher.py --role 2 --watch` 기동 및 우체국·노션 QA(`[발견된 버그]`) 실시간 확인
- [ ] 노션 QA `[2귀신-1]`~`[2귀신-4]`, `[2귀신-100]`~`[2귀신-102]` 테스터 실기기 검증 결과 대응 (통과 확인된 개별 체크박스 항목만 정리)
