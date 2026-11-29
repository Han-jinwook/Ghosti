import React, { useEffect, useMemo, useState } from 'react';
import type { FamilyRoomId, LoungeType } from '../../types/saysee';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import { parseShareInviteInput } from '../../services/shareInviteDeepLinkBridge';
import { SHOWROOM_BEFORE_AFTER_MENU_CASES } from '../../components/showroom/showroomDataAndUtils';
import { jumpToGhostSecretary } from '../../components/GhostSecretaryFirstGuard';
import {
  PASSPORT_REG_STATE_EVENT,
  getConfirmedSelfPassportView,
  loadPassportFlowState,
  openPassportRegistration,
  type PassportRegMode,
} from '../../services/passportRegistrationFlow';
import { useCustomFamilyRoomSlots } from './customFamilyRoomSlots';

export const SAMPLE_FAMILY_PHOTOS: string[] = [
  'TRV_20250720_1136.jpg',
  'TRV_20250720_1139.jpg',
  'IMG_20250515_1053.jpg',
  'IMG_20250618_1045_아기거실걸음마.jpg',
  'IMG_20250904_1120_아기애착인형낮잠.jpg',
  'PET_20250610_1091.jpg',
];

export const SAMPLE_FAMILY_GROUPS: {
  key: 'summer2024' | 'outing2026';
  label: string;
  photos: string[];
}[] = [
  {
    key: 'summer2024',
    label: '가족 여행 · 함께 찍은 풍경 묶음',
    photos: [
      'TRV_20250720_1136.jpg',
      'TRV_20250720_1139.jpg',
      'IMG_20250515_1053.jpg',
      'PET_20250610_1091.jpg',
    ],
  },
  {
    key: 'outing2026',
    label: '우리집 일상 · 아이 성장 묶음',
    photos: [
      'IMG_20250618_1045_아기거실걸음마.jpg',
      'IMG_20250904_1120_아기애착인형낮잠.jpg',
      'IMG_20250515_1053.jpg',
      'PET_20250610_1091.jpg',
    ],
  },
];

export const SAMPLE_FAMILY_THUMB_BASE = '/sample_photos_301/';

const SAMPLE_PHOTO_CAPTIONS: Record<string, { title: string; badge: string; desc: string }> = {
  'TRV_20250720_1136.jpg': {
    title: '서해안 해변 노을 가족 여행',
    badge: '함께 찍은 풍경 자동 포함',
    desc: '가족 사진과 같은 날 찍은 바다·노을 풍경도 놓치지 않고 한 공간으로 자동 분류됩니다.',
  },
  'TRV_20250720_1139.jpg': {
    title: '가족 여행 맛집 상차림',
    badge: '여행 코스 자동 묶음',
    desc: '여행 중 함께 찍은 식당·음식 사진도 날짜와 시간대를 기준으로 가족 여행 앨범에 함께 정리됩니다.',
  },
  'IMG_20250515_1053.jpg': {
    title: '주말 공원 산책 가족 스냅',
    badge: '가족 인물 자동 분류',
    desc: '카톡처럼 기간이 지나도 만료되지 않고 원본 해상도 그대로 가족 모두가 언제든 꺼내 봅니다.',
  },
  'IMG_20250618_1045_아기거실걸음마.jpg': {
    title: '거실 첫 걸음마 순간',
    badge: '인물·상황 1초 검색',
    desc: '“걸음마”, “거실 아기”처럼 기억나는 단어만 치면 수천 장 중 원하는 사진을 1초 만에 찾습니다.',
  },
  'IMG_20250904_1120_아기애착인형낮잠.jpg': {
    title: '애착인형과 낮잠 자는 모습',
    badge: '양가 부모님 실시간 공유',
    desc: '초대 링크 한 번이면 설치나 복잡한 가입 없이 양가 부모님도 선명한 화면으로 바로 감상합니다.',
  },
  'PET_20250610_1091.jpg': {
    title: '우리집 반려견 산책 한 컷',
    badge: '가족·반려견 자동 인식',
    desc: '우리 가족과 반려견 사진만 따로 골라낼 필요 없이 AI가 알아서 분류해 한자리에 모아둡니다.',
  },
};

export const SampleSharedRoomExperienceCard: React.FC<{
  loungeType: LoungeType;
  familyRoom: FamilyRoomId;
}> = ({ loungeType, familyRoom }) => {
  const isLoadingSharedRoomPhotos = useSaySeeStore((s) => s.isLoadingSharedRoomPhotos);
  const faceClusters = useSaySeeStore((s) => s.faceClusters);
  const { getDisplayName: getFamilyRoomDisplayName } = useCustomFamilyRoomSlots();
  const [showInvitePasteBox, setShowInvitePasteBox] = useState(false);
  const [invitePasteDraft, setInvitePasteDraft] = useState('');
  const [showOnboardingPreview, setShowOnboardingPreview] = useState(false);
  const [previewSubTab, setPreviewSubTab] = useState<'experience' | 'cases'>('experience');
  const [selectedGroupKey, setSelectedGroupKey] = useState<'summer2024' | 'outing2026'>('summer2024');
  const [pickedSamplePhoto, setPickedSamplePhoto] = useState<string>(SAMPLE_FAMILY_PHOTOS[0]);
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
      ? '자동 분류된 모임 사진 확인하고 방 열기'
      : loungeType === 'student'
      ? '자동 분류된 동창회 사진 확인하고 방 열기'
      : `자동 분류된 ${roomTypeKo} 사진 확인하고 방 열기`;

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

  const handleOpenReceivedInvite = async () => {
    try {
      const clipText = await navigator.clipboard?.readText?.();
      if (clipText && parseShareInviteInput(clipText)) {
        await useSaySeeStore.getState().applyShareInviteDeepLink(clipText);
        return;
      }
    } catch {
      /* 브라우저/iOS 권한에 따라 직접 입력칸 오픈 */
    }
    setShowInvitePasteBox((prev) => !prev);
  };

  const handleSubmitInviteDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await useSaySeeStore.getState().applyShareInviteDeepLink(invitePasteDraft);
    if (ok) {
      setShowInvitePasteBox(false);
      setInvitePasteDraft('');
    } else {
      useSaySeeStore
        .getState()
        .showToast('유효한 공유방 초대 링크 또는 초대 문구를 입력해 주세요.');
    }
  };

  const photoShareCase = SHOWROOM_BEFORE_AFTER_MENU_CASES.find((c) => c.id === 'photo-share');
  const activeSampleGroup =
    SAMPLE_FAMILY_GROUPS.find((g) => g.key === selectedGroupKey) || SAMPLE_FAMILY_GROUPS[0];
  const activeSampleMeta =
    SAMPLE_PHOTO_CAPTIONS[pickedSamplePhoto] || SAMPLE_PHOTO_CAPTIONS[SAMPLE_FAMILY_PHOTOS[0]];

  const dedicatedRoomLabel =
    loungeType === 'club' ? '모임방' : loungeType === 'student' ? '동창회방' : '가족방';
  const targetPhotoLabel =
    loungeType === 'club' ? '모임 사진' : loungeType === 'student' ? '동창회 사진' : '가족 사진';

  return (
    <div className="flex flex-col gap-5" data-allow-secretary-jump="true">
      {/* 1단: 첫 방문 게스트 & 미개설(0장) 상태 전용 기본 안내 + 행동 시작 카드 */}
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

        {/* 3대 핵심 가치 요약 카드 (2귀신 스타일 3열 정돈) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2.5">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-bold text-slate-900">
                  1. 얼굴 인식키 자동 추천 & 내가 확인 후 정리
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-teal-700 text-[11px] font-semibold shrink-0">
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
              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-teal-700 text-[11px] font-semibold">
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
                3. 인물·장소 1초 검색 & 크게 보기
              </span>
              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-teal-700 text-[11px] font-semibold">
                TV·모니터 연동
              </span>
            </div>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              “제주도 노을”, “아기 걸음마” 한 마디로 1초 만에 찾고, 명절이나 모임 날 거실 모니터·TV에 띄워 다 같이 감상합니다.
            </p>
          </div>
        </div>

        {/* 방문자 목적별 명확한 3대 행동 버튼 (샘플 미리보기 / 내 방 열기 / 받은 초대장 입장) */}
        <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => useSaySeeStore.getState().requestAddMyPhotosToSharedRoom()}
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[13.5px] font-bold shadow-xs cursor-pointer transition-colors"
            >
              {primaryCtaLabel}
            </button>

            <button
              type="button"
              onClick={() => setShowOnboardingPreview((prev) => !prev)}
              className={`px-4 py-2.5 rounded-xl border text-[13px] font-bold cursor-pointer transition-colors ${
                showOnboardingPreview
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-teal-50/80 hover:bg-teal-100/80 border-teal-300 text-teal-900'
              }`}
            >
              {showOnboardingPreview ? '샘플 가족방 미리보기 접기 ▴' : '온보딩 샘플 가족방 미리보기 ▾'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleOpenReceivedInvite()}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-[12.5px] font-semibold cursor-pointer transition-colors self-start sm:self-auto"
          >
            받은 초대 링크로 바로 입장하기
          </button>
        </div>

        {showInvitePasteBox && (
          <form
            onSubmit={(e) => void handleSubmitInviteDraft(e)}
            className="w-full max-w-xl p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <input
              type="text"
              value={invitePasteDraft}
              onChange={(e) => setInvitePasteDraft(e.target.value)}
              placeholder="카톡이나 문자로 전달받은 초대 링크(URL)를 여기에 붙여넣어 주세요"
              className="flex-1 px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-slate-900 text-[13px] outline-none focus:border-teal-600"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[13px] font-bold cursor-pointer shrink-0 transition-colors"
            >
              초대방 입장
            </button>
          </form>
        )}
      </section>

      {/* 2단: 온보딩 페이지에 구현된 사진 공유 샘플 체험 & Before/After 활용 사례 그대로 펼쳐보기 */}
      {showOnboardingPreview && (
        <section className="p-6 sm:p-7 rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 text-[11.5px] font-bold">
                  온보딩 미리보기 · 가입 없이 체험
                </span>
                <span className="text-[12.5px] text-slate-500 font-medium">
                  실제 사진방이 열렸을 때 어떻게 보이고 정리되는지 미리 확인해 보세요
                </span>
              </div>
              <h3 className="text-[17px] sm:text-[19px] font-extrabold text-slate-900">
                가족 · 동호회 · 동창회 사진 공유방 미리보기
              </h3>
            </div>

            <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => setPreviewSubTab('experience')}
                className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-bold cursor-pointer transition-colors ${
                  previewSubTab === 'experience'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                샘플 사진방 눌러보기
              </button>
              <button
                type="button"
                onClick={() => setPreviewSubTab('cases')}
                className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-bold cursor-pointer transition-colors ${
                  previewSubTab === 'cases'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Before vs After 비교
              </button>
            </div>
          </div>

          {previewSubTab === 'experience' ? (
            <div className="flex flex-col gap-4">
              {/* 샘플 묶음 선택 탭 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] font-semibold text-slate-500">
                    자동 분류된 샘플 묶음:
                  </span>
                  {SAMPLE_FAMILY_GROUPS.map((grp) => {
                    const active = grp.key === selectedGroupKey;
                    return (
                      <button
                        key={grp.key}
                        type="button"
                        onClick={() => {
                          setSelectedGroupKey(grp.key);
                          setPickedSamplePhoto(grp.photos[0]);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-[12.5px] font-semibold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                        }`}
                      >
                        {grp.label} ({grp.photos.length}장)
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 샘플 사진 썸네일 그리드 + 우측 상세 비교 스테이지 */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="lg:col-span-7 flex flex-col gap-2.5">
                  <div className="text-[12.5px] font-semibold text-slate-700">
                    사진을 클릭하면 우측에서 자동 분류 이유와 원본 보관 방식을 확인할 수 있습니다
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {activeSampleGroup.photos.map((fileName) => {
                      const isPicked = pickedSamplePhoto === fileName;
                      const meta = SAMPLE_PHOTO_CAPTIONS[fileName];
                      return (
                        <button
                          key={fileName}
                          type="button"
                          onClick={() => setPickedSamplePhoto(fileName)}
                          className={`group relative aspect-[4/3] sm:aspect-square rounded-xl overflow-hidden border-2 text-left cursor-pointer transition-all ${
                            isPicked
                              ? 'border-teal-600 ring-2 ring-teal-500/30 shadow-sm'
                              : 'border-slate-200 hover:border-slate-400 opacity-90 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={`${SAMPLE_FAMILY_THUMB_BASE}${fileName}`}
                            alt={meta?.title || '샘플 사진'}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-semibold">
                            {meta?.badge || '자동 분류'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-5 p-4 rounded-xl bg-white border border-slate-200 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[11.5px] font-bold">
                      {activeSampleMeta.badge}
                    </span>
                    <span className="text-[11.5px] text-slate-500 font-medium">
                      만료 기간 없음 · 원본 화질
                    </span>
                  </div>
                  <div className="aspect-[16/10] w-full rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                    <img
                      src={`${SAMPLE_FAMILY_THUMB_BASE}${pickedSamplePhoto}`}
                      alt={activeSampleMeta.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-[15px] font-bold text-slate-900 break-keep">
                      {activeSampleMeta.title}
                    </h4>
                    <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
                      {activeSampleMeta.desc}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl bg-rose-50/70 border border-rose-200 p-4 space-y-2">
                  <div className="text-[13px] font-bold text-rose-800">
                    Before (일반 메신저 단톡방 공유의 불편함)
                  </div>
                  <ul className="space-y-1.5 text-[13px] text-slate-700 leading-relaxed break-keep list-disc pl-4">
                    {(photoShareCase?.beforeItems || [
                      '메신저로 보낸 사진은 압축되어 화질이 저하되고, 일정 기간이 지나면 "만료된 파일입니다"가 떠서 다운로드 불가',
                      '수백 장의 여행·모임 사진을 내가 다시 일일이 골라 업로드하느라 피로감이 큼',
                    ]).map((bi, idx) => (
                      <li key={idx}>{bi}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl bg-[#ECFDF5]/80 border border-teal-200 p-4 space-y-2">
                  <div className="text-[13px] font-bold text-teal-800">
                    After (귀신같이 자동 분류 사진방)
                  </div>
                  <ul className="space-y-1.5 text-[13px] text-slate-800 font-medium leading-relaxed break-keep list-disc pl-4">
                    {(photoShareCase?.afterItems || [
                      'AI가 가족·모임 사진과 같은 날 찍은 풍경 사진을 자동으로 추려주어 확인 한 번이면 전용 공간으로 즉시 정리',
                      '만료 없는 원본 화질 그대로 보관하며 인물·장소·날짜로 1초 만에 검색',
                    ]).map((ai, idx) => (
                      <li key={idx}>{ai}</li>
                    ))}
                  </ul>
                </div>
              </div>
              {photoShareCase?.hookLine && (
                <div className="px-4 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-[13px] font-semibold text-slate-800 break-keep">
                  {photoShareCase.hookLine}
                </div>
              )}
            </div>
          )}

          {/* 미리보기 하단: 다음 단계(내 가족방 만들어 보기) 직결 CTA */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[13px] font-semibold text-slate-700 break-keep">
              미리보기로 확인하셨다면, 이제 내 기기에 자동 분류된 사진으로 우리 {roomTypeKo} 사진방을 바로 열어보세요.
            </span>
            <button
              type="button"
              onClick={() => useSaySeeStore.getState().requestAddMyPhotosToSharedRoom()}
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[13px] font-bold shadow-xs cursor-pointer transition-colors"
            >
              {primaryCtaLabel} →
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
