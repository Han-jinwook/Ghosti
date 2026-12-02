# 🧪 `[2귀신]` 저녁 무인 자동 QA 리포트 (2026-12-02)

- **일시**: 2026-12-02 20:45 (KST)
- **대상**: 실서버(`https://ghosti.sundreamer.app`) · 로컬 Z-Core(`127.0.0.1:5199`) · `ghost_search_window_ui2.py`

## 1. 핵심 결과 요약
- **실서버 Playwright E2E**: `pageerror 0건`, `console.error 0건`, `HTTP 4xx/5xx 0건`, 탭 왕복 5회 DOM 노드 `202` 완전 고정(**ALL PASS**)
- **로컬 Z-Core 검색·초능력 API**:
  - `GET /api/superpower/status`: `200 OK`
  - `POST /__merlin/query` 엣지케이스 4종(빈 문자열 / 특수문자 `0.15% (테스트)` / 결과 0건 희귀어 / 200자 장문): **전부 `200 OK` (14~15ms)**
- **`Ctrl+0` 귀신검색창 상태 파일 방어력**: `ui2_window_state.json` 예외 처리 및 화면 경계 클램핑 정상 존재 확인

## 2. 발견 사항 (참고)
- **[INFO] 6호컴(현재 PC) 상주 Z-Core 버전 차이**: 현재 메모리에 떠 있는 엔진이 `v2.16.76`으로, 최신 `v2.16.85`(MerlinHub 중앙 구독 1-hop 직결 · 무진동 리사이즈 · 크기 기억 이중화)로 재기동 필요.
