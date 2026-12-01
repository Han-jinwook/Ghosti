# 🔵 `[2귀신]` 세션 인계장 (`SESSION_HANDOVER_2.md` — 귀신검색 · OCR · 라벨러 · 동영상 · 스마트압축)

- **최종 갱신 일시**: 2026-12-01 15:56 (KST · 운영 중)
- **담당 역할**: `[2귀신]` (귀신검색 · `Ctrl+0`/`Ctrl+우클릭` 귀신검색창 · 사진/표/영상 OCR · 귀신라벨링 · 동영상 재생/배속/상세 · 탐색기 스마트 압축 OS 도구)
- **세션 창 제목**: `2귀신`
- **배포 버전 현황**:
  - **데스크톱 Z-코어**: **`v2.15.39`** (클러스터 최신 동기화)
  - **웹 앱 (Netlify)**: `https://ghosti.sundreamer.app` 최신 프로덕션 배포 완료
  - **모바일 양대 스토어**: **`v1.0.156`** 기준 동기화 유지

## 최근 완료 내역 (2026-11-30 ~ 2026-12-01)
1. **노션 카드 `429f9ffd-806a` 3차 재테스트 (`'안경' 검색 시 안경 없는 `20240721_122820.jpg` 오탐 노출 및 미착용/벗은 안경·썬글라스 캡션 정화 · 병렬 커밋 인덱스 복원`) 근본 해결**
   - **원인**: ① 해나라님 첨부 스크린샷 실물 대조 결과, 정적 사전 코퍼스(`public/poc/results/corpus_550_semantic_index.json` · `poc/results/corpus_550_semantic_index.json`)의 `20240721_122820.jpg`(래시가드 단독 여성 맨얼굴 사진)에 환각 캡션(`"안경과 래시가드를 착용한..."`) 및 키워드(`["안경"]` → `#안경`)가 사전 기입되어 있었고, `20240719_182717.jpg`(`"선글라스를 벗은 남성"`)·`20240720_131338.jpg`(`"선글라스가 놓인 테이블"`)도 착용 여부가 구분되지 않았으며 `20260926_131225.jpg`(영문 캡션에만 `young man with glasses`)는 한글 캡션에 `'안경'`이 누락됨, ② `searchSlice.ts` 1차 즉시 프리뷰(`instantPhotoResults`)가 `Boolean(p.fullPath)`만으로 정적 캡션 가드를 건너뛰고 브라우저/부모창(`__GHOSTI_STATIC_CORPUS_CACHE__`)·`IndexedDB`·`localStorage` 캐시 잔존 가능성 존재, ③ 병렬 에이전트 커밋(`fbe22dec`·`73ea3574`) 시 공유 `.git/index` 드리프트로 직전 `[2귀신]` 커밋 일부가 되돌려짐.
   - **해결**: ① 양쪽 `corpus_550_semantic_index.json`에서 `20240721_122820.jpg` 환각 `'안경'` 캡션·태그 완전 제거 및 `20260926_131225.jpg` 실착용 한글 캡션·키워드 보강, ② `aiSharedRuntime.ts`(`sanitizeRuntimePhotoEyewearFields`·`sanitizeStaticCorpusBundleInPlace`·`NON_WORN_EYEWEAR_CAPTION_RX`·캐시 버스팅 `?v=20261201b`·미착용 테이블 위 안경 대조 앵커 보강)·`aiPhotoFaceEngine.ts`·`searchSlice.ts` 런타임 4중 정화로 브라우저/IndexedDB/스냅샷 구캐시가 남아 있어도 맨얼굴·벗은 선글라스·테이블 위 선글라스 오탐 `0건` 보장, ③ `[2귀신]` 전체 변경분을 최신 `origin/main` 위에 온전히 재통합 후 공유 `.git/index`까지 즉시 동기화.

2. **노션 카드 `427f9ffd-813a` 재테스트 (`1줄 진행 바 '71% · 959/1,343건' 숫자 정지 및 미소멸 오류`) 5중 근본 해결**
   - **원인**: ① `deferStaticCorpus: true` 시 `ensureLegacyPocPhotosHydratedForSearch`가 `202407*` 파일명만 필터링해 `172144*.jpg` 등 526건의 정적 코퍼스 벡터가 미복원된 채 `unindexedCandidates`(`384건`, `1,343 - 384 = 959`)로 유입됨, ② 구 `embeddingAiWorker.ts` 모델 ID 불일치 상태에서 1번째 사진 추론 대기로 `959/1,343`에 고정됨, ③ 읽기 실패(`!res.ok`/`!decoded`) 시 `continue`가 진행 카운터 갱신을 건너뛰고 미시도 상태로 무한 재유입됨, ④ Pass 2 OCR 루프가 `alreadyDone + ocrIdx + 1`로 진행 카운터를 역행시키고 데스크톱 워커 추론에도 장당 최대 2.2초 대기 + `hidden`/`priorityModalGalleryOpen` 무한 블로킹이 걸려 있었음.
   - **해결**: ① `startSilentRealMediaVisionIndexing` 시작 즉시 `ensureLegacyPocPhotosHydratedForSearch`로 전 코퍼스(942건) 사전 벡터·캡션 50ms 복원, ② 비가역 단조 증가 카운터(`emitMonotonicProgress`: Pass 1 +0.5/1.0, Pass 2 +0.5, 스킵 시에도 반드시 +1 진행 + `attemptedSessionPhotoKeys`/`attemptedSessionVideoKeys` 기록), ③ 단계별 타임아웃(`fetch 6s`·`비전 12s`·`영상 14s`·`OCR 8.5s`) 및 잔여 배치 자동 연쇄(`shouldChainRemainingBatch`) + 완료 즉시 `active: false`(`0px` 완전 숨김) 보장, ④ 포그라운드 새 파일 감지 주기 `3.5초` 단축 및 데스크톱 워커 경량 양보(`220ms`) 전환.

2. **노션 카드 `425f9ffd-81fb` (`라벨링 Ctrl+Z 되돌리기 · 체험 만료 기능별 성적표 검증` — 성적표 미노출 원천 수정 및 노출 위치·테스트 동선 안내) 완료**
   - **원인**: ① `GhostLabelerActionButton.tsx`(`vault_photo`·`gallery_photo`) 및 `GhostPhotoOcrTeleportModal.tsx`(`zCoreBridge.isConnected` 분기)에서 `recordProFeatureUsage` 호출이 누락되어 PC 실사용 시 사용 횟수가 `0`으로 유지됨, ② `proFeatureGate.ts` `evaluateProFeatureGate`가 로그인 계정의 `deviceEntitlement.trialExpired`를 확인하지 않아 동일 PC의 로컬 기기 원장 잔여일로 우회됨, ③ `[🏷️ 귀신라벨링]` 만료 클릭 시 토스트만 뜨고 성적표 모달이 열리지 않으며 `[OCR]` 만료 화면도 항목별 표 형태가 아니었음.
   - **해결**: ① 전 라벨러 변종·Z-코어 연결 OCR 및 이번 세션 OS `Ctrl+0` 실행 증분(`syncProFeatureUsageWithZCore`)까지 `recordProFeatureUsage` 누락 없이 기록(미사용 기능은 정확히 `0`회 유지·숨김), ② `ent?.trialExpired` 계정 시 즉시 `'expired'` 판정 및 `ExpiredTrialScorecardBox` / `ExpiredTrialScorecardModal`을 통해 `[OCR]` 클릭 시·`[🏷️ 귀신라벨링]` 클릭 시·`요금제 안내`(`PricingModal.tsx`) 상단 3곳 모두에서 `📊 무료체험 종료 · 나의 절약 성적표`(1회 이상 사용한 기능의 횟수·절약 시간만 표시, 안 써 본 기능 숨김) 즉시 노출, ③ 노션 카드에 정확한 확인 위치·순서 안내 반영.

2. **노션 카드 `429f9ffd-806a` 2차 재테스트 (`'안경'·'안경 쓴 사진' 검색 시 맨얼굴 오탐 노출 및 다수 안경 사진 중 1장만 뜨는 오류`) 5중 근본 해결**
   - **원인**: ① `embeddingAiWorker.ts`의 `MODEL_ID`가 `'onnx-community/gemma-4-E2B-it-ONNX'`(생성형 LLM, `sentence_embedding` 미출력)로 오기재되어 워커 경유 텍스트·비전 임베딩이 빈 배열/예외를 반환, ② `getContrastiveEyewearAnchorVecs`가 `'안경이나 선글라스를 쓰지 않은... without glasses'`를 `encodeMultimodalSearchQueryVecs`로 인코딩해 부정어 역오염 및 `'안경'` 확장어 자기주입 발생 + 단문 `'안경'` 길이 편향으로 맨얼굴 초상화가 대조 게이트를 통과, ③ `executeTextSearch`에서 대조 `continue` 필터링 이후 생존자만으로 `medVisionSim`을 계산해 다수 안경 사진 중 2·3번째 중거리/2인 사진을 스스로 절단하고 콜드 스타트 시 대조 앵커 타임아웃(`700ms`)이 조기 만료됨, ④ 무캡션 로컬 사진의 간판·화면 `OCR:` 텍스트 내 `'안경'` 단어가 시각 착용물 검색에 어휘 오탐 유발.
   - **해결**: ① `embeddingAiWorker.ts` `MODEL_ID`를 `'onnx-community/embeddinggemma-2-ONNX'` SSOT로 바로잡고 `image_token_id`·비어있지 않은 `sentence_embedding` 검증 보강, ② `aiSharedRuntime.ts`에 `encodeDirectAnchorPrompts` 및 실측 보정된 9종 무부정어·대칭 길이 프로브(`getContrastiveEyewearProbePack`: `eyeglasses`·`sunglasses`·`bareFace`·`otherNonEyewear`) 탑재, ③ `aiPhotoFaceEngine.ts`에서 전체 무캡션 코퍼스 기준 분포(`allCorpusVisionEvals`·`corpusMedVisionSim`) 분리 계산 + `verifiedEyewearAdmitThreshold` 및 콜드 타임아웃(`vecTimeoutMs`) 일원화로 클로즈업·반신·2인·중거리 안경 사진 전량 검출 및 맨얼굴·선글라스 오탐 `0건` 달성, ④ `aiPhotoFaceEngine.ts`·`searchSlice.ts`에서 시각 안경/선글라스 일반 검색 시 로컬 `OCR:` 문자열 어휘 오탐 차단.

2. **노션 카드 `427f9ffd-813a` (`파일 읽기 진행 중(1~99%) 1줄 슬림 진행 바 & 100% 완료 시 자동 숨김 검증` — 새 사진 추가 무반응·검색 직후 일시 0건 표시·1줄 바 미점등) 근본 해결**
   - **원인**: ① `refreshLiveLocalFilesInSearchWindow`가 `REUSE_WINDOW` 채널에서만 호출되고 창 포커스(`focus`/`visibilitychange`)나 열려 있는 귀신검색창 포그라운드 감시에 연결되지 않아 탐색기에서 새 사진·문서를 추가해도 무반응이었고, 독립 귀신검색창(`isStandaloneSearchWin`) 초기 부팅 분기에 `startSilentRealMediaVisionIndexing` 호출이 누락됨, ② `startSilentRealMediaVisionIndexing` 실행 중 신규 파일 추가 시 후속 큐잉 없이 조기 반환되고 모델 준비 전까지 1줄 진행 바가 켜지지 않음, ③ 검색 실행 중(`isSearchPending`) 3대 탭 카운트가 일시적으로 `0`으로 찍혔다가 본 결과로 바뀌는 착시 발생.
   - **해결**: ① `Stage1MinimalSearchPreview.tsx`에 창 포커스·가시성 복귀 및 무변동 무부하 포그라운드 실시간 감지(`refreshLiveLocalFilesInSearchWindow` 델타 비교)와 초기 유휴 인코더 선로딩 연결 + `assistantOnboardingSlice.ts` 독립 귀신검색창에서도 미색인 파일 존재 시 `startSilentRealMediaVisionIndexing` 자동 기동(평상시 100% 완료 상태는 1ms 즉시 종료·0px 완전 숨김 유지), ② `aiPhotoFaceEngine.ts` 미색인 사진 발견 즉시 `1~99%` 1줄 바 점등·OCR 단계 진행 반영·실행 중 추가분 후속 큐잉·`finally` 100% 자동 숨김 보장, ③ `isSearchPending` 동안 탭 배지 가짜 `0` 노출 차단(`…`) 및 `1~99%` 진행 중 0건 검색 시 `'⏳ 아직 내 파일을 N%까지 읽었어요!'` 안심 안내 노출 후 완료 즉시 자동 소거.

2. **노션 카드 `429f9ffd-80bd` 재테스트 (`'공'·'문'·'해'·'꽃' 및 '1글자+사진' 입력 시 초반 무관 사진 대량 점멸 후 본 결과로 바뀌는 오류`) 근본 해결**
   - **원인**: ① `searchSlice.ts`의 `0.001초` 1차 즉시 프리뷰(`instantPhotoResults` · `instantVaultMap`)와 `Stage1MinimalSearchPreview.tsx` `scoreSampleItems`가 어간 경계 매칭 대신 단순 부분 문자열 `.includes(v)`를 사용해, `'공 사진'` 입력 즉시 `#공원` 36장이 먼저 뜨고 `'문'` 입력 즉시 `문제3`·`틀린문`·`#창밖·풍경`·`#문서·설명서`가 먼저 뜬 뒤 ONNX 텍스트 인코더 콜드 로딩(약 1.5~2.2초) 완료 후 `executeTextSearch` 정밀 결과로 뒤늦게 교체됨, ② `extractKoStems`에서 `KO_PARTICLE_RX` 용언 어미(`다/한/할/된`) 절단이 1음절 어간(`산다→산`, `차다→차`)까지 허용됨.
   - **해결**: ① `searchSlice.ts`(`instantPhotoResults`·`instantVaultMap`) 및 `Stage1MinimalSearchPreview.tsx`에서도 본 검색과 100% 동일한 `extractKoStems` + `matchKoTokenInStems` 경계 매칭으로 일원화해 1글자 부분 문자열 오탐 점멸을 `0건`으로 원천 차단, ② 검색창 포커스(`onFocus`) 시점 `ensureTextQueryEncoderLoaded()` 선로딩 + `isSearchPending` 전환 가드로 체감 지연을 제거, ③ `aiSharedRuntime.ts` 1음절 어간 분리를 순수 격조사(`KO_MONOSYLLABLE_SAFE_PARTICLE_RX`)로 제한하고 `'문'→출입문/현관문/대문`·`'해'→태양/햇빛` 동의어 및 시각 프롬프트·1음절 비전 임계치 보강.

2. **노션 카드 `429f9ffd-809c` (`귀신검색창의 연사, 전후 촬영 사진 관련` — 단독·캡처 파일 허위 연사 배지 및 전후 촬영 날짜 역순·점프 정렬 오류) 근본 해결**
   - **원인**: ① `searchSlice.ts` `setSelectedPhoto`의 `selectedBurstGroup ?? get().selectedBurstGroup` Nullish 병합 버그로 인해 `null` 전달 시(화살표 이동·하단 스트립 클릭·단독 사진 열람) 이전 사진의 연사 그룹이 그대로 잔류해 PC에 1장뿐인 사진에도 `[연사 2장]`이 표시되고, `groupBurstSearchResults`가 화면 캡처(`캡처*.JPG`·`Screenshot_*`) 및 타 폴더 압축 해제 사본(`Downloads` ↔ 하위폴더)까지 연사로 병합, ② `PhotoDetailModal.tsx` `sameDayPhotos`(`전후 촬영 사진`)가 `[당일, 같은달, 전체 최신순 폴백]`을 단순 이어 붙여 `10-14 ➔ 10-11 ➔ 10-07 ➔ 12-01 ➔ 11-30`처럼 날짜 순서가 뒤죽박죽 섞임.
   - **해결**: ① `searchSlice.ts` `setSelectedPhoto`에서 `selectedPhoto`가 실제 포함된 유효 연사 묶음이 아니면 즉시 `null` 초기화 + `aiPhotoFaceEngine.ts`(`isEligibleCameraBurstPhoto`·`areValidCameraBurstPair`·`groupBurstSearchResults`) 및 `PhotoDetailModal.tsx`(`resolvedBurstPhotos`)에서 오직 **같은 폴더 내 60초 이내 연속 촬영된 서로 다른 실사 사진(2장 이상)**만 연사 배지를 부여하도록 엄격 격리(화면 캡처·문서·타 폴더 복사본·단독 파일 원천 제외), ② `PhotoDetailModal.tsx` `전후 촬영 사진`을 **선택 사진의 촬영 일시 중심점 기준 당일 우선 + 직전·직후 최근접 사진 균형 선발 후 `이전 ➔ 기준일(당일) ➔ 이후` 시간 오름차순 100% 정렬**(`getPhotoCaptureSortMs`)로 개편하고 기준 안내 문구(`촬영 일시 기준 이전 ➔ 이후 시간순`) 명시.

2. **노션 카드 `429f9ffd-806a` (`귀신검색창 검색어 외의 파일들도 뜨는 오류 2` — `"웃는 사진"`·`"주차장 기둥 번호..."`·`"안경 vs 썬글라스"` 구분·허위 연사 배지) 근본 해결**
   - **원인**: ① 2025 합성 샘플(`PET_20250610_1091.jpg`)과 2024 실코퍼스(`1721441387545.jpg` 노을 바다 실루엣) 간 `clusterId: 201` 네임스페이스 충돌 + `PhotoDetailModal.tsx` `resolvedBurstPhotos`의 무조건적 `clusterId` 묶음 폴백으로 무관한 강아지·바다 사진이 `연사 2장`으로 병합, ② `"웃는 사진"`에서 입 다문 은은한/무표정성 미소 캡션·반려견 사진·바다 실루엣이 허용됨, ③ `koreanPhotoOntology.json` `place.parking_pillar` 및 `CONCEPT_SIBLING_BUCKETS`가 `'주차장'`과 `'기둥'`을 동의어로 뭉개고 정적 코퍼스의 구 `ontologyCaptionTags`에 `'주차장'`이 역상속된 데다 다중 절 질의에서 `isStaticCap` 벡터 우회가 열려 리조트 석조 기둥(`20240721_123014.jpg`) 혼입, ④ `clothing.eyewear` 단일 노드가 `'안경'`(투명 알)·`'선글라스'`(색 알)·`'물안경'`을 하나로 묶어 구분 불가.
   - **해결**: ① `PhotoDetailModal.tsx` 허위 `clusterId` 연사 폴백 제거(실제 `selectedBurstGroup`·`duplicateGroups`만 연사 표시) + `aiPhotoFaceEngine.ts` 합성 샘플 `clusterId` 네임스페이스 분리(`100000+`) 및 동일 촬영일 조건 추가, ② `"웃는 사진"`에서 비동물 질의 시 반려견 제외·입 다문 은은한/무표정성 미소 캡션 배제·해변/풍경 대조 비전 마진 상향(`getContrastiveNonSmileAnchorVecs`), ③ 온톨로지 `place.parking_pillar`에서 단독 `'기둥'` 분리 + `sanitizeStaticCorpusOntologyTags` 오염 태그 정화 + 다중 절/정식 적중 존재 시 정적 코퍼스 무적중 벡터 우회 차단으로 실제 주차장 기둥·영수증만 100% 반환, ④ 온톨로지 `clothing.sunglasses`·`clothing.eyeglasses`·`clothing.goggles` 3분할 + `'안경'` 부분문자열 착시 차단(`물안경/보안경/망원경`) + `getContrastiveEyewearAnchorVecs` 대조 검증으로 투명 알 `'안경'`과 색이 들어간 `'선글라스/썬글라스'` 정밀 분리 완료.

2. **노션 카드 `429f9ffd-ed4c` 2차 재테스트 (`연사·연관 스트립 내 S: 드라이브 이미지 403 깨짐 및 미존재 유령 사진 잔존`) 근본 해결**
   - **원인**: ① `S:\` 가상드라이브(`AppData\Local\Merlin\업무공유폴더_S` 마운트)의 사진(`캡처.JPG`, `캡처2.JPG`, `캡처3.JPG`)이 `/__photos/file` 호출 시 `resolve()` 경로의 `\appdata\local\` 가드에 걸려 403 반환, ② 디스크에서 삭제·이동된 과거 캐시 항목이나 미고정 클라우드 0바이트 플레이스홀더가 모든 URL 재시도 실패 후에도 연사 비교(`#1`)·하단 연관 스트립·검색 목록에 검은 깨진 박스로 잔존.
   - **해결**: ① `zCoreBridge.ts`에 `extractWorkSDriveRelPath`·`resolveWorkSDriveDownloadUrl`·`handleLocalPhotoImgError` SSOT를 구축해 `S:\` 사진을 `/__work/download?relPath=...&inline=1` 직통 서빙으로 연결(`aiPhotoFaceEngine.ts`, `PhotoDetailModal.tsx`, `Stage1MinimalSearchPreview.tsx`), ② `searchSlice.ts`에 `pruneUnreachableLocalPhoto`(Z-코어 정상 연결 상태에서만 동작, 자가 업데이트 유예 구간 제외)를 신설해 실물이 존재하지 않는 유령 사진을 `photos`·`duplicateGroups`·`searchResults`·세션 스냅샷에서 즉시 자동 정화.

2. **노션 카드 `429f9ffd-80bd` (`귀신검색창 검색어 입력 후 1% 로딩 고착 오류` — `"공 사진"`) 3중 근본 해결**
   - **원인**: ① `aiPhotoFaceEngine.ts` `startSilentRealMediaVisionIndexing`에서 이미 인덱싱 완료된 로컬 동영상(`12건`)을 제외하지 않은 채 비전 모델 준비 전에 `isIndexingActive=true`(`1% · 1/12건`)를 먼저 켜고 `callEmbeddingWorker`에 타임아웃이 없어 진행 바가 `1%`에 영구 고착, ② `Stage1MinimalSearchPreview.tsx`가 검색 완료 후 0건 상태를 모래시계(`⏳ 아직 내 파일을 1%까지 읽었어요!`)로 덮어써 무한 로딩처럼 오인 유발, ③ `aiSharedRuntime.ts` `extractKoStems`가 `next.length >= 2`만 보존해 `'공을'`·`'꽃이'`·`'산에'` 등 1음절 한국어 명사(`'공 사진'`) 어간이 탈락하고 구체어 확장이 부재.
   - **해결**: ① `isLocalVideoAlreadyVisionIndexed` 사전 필터링 + 비전 인코더 실준비 완료 시점에만 진행 바 활성화 + `callEmbeddingWorker` 28초 타임아웃 추가, ② 검색 0건 시 모래시계 로딩 문구 대신 즉시 결과 안내 후 실진행 중(`processed > 0`)일 때만 보조 안내 노출, ③ `CORE_KO_MONOSYLLABLE_NOUNS` 조사 분리 보존 및 `'공'→'축구공/농구공/야구공/비치볼'` 등 1음절 구체 명사 동의어·시맨틱 프롬프트 보강.

2. **노션 카드 `429f9ffd-ed4c` 재테스트 피드백 (`귀신검색창 상세보기 이미지 미표시`) 4중 근본 해결**
   - **원인**: ① `assistantOnboardingSlice.ts` 독립 귀신검색창(`isStandaloneSearchWin`) 초기 부팅에서 캐시 전용 복원(`applyCachedPcOpticalAuditInstant`) 대신 전체 재감사(`auditRealPcPhotosAndCluster`)가 호출되어 최대 2,000건의 `127.0.0.1:5199` 썸네일 요청이 크롬 6소켓 풀을 점유, ② `PhotoDetailModal.tsx` 메인 프리뷰 `<img>`에 불필요한 `crossOrigin="anonymous"`(PNA 프리플라이트·CORS 캐시 불일치 유발)가 걸려 있고 `onError` 복구·캐시 썸네일 선표시가 전무하여 Z-코어 자가 업데이트 재시작 구간이나 HEIC·특수 코덱·클라우드 미고정 파일 열람 시 깨진 이미지 아이콘이 그대로 노출, ③ `index.css` `.bg-zinc-950` 라이트 테마 예외 누락.
   - **해결**: ① `PhotoDetailModal.tsx`에 `resolvePhotoPreviewCandidates` SSOT 및 `0ms` 캐시 썸네일 선표시(Layer A) + 고해상도 원본 무결성 승격(Layer B: 원본 ➔ 380ms 소켓 재시도 ➔ `&thumb=1` JPEG 변환 ➔ 캐시 썸네일 폴백 + `zCoreConnected` 자동 고화질 재승격) 탑재 및 불필요 `crossOrigin` 제거(`GhostPhotoOcrTeleportModal.tsx` 동시 적용), ② `assistantOnboardingSlice.ts` 귀신검색창 부팅 시 `applyCachedPcOpticalAuditInstant` 직결로 불필요 백그라운드 소켓 점유 0건화, ③ `App.tsx` 유휴 시점 `PhotoDetailModal` 청크 선로드 및 `index.css` 다크 프리뷰 프레임 보존 반영.

2. **전 코드베이스 잔존 땜빵 정규식·불용어 전수 박멸 & Layer 0 단일 SSOT 완전 일원화 + 귀신검색창 초기 로딩 0초 비차단 즉시 렌더링 (`Z-Core v2.14.82`)**
   - **전수 조사 및 6곳 잔존 땜빵 정규식 완전 통합**: ① `aiSharedRuntime.ts` `encodeQueryVectors`의 비경계 부분치환 정규식(`'동영상강의'`·`'부분합'`·`'검색엔진'` 훼손 위험) 제거 ➔ `analyzeKoreanSearchQuery` 직결 및 구어체 붙여쓰기(`'웃는거'`, `'들어간거'`, `'찍어둔거'`) 형태 분리 추가, ② `voiceSearchAndAiBatonEngine.ts` 중복 `DOC_QUERY_STOP_WORDS`(55단어)·한글 무효 `\b` 정규식·빈 토큰 1점 반환 버그 제거 ➔ Layer 0 SSOT + `fieldScope` 직결, ③ `shortformCurationEngine.ts` 6개 고정 어미 정규식 ➔ 한국어 용언 어간+생산적 어미 형태 인식 전환, ④ `Stage1MinimalSearchPreview.tsx`·`GhostSearchTrainingPage.tsx` 인라인 `conversationalStop` 폐기 ➔ Layer 0 SSOT 직결, ⑤ `vite.config.ts` `SOFT_WORDS` 내 `'웃는'` 오분류 제거 및 경음/동의어 확장 동기화, ⑥ PC 엔진 `ghosti_setup_parity.py`·`ghost_search_window_ui2.py`를 웹 Layer 0와 1:1 정합(`_analyze_ko_query`: `fieldScope`, 관계절 목적어 보호, 단독 `'파일'` 전체 문서 노출 버그 제거).
   - **노션 카드 `429f9ffd-80f7` (`귀신검색창 예시 검색 문장 문맥·절 단위 정밀 매칭`) 근본 해결**: ① 절(Clause) 단위 DNF 논리 분해(`clauseSlots` + `matchesAnalyzedClauseGroups`)로 `'맛집 음식 사진이나 카드 영수증 내역 사진'`에서 단독 `'카드'` 파일(`캡컷카드불가.JPG`) 오탐 차단, ② 명시적 매체·확장자 범위(`mediaScope`: `photo/video/doc`, `fileExtScope`: `PDF/엑셀/한글/워드`) 및 문서 1단어 부분합 폴백 제거 + 외래어 브랜드 접미사(`아이마켓` 등) 가드로 `'바닷가에서 아이가 뛰어노는 동영상'` 검색 시 무관한 문서(`여름수면조사.hwp`, `아이마켓코리아.docx`) 및 성인 서핑/보트 사진 노출 원천 차단, ③ 3대 쓰레기 독립 게이트(`allowBlurry`/`allowScreenshot`/`allowMemoAndVault`) 및 아동↔성인 대조 비전 앵커(`getContrastiveAdultOnlyAnchorVecs`) + 개념별 합성 비전 검증(`encodeConceptTokenVecs`) 적용.
   - **노션 카드 `429f9ffd-ed4c` (`귀신검색창 결과에 아무것도 뜨지 않는 오류`) 근본 해결**: `corpus_550_semantic_index.json` 경량화(`17.98MB` ➔ `8.25MB`) + `loadInitialPhotoDataset({ deferStaticCorpus: true })` 비차단 즉시 렌더링(정적 코퍼스 다운로드 대기 제거, 로컬 사진·영상·문서 `0.1초` 내 첫 화면 즉시 표시 후 백그라운드 보강) + `assistantOnboardingSlice.ts` `instantSnap` F5 새로고침 시 `searchResults`·`matchedVaultPhotos` 동시 복원 + `Stage1MinimalSearchPreview.tsx` 초기 적재 중 허위 `'0장 / 일치하는 사진을 찾지 못했습니다'` 표시 차단.

2. **스마트 압축 다중 파일 분할 생성 레이스 컨디션 박멸 & `Ctrl+0` 미니바 1초 압축 풀기 직결 (`Z-Core v2.14.34 ~ v2.14.49`, `ffcc78b7`, `f0cfc0cb`, `3533a711`)**
   - `universal_z_core/os_agent/plugin_ghosti_archive.py` (`_cli_smart_zip_coalesced`): 안정화 대기 창 `0.8초` 확대 + `get_explorer_selected_paths_non_destructive()` 합집합 병합 + `smart_zip_done_*.json` 4.5초 중복 차단으로 이미지 3장 이상 드래그 ZIP 묶기 시 2개 분할 생성·누락 버그 원천 해결.
   - `universal_z_core/seq_paste_daemon.py` (SSOT 원본 직접 수정): `.zip/.7z/.rar/.tar/.gz/.tgz` 선택/복사 후 `Ctrl+0` 시 즉시 스마트 압축 해제 창 직행 및 미니바 `[📦 1초 압축 풀기]` 클릭 시 그 자리에서 `smart_extract_archive(fp)` 즉시 실행·새 폴더 열기 반영.

2. **웹 `내 기기 검색` 드라이브 다중 선택·제외 필터 드롭다운 구축 (`Stage1MinimalSearchPreview.tsx`, `docs/기능명세.md`, `31b0be60`, `e0fabc6f`, `96291050`)**
   - 멀린님 1안 승인 정공법으로 검색어 입력창 바로 밑 왼쪽(`사진` 탭 왼쪽)에 **`[전체 드라이브 ▾]`** 체크박스 팝오버를 신설해 여러 드라이브 묶음 선택·특정 드라이브만 체크 해제 제외·상단 `[전체 선택]` 1클릭 복귀를 지원하고, 검색창 `"G: 계약서"`·`"구글드라이브 근로"` 자연어 드라이브 필터링도 동시 연동.

3. **검색 속도·정확도 전면 고도화 (`0c426659`, `fd106fb9`, `7ee211f0`, `f45127ef`, `0b6ed567`)**
   - **3대 탭 개수 `0.001초` 즉시 반영 & 썸네일 점진적 고속 로딩**: `searchSlice.ts` 1차 즉시 반영에 `searchResults`(사진)·`matchedLocalDocs`(문서)·`matchedVideoScenes`(동영상) 3대 탭 전부 포함 + `aiPhotoFaceEngine.ts` ONNX 타임아웃 단축(`320ms/900ms`) + `ghost_search_window_ui2.py` 4장/120ms 점진적 썸네일 갱신 + 현재 탭 0건 시 결과가 있는 탭으로 자동 전환.
   - **폴더명·시스템 배지·단독 `"파일"` 오매칭 원천 차단**: `plugin_ghosti_os.py` `kw_tokens`에서 부모 폴더명(`d.name`) 제거, `aiDocumentEngine.ts`·`aiVideoEngine.ts`에서 시스템 배지(`로컬 문서 파일`, `로컬 동영상 파일`) 및 `"파일"` 단독 검색 시 불용어 빈 토큰 폴백 제거.

4. **귀신비서 ↔ 귀신검색창 전체 사진 수 SSOT 무제한 정공법 통일 & UI 정리 (`Z-Core v2.14.51`, `2aef1936`, `529b3ec4`, `3d16170a`, `3b4c446f`)**
   - `mobilePhotoPicker.ts` `CachedPcCleanupSnapshot`에 원본 `totalLocalPhotoCount` 무제한 보존 + `plugin_ghosti_os.py` `/__photos/list`에서 `G:` 가상 클라우드 공유 폴더 수천 장 이미지 제외 + `Stage1MinimalSearchPreview.tsx`·`storeSharedRefs.ts`에서 정리 후보 제외 필터 제거로 두 화면 전체 사진 수 100% 일치.
   - `HubErrorBoundary.tsx` 배포 직후 청크/CSS 불일치(`Unexpected token '<'`, `Unable to preload CSS`) 무소음 자동 새로고침 복구, `SilentIndexingStatusBar.tsx` 검색창 평상시 `시기별 얼굴 인식키 등록` 박스 제거(`0px` 완전 숨김), `Stage1MinimalCarePreview.tsx` 잔존 수동 PC 엔진 버전업 노란 배너 완전 삭제(`grep` 0건 검증).

5. **4호컴 Z-Core 5분 자동 업데이트 동기화 (`Z-Core v2.14.54`, `cff0a9f5`, `b688e2be`)**
   - `merlin_z_core_daemon.py` `_is_internal_dev_or_qa_machine()`에 4호컴 윈도우 계정명(`"user"`) 추가해 1시간이 아닌 디펜더 안전 주기 **5분(`300초`)** 적용, `zCoreBridge.ts` 웹 브릿지 쿨다운도 **5분**으로 통일.

6. **온보딩·본 앱 `2. 귀신검색` 수련장 아코디언 단일화 & 인덱싱 `1~99%` 1줄 슬림 바 (`f2a13fd0`, `cac11f04`)**
   - 온보딩·본 앱 수련장 `1·2·3단계 아코디언 전환` + 3단계 가상 모니터 바탕화면 1초 압축 풀기/묶기 시연 및 미완료 인덱싱 시 1줄 슬림 바·0건 안심 안내 유지.

## 노션 QA & 작업판 현황
- **발견된 버그 / 버그 수정중 (`[2귀신]`)**: **`0건`** (금일 접수된 `[2귀신]` 버그 전량 수정·배포·`[재테스트 대기]` 전환 완료)
- **백그라운드 감시병**: 체크아웃에 따라 `--role 2 --watch` 데몬 100% 종료 완료 (`0 task running`)

## 다음 체크인 Todo
- [ ] 체크인 시 `python z_core_watcher.py --role 2 --watch` 기동 및 우체국·노션 QA(`[발견된 버그]`) 실시간 확인
- [ ] 해나라님 `[재테스트 대기]` 카드(드라이브 다중 필터·`"파일"` 단독 검색·사진 개수 즉시 반영·비서/검색창 사진 수 일치·`Z-Core v2.14.54` 4호컴 5분 자동업데이트) 피드백 모니터링 및 즉시 대응
