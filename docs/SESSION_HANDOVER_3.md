# 🟠 `[3귀신]` 세션 인계장 (`SESSION_HANDOVER_3.md` — `3. 📱 내 기기 통합` 전담)

> 📌 **[2026-12-05 멀린님 확정 1~5귀신 재편성 안내]**
> - **메뉴 순서 & 역할 1:1 단일화**: 기존 `3귀신(사진 공유 + 내 기기 통합)`이 **`3귀신`(`3. 📱 내 기기 통합` 단독 전담)**과 **`4귀신`(`4. 📸 사진 공유` 단독 전담, `SESSION_HANDOVER_4.md`)**으로 완전 분리되었으며, 기존 `업무 공유`는 **`5귀신`(`SESSION_HANDOVER_5.md`, 동면 보관)**으로 이동했습니다.
> - **백엔드 충돌 0% 분리 완료**: 사진 공유 백엔드 핸들러(`photo_*`)는 `netlify/functions/lib/photoRoomBridgeOps.mjs`(`4귀신` 소관)로 물리 분리되었으므로, `3귀신`은 `src/domains/paid_device_sync/`, `src/store/slices/paidDeviceSyncSlice.ts`, `netlify/functions/lib/workAndDeviceBridgeOps.mjs`(`device_*` 영역)만 안전하게 전담합니다.

- **최종 갱신 일시**: 2026-12-06 01:39 (KST · 체크아웃 완료 · 감시병 종료 `0 task running`)
- **담당 역할**: `[3귀신]` (**`3. 📱 내 기기 통합` 단독 전담** — 폰+PC 2대 기본 연결·텍스트 클립보드 동기화(7일)·타 기기 `35~50KB WebP` 썸네일 1초 통합 검색/열람/낱장 전달·고스트 캐스트 무료 마중물 개방 vs 타 기기 고화질 원본 끌어오기·사진/4K 영상 무화면 직송(`Ctrl+V`)·폰 원본 사진 PC 자동 백업 & 폰 비우기·3대+ 다기기 무제한 연결 `👑 귀신 Pro` 익스포트 게이팅 · 모바일 QR 브릿지 · 양대 스토어 앱 내 기기 연동)
- **세션 창 제목**: `3귀신`
- **QA 담당 테스터**: **달나라님** (`노션 담당 = 달나라` 고정 · `[3귀신-*]` 내 기기 통합 카드 전담)
- **최신 배포 버전**: **Merlin Z-Core `v2.17.63`** (`core_power_agent v2.16.97`) · 양대 스토어 **`v1.0.191`** *(자체 무료 웹 OTA ~1.8MB 탑재 — 순수 웹 수정 시 네이티브 버전 상향 불필요)*

---

## 최근 완료 내역 (`3. 📱 내 기기 통합` 소관 핵심 요약)
0-2. **`[멀린님 확정]` `[3귀신]` 노션 QA 보드 전수 정비 및 오늘자(2026-12-06) 당일 우선순위 순번 재부여 완결**:
   - 폐기된 구 체험 카드 2장 보관, 기존 `[3귀신-6]`·`[3귀신-7]`·`[3귀신-8]` 본문 `[3. 내 기기 통합]` 및 3중 안전 확인창 현행화, 신규 4장(`SSOT v5.3` 무료 마중물·`720~800px` 썸네일·Pro 게이팅/Anti-Steering·2대 초과 1클릭 해제·클레임 예방 TOP 4 안전핀, 1카드 2항목 이하) 생성 완료.
   - 당일 순번 재부여 완료: `[3귀신-1.멀린]`(`테스트 중`) · `[3귀신-105.멀린]`(`재테스트 대기`, 101번대 보존) · `[3귀신-2]`~`[3귀신-8]`(`테스트 미션`, 담당 `달나라`).
0-1. **`[멀린님 확정 · 비서 100% PASS]` `3. 📱 내 기기 통합` 7일 텍스트 클립보드 평생 무료 개방 (`dc7f8648`) & 출시 전 클레임 예방 TOP 4 전 항목 코드·문구 반영 (`344d5126`)**:
   - **7일 텍스트 클립보드 평생 무료 개방 (`dc7f8648`)**: `device_pull_e2ee_clips` 1건 제한 제거(무료/Pro 불문 7일 최대 500건 전체 개방), 비서·`1귀신` 동기화 공유 완료.
   - **클레임 예방 TOP 4 전 항목 실물 코드 구현 (`344d5126`)**: ① 상단 PC 전원 의존·서버 무저장 1줄 선고지 + `PC_TUNNEL_OFFLINE` 친절 안내, ② 사진 비우기 직전 **3중 안전핀 확인창**(`backedUpVerifiedCount` 실물 카운트 + 30일 휴지통 보관 고지 + PC 백업 경로 및 `[📂 백업 폴더 열기]` 연동), ③ OS별 클립보드 작동 방식 명확 병기(`PC↔PC 무버튼 자동 0.12초` / `안드로이드 상단바 1탭` / `아이폰 공유 2탭·알림 1탭`), ④ `deviceLimitExceeded` 시 기기 목록 + 최근 접속 시각 + `[연결 해제 후 이 기기 연결]` 1클릭 동선(`hidePricingForStore` Anti-Steering 준수).
0. **`[멀린님 확정 · 비서 1~4단계 전수 코드 검수 PASS]` Wave 1 `SSOT v5.3` `3. 📱 내 기기 통합` 무료 마중물 개방 & `👑 귀신 Pro` 게이팅 전 레이어 완결 (`a3788ef0`, `d9027262`, `e0e399be`, `e519c5b5`, `Z-Core v2.17.63`)**:
   - **1단계 (`a3788ef0`)**: [CrossDeviceClipboardAndPairingBar.tsx](file:///d:/Ghosti/src/domains/paid_device_sync/CrossDeviceClipboardAndPairingBar.tsx) 폐기 체험 UI 전면 제거, `getEffectiveProAccessStatus()`(`proFeatureGate.ts`) 단일 SSOT 연동, 모바일 스토어 Anti-Steering 분기 및 [DeviceIntegrationBeforeAfterShowcase.tsx](file:///d:/Ghosti/src/domains/paid_device_sync/DeviceIntegrationBeforeAfterShowcase.tsx) 구문구 전수 정화.
   - **2단계 (`d9027262`)**: [workAndDeviceBridgeOps.mjs](file:///d:/Ghosti/netlify/functions/lib/workAndDeviceBridgeOps.mjs) VIP 베타(`12/14~12/31`) 자동 Pro 개방(`vipBetaOpen`), 과거 DB 좀비 `trialActive` 비활성화, 무료 2대 기본 연결 상한(`FREE_DEVICE_INTEGRATION_LIMIT = 2` · 3대째 `402 PRO_DEVICE_LIMIT_REACHED`), 무료 마중물(단발 텍스트 1:1 직송 · `device_pull_e2ee_clips` 무료 최신 1건/Pro 7일 500건 · 직통 터널/섀도우 카탈로그) 개방 및 `mirror` 원본 백업·사진/4K 무화면 직송 Pro 유지.
   - **3단계 (`e0e399be`)**: [paidDeviceSyncSlice.ts](file:///d:/Ghosti/src/store/slices/paidDeviceSyncSlice.ts) 낙관적 30일 체험 주입 제거, 단발 텍스트 및 타 기기 섀도우 F5 자동 복원 무료 개방, `triggerSyncNow` `shadow`(무료) vs `mirror`(Pro) 분기 및 `!syncRes.ok` `hidePricing` Anti-Steering 최우선 방어 적용.
   - **4단계 (`Z-Core v2.17.63`)**: [deviceIntegrationService.ts](file:///d:/Ghosti/src/services/deviceIntegrationService.ts) 백그라운드 무료 마중물 8개 지점 개방 + `tryMakeShadowViewThumbDataUrl`(`780➔720➔640px`, `<= 72,000자` ≈ `35~50KB WebP`) 실물 인코더 상향, 양쪽 Z-Core `plugin_paid_sync_ghostwin.py` `45,000`자 중간 절단 버그 제거(`85,000`자 무절단), [PhotoDetailModal.tsx](file:///d:/Ghosti/src/components/PhotoDetailModal.tsx) `shadow-remote-*` 무료 카톡 JPG 전달 개방 + 거짓 원본 다운로드 차단/Pro 게이팅 + `PC로 텍스트 전송` OCR Pro 게이팅 완결 (`tsc --noEmit` · `vite build` · `py_compile` ALL PASS).
1. **`[멀린님 확정]` `3. 내 기기 통합` `[백업 폴더 변경]` Win32 공용 탐색기 SSOT · `사진\·문서\·영상\` 자동 분류 · 모바일 PDF 백업 & 원격 미리보기 엑박 차단 (`[3귀신-105.멀린]`, `Z-Core v2.17.57`, 모바일 `v1.0.189`)**:
   - `POST /__sync/pick-backup-folder`를 Win32 네이티브 공용 탐색기(`_pick_folder_dialog_win32`)로 통일하고 `%LOCALAPPDATA%\Merlin_Z_Core\phone_backup_custom_dirs.json` 계정별 영속 저장 및 `사진\`·`문서\`·`영상\` 3종 하위 폴더 자동 분류 적용.
   - PC 로그인+Z-코어 연결 시 `[스마트폰 백업 폴더]`와 `[백업 폴더 변경]` 항시 노출, 모바일 PDF/문서 원본 백업 추가, 만료 `blob:` 캐시 정리로 엑박 0% 차단.
2. **`3. 내 기기 통합` 다중 PC(2호컴↔3호컴) 통합 검색·문서 누락 근본 해결 & `Ctrl+0` 귀신검색창 직결 (`[3귀신-5.멀린]`, `Z-Core v2.17.54+`)**:
   - 서버 다중 PC `peers` 터널 확장 + PC↔PC 직통 `catalog-exchange`, 120장 초과 썸네일 없는 원격 사진 누락 수정, 상대 PC 문서(`shadow-remote-doc-*`, 최근 1,200건 상한) 내 PC 로컬 Z-코어 카탈로그 JSON 직결.
3. **기기 간 중복 사진 정리 원장 단일화 (`[3귀신-6.멀린]`, `collectCrossDeviceTierATrashPhotoIds`)**:
   - `device_save_cleanup_ledger` / `device_get_cleanup_ledger` 서버 영구 동기화(`cleanup_ledger/`) + PC 중복 정리 후 모바일에서도 최고 화질 1장 보호 및 중복 `N-1`장 상단 1줄 배너(`CrossDeviceClipboardAndPairingBar.tsx`) 노출.
4. **계정 교대·모바일 로그아웃·동기화 완료 시점 일치 및 P2P 터널 안정화 (`v1.0.161+`)**:
   - 로그인/로그아웃 시 `lastPhoneBackupFolderPath` 계정 격리, `revokedDeviceId` 실시간 브로드캐스트, `cloudflared.exe` 1순위 + `os.sundreamer.app` 무저장 RAM 파이프 2순위 폴백 및 iOS `GhostKeyShareExtension` 안정화.

---

## 핵심 확정 원칙 (`3귀신` 필독 기억 유지)
- **SSOT v5.3 `3. 📱 내 기기 통합` 무/유료 세로 쪼개기 기준**:
  - **🆓 평생 무료 마중물**: `폰 + PC 2대 기본 연결` · `텍스트 클립보드 동기화(7일)` · `타 기기 35~50KB WebP(720~800px) 썸네일 1초 통합 검색·선명 열람 & 낱장 전달(WebP➔JPG 로컬 변환)` · `고스트 캐스트`. (직통 터널 섀도우 카탈로그 교환으로 서버비 0원 유지)
  - **👑 귀신 Pro (`월 3,900원 / 연 39,000원`)**: `타 기기 고화질 원본 끌어오기(저장)` · `사진/4K 영상 무화면 직송(Ctrl+V)` · `폰 원본 사진 PC 자동 백업 & 폰 용량 비우기` · `3대 이상 다기기 무제한 연결` *(개인 30일 Opt-in 무료체험은 전면 폐지됨! 모바일 스토어 앱 내 가격/결제 문구 0글자 Anti-Steering 엄수)*.
- **PC ⇄ 폰 복사·붙여넣기**: PC 웹에 입력창·전송 버튼·기록 게시판 **영구 금지**. PC는 `Ctrl+C`/`Ctrl+V`, 모바일은 Android 상단바 1탭 · iPhone `[공유... ➔ 귀신같이]` 및 `[📱 폰으로 보내기]` 알림 `[📋 복사]`.
- **Z-Core 공용 수정**: `universal_z_core/` 수정 시 `python zcore_board.py claim --role 3` ➔ 완료 즉시 `release --role 3`.

---

## 다음 체크인 시 1순위 대기 과제 (`Wave 1` 본 개발 완료 — QA & 후속 대응 대기)
- [x] `SSOT v5.3` 기준 `3. 📱 내 기기 통합` 무료 마중물 개방 & `👑 귀신 Pro` 게이팅 1~4단계 전 과정 구현 및 비서 최종 코드 검수 합격(PASS) 완료!
- [ ] `python z_core_watcher.py --watch --role 3` 기동 유지 및 달나라님 `[3귀신-*]` 내 기기 통합 노션 QA 카드 대응.
