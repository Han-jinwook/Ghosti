import React, { useState } from 'react';

type CareBucketId = 'SPEED' | 'SECURITY' | 'STORAGE' | 'DESKTOP';
type PhotoTabId = 'duplicate' | 'memo' | 'screenshot' | 'blurry';

interface ActionOption {
  value: string;
  label: string;
  shortVerb: string;
  tone: 'danger' | 'warn' | 'safe';
}

interface SampleCareItem {
  id: string;
  bucket: CareBucketId;
  programName: string;
  roleKo: string;
  metricKo: string;
  defaultAction: string;
  options: ActionOption[];
  ramSavePct?: number;
  diskSaveGb?: number;
}

const SAMPLE_CARE_ITEMS: SampleCareItem[] = [
  // ① 속도 높이기 (메모리 · CPU · 부팅 자동실행)
  {
    id: 'spd-1',
    bucket: 'SPEED',
    programName: 'OO웹하드 전송 도우미 (그리드)',
    roleKo: '파일을 안 받을 때도 뒤에서 몰래 켜져 인터넷과 PC 속도를 잡아먹는 대표적인 주범',
    metricKo: 'CPU 18% · 410MB',
    defaultAction: 'delete',
    options: [
      { value: 'delete', label: '완전 삭제 (권장)', shortVerb: '완전 삭제', tone: 'danger' },
      { value: 'disable', label: '자동실행만 끄기', shortVerb: '자동실행 끄기', tone: 'warn' },
    ],
    ramSavePct: 9,
  },
  {
    id: 'spd-2',
    bucket: 'SPEED',
    programName: 'Adobe · 게임런처 자동 업데이터',
    roleKo: '윈도우를 켤 때마다 자동으로 실행되어 부팅 시간을 길게 만드는 비필수 업데이터',
    metricKo: '부팅 -14초 · 360MB',
    defaultAction: 'disable',
    options: [
      { value: 'disable', label: '자동실행 끄기 (권장)', shortVerb: '자동실행 끄기', tone: 'warn' },
      { value: 'delete', label: '완전 삭제', shortVerb: '완전 삭제', tone: 'danger' },
    ],
    ramSavePct: 7,
  },
  {
    id: 'spd-3',
    bucket: 'SPEED',
    programName: 'HP 프린터 상태 알림 도우미',
    roleKo: '인쇄하지 않을 때도 24시간 상주하는 알림 앱 (자동실행만 꺼도 인쇄는 정상 작동)',
    metricKo: '240MB 상주',
    defaultAction: 'disable',
    options: [
      { value: 'disable', label: '자동실행 끄기 (권장)', shortVerb: '자동실행 끄기', tone: 'warn' },
      { value: 'delete', label: '완전 삭제', shortVerb: '완전 삭제', tone: 'danger' },
    ],
    ramSavePct: 5,
  },
  // ② 광고 · 보안앱 (악명 높은 광고팝업 삭제 + 은행 보안프로그램만 선택 절전/삭제)
  {
    id: 'sec-1',
    bucket: 'SECURITY',
    programName: '무료앱 동반 쇼핑 알림 팝업 (AdHelper)',
    roleKo: '무료 프로그램 깔 때 슬쩍 같이 깔려 화면 우측 하단에 광고 팝업을 띄우는 앱',
    metricKo: '광고 팝업 · 190MB',
    defaultAction: 'delete',
    options: [
      { value: 'delete', label: '완전 삭제 (권장)', shortVerb: '완전 삭제', tone: 'danger' },
      { value: 'disable', label: '자동실행만 끄기', shortVerb: '자동실행 끄기', tone: 'warn' },
    ],
    ramSavePct: 5,
  },
  {
    id: 'sec-2',
    bucket: 'SECURITY',
    programName: '구형 쇼핑몰 결제 플러그인 (1년 미사용)',
    roleKo: '예전에 한 번 결제하고 1년 넘게 쓰지 않아 메모리만 차지하고 있는 구형 보안앱',
    metricKo: '1년 미사용 · 260MB',
    defaultAction: 'delete',
    options: [
      { value: 'delete', label: '완전 삭제 (권장)', shortVerb: '완전 삭제', tone: 'danger' },
      { value: 'sleep', label: '안 지우고 잠재우기', shortVerb: '잠재우기', tone: 'safe' },
    ],
    ramSavePct: 5,
  },
  {
    id: 'sec-3',
    bucket: 'SECURITY',
    programName: 'OO은행 키보드 보안 · 공동인증서 모듈',
    roleKo: '지우면 은행 갈 때 또 깔아야 하므로 평소엔 잠재웠다가 은행 켤 때만 자동 기상',
    metricKo: '평소 절전 · 320MB',
    defaultAction: 'sleep',
    options: [
      { value: 'sleep', label: '안 지우고 잠재우기 (권장)', shortVerb: '잠재우기', tone: 'safe' },
      { value: 'delete', label: '완전 삭제', shortVerb: '완전 삭제', tone: 'danger' },
    ],
    ramSavePct: 6,
  },
  // ③ 용량 · 묵은 앱 (브라우저·카톡 캐시 + 안 쓰는 옛날 앱 + 데스크톱 대용량 예약 파일)
  {
    id: 'sto-1',
    bucket: 'STORAGE',
    programName: '크롬 · 엣지 · 카카오톡 임시 캐시',
    roleKo: '자동로그인·비밀번호·카톡 대화방은 100% 그대로 두고 쌓인 임시 그림 파일만 정리',
    metricKo: '+4.8GB 확보',
    defaultAction: 'clean_cache',
    options: [
      { value: 'clean_cache', label: '임시파일만 비우기 (권장)', shortVerb: '캐시 비우기', tone: 'safe' },
      { value: 'browser_only', label: '브라우저 캐시만 비우기 (카톡 제외)', shortVerb: '브라우저만 비우기', tone: 'warn' },
      { value: 'keep', label: '건드리지 않고 유지', shortVerb: '그대로 유지', tone: 'safe' },
    ],
    diskSaveGb: 4.8,
  },
  {
    id: 'sto-2',
    bucket: 'STORAGE',
    programName: 'oCam 화면 녹화기 (마지막 사용 11개월 전)',
    roleKo: '내가 녹화해 둔 동영상 파일은 건드리지 않고 안 쓰는 프로그램만 깔끔하게 제거',
    metricKo: '+1.2GB 확보',
    defaultAction: 'delete',
    options: [
      { value: 'delete', label: '완전 삭제 (권장)', shortVerb: '완전 삭제', tone: 'danger' },
      { value: 'disable', label: '자동실행만 끄기', shortVerb: '자동실행 끄기', tone: 'warn' },
    ],
    diskSaveGb: 1.2,
  },
  {
    id: 'sto-3',
    bucket: 'STORAGE',
    programName: '윈도우 최대절전 예약 파일 (데스크톱 미사용)',
    roleKo: '노트북 배터리 절전용 파일이라 일반 데스크톱 PC에서는 꺼두면 C드라이브가 바로 늘어남',
    metricKo: '+6.4GB 확보',
    defaultAction: 'reclaim',
    options: [
      { value: 'reclaim', label: '용량 바로 회수 (권장)', shortVerb: '용량 회수', tone: 'safe' },
      { value: 'shrink_half', label: '절반만 줄이기 (+3.2GB)', shortVerb: '절반 축소', tone: 'warn' },
      { value: 'keep', label: '끄지 않고 그대로 유지', shortVerb: '그대로 유지', tone: 'safe' },
    ],
    diskSaveGb: 6.4,
  },
  // ④ 바탕화면 정돈
  {
    id: 'dsk-1',
    bucket: 'DESKTOP',
    programName: '바탕화면 방치 설치파일 (Setup_*.exe 등 6건)',
    roleKo: '설치가 끝난 뒤 바탕화면에 남은 파일을 지우지 않고 바탕화면 내 [기타_정리함] 폴더로 모음',
    metricKo: '6건 · 420MB',
    defaultAction: 'move',
    options: [
      { value: 'move', label: '기타_정리함 이동 (권장)', shortVerb: '기타_정리함 이동', tone: 'safe' },
      { value: 'trash', label: '휴지통으로 보내기', shortVerb: '휴지통 이동', tone: 'warn' },
    ],
    diskSaveGb: 0.4,
  },
  {
    id: 'dsk-2',
    bucket: 'DESKTOP',
    programName: '바탕화면 캡처·임시파일 (화면캡처_*.png 등 8건)',
    roleKo: '지우지 않고 바탕화면 내 [기타_정리함] 폴더 한곳으로 깔끔하게 모아둠',
    metricKo: '8건 · 180MB',
    defaultAction: 'move',
    options: [
      { value: 'move', label: '기타_정리함 이동 (권장)', shortVerb: '기타_정리함 이동', tone: 'safe' },
      { value: 'trash', label: '휴지통으로 보내기', shortVerb: '휴지통 이동', tone: 'warn' },
    ],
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
  { id: 'SECURITY', stepNo: '②', title: '광고 · 보안앱', sub: '광고팝업 삭제 · 은행 절전' },
  { id: 'STORAGE', stepNo: '③', title: '용량 · 묵은 앱', sub: '임시캐시 · 안 쓰는 앱' },
  { id: 'DESKTOP', stepNo: '④', title: '바탕화면 정돈', sub: '방치 파일 체크 정리' },
];

interface SamplePhotoCard {
  id: string;
  tab: PhotoTabId;
  groupId?: string;
  groupTitle?: string;
  groupDate?: string;
  label: string;
  sub: string;
  img: string;
  imgClass?: string;
  best?: boolean;
  ageDays?: number;
}

const SAMPLE_BURST_GROUPS: Array<{ id: string; title: string; date: string }> = [
  { id: 'set-1', title: '세트 #1 · 노을 해변 가족', date: '2025.05.10 18:42' },
  { id: 'set-2', title: '세트 #2 · 여름 휴가 해안 풍경', date: '2025.07.20 11:36' },
  { id: 'set-3', title: '세트 #3 · 아기 거실 첫 걸음마', date: '2025.06.18 10:45' },
];

const SAMPLE_PHOTO_CARDS: SamplePhotoCard[] = [
  // 1. 중복 · 연사 사진 (각 세트마다 같은 장면의 연속 촬영본 — 선명 원본 1장 + 흔들림/어두움/기울어짐 후보)
  {
    id: 'dup-1a',
    tab: 'duplicate',
    groupId: 'set-1',
    label: '연사 #1 · 흔들림',
    sub: '정리 후보',
    img: '/sample_photos_301/IMG_20250510_1002.jpg',
    imgClass: 'blur-[2.2px] scale-105',
  },
  {
    id: 'dup-1b',
    tab: 'duplicate',
    groupId: 'set-1',
    label: '연사 #2 · 역광 어두움',
    sub: '정리 후보',
    img: '/sample_photos_301/IMG_20250510_1002.jpg',
    imgClass: 'brightness-55 contrast-90 scale-[1.03] -rotate-1',
  },
  {
    id: 'dup-1c',
    tab: 'duplicate',
    groupId: 'set-1',
    label: '연사 #3 · 선명함',
    sub: '선명도 1위',
    img: '/sample_photos_301/IMG_20250510_1002.jpg',
    imgClass: 'brightness-105',
    best: true,
  },
  {
    id: 'dup-1d',
    tab: 'duplicate',
    groupId: 'set-1',
    label: '연사 #4 · 구도 흔들림',
    sub: '정리 후보',
    img: '/sample_photos_301/IMG_20250510_1002.jpg',
    imgClass: 'blur-[1.5px] rotate-1 scale-105 brightness-115',
  },
  // 세트 #2 · 여름 휴가 해안 풍경 (동일 해변 장면 3연사)
  {
    id: 'dup-2a',
    tab: 'duplicate',
    groupId: 'set-2',
    label: '연사 #1 · 선명함',
    sub: '선명도 1위',
    img: '/sample_photos_301/TRV_20250720_1136.jpg',
    best: true,
  },
  {
    id: 'dup-2b',
    tab: 'duplicate',
    groupId: 'set-2',
    label: '연사 #2 · 수평 기울어짐',
    sub: '정리 후보',
    img: '/sample_photos_301/TRV_20250720_1136.jpg',
    imgClass: 'rotate-2 scale-105 brightness-75',
  },
  {
    id: 'dup-2c',
    tab: 'duplicate',
    groupId: 'set-2',
    label: '연사 #3 · 빛 번짐·흐림',
    sub: '정리 후보',
    img: '/sample_photos_301/TRV_20250720_1136.jpg',
    imgClass: 'blur-[1.8px] brightness-125 scale-[1.04]',
  },
  // 세트 #3 · 아기 거실 첫 걸음마 (동일 아기 걸음마 장면 3연사)
  {
    id: 'dup-3a',
    tab: 'duplicate',
    groupId: 'set-3',
    label: '연사 #1 · 초점 흔들림',
    sub: '정리 후보',
    img: '/sample_photos_301/IMG_20250618_1045_아기거실걸음마.jpg',
    imgClass: 'blur-[2px] scale-105',
  },
  {
    id: 'dup-3b',
    tab: 'duplicate',
    groupId: 'set-3',
    label: '연사 #2 · 선명함',
    sub: '선명도 1위',
    img: '/sample_photos_301/IMG_20250618_1045_아기거실걸음마.jpg',
    best: true,
  },
  {
    id: 'dup-3c',
    tab: 'duplicate',
    groupId: 'set-3',
    label: '연사 #3 · 어두움·기울어짐',
    sub: '정리 후보',
    img: '/sample_photos_301/IMG_20250618_1045_아기거실걸음마.jpg',
    imgClass: 'brightness-65 -rotate-2 scale-105',
  },
  // 2. 오래된 메모 · 임시사진 (추측 문구 0% · 촬영 경과 기간 팩트만 표기)
  {
    id: 'memo-1',
    tab: 'memo',
    label: '주차장 기둥 B2',
    sub: '1년 4개월 전 촬영',
    img: '/sample_photos_301/MEMO_202509_1259_주차장_기둥.jpg',
    ageDays: 485,
  },
  {
    id: 'memo-2',
    tab: 'memo',
    label: '식당 종이 영수증',
    sub: '1년 2개월 전 촬영',
    img: '/sample_photos_301/IMG_20250802_1002_버거영수증.jpg',
    ageDays: 430,
  },
  {
    id: 'memo-3',
    tab: 'memo',
    label: '택배 송장 사진',
    sub: '4개월 전 촬영',
    img: '/sample_photos_301/MEMO_202509_1261_택배_상자.jpg',
    ageDays: 125,
  },
  {
    id: 'memo-recent',
    tab: 'memo',
    label: '최근 식당 영수증',
    sub: '14일 전 촬영 · 기본 해제',
    img: '/sample_photos_301/IMG_20250802_1002_버거영수증.jpg',
    ageDays: 14,
  },
  {
    id: 'memo-4',
    tab: 'memo',
    label: '사업자등록증 · 중요서류',
    sub: '자동 보호 (체크 잠금)',
    img: '/sample_photos_301/IMG_20250815_1008.jpg',
    best: true,
  },
  // 1. 스크린샷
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
  // 3. 흔들림 · 오촬영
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
  { id: 'screenshot', stepNo: '1', label: '스크린샷' },
  { id: 'memo', stepNo: '2', label: '오래된 메모 · 임시사진' },
  { id: 'blurry', stepNo: '3', label: '흔들림 · 오촬영' },
  { id: 'duplicate', stepNo: '4', label: '중복 · 연사' },
];

export const ShowroomSecretaryDemo: React.FC = () => {
  const [subTab, setSubTab] = useState<'pc' | 'photo'>('pc');
  const [activeBucket, setActiveBucket] = useState<CareBucketId>('SPEED');
  const [checkedIds, setCheckedIds] = useState<string[]>(() => SAMPLE_CARE_ITEMS.map((i) => i.id));
  const [cleanedIds, setCleanedIds] = useState<string[]>([]);
  const [chosenActions, setChosenActions] = useState<Record<string, string>>(() =>
    Object.fromEntries(SAMPLE_CARE_ITEMS.map((i) => [i.id, i.defaultAction]))
  );

  const [photoTab, setPhotoTab] = useState<PhotoTabId>('screenshot');
  const [memoAgeFilter, setMemoAgeFilter] = useState<'1y' | '3m' | 'all'>('1y');
  const [trashedPhotoIds, setTrashedPhotoIds] = useState<string[]>([]);
  const [checkedPhotoIds, setCheckedPhotoIds] = useState<string[]>(() =>
    SAMPLE_PHOTO_CARDS.filter(
      (p) => p.tab !== 'duplicate' && !p.best && !(p.ageDays !== undefined && p.ageDays < 30)
    ).map((p) => p.id)
  );
  const [selectedBestByGroup, setSelectedBestByGroup] = useState<Record<string, string>>({
    'set-1': 'dup-1c',
    'set-2': 'dup-2a',
    'set-3': 'dup-3b',
  });

  const togglePhotoCheck = (id: string) => {
    setCheckedPhotoIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const isPhotoKept = (p: SamplePhotoCard): boolean => {
    if (p.tab === 'duplicate' && p.groupId) {
      return selectedBestByGroup[p.groupId] === p.id;
    }
    return Boolean(p.best);
  };

  const toggleItem = (id: string) => {
    setCheckedIds((prev) => {
      const willCheck = !prev.includes(id);
      if (willCheck && chosenActions[id] === 'keep') {
        const target = SAMPLE_CARE_ITEMS.find((x) => x.id === id);
        if (target) {
          setChosenActions((ca) => ({ ...ca, [id]: target.defaultAction }));
        }
      }
      return willCheck ? [...prev, id] : prev.filter((x) => x !== id);
    });
  };

  const getSelectedOption = (item: SampleCareItem): ActionOption => {
    const val = chosenActions[item.id] || item.defaultAction;
    return item.options.find((o) => o.value === val) || item.options[0];
  };

  const bucketItems = SAMPLE_CARE_ITEMS.filter((i) => i.bucket === activeBucket);
  const activeBucketMeta = BUCKET_META.find((b) => b.id === activeBucket) || BUCKET_META[0];
  const activeBucketRemaining = bucketItems.filter((i) => !cleanedIds.includes(i.id)).length;
  const isActiveBucketDone = activeBucketRemaining === 0;
  const activePhotoTabMeta = PHOTO_TABS_4.find((t) => t.id === photoTab) || PHOTO_TABS_4[0];
  const bucketPendingChecked = bucketItems.filter((i) => checkedIds.includes(i.id) && !cleanedIds.includes(i.id));
  const pendingActionSummary = (() => {
    const counts = new Map<string, number>();
    for (const item of bucketPendingChecked) {
      const verb = getSelectedOption(item).shortVerb;
      counts.set(verb, (counts.get(verb) || 0) + 1);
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
    (sum, i) => {
      const act = chosenActions[i.id] || i.defaultAction;
      if (act === 'keep') return sum;
      if (act === 'browser_only') return sum + 3.1;
      if (act === 'shrink_half') return sum + 3.2;
      return sum + (i.diskSaveGb || 0);
    },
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

  const matchesDemoMemoFilter = (p: SamplePhotoCard, filter: '1y' | '3m' | 'all' = memoAgeFilter): boolean => {
    if (p.tab !== 'memo' || p.best) return true;
    if (filter === 'all') return true;
    const days = p.ageDays ?? 0;
    return filter === '1y' ? days >= 365 : days >= 90;
  };

  const activePhotos = SAMPLE_PHOTO_CARDS.filter(
    (p) => p.tab === photoTab && matchesDemoMemoFilter(p)
  );
  const activePhotoCandidates = activePhotos.filter((p) => !isPhotoKept(p));
  const activePhotoTrashedList = activePhotoCandidates.filter((p) => trashedPhotoIds.includes(p.id));
  const activePhotoCheckedPending =
    photoTab === 'duplicate'
      ? activePhotoCandidates.filter((p) => !trashedPhotoIds.includes(p.id))
      : activePhotoCandidates.filter((p) => checkedPhotoIds.includes(p.id) && !trashedPhotoIds.includes(p.id));
  const allActivePhotosTrashed =
    activePhotoCandidates.length > 0 && activePhotoTrashedList.length === activePhotoCandidates.length;

  const handleToggleTrashActivePhotos = () => {
    if (allActivePhotosTrashed) {
      const ids = activePhotoCandidates.map((p) => p.id);
      setTrashedPhotoIds((prev) => prev.filter((id) => !ids.includes(id)));
      return;
    }
    const targetIds = activePhotoCheckedPending.map((p) => p.id);
    if (targetIds.length === 0) return;
    setTrashedPhotoIds((prev) => Array.from(new Set([...prev, ...targetIds])));
  };

  const handleRestoreActiveTabPhotos = () => {
    const ids = activePhotoCandidates.map((p) => p.id);
    setTrashedPhotoIds((prev) => prev.filter((id) => !ids.includes(id)));
  };

  const handleToggleTrashGroup = (groupId: string) => {
    const groupCandidates = SAMPLE_PHOTO_CARDS.filter(
      (p) => p.tab === 'duplicate' && p.groupId === groupId && !isPhotoKept(p)
    ).map((p) => p.id);
    const allTrashed = groupCandidates.length > 0 && groupCandidates.every((id) => trashedPhotoIds.includes(id));
    if (allTrashed) {
      setTrashedPhotoIds((prev) => prev.filter((id) => !groupCandidates.includes(id)));
    } else {
      setTrashedPhotoIds((prev) => Array.from(new Set([...prev, ...groupCandidates])));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: 'pc' as const, label: 'PC 손보기 (4대 점검)' },
            { key: 'photo' as const, label: '사진·영상 정리 (5대 분류)' },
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

      {/* 1) 실제 본 앱과 동일한 PC 손보기 4+1 성적표 & 항목별 조치 선택 */}
      {subTab === 'pc' && (
        <div className="rounded-xl bg-slate-50 border border-slate-300 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-[13.5px] font-bold text-slate-900">
                PC 손보기 4칸 요약 성적표 (원하는 칸과 조치를 직접 선택)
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

          {/* 4칸 정규 성적표 폴더 탭 + 하단 일체형 세부 본문 */}
          <div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 lg:gap-2 items-end">
              {BUCKET_META.map((bk) => {
                const items = SAMPLE_CARE_ITEMS.filter((i) => i.bucket === bk.id);
                const remaining = items.filter((i) => !cleanedIds.includes(i.id)).length;
                const isDone = remaining === 0;
                const isOpen = activeBucket === bk.id;
                return (
                  <button
                    key={bk.id}
                    type="button"
                    onClick={() => setActiveBucket(bk.id)}
                    className={`text-left p-3 transition-all cursor-pointer relative ${
                      isDone
                        ? isOpen
                          ? 'bg-emerald-50 border-2 border-emerald-500 lg:border-b-0 rounded-xl lg:rounded-t-xl lg:rounded-b-none lg:pb-4 lg:-mb-[2px] z-20'
                          : 'bg-emerald-50/60 hover:bg-emerald-50 border border-emerald-300 rounded-xl lg:mb-1.5 opacity-85 hover:opacity-100'
                        : isOpen
                        ? 'bg-white border-2 border-[#FB923C] lg:border-b-0 rounded-xl lg:rounded-t-xl lg:rounded-b-none lg:pb-4 lg:-mb-[2px] z-20'
                        : 'bg-slate-100/90 hover:bg-white border border-slate-300 hover:border-slate-400 rounded-xl lg:mb-1.5 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[12.5px] font-bold whitespace-nowrap ${
                          isOpen
                            ? isDone
                              ? 'text-emerald-900'
                              : 'text-[#9A3412]'
                            : 'text-slate-700'
                        }`}
                      >
                        {bk.stepNo} {bk.title}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 whitespace-nowrap ${
                          isDone
                            ? 'bg-emerald-700 text-white shadow-2xs'
                            : isOpen
                            ? 'bg-[#FFF3E6] text-[#9A3412] border border-[#FB923C]'
                            : 'bg-white text-slate-600 border border-slate-300'
                        }`}
                      >
                        {isDone ? '✓ 완료' : `${remaining}건`}
                      </span>
                    </div>
                    <div className={`text-[11px] mt-1 truncate ${isOpen ? 'text-slate-700 font-medium' : 'text-slate-500'}`}>
                      {bk.sub}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 선택된 칸에 직결된 세부 체크리스트 본문 (상단 선택 카드와 2px 테두리 일체형) */}
            <div
              className={`rounded-xl lg:rounded-t-none lg:rounded-b-xl border-2 p-3.5 sm:p-4 space-y-2.5 relative z-10 mt-2 lg:mt-0 ${
                isActiveBucketDone
                  ? 'bg-emerald-50/40 border-emerald-500'
                  : 'bg-white border-[#FB923C]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isActiveBucketDone ? 'bg-emerald-600' : 'bg-[#EA580C]'
                    }`}
                  />
                  <span className="text-[12.5px] font-extrabold text-slate-900">
                    {activeBucketMeta.stepNo} {activeBucketMeta.title} 세부 항목
                  </span>
                  <span className="text-[11.5px] text-slate-500">
                    ({isActiveBucketDone ? '모두 정리 완료' : `${activeBucketRemaining}건 대기 중`})
                  </span>
                </div>
                <span className="text-[11px] font-medium text-slate-500">
                  {activeBucketMeta.sub}
                </span>
              </div>
            {bucketItems.map((it) => {
              const isDone = cleanedIds.includes(it.id);
              const isChecked = checkedIds.includes(it.id);
              const selOpt = getSelectedOption(it);
              const toneCls =
                selOpt.tone === 'danger'
                  ? 'bg-rose-50 text-rose-700 border-rose-300'
                  : selOpt.tone === 'warn'
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-[#ECFEFF] text-[#155E75] border-[#67E8F9]';
              return (
                <div
                  key={it.id}
                  className={`flex items-start gap-2.5 p-2.5 rounded-lg border transition-colors ${
                    isDone
                      ? 'bg-slate-50 border-slate-300 opacity-60'
                      : 'bg-white hover:bg-slate-50 border-slate-300 hover:border-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isDone}
                    checked={!isDone && isChecked}
                    onChange={() => toggleItem(it.id)}
                    className="mt-1 w-4 h-4 accent-teal-600 rounded shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        onClick={() => !isDone && toggleItem(it.id)}
                        className={`text-[13px] font-bold ${
                          isDone ? 'line-through text-slate-400' : 'text-slate-900 cursor-pointer'
                        }`}
                      >
                        {it.programName}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 shrink-0">{it.metricKo}</span>

                      <div className="ml-auto shrink-0">
                        {isDone ? (
                          <span className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border ${toneCls}`}>
                            ✓ {selOpt.shortVerb} 완료
                          </span>
                        ) : it.options.length > 1 ? (
                          <select
                            aria-label={`${it.programName} 조치 선택`}
                            value={selOpt.value}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setChosenActions((prev) => ({ ...prev, [it.id]: nextVal }));
                              if (nextVal === 'keep') {
                                setCheckedIds((prev) => prev.filter((x) => x !== it.id));
                              } else if (!checkedIds.includes(it.id)) {
                                setCheckedIds((prev) => [...prev, it.id]);
                              }
                            }}
                            className={`px-2 py-1 rounded-md text-[11.5px] font-semibold border cursor-pointer outline-none ${toneCls}`}
                          >
                            {it.options.map((opt) => (
                              <option key={opt.value} value={opt.value} className="bg-white text-slate-900">
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border ${toneCls}`}>
                            {selOpt.label}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-[11.5px] text-slate-500 leading-snug break-keep">{it.roleKo}</p>
                  </div>
                </div>
              );
            })}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200">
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
                    ? `선택한 ${bucketPendingChecked.length}건 적용하기 (${pendingActionSummary})`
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
                항목별 조치는 우측 선택창에서 직접 변경 가능 · 모든 변경 1초 원복
              </span>
            </div>
          </div>
          </div>
        </div>
      )}

      {/* 2) 실제 본 앱과 동일한 사진 4대 스마트 정리 탭 (상단 폴더 탭 ↔ 하단 본문 일체형) */}
      {subTab === 'photo' && (
        <div className="rounded-xl bg-slate-50 border border-slate-300 p-4 sm:p-5">
          <div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
              {PHOTO_TABS_4.map((pt) => {
                const on = photoTab === pt.id;
                const items = SAMPLE_PHOTO_CARDS.filter(
                  (p) => p.tab === pt.id && !isPhotoKept(p) && matchesDemoMemoFilter(p)
                );
                const rem = items.filter((p) => !trashedPhotoIds.includes(p.id)).length;
                const isDone = rem === 0;
                return (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => setPhotoTab(pt.id)}
                    className={`px-3 py-2.5 text-left transition-all cursor-pointer relative ${
                      isDone
                        ? on
                          ? 'bg-emerald-50 border-2 border-emerald-500 sm:border-b-0 rounded-xl sm:rounded-t-xl sm:rounded-b-none sm:pb-3.5 sm:-mb-[2px] z-20'
                          : 'bg-emerald-50/60 hover:bg-emerald-50 border border-emerald-300 rounded-xl sm:mb-1.5 opacity-85 hover:opacity-100'
                        : on
                        ? 'bg-white border-2 border-[#FB923C] sm:border-b-0 rounded-xl sm:rounded-t-xl sm:rounded-b-none sm:pb-3.5 sm:-mb-[2px] z-20'
                        : 'bg-slate-100/90 hover:bg-white border border-slate-300 hover:border-slate-400 rounded-xl sm:mb-1.5 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[12.5px] font-bold whitespace-nowrap ${
                          on
                            ? isDone
                              ? 'text-emerald-900'
                              : 'text-[#9A3412]'
                            : 'text-slate-700'
                        }`}
                      >
                        {pt.stepNo}. {pt.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 whitespace-nowrap ${
                          isDone
                            ? 'bg-emerald-700 text-white shadow-2xs'
                            : on
                            ? 'bg-[#FFF3E6] text-[#9A3412] border border-[#FB923C]'
                            : 'bg-white text-slate-600 border border-slate-300'
                        }`}
                      >
                        {isDone ? '✓ 완료' : pt.id === 'duplicate' ? `3세트·${rem}장` : `${rem}장`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div
              className={`rounded-xl sm:rounded-t-none sm:rounded-b-xl border-2 p-4 space-y-4 relative z-10 mt-2 sm:mt-0 ${
                allActivePhotosTrashed
                  ? 'bg-emerald-50/40 border-emerald-500'
                  : 'bg-white border-[#FB923C]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      allActivePhotosTrashed ? 'bg-emerald-600' : 'bg-[#EA580C]'
                    }`}
                  />
                  <span className="text-[12.5px] font-extrabold text-slate-900">
                    {activePhotoTabMeta.stepNo}. {activePhotoTabMeta.label} 정리 후보
                  </span>
                </div>
                <span className="text-[11px] font-medium text-slate-500">
                  체크된 사진만 휴지통 이동 · 살려둔 사진은 다음 스캔 자동 제외
                </span>
              </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-[12.5px] text-slate-600 break-keep">
              {photoTab === 'screenshot' && '보관할 스크린샷은 체크를 해제하고 필요한 사진만 골라 휴지통으로 보냅니다. 살려둔 사진은 다음 스캔에서 자동 제외됩니다.'}
              {photoTab === 'memo' && '기본은 1년 이상 지난 임시사진만 안전하게 노출하며, 중요 서류는 자동 보호됩니다. 살려둔 사진은 다음 스캔에서 자동 제외됩니다.'}
              {photoTab === 'blurry' && '초점 나감·심한 흔들림·주머니/바닥 검은 화면 등 명백한 오촬영만 선별해 개별 체크 후 휴지통으로 보냅니다.'}
              {photoTab === 'duplicate' && '인물·사물 연사 3개 세트마다 가장 선명한 원본 1장을 자동 추천합니다. 다른 사진을 클릭해 보존할 원본을 바꿀 수도 있습니다.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!allActivePhotosTrashed && activePhotoCheckedPending.length === 0}
                onClick={handleToggleTrashActivePhotos}
                className={`px-3.5 py-2 rounded-lg font-semibold text-[12.5px] transition-colors shrink-0 ${
                  allActivePhotosTrashed || activePhotoCheckedPending.length > 0
                    ? 'bg-teal-600 hover:bg-teal-700 text-white cursor-pointer'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                {allActivePhotosTrashed
                  ? '↩ 전체 휴지통에서 1초 복원'
                  : photoTab === 'duplicate'
                  ? `3세트 후보 ${activePhotoCheckedPending.length}장 한 번에 정리`
                  : activePhotoCheckedPending.length > 0
                  ? `선택한 ${activePhotoCheckedPending.length}장 휴지통으로 정리`
                  : '정리할 사진을 체크해 주세요'}
              </button>
              {!allActivePhotosTrashed && activePhotoTrashedList.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreActiveTabPhotos}
                  className="px-3 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[12px] font-semibold cursor-pointer"
                >
                  ↩ {activePhotoTrashedList.length}장 1초 복원
                </button>
              )}
            </div>
          </div>

          {photoTab === 'memo' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    key: '1y' as const,
                    label: '1년 이상 경과 (기본)',
                    count: SAMPLE_PHOTO_CARDS.filter((p) => p.tab === 'memo' && !p.best && matchesDemoMemoFilter(p, '1y')).length,
                  },
                  {
                    key: '3m' as const,
                    label: '3개월 이상 경과',
                    count: SAMPLE_PHOTO_CARDS.filter((p) => p.tab === 'memo' && !p.best && matchesDemoMemoFilter(p, '3m')).length,
                  },
                  {
                    key: 'all' as const,
                    label: '전체 보기',
                    count: SAMPLE_PHOTO_CARDS.filter((p) => p.tab === 'memo' && !p.best).length,
                  },
                ] as const
              ).map((opt) => {
                const active = memoAgeFilter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setMemoAgeFilter(opt.key)}
                    className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label} · {opt.count}장
                  </button>
                );
              })}
              {memoAgeFilter === 'all' && (
                <span className="text-[11px] text-amber-700 font-medium">
                  ※ 최근 30일 이내 촬영분은 실수 방지를 위해 기본 체크 해제 상태입니다.
                </span>
              )}
            </div>
          )}

          {photoTab === 'duplicate' ? (
            <div className="space-y-3">
              {SAMPLE_BURST_GROUPS.map((grp) => {
                const groupPhotos = SAMPLE_PHOTO_CARDS.filter((p) => p.tab === 'duplicate' && p.groupId === grp.id);
                const groupCands = groupPhotos.filter((p) => !isPhotoKept(p));
                const groupAllTrashed =
                  groupCands.length > 0 && groupCands.every((p) => trashedPhotoIds.includes(p.id));
                return (
                  <div key={grp.id} className="rounded-xl bg-white border border-slate-300 p-3 sm:p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-[12.5px] font-bold text-slate-900">{grp.title}</span>
                        <span className="text-[11px] text-slate-400">{grp.date}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium">
                          총 {groupPhotos.length}장 중 1장 보존 · {groupCands.length}장 후보
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleTrashGroup(grp.id)}
                        className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold border transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                          groupAllTrashed
                            ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                            : 'bg-[#CFFAFE] hover:bg-[#A5F3FC] text-[#155E75] border-[#22D3EE]'
                        }`}
                      >
                        {groupAllTrashed ? '↩ 이 세트 1초 복원' : `나머지 ${groupCands.length}장 정리`}
                      </button>
                    </div>

                    <div className={`grid grid-cols-2 ${groupPhotos.length >= 4 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2`}>
                      {groupPhotos.map((shot) => {
                        const kept = isPhotoKept(shot);
                        const isMovedToTrash = !kept && trashedPhotoIds.includes(shot.id);
                        return (
                          <div
                            key={shot.id}
                            onClick={() => {
                              if (kept) return;
                              setSelectedBestByGroup((prev) => ({ ...prev, [grp.id]: shot.id }));
                              setTrashedPhotoIds((prev) => prev.filter((id) => id !== shot.id));
                            }}
                            title={kept ? '보존될 베스트 원본' : '클릭하면 이 사진을 베스트 원본으로 변경합니다'}
                            className={`relative rounded-lg overflow-hidden border bg-white transition-all ${
                              kept
                                ? 'border-2 border-teal-600 shadow-2xs'
                                : isMovedToTrash
                                ? 'border-slate-300 opacity-40 grayscale cursor-pointer'
                                : 'border-slate-300 hover:border-teal-500 cursor-pointer'
                            }`}
                          >
                            <div className="relative aspect-[16/10] w-full overflow-hidden">
                              <img
                                src={shot.img}
                                alt={shot.label}
                                className={`w-full h-full object-cover ${shot.imgClass || ''}`}
                              />
                              {kept ? (
                                <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-teal-600 text-white text-[10.5px] font-semibold">
                                  베스트 보존
                                </span>
                              ) : (
                                <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/70 text-white text-[10px] font-medium">
                                  {isMovedToTrash ? '휴지통' : '정리 후보'}
                                </span>
                              )}
                            </div>
                            <div className="px-2 py-1 text-center bg-white border-t border-slate-200">
                              <div className="text-[11px] font-semibold text-slate-800 truncate">
                                {isMovedToTrash ? '휴지통 이동됨' : shot.label}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {activePhotos.map((shot) => {
                const kept = isPhotoKept(shot);
                const isMovedToTrash = !kept && trashedPhotoIds.includes(shot.id);
                const isChecked = !kept && !isMovedToTrash && checkedPhotoIds.includes(shot.id);
                return (
                  <div
                    key={shot.id}
                    onClick={() => {
                      if (kept || isMovedToTrash) return;
                      togglePhotoCheck(shot.id);
                    }}
                    className={`relative rounded-lg overflow-hidden border bg-white transition-all ${
                      kept
                        ? 'border-2 border-teal-600'
                        : isMovedToTrash
                        ? 'border-slate-300 opacity-40 grayscale'
                        : isChecked
                        ? 'border-2 border-[#FB923C] cursor-pointer shadow-2xs'
                        : 'border-slate-300 hover:border-slate-400 cursor-pointer'
                    }`}
                  >
                    <div className="relative aspect-[16/11] w-full overflow-hidden">
                      <img
                        src={shot.img}
                        alt={shot.label}
                        className={`w-full h-full object-cover ${shot.imgClass || ''}`}
                      />
                      {kept ? (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-teal-600 text-white text-[10.5px] font-semibold">
                          자동 보호
                        </span>
                      ) : !isMovedToTrash ? (
                        <span
                          className={`absolute top-1.5 left-1.5 w-5 h-5 rounded flex items-center justify-center text-[11px] font-bold border shadow-2xs ${
                            isChecked
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'bg-white/90 text-slate-400 border-slate-300'
                          }`}
                        >
                          {isChecked ? '✓' : ''}
                        </span>
                      ) : (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/70 text-white text-[10.5px] font-medium">
                          휴지통
                        </span>
                      )}
                    </div>
                    <div className="px-2 py-1.5 text-center bg-white border-t border-slate-200">
                      <div className="text-[11.5px] font-semibold text-slate-800 truncate">
                        {isMovedToTrash ? '휴지통 이동됨' : shot.label}
                      </div>
                      <div className="text-[10.5px] text-slate-500 truncate">
                        {kept
                          ? shot.sub
                          : isMovedToTrash
                          ? '1초 복원 가능'
                          : shot.tab === 'memo'
                          ? `${shot.sub} · ${isChecked ? '선택됨' : '보관'}`
                          : isChecked
                          ? '정리 선택됨'
                          : '보관(다음 스캔 제외)'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
