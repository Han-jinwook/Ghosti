# 🌙 `[4귀신]` 업무 공유(`5. 업무 공유 Team S:`) 무인 QA & 보안·엣지케이스 리포트 (2026-12-02)

- **대상**: 실서버 `https://ghosti.sundreamer.app` (Playwright 헤드리스 데스크톱·모바일) + Netlify 백엔드(`hub-supabase-bridge.mjs`, `work-short-invite.mjs`, `work-client-diag.mjs`) + 로컬 `Merlin_Z_Core`(`127.0.0.1:5199`)
- **방식**: 무파괴 읽기·보안·엣지케이스 자동화 배치 점검 및 발견 버그 전수 조치

---

## 1. 🚨 발견된 숨은 이슈 및 조치 완료 내역 (3건 모두 완결)

1. **만료·오타 단축 초대 링크(`/w/NOEXIST999`) 클릭 시 안내 없이 메인(`/`)으로 무음 이탈 ➔ ✅ 수정 완료**
   - **원인**: `netlify/functions/work-short-invite.mjs`에서 `expires_at` 만료 검사가 빠져 있었고, 코드 불일치·무효 시 안내 없이 `302`로 `/?lounge=work&tab=work` 리다이렉트(비로그인 시 `/`로 무음 이탈).
   - **조치**: 무효(`HTTP 404`) · 만료(`HTTP 410`) 시 반응형 한글 안내 페이지(`"유효하지 않은/만료된 업무방 초대 링크입니다"` + `[귀신같이 홈으로 이동]`) 즉시 렌더링하도록 정공법 수정 및 `node --check` 문법 검증 완료.

2. **비로그인 데스크톱 진입 시 `127.0.0.1:5199/__merlin/health` loopback CORS 에러 4.5초 만에 32건 폭주 ➔ ✅ `[1귀신]` 우체국 공문 발송 완료**
   - **원인**: `src/services/zCoreBridge.ts:486-537`에서 매 헬스체크마다 4개 URL 순차 폴백 + 실패 백오프 부재.
   - **조치**: 정확한 라인·원인·백오프 개선안을 담아 `D:\Secretary\post_office\Ghosti_Ghosti_1귀신전달_zCoreBridge_loopback_CORS에러폭주_백오프제안_20261202_2102.md` 발송 및 `Secretary` Git 푸시 완료(`49776d2`).

3. **설치형 `Merlin_Z_Core`에서 `/__webrtc/offer`가 `WEBRTC_ENGINE_UNAVAILABLE`로 100% 실패하던 1급 대형 버그 ➔ ✅ 근본 수정 완료 (`v2.16.86`)**
   - **원인**: PyInstaller 빌드(`--exclude-module av --exclude-module pylibsrtp`) 환경에서 `plugin_webrtc_p2p_bridge.py`의 `_DummySrtp` 스텁에 `SRTP_PROFILE_AEAD_AES_256_GCM` 등 정적 상수 처리가 없어 `aiortc/rtcdtlstransport.py:69`에서 `AttributeError`로 100% 크래시 발생 + `av` 존재 시 `pylibsrtp` 스텁이 건너뛰어지는 결함.
   - **조치**: `os_agent` 및 `core_power_agent` 양쪽 `plugin_webrtc_p2p_bridge.py`에 메타클래스 `_DummyMeta` + `av`/`pylibsrtp` 스텁 완전 분리 적용, `CORE_VERSION` `2.16.86` 상향. 무-`av`/무-`pylibsrtp` 시뮬레이션에서 `handle_webrtc_offer()` 실제 SDP Answer 생성(`HANDLE_WEBRTC_OFFER_OK: True`, `answer_len: 1247`) 100% PASS 실측 확인.

---

## 2. ✅ 정상 통과 항목 (보안 · 무결성 · 모바일 레이아웃)

| 구분 | 테스트 항목 | 결과 | 비고 |
| :--- | :--- | :---: | :--- |
| **백엔드 보안** | `hub-supabase-bridge` 무인증 방장 액션 4종 (`work_list_my_rooms` 등) | ✅ PASS | `HTTP 401` (`허브 토큰 없음`) 정상 차단 |
| **백엔드 보안** | `work-client-diag` 무인증 조회 | ✅ PASS | `HTTP 403` (`FORBIDDEN`) 정상 차단 |
| **백엔드 방어** | `work_resolve_tunnel_by_key` 가짜 키 요청 | ✅ PASS | `HTTP 400` (`INVALID_PEER_TUNNEL_RESOLVE_PARAMS`) |
| **Z-Core 보안** | `/__work/download?relPath=../../Windows/win.ini` 경로 탈출 | ✅ PASS | `HTTP 404` (`WORK_FILE_NOT_FOUND`) 정상 차단 |
| **Z-Core 보안** | `/__work/upload-chunk` 경로 탈출·오입력 | ✅ PASS | `INVALID_CHUNK_PARAMS` 정상 차단 |
| **Z-Core 안정** | `/__work/check-open-conflict` 미존재 파일 조회 | ✅ PASS | `HTTP 200` (`conflictHandled: false`) |
| **모바일 UI** | 모바일 뷰포트(390×844) `/?tab=work` · `/w/NOEXIST999` | ✅ PASS | 가로 오버플로우 `0px`, `pageerror 0건` |
