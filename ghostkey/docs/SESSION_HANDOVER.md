# 📋 『귀신Key (GhostKey)』 세션 인계장 (SESSION_HANDOVER)

- **최종 갱신 일시**: `2026-12-05 23:41 (KST)` — **🚨 [최종 정책 전환 확정: 별도 상품화 전면 철회 ➔ 단일 Pro 통합 & 2웨이브(출시 3~4주 차) 귀신검색창 `[🎁 Pro 선물 도착]` 치트키 보너스 오픈 · 기본 OFF 개별 ON/OFF 토글]** (`단일Pro통합_및_귀신키선물오픈_정책결정문_20261205_2340_Ghosti.md` 반영)
- **세션 제목 (직전 세션 마지막 작업)**: `귀신Key정책전환확정`
- **현재 본진 / 브랜치 / 상태**: **`D:\Ghosti\ghostkey\`** (별도 상품화 계획 공식 폐기 · 2웨이브 Pro 구독자 귀신검색창 보너스 치트키 대기 보관)

---

## 1. 오늘 완료한 핵심 작업 (`2026-11-30`)
1. **귀신Key Netlify 단독 빌드(`base: ghostkey`) TS2307 모듈 해석 및 TS18047 Null 가드 완결 (`2e7d0ad`)**:
   - `@shared/services/deviceIntegrationService`가 참조하는 `@shared/services/ai/aiSharedRuntime.ts` ➔ `aiPaddleOcrEngine.ts` 전이 의존성으로 인해 Netlify 단독 빌드 시 발생하던 `TS2307`(`onnxruntime-web/webgpu`, `@huggingface/transformers` 미발견) 및 `TS18047`(`detOut`, `rOut` possibly null) 에러 해결.
   - `ghostkey/package.json`에 `@huggingface/transformers`(`^4.3.1`), `onnxruntime-web`(`1.31.0-dev.20260914-8d85527a0`) 의존성 명시.
   - `ghostkey/tsconfig.json`, `ghostkey/vite.config.ts`, `ghostkey/src/vite-env.d.ts`에 `onnxruntime-web/webgpu` 및 `@huggingface/transformers` 브라우저 번들·타입 해석 경로 추가.
   - `src/services/ai/aiPaddleOcrEngine.ts`의 `detOut`, `rOut` 추론 결과에 명시적 null 가드 추가 및 `tsc --noEmit && vite build` 정상 통과 확인.
2. **전사 공통 우체국 공문 3건(`ALL_Secretary_즉시실행_*`) 영수증(`.GhostKey.read`) 처리 및 `ghostkey/z_core_watcher.py --stop` 체크아웃 감시병 종료 규격 동기화**.

---

## 2. 직전 세션 완료 요약 (`2026-11-24`)
1. **`D:\Ghosti\ghostkey\` 하위폴더 단일화 이관 완료 (`4ebb11b`, `19f7548`, `9424bb7`)**:
   - 중복 코드 전면 제거: 서버 브릿지(`netlify/functions/`), `merlin-hub-sdk/`, 공통 서비스 7종(`deviceIntegrationService`, `supabaseClient`, `merlinAuth`, `zCoreBridge`, `babyGhostSound`, `qrCodeSvg`, `saysee.ts`), 본체 `docs/` 복사본 22개 전량 제거.
   - `ghostkey/vite.config.ts` & `tsconfig.json`에서 `@shared/*` ➔ `../src/*` 직결, `ghostkey/netlify.toml`에서 `/api/*` ➔ `https://ghosti.sundreamer.app/.netlify/functions/:splat` 단일 브릿지 직결 (`src/services/supabaseClient.ts` `ghostkey.sundreamer.app` 호스트 대응 포함).
   - Netlify `ghostkey.sundreamer.app` 연결 레포를 `Han-jinwook/Ghosti` (`Base directory: ghostkey`)로 전환 및 **`Published` 정상 배포 확인 완료**.
2. **귀신Key 소속 문서 별도 보관 원칙 수립 (`D:\Ghosti\ghostkey\docs\`)**:
   - 본체 `D:\Ghosti\docs\`와 통합하지 않고, 순수 귀신Key 오리지널 문서 5종(`귀신Key_기능소속_최종확정안`, `글로벌현지화_기획안`, `GHOSTKEY_SEPARATION_PLAN`, `SESSION_HANDOVER`, 전용 `README`)만 단독 보관.
3. **온보딩·확장 UI 정비 (`GhostKeyOnboardingView.tsx`, `App.tsx`)**:
   - `내 기기 통합 (Pro 확장)` 영역에서 **`연속복사·7일 클립보드 폰↔PC 확장`**과 **`F1~F6 개인 상용구 내 모든 PC 동기화`**를 별개 항목으로 명확히 분리.
   - **아이폰(iOS) OS 제한으로 연속 복사 미지원(1건 복사 전송·7일 꺼내쓰기 지원)** 확정 기준 명시.
4. **뿌리 주권 & 원엔진·투도어 원칙 `D:\Ghosti\AGENTS.md` 박제 및 전사 우체국 공문 3통 발송 완료**.
5. **`3귀신` 모바일 클립보드 7일/500건 통일 & 안드로이드 IME/공유시트 정공법 UX 완료 회신 수신 (`v1.0.72`)**.

---

## 3. 다음 체크인 시 바로 이어할 사항 (`D:\Ghosti\ghostkey` 새 창에서 `"체크인"` 입력)
1. **감시병 기동**: `python z_core_watcher.py --watch` 기동 및 `귀신Key` UX 고도화·QA 대기 (`12/17` 본체 출시 집중기 동안 노션 `귀신키` 신규 카드 추가 보류, 기존 카드 현행 보존).
2. *(참고)* GitHub 구형 `Han-jinwook/GhostKey` 레포 Archive 처리 여부 확인, 향후 Apple Developer Portal 프로파일 등록 시 iOS Extension 타겟 연결.
