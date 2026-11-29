import React, { useEffect, useMemo, useState } from 'react';
import type { FamilyRoomId, LoungeType } from '../../types/saysee';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import { jumpToGhostSecretary } from '../../components/GhostSecretaryFirstGuard';
import {
  PASSPORT_REG_STATE_EVENT,
  getConfirmedSelfPassportView,
  loadPassportFlowState,
  openPassportRegistration,
  type PassportRegMode,
} from '../../services/passportRegistrationFlow';
import { useCustomFamilyRoomSlots } from './customFamilyRoomSlots';

export const PhotoShareInfographicBriefing: React.FC<{
  loungeType: LoungeType;
  dedicatedRoomLabel?: string;
}> = ({ loungeType, dedicatedRoomLabel }) => {
  const roomLabel =
    dedicatedRoomLabel ||
    (loungeType === 'club' ? '모임방' : loungeType === 'student' ? '동창회방' : '가족방');

  const step1PeopleExample =
    loungeType === 'club'
      ? '나 · 영철 · 모임 회원'
      : loungeType === 'student'
      ? '나 · 영순 · 동창 친구'
      : '나 · 영순 · 민준 · 반려견';

  const step2Sources =
    loungeType === 'club'
      ? [
          { from: '회원A 폰', desc: '카톡 재전송 저화질본' },
          { from: '회원B 폰', desc: '흔들린 연사 3장' },
        ]
      : loungeType === 'student'
      ? [
          { from: '단톡방 사본', desc: '압축된 저화질 이미지' },
          { from: '친구 폰', desc: '중복 저장된 사진 3장' },
        ]
      : [
          { from: '엄마 폰', desc: '카톡 재전송 저화질본' },
          { from: '아빠 폰', desc: '흔들린 연사 3장' },
        ];

  const step3Query =
    loungeType === 'club'
      ? '설악산 영철 정상'
      : loungeType === 'student'
      ? '경주 영순 수학여행'
      : '제주도 영순 노을';

  const step3Chips =
    loungeType === 'club'
      ? ['인물: 영철 ✓', '장소: 설악산 ✓', '상황: 정상 ✓']
      : loungeType === 'student'
      ? ['인물: 영순 ✓', '장소: 경주 ✓', '상황: 수학여행 ✓']
      : ['인물: 영순 ✓', '장소: 제주도 ✓', '상황: 노을 ✓'];

  const step3MoreExamples =
    loungeType === 'club'
      ? '“가을 모임 단체사진”, “남한산성 뒤풀이”'
      : loungeType === 'student'
      ? '“운동장 체육대회”, “89년 졸업식 교실”'
      : '“거실 민준 걸음마”, “공원 초코 산책”';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <h3 className="text-[16.5px] sm:text-[18.5px] font-extrabold text-slate-900 tracking-tight break-keep">
          우리 {roomLabel}이 정돈되고 찾아지는 3단계 과정
        </h3>
        <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-semibold">
          외부 클라우드 업로드 0% · 내가 확인한 사진만 반영
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* STEP 1: 자동 추천 & 내 눈으로 확인 */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[11px] font-bold">
                STEP 1
              </span>
              <span className="text-[11.5px] font-semibold text-teal-800">개인 사진 섞임 0%</span>
            </div>
            <h4 className="text-[14.5px] font-extrabold text-slate-900 break-keep pt-0.5">
              얼굴 인식키 추천 ➔ 내 눈으로 확인
            </h4>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              수천 장을 직접 뒤질 필요 없이 등록된 얼굴 인식키와 같은 날 풍경만 추려 추천합니다.
            </p>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-3 flex flex-col gap-2 text-[12px]">
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-between text-slate-700 font-semibold">
              <span>내 PC · 폰 전체 사진첩</span>
              <span className="text-slate-500 text-[11px]">수천 장</span>
            </div>

            <div className="text-center text-[11px] font-bold text-teal-700">
              ↓ 얼굴 인식키 자동 분류
            </div>

            <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-dashed border-slate-300 flex items-center justify-between gap-2">
              <span className="line-through text-slate-400">영수증 · 캡처 · 서류 · 개인 사진</span>
              <span className="text-[11px] font-bold text-rose-700 shrink-0">자동 제외</span>
            </div>

            <div className="p-2.5 rounded-lg bg-teal-50/90 border border-teal-300 space-y-1">
              <div className="font-bold text-teal-950 flex items-center justify-between gap-1">
                <span>✓ 인물 일치 ({step1PeopleExample})</span>
                <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-white border border-teal-200 text-teal-800 shrink-0">
                  추천됨
                </span>
              </div>
              <div className="font-semibold text-teal-900 text-[11.5px]">
                ✓ 같은 날 함께 찍은 여행·풍경 사진 포함
              </div>
              <div className="pt-1 mt-1 border-t border-teal-200/80 text-[11.5px] font-extrabold text-slate-900">
                내가 보고 [✓ 확인] 누른 사진만 {roomLabel}으로 이동
              </div>
            </div>
          </div>
        </div>

        {/* STEP 2: 무클라우드 중복 제거 & 원본 1장 정돈 */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[11px] font-bold">
                STEP 2
              </span>
              <span className="text-[11.5px] font-semibold text-teal-800">클라우드 월세 0원</span>
            </div>
            <h4 className="text-[14.5px] font-extrabold text-slate-900 break-keep pt-0.5">
              각자 기기 속 ‘{roomLabel}’에 원본 1장 정돈
            </h4>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              클라우드에 다 같이 올리다 뒤섞이지 않고, 겹치는 사진은 최고화질 원본 1장으로 합쳐집니다.
            </p>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-3 flex flex-col gap-2 text-[12px]">
            {step2Sources.map((src, idx) => (
              <div
                key={idx}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
              >
                <span className="text-slate-500">
                  <strong className="text-slate-600">{src.from}</strong> · {src.desc}
                </span>
                <span className="text-[11px] font-semibold text-slate-400 shrink-0">중복 정리</span>
              </div>
            ))}

            <div className="px-2.5 py-1.5 rounded-lg bg-[#FFF7ED] border border-[#FDBA74] flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900">내 폰·PC · 최고화질 촬영 원본</span>
              <span className="px-1.5 py-0.5 rounded bg-[#EA580C] text-white text-[10.5px] font-bold shrink-0">
                원본 채택 ✓
              </span>
            </div>

            <div className="text-center text-[11px] font-bold text-teal-700">
              ↓ 중복 0장 · 기간 만료 없음
            </div>

            <div className="p-2.5 rounded-lg bg-teal-50/90 border-2 border-teal-600/80 text-center space-y-0.5">
              <div className="text-[12.5px] font-extrabold text-slate-900">
                각자의 PC·폰 안 전용 ‘{roomLabel}’ 완성
              </div>
              <div className="text-[11.5px] font-semibold text-teal-900">
                가장 선명한 고화질 원본 단 1장씩만 깨끗하게 보관
              </div>
            </div>
          </div>
        </div>

        {/* STEP 3: 등록 이름 + 장소·상황 1초 검색 */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[11px] font-bold">
                STEP 3
              </span>
              <span className="text-[11.5px] font-semibold text-teal-800">실제 이름 직결</span>
            </div>
            <h4 className="text-[14.5px] font-extrabold text-slate-900 break-keep pt-0.5">
              이름 + 장소·상황으로 1초 검색
            </h4>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              일반 검색과 달리 얼굴 인식키에 등록한 이름을 넣어 누구와 어디서 찍었는지 바로 찾습니다.
            </p>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-3 flex flex-col gap-2.5 text-[12px]">
            <div className="px-3 py-2 rounded-lg bg-slate-50 border-2 border-slate-300 flex items-center justify-between gap-2">
              <span className="font-extrabold text-slate-900 text-[13px] truncate">
                “{step3Query}”
              </span>
              <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[11px] font-bold shrink-0">
                1초 소환
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {step3Chips.map((chip) => (
                <span
                  key={chip}
                  className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-900 text-[11px] font-bold"
                >
                  {chip}
                </span>
              ))}
            </div>

            <div className="p-2.5 rounded-lg bg-[#FFF7ED] border border-[#FDBA74] space-y-1">
              <div className="font-extrabold text-[#9A3412] text-[12px]">
                ✓ 수만 장 속 일치하는 원본 사진 즉시 소환
              </div>
              <div className="text-[11.5px] text-slate-700 font-medium break-keep">
                다른 검색 예시: {step3MoreExamples}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SampleSharedRoomExperienceCard: React.FC<{
  loungeType: LoungeType;
  familyRoom: FamilyRoomId;
}> = ({ loungeType, familyRoom }) => {
  const isLoadingSharedRoomPhotos = useSaySeeStore((s) => s.isLoadingSharedRoomPhotos);
  const faceClusters = useSaySeeStore((s) => s.faceClusters);
  const { getDisplayName: getFamilyRoomDisplayName } = useCustomFamilyRoomSlots();
  const [showOnboardingPreview, setShowOnboardingPreview] = useState(false);
  const [passportTick, setPassportTick] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPassportStateChange = () => setPassportTick((n) => n + 1);
    window.addEventListener(PASSPORT_REG_STATE_EVENT, onPassportStateChange);
    return () => window.removeEventListener(PASSPORT_REG_STATE_EVENT, onPassportStateChange);
  }, []);

  const passportStatus = useMemo(() => {
    void passportTick;
    const selfView = getConfirmedSelfPassportView();
    const flow = loadPassportFlowState();
    const hasSelf = Boolean(selfView.selfCluster && selfView.cuts.length > 0);
    const hasFamily = flow.familyClusterIds.length > 0;
    return { hasSelf, hasFamily };
  }, [passportTick, faceClusters]);

  const resolvedFamilyLabel = getFamilyRoomDisplayName(familyRoom);
  const roomTypeKo =
    loungeType === 'club'
      ? '동호회·모임'
      : loungeType === 'student'
      ? '동창회'
      : resolvedFamilyLabel.endsWith('방')
      ? resolvedFamilyLabel.replace(/방$/, '')
      : `${resolvedFamilyLabel} 가족`;

  const handleJumpToPassportRegistration = (mode: PassportRegMode) => {
    useSaySeeStore.setState({
      pendingReturnShareRoom: {
        loungeType,
        familyRoom,
        roomTitle: `${roomTypeKo} 사진방`,
      },
    });
    openPassportRegistration(mode, { forceManualOpen: mode === 'self' });
    jumpToGhostSecretary();
  };

  const primaryCtaLabel =
    loungeType === 'club'
      ? '자동 분류된 모임 사진 확인하고 방 만들기'
      : loungeType === 'student'
      ? '자동 분류된 동창회 사진 확인하고 방 만들기'
      : `자동 분류된 ${roomTypeKo} 사진 확인하고 방 만들기`;

  if (isLoadingSharedRoomPhotos) {
    return (
      <div className="flex flex-col gap-4" data-allow-secretary-jump="true">
        <div className="py-10 px-6 rounded-2xl bg-white border border-slate-300 shadow-sm text-center flex flex-col items-center gap-2">
          <span className="inline-block w-4 h-4 rounded-full border-2 border-teal-600 border-t-transparent animate-spin" />
          <p className="text-[14px] font-bold text-slate-900">
            {roomTypeKo} 사진방을 불러오는 중입니다
          </p>
          <p className="text-[12.5px] text-slate-500">
            공유 공간의 사진 목록을 확인하고 있습니다.
          </p>
        </div>
      </div>
    );
  }

  const dedicatedRoomLabel =
    loungeType === 'club' ? '모임방' : loungeType === 'student' ? '동창회방' : '가족방';
  const targetPhotoLabel =
    loungeType === 'club' ? '모임 사진' : loungeType === 'student' ? '동창회 사진' : '가족 사진';

  return (
    <div className="flex flex-col gap-5" data-allow-secretary-jump="true">
      {/* 1단: 첫 방문 게스트 & 미개설(0장) 상태 전용 기본 안내 카드 */}
      <section className="p-6 sm:p-8 rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-[19px] sm:text-[22px] font-extrabold text-slate-900 tracking-tight break-keep">
            클라우드에 올려 뒤섞이던 공유는 끝, 각자의 PC·폰 안에 전용 ‘{dedicatedRoomLabel}’을 만듭니다
          </h2>
          <p className="text-[13.5px] sm:text-[14.5px] text-slate-600 leading-relaxed break-keep max-w-4xl">
            용량 요금을 내며 클라우드에 올리다 사진첩이 엉망이 되던 방식이 아닙니다. 등록해 둔{' '}
            <strong className="text-slate-900">‘얼굴 인식키’</strong>를 기준으로 {targetPhotoLabel}을 찾아 추천해 주니, 필요할 때 확인만 눌러주면 돈 한 푼 안 들이고 각자의 {dedicatedRoomLabel} 속이{' '}
            <strong className="text-slate-900">중복 없는 고화질 원본 하나</strong>로 깨끗하게 정돈됩니다.
          </p>
        </div>

        {/* 3대 핵심 가치 요약 카드 (3열 정돈) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2.5">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-bold text-slate-900">
                  1. 얼굴 인식키 자동 추천 & 내가 확인 후 정리
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-teal-700 text-[11px] font-semibold shrink-0 whitespace-nowrap">
                  피로감 0%
                </span>
              </div>
              <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
                {loungeType === 'club'
                  ? '귀신비서 Ghosti와 함께 내 얼굴 인식키만 등록해 두면, 일일이 찾지 않아도 우리 모임 사진을 한 묶음으로 자동 추천해 드리며 내가 확인한 사진만 안전하게 모입니다.'
                  : loungeType === 'student'
                  ? '귀신비서 Ghosti와 함께 내 얼굴 인식키만 등록해 두면, 일일이 찾지 않아도 동창회 추억 사진을 한 묶음으로 자동 추천해 드리며 내가 확인한 사진만 안전하게 모입니다.'
                  : '귀신비서 Ghosti와 함께 나와 가족의 얼굴 인식키만 등록해 두면, 일일이 찾지 않아도 우리 가족 사진을 한 묶음으로 자동 추천해 드리며 내가 확인한 사진만 안전하게 모입니다.'}
              </p>
            </div>

            <div className="pt-1.5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-1.5">
              {!passportStatus.hasSelf ? (
                <button
                  type="button"
                  onClick={() => handleJumpToPassportRegistration('self')}
                  className="text-[12px] font-bold text-teal-700 hover:text-teal-900 hover:underline cursor-pointer text-left"
                >
                  귀신비서에서 얼굴 인식키 먼저 등록하기 →
                </button>
              ) : loungeType === 'family' && !passportStatus.hasFamily ? (
                <>
                  <span className="text-[11.5px] font-semibold text-teal-700">
                    ✓ 내 얼굴 인식키 연동됨
                  </span>
                  <button
                    type="button"
                    onClick={() => handleJumpToPassportRegistration('family')}
                    className="text-[11.5px] font-bold text-teal-700 hover:text-teal-900 hover:underline cursor-pointer"
                  >
                    가족 얼굴 인식키도 추가하기 →
                  </button>
                </>
              ) : (
                <span className="text-[11.5px] font-semibold text-teal-700">
                  ✓ 귀신비서에 등록된 얼굴 인식키 연동됨
                </span>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13.5px] font-bold text-slate-900">
                2. 겹치는 중복 없이 고화질 원본만 공유
              </span>
              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-teal-700 text-[11px] font-semibold shrink-0 whitespace-nowrap">
                평생 0원
              </span>
            </div>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              {loungeType === 'club'
                ? '회원들이 각자 찍어 겹치는 사진은 가장 선명한 고화질 원본 1장으로 깔끔하게 모이며, 카톡처럼 만료되거나 화질이 깨지지 않습니다.'
                : loungeType === 'student'
                ? '동창들이 각자 찍어 겹치는 사진은 가장 선명한 고화질 원본 1장으로 깔끔하게 모이며, 카톡처럼 만료되거나 화질이 깨지지 않습니다.'
                : '가족끼리 각자 찍어 겹치는 사진은 가장 선명한 고화질 원본 1장으로 깔끔하게 모이며, 카톡처럼 만료되거나 화질이 깨지지 않습니다.'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13.5px] font-bold text-slate-900">
                3. 인물·장소·상황 1초 검색
              </span>
              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-teal-700 text-[11px] font-semibold shrink-0 whitespace-nowrap">
                이름으로 바로 찾기
              </span>
            </div>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              {loungeType === 'club'
                ? '“설악산 영철 정상”, “가을 모임 단체사진”처럼 등록한 회원 이름에 장소·상황을 더해 수천 장 속에서도 1초 만에 찾아냅니다.'
                : loungeType === 'student'
                ? '“경주 영순 수학여행”, “운동장 체육대회”처럼 등록한 친구 이름에 장소·상황을 더해 수십 년 추억 속에서도 1초 만에 찾아냅니다.'
                : '“제주도 영순 노을”, “거실 민준 걸음마”처럼 얼굴 인식키에 등록한 이름에 장소·상황을 더해 수만 장 속에서도 1초 만에 찾아냅니다.'}
            </p>
          </div>
        </div>
      </section>

      {/* 2단: 위 설명 섹션과 분리된 하단 액션 섹션 (좌측: 작동 방식 한눈에 보기 / 우측 끝: 방 만들기) + 같은 섹션 내 인포그래픽 브리핑 펼침 */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowOnboardingPreview((prev) => !prev)}
            className={`px-4 py-2.5 rounded-xl border text-[13px] font-bold cursor-pointer transition-colors ${
              showOnboardingPreview
                ? 'bg-slate-900 border-slate-900 text-white'
                : 'bg-teal-50/80 hover:bg-teal-100/80 border-teal-300 text-teal-900'
            }`}
          >
            {showOnboardingPreview
              ? `${dedicatedRoomLabel} 작동 방식 접기 ▴`
              : `${dedicatedRoomLabel} 작동 방식 한눈에 보기 ▾`}
          </button>

          <button
            type="button"
            onClick={() => useSaySeeStore.getState().requestAddMyPhotosToSharedRoom()}
            className="ghosti-signature-orange-cta ml-auto px-5 py-2.5 rounded-xl text-[13.5px] font-extrabold inline-flex items-center gap-2 cursor-pointer transition-all"
          >
            <span>{primaryCtaLabel}</span>
            <span className="ghosti-cta-arrow" aria-hidden="true">
              →
            </span>
          </button>
        </div>

        {showOnboardingPreview && (
          <div className="pt-5 border-t border-slate-200 flex flex-col gap-5">
            <PhotoShareInfographicBriefing
              loungeType={loungeType}
              dedicatedRoomLabel={dedicatedRoomLabel}
            />

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[13px] font-semibold text-slate-700 break-keep">
                작동 방식을 확인하셨다면, 내 기기에 자동 분류된 사진으로 우리 {roomTypeKo} 사진방을 바로 만들어 보세요.
              </span>
              <button
                type="button"
                onClick={() => useSaySeeStore.getState().requestAddMyPhotosToSharedRoom()}
                className="ghosti-signature-orange-cta px-5 py-2.5 rounded-xl text-[13px] font-extrabold inline-flex items-center gap-2 cursor-pointer transition-all"
              >
                <span>{primaryCtaLabel}</span>
                <span className="ghosti-cta-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
