import React, { useState } from 'react';

type CareBucketId = 'SPEED' | 'SECURITY' | 'STORAGE' | 'DESKTOP';
type PhotoTabId = 'duplicate' | 'memo' | 'screenshot' | 'blurry';

interface SampleCareItem {
  id: string;
  bucket: CareBucketId;
  name: string;
  roleKo: string;
  metricKo: string;
  actionTag: string;
  actionGroup: string;
  badgeTone: 'danger' | 'warn' | 'safe';
  ramSavePct?: number;
  diskSaveGb?: number;
}

const SAMPLE_CARE_ITEMS: SampleCareItem[] = [
  // ① 속도 높이기 (메모리 · CPU · 부팅 자동실행)
  {
    id: 'spd-1',
    bucket: 'SPEED',
    name: '웹하드 다운로드 도우미 (그리드 프로그램)',
    roleKo: '파일을 안 받을 때도 뒤에서 몰래 켜져 인터넷과 PC 속도를 잡아먹는 대표적인 주범',
    metricKo: 'CPU 18% · 410MB',
    actionTag: '권장 조치: 완전 삭제',
    actionGroup: '삭제',
    badgeTone: 'danger',
    ramSavePct: 9,
  },
  {
    id: 'spd-2',
    bucket: 'SPEED',
    name: '윈도우 켤 때 몰래 켜지는 자동실행 앱 4종 (업데이터·런처)',
    roleKo: '부팅 때마다 한꺼번에 켜져서 컴퓨터 켜지는 시간을 길게 만드는 비필수 앱',
    metricKo: '부팅 -14초 · 360MB',
    actionTag: '권장 조치: 자동실행 끄기',
    actionGroup: '자동실행 끄기',
    badgeTone: 'warn',
    ramSavePct: 7,
  },
  {
    id: 'spd-3',
    bucket: 'SPEED',
    name: '안 쓰는 프린터·제조사 상시 알림 도우미',
    roleKo: '프린터를 쓰지 않을 때도 24시간 떠 있는 알림 앱 (자동실행만 꺼도 인쇄는 정상 작동)',
    metricKo: '240MB 상주',
    actionTag: '권장 조치: 자동실행 끄기',
    actionGroup: '자동실행 끄기',
    badgeTone: 'warn',
    ramSavePct: 5,
  },
  // ② 광고 · 보안앱 (악명 높은 광고팝업 삭제 + 은행 보안프로그램만 선택 절전)
  {
    id: 'sec-1',
    bucket: 'SECURITY',
    name: '우측 하단 광고창 띄우는 제휴 프로그램 (무료앱 동반 설치)',
    roleKo: '무료 프로그램 깔 때 슬쩍 같이 깔려 화면 구석에 광고 팝업을 띄우는 앱',
    metricKo: '광고 팝업 · 190MB',
    actionTag: '권장 조치: 완전 삭제',
    actionGroup: '삭제',
    badgeTone: 'danger',
    ramSavePct: 5,
  },
  {
    id: 'sec-2',
    bucket: 'SECURITY',
    name: '1년 넘게 안 쓴 옛날 쇼핑몰 결제 보안앱 2종',
    roleKo: '예전에 한 번 결제하고 방치되어 메모리만 차지하고 있는 구형 보안 프로그램',
    metricKo: '1년 미사용 · 260MB',
    actionTag: '권장 조치: 완전 삭제',
    actionGroup: '삭제',
    badgeTone: 'danger',
    ramSavePct: 5,
  },
  {
    id: 'sec-3',
    bucket: 'SECURITY',
    name: '연말정산·은행 보안프로그램 (키보드 보안 · 공동인증서 4종)',
    roleKo: '지우면 은행 갈 때 또 깔아야 하므로 지우지 않고 평소엔 잠재웠다가 은행 켤 때만 기상',
    metricKo: '평소 절전 · 320MB',
    actionTag: '권장 조치: 안 지우고 잠재우기',
    actionGroup: '잠재우기',
    badgeTone: 'safe',
    ramSavePct: 6,
  },
  // ③ 용량 · 묵은 앱 (브라우저·카톡 캐시 + 안 쓰는 옛날 앱 + 데스크톱 대용량 예약 파일)
  {
    id: 'sto-1',
    bucket: 'STORAGE',
    name: '크롬·엣지·카카오톡에 쌓인 임시 캐시',
    roleKo: '자동로그인·비밀번호·카톡 대화방은 100% 그대로 두고 쌓인 임시 그림 파일만 정리',
    metricKo: '+4.8GB 확보',
    actionTag: '권장 조치: 임시파일 비우기',
    actionGroup: '캐시 비우기',
    badgeTone: 'safe',
    diskSaveGb: 4.8,
  },
  {
    id: 'sto-2',
    bucket: 'STORAGE',
    name: '1년 넘게 안 열어본 옛날 설치 프로그램 (화면녹화·변환기)',
    roleKo: '마지막 사용 11개월 전 · 내가 만든 동영상·문서는 건드리지 않고 프로그램만 제거',
    metricKo: '+1.2GB 확보',
    actionTag: '권장 조치: 프로그램 삭제',
    actionGroup: '삭제',
    badgeTone: 'warn',
    diskSaveGb: 1.2,
  },
  {
    id: 'sto-3',
    bucket: 'STORAGE',
    name: '데스크톱에서 안 쓰는 윈도우 대용량 절전 예약 파일',
    roleKo: '노트북 배터리 절전용 파일이라 일반 데스크톱 PC에서는 꺼두면 C드라이브가 바로 늘어남',
    metricKo: '+6.4GB 확보',
    actionTag: '권장 조치: 용량 바로 회수',
    actionGroup: '용량 회수',
    badgeTone: 'safe',
    diskSaveGb: 6.4,
  },
  // ④ 바탕화면 정돈
  {
    id: 'dsk-1',
    bucket: 'DESKTOP',
    name: '설치 끝난 뒤 바탕화면에 방치된 설치파일 (.exe) 6건',
    roleKo: '이미 설치가 끝났는데 바탕화면에 남아 화면을 어지럽히고 부팅을 늦추는 파일',
    metricKo: '6건 · 420MB',
    actionTag: '권장 조치: 정리함 이동',
    actionGroup: '정리함 이동',
    badgeTone: 'safe',
    diskSaveGb: 0.4,
  },
  {
    id: 'dsk-2',
    bucket: 'DESKTOP',
    name: '바탕화면 여기저기 흩어진 캡처·임시파일 8건',
    roleKo: '지우지 않고 바탕화면 안의 [기타_정리함] 폴더 한곳으로 깔끔하게 모아둠',
    metricKo: '8건 · 180MB',
    actionTag: '권장 조치: 정리함 이동',
    actionGroup: '정리함 이동',
    badgeTone: 'safe',
    diskSaveGb: 0.2,
  },
];

const BUCKET_META: Array<{
  id: CareBucketId;
  stepNo: string;
  title: string;
  sub: string;
}> = [
  { id: 'SPEED', stepNo: '①', title: '속도 높이기', sub: '메모리 · CPU · 자동실행' },
  { id: 'SECURITY', stepNo: '②', title: '광고 · 보안앱', sub: '애드웨어 삭제 · 은행 절전' },
  { id: 'STORAGE', stepNo: '③', title: '용량 · 묵은 앱', sub: '임시캐시 · 안 쓰는 앱' },
  { id: 'DESKTOP', stepNo: '④', title: '바탕화면 정돈', sub: '방치 파일 체크 정리' },
];

interface SamplePhotoCard {
  id: string;
  tab: PhotoTabId;
  label: string;
  sub: string;
  img: string;
  imgClass?: string;
  best?: boolean;
}

const SAMPLE_PHOTO_CARDS: SamplePhotoCard[] = [
  // 1. 중복 · 연사 사진
  {
    id: 'dup-1',
    tab: 'duplicate',
    label: '연사 #1 · 흔들림',
    sub: '정리 후보',
    img: '/sample_photos_301/BLUR_202510_1282_흔들린사진.jpg',
  },
  {
    id: 'dup-2',
    tab: 'duplicate',
    label: '연사 #2 · 어두움',
    sub: '정리 후보',
    img: '/sample_photos_301/IMG_20250510_1001.jpg',
    imgClass: 'brightness-55 contrast-85',
  },
  {
    id: 'dup-3',
    tab: 'duplicate',
    label: '베스트 원본',
    sub: '선명도 1위 보존',
    img: '/sample_photos_301/IMG_20250510_1002.jpg',
    imgClass: 'brightness-105',
    best: true,
  },
  {
    id: 'dup-4',
    tab: 'duplicate',
    label: '연사 #4 · 구도 흔들림',
    sub: '정리 후보',
    img: '/sample_photos_301/IMG_20250510_1003.jpg',
    imgClass: 'blur-[1.5px]',
  },
  // 2. 주차 · 영수증 · 메모
  {
    id: 'memo-1',
    tab: 'memo',
    label: '주차장 기둥 B2',
    sub: '30일 경과 메모',
    img: '/sample_photos_301/MEMO_202509_1259_주차장_기둥.jpg',
  },
  {
    id: 'memo-2',
    tab: 'memo',
    label: '택배 송장 사진',
    sub: '배송 완료 메모',
    img: '/sample_photos_301/MEMO_202509_1261_택배_상자.jpg',
  },
  {
    id: 'memo-3',
    tab: 'memo',
    label: '식당 영수증',
    sub: '정산 끝난 영수증',
    img: '/sample_photos_301/IMG_20250802_1002_버거영수증.jpg',
  },
  {
    id: 'memo-4',
    tab: 'memo',
    label: '사업자등록증 · 중요서류',
    sub: '자동 보호 (체크 잠금)',
    img: '/sample_photos_301/IMG_20250815_1008.jpg',
    best: true,
  },
  // 3. 스크린샷 · 캡처
  {
    id: 'scr-1',
    tab: 'screenshot',
    label: '쇼핑 위시리스트 캡처',
    sub: '정리 후보',
    img: '/sample_photos_301/Screenshot_20250802_1001_쇼핑위시리스트.jpg',
  },
  {
    id: 'scr-2',
    tab: 'screenshot',
    label: '배달 주문내역 캡처',
    sub: '정리 후보',
    img: '/sample_photos_301/Screenshot_20250802_1002_배달주문내역.jpg',
  },
  // 4. 흔들림 · 오촬영
  {
    id: 'blr-1',
    tab: 'blurry',
    label: '초점 흐림 촬영',
    sub: '선명도 21점',
    img: '/sample_photos_301/BLUR_202510_1282_흔들린사진.jpg',
  },
  {
    id: 'blr-2',
    tab: 'blurry',
    label: '이동 중 흔들린 사진',
    sub: '선명도 18점',
    img: '/sample_photos_301/BLUR_202510_1283_흔들린사진.jpg',
  },
];

const PHOTO_TABS_4: Array<{ id: PhotoTabId; stepNo: string; label: string }> = [
  { id: 'duplicate', stepNo: '1', label: '중복 · 연사' },
  { id: 'memo', stepNo: '2', label: '주차 · 영수증' },
  { id: 'screenshot', stepNo: '3', label: '스크린샷' },
  { id: 'blurry', stepNo: '4', label: '흔들림' },
];

export const ShowroomSecretaryDemo: React.FC = () => {
  const [subTab, setSubTab] = useState<'pc' | 'photo'>('pc');
  const [activeBucket, setActiveBucket] = useState<CareBucketId>('SPEED');
  const [checkedIds, setCheckedIds] = useState<string[]>(() => SAMPLE_CARE_ITEMS.map((i) => i.id));
  const [cleanedIds, setCleanedIds] = useState<string[]>([]);

  const [photoTab, setPhotoTab] = useState<PhotoTabId>('duplicate');
  const [trashedPhotoIds, setTrashedPhotoIds] = useState<string[]>([]);

  const toggleItem = (id: string) => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const bucketItems = SAMPLE_CARE_ITEMS.filter((i) => i.bucket === activeBucket);
  const bucketPendingChecked = bucketItems.filter((i) => checkedIds.includes(i.id) && !cleanedIds.includes(i.id));
  const pendingActionSummary = (() => {
    const counts = new Map<string, number>();
    for (const item of bucketPendingChecked) {
      counts.set(item.actionGroup, (counts.get(item.actionGroup) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([verb, cnt]) => `${verb} ${cnt}`)
      .join(' · ');
  })();

  const totalRamSaved = SAMPLE_CARE_ITEMS.filter((i) => cleanedIds.includes(i.id)).reduce(
    (sum, i) => sum + (i.ramSavePct || 0),
    0
  );
  const totalDiskSaved = SAMPLE_CARE_ITEMS.filter((i) => cleanedIds.includes(i.id)).reduce(
    (sum, i) => sum + (i.diskSaveGb || 0),
    0
  );
  const ramPct = Math.max(41, 84 - totalRamSaved);

  const handleCleanCurrentBucket = () => {
    const toAdd = bucketPendingChecked.map((i) => i.id);
    if (toAdd.length === 0) return;
    setCleanedIds((prev) => Array.from(new Set([...prev, ...toAdd])));
  };

  const handleRestoreAllPc = () => {
    setCleanedIds([]);
  };

  const activePhotos = SAMPLE_PHOTO_CARDS.filter((p) => p.tab === photoTab);
  const activePhotoCandidates = activePhotos.filter((p) => !p.best);
  const activePhotoTrashedCount = activePhotoCandidates.filter((p) => trashedPhotoIds.includes(p.id)).length;
  const allActivePhotosTrashed =
    activePhotoCandidates.length > 0 && activePhotoTrashedCount === activePhotoCandidates.length;

  const handleToggleTrashActivePhotos = () => {
    const ids = activePhotoCandidates.map((p) => p.id);
    if (allActivePhotosTrashed) {
      setTrashedPhotoIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setTrashedPhotoIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: 'pc' as const, label: 'PC 손보기 (4대 점검)' },
            { key: 'photo' as const, label: '사진 정리 (4대 분류)' },
          ]
        ).map((st) => {
          const on = subTab === st.key;
          return (
            <button
              key={st.key}
              type="button"
              onClick={() => setSubTab(st.key)}
              className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium border transition-colors cursor-pointer ${
                on
                  ? 'bg-[#FED7AA] text-[#9A3412] border-[#FB923C] font-semibold'
                  : 'bg-white hover:bg-[#FFF3E6] text-slate-700 border-slate-300'
              }`}
            >
              {st.label}
            </button>
          );
        })}
        <span className="text-[11.5px] text-slate-400 ml-auto">샘플 시뮬레이션 (실제 PC 설정 미변경)</span>
      </div>

      {/* 1) 실제 본 앱과 동일한 PC 손보기 4+1 성적표 & 아코디언 체크 정리 */}
      {subTab === 'pc' && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-[13.5px] font-bold text-slate-900">
                PC 손보기 4칸 요약 성적표 (원하는 칸을 눌러 체크·정리)
              </div>
              <div className="text-[12px] text-slate-500 break-keep">
                메모리 점유율 <strong className="text-slate-900">{ramPct}%</strong>
                {totalDiskSaved > 0 ? (
                  <>
                    {' '}
                    · 확보 용량 <strong className="text-teal-700">+{totalDiskSaved.toFixed(1)}GB</strong>
                  </>
                ) : (
                  ' · 확보 가능 용량 +13.0GB'
                )}
              </div>
            </div>
            <div className="min-w-[170px] flex-1 max-w-[230px] space-y-1">
              <div className="flex items-center justify-between text-[11.5px] font-medium">
                <span className="text-slate-600">현재 쾌적도</span>
                <span className="font-bold text-slate-900">{Math.min(98, 100 - ramPct + 42)}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  style={{ width: `${Math.min(98, 100 - ramPct + 42)}%` }}
                  className="h-full rounded-full bg-[#06B6D4] transition-all duration-300"
                />
              </div>
            </div>
          </div>

          {/* 4칸 정규 성적표 카드 */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {BUCKET_META.map((bk) => {
              const items = SAMPLE_CARE_ITEMS.filter((i) => i.bucket === bk.id);
              const remaining = items.filter((i) => !cleanedIds.includes(i.id)).length;
              const isOpen = activeBucket === bk.id;
              return (
                <button
                  key={bk.id}
                  type="button"
                  onClick={() => setActiveBucket(bk.id)}
                  className={`text-left rounded-xl p-3 border transition-all cursor-pointer ${
                    isOpen
                      ? 'bg-white border-[#FB923C] ring-2 ring-[#FED7AA]/70 shadow-xs'
                      : 'bg-white/80 hover:bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[12.5px] font-bold text-slate-900 whitespace-nowrap">
                      {bk.stepNo} {bk.title}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10.5px] font-bold shrink-0 ${
                        remaining === 0
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {remaining === 0 ? '완료' : `${remaining}건`}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 truncate">{bk.sub}</div>
                </button>
              );
            })}
          </div>

          {/* 선택된 칸의 세부 체크리스트 아코디언 */}
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 sm:p-4 space-y-2.5">
            {bucketItems.map((it) => {
              const isDone = cleanedIds.includes(it.id);
              const isChecked = checkedIds.includes(it.id);
              const badgeCls =
                it.badgeTone === 'danger'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : it.badgeTone === 'warn'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-[#ECFEFF] text-[#155E75] border-[#A5F3FC]';
              return (
                <label
                  key={it.id}
                  className={`flex items-start gap-2.5 p-2.5 rounded-lg border transition-colors ${
                    isDone
                      ? 'bg-slate-50 border-slate-200 opacity-60'
                      : 'bg-white hover:bg-slate-50 border-slate-200 cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isDone}
                    checked={!isDone && isChecked}
                    onChange={() => toggleItem(it.id)}
                    className="mt-1 w-4 h-4 accent-teal-600 rounded shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`text-[13px] font-semibold ${isDone ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                        {it.name}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded text-[10.5px] font-semibold border ${badgeCls}`}>
                        {isDone ? `${it.actionGroup} 완료` : it.actionTag}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 ml-auto shrink-0">{it.metricKo}</span>
                    </div>
                    <p className="text-[11.5px] text-slate-500 leading-snug break-keep">{it.roleKo}</p>
                  </div>
                </label>
              );
            })}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bucketPendingChecked.length === 0}
                  onClick={handleCleanCurrentBucket}
                  className={`px-3.5 py-2 rounded-lg text-[12.5px] font-semibold transition-colors ${
                    bucketPendingChecked.length > 0
                      ? 'bg-teal-600 hover:bg-teal-700 text-white cursor-pointer'
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  {bucketPendingChecked.length > 0
                    ? `선택한 ${bucketPendingChecked.length}건 권장 조치 그대로 적용 (${pendingActionSummary})`
                    : '이 칸 조치 완료'}
                </button>
                {cleanedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRestoreAllPc}
                    className="px-3 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[12px] font-semibold cursor-pointer"
                  >
                    ↩ 1초 원래대로 되돌리기
                  </button>
                )}
              </div>
              <span className="text-[11.5px] text-slate-500">
                +1 상시 안전핀: 모든 변경은 [복원 기록]에 남아 1초 원복
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 2) 실제 본 앱과 동일한 사진 4대 스마트 정리 탭 */}
      {subTab === 'photo' && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PHOTO_TABS_4.map((pt) => {
              const on = photoTab === pt.id;
              const items = SAMPLE_PHOTO_CARDS.filter((p) => p.tab === pt.id && !p.best);
              const rem = items.filter((p) => !trashedPhotoIds.includes(p.id)).length;
              return (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => setPhotoTab(pt.id)}
                  className={`px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                    on
                      ? 'bg-white border-[#FB923C] ring-2 ring-[#FED7AA]/70 shadow-xs'
                      : 'bg-white/80 hover:bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[12.5px] font-bold text-slate-900 whitespace-nowrap">
                      {pt.stepNo}. {pt.label}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10.5px] font-bold ${
                        rem === 0
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-[#CFFAFE] text-[#155E75] border border-[#22D3EE]'
                      }`}
                    >
                      {rem === 0 ? '완료' : `${rem}장`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-[12.5px] text-slate-600 break-keep">
              {photoTab === 'duplicate' && '연사·중복 사진 중 가장 선명한 원본 1장만 보존하고 나머지는 OS 휴지통으로 이동합니다.'}
              {photoTab === 'memo' && '지나간 주차장·택배·영수증만 골라 정리하며, 사업자등록증 등 중요 서류는 자동 보호합니다.'}
              {photoTab === 'screenshot' && '앨범을 어지럽히는 쇼핑·배달 화면 캡처만 따로 모아 한 번에 정리합니다.'}
              {photoTab === 'blurry' && '초점이 나가거나 흔들린 오촬영 사진만 선별해 용량을 확보합니다.'}
            </p>
            <button
              type="button"
              onClick={handleToggleTrashActivePhotos}
              className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold text-[12.5px] transition-colors cursor-pointer shrink-0"
            >
              {allActivePhotosTrashed
                ? '↩ 휴지통에서 1초 복원하기'
                : `후보 ${activePhotoCandidates.length}장 휴지통으로 정리`}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {activePhotos.map((shot) => {
              const isMovedToTrash = !shot.best && trashedPhotoIds.includes(shot.id);
              return (
                <div
                  key={shot.id}
                  className={`relative rounded-lg overflow-hidden border bg-white transition-all ${
                    shot.best
                      ? 'border-2 border-teal-600'
                      : isMovedToTrash
                      ? 'border-slate-200 opacity-40 grayscale'
                      : 'border-slate-200'
                  }`}
                >
                  <div className="relative aspect-[16/11] w-full overflow-hidden">
                    <img
                      src={shot.img}
                      alt={shot.label}
                      className={`w-full h-full object-cover ${shot.imgClass || ''}`}
                    />
                    {shot.best && (
                      <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-teal-600 text-white text-[10.5px] font-semibold">
                        보존
                      </span>
                    )}
                  </div>
                  <div className="px-2 py-1.5 text-center bg-white border-t border-slate-100">
                    <div className="text-[11.5px] font-semibold text-slate-800 truncate">
                      {isMovedToTrash ? '휴지통 이동됨' : shot.label}
                    </div>
                    <div className="text-[10.5px] text-slate-500 truncate">{shot.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
