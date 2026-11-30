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
import { scrollAppToTop } from '../shared/dashboardNavState';

export const PhotoShareInfographicBriefing: React.FC<{
  loungeType: LoungeType;
  dedicatedRoomLabel?: string;
}> = ({ loungeType, dedicatedRoomLabel }) => {
  const [activeStep, setActiveStep] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [selectedQueryIdx, setSelectedQueryIdx] = useState<number>(0);

  const roomLabel =
    dedicatedRoomLabel ||
    (loungeType === 'club' ? '모임방' : loungeType === 'student' ? '동창회방' : '가족방');

  const peopleTagExample =
    loungeType === 'club'
      ? '나 · 총무 · 동호회 회원'
      : loungeType === 'student'
      ? '나 · 동창 친구들'
      : '나 · 배우자 · 아이 · 반려동물';

  const memberTitleA =
    loungeType === 'club' ? '박총무 스마트폰/PC' : loungeType === 'student' ? '영철(동창) 스마트폰/PC' : '엄마 스마트폰/PC';
  const memberGroupRoleKo =
    loungeType === 'club' ? '회원' : loungeType === 'student' ? '동창' : '가족';

  const searchPresets = useMemo(
    () =>
      loungeType === 'club'
        ? [
            {
              q: '설악산 가을 단체사진',
              tags: ['👥 구도: 회원 단체컷 ✓', '📍 장소: 설악산 ✓', '⛰️ 상황: 가을 정기산행 ✓'],
              result: '2025.10 가을 정기산행 원본 (4032×3024)',
            },
            {
              q: '정기모임 뒤풀이 맛집',
              tags: ['🍲 상황: 뒤풀이 식사 ✓', '🍂 시기: 가을 ✓', '📍 모임 추천 맛집 ✓'],
              result: '2025.11 정기모임 기념 단체 원본 (3840×2160)',
            },
            {
              q: '봄 산행 정상 완등',
              tags: ['📍 장소: 남한산성 ✓', '⛰️ 상황: 정상 완등 ✓', '📅 동반 코스 ✓'],
              result: '2026.04 봄 산행 뒤풀이 원본 (4000×3000)',
            },
          ]
        : loungeType === 'student'
        ? [
            {
              q: '경주 불국사 수학여행',
              tags: ['📍 장소: 경주 불국사 ✓', '🎒 상황: 학창시절 수학여행 ✓', '👥 친구들 단체컷 ✓'],
              result: '1989년 봄 불국사 수학여행 스캔 원본',
            },
            {
              q: '모교 운동장 체육대회',
              tags: ['📍 장소: 모교 운동장 ✓', '🏃 상황: 가을 체육대회 ✓', '🎓 추억 트랙 ✓'],
              result: '학창시절 가을 운동회 단체 원본',
            },
            {
              q: '동창 송년회 모임',
              tags: ['👥 구도: 동창 모임 ✓', '✨ 상황: 연말 송년회 ✓', '📸 최근 근황 ✓'],
              result: '동기 송년 모임 고해상도 원본 (4032×3024)',
            },
          ]
        : [
            {
              q: '제주도 가족여행 해변 노을',
              tags: ['🌅 상황: 해변 노을 ✓', '📍 장소: 제주도 ✓', '👨‍👩‍👧 가족 전체 동반 ✓'],
              result: '제주 가족여행 해변 노을 원본 (4032×3024)',
            },
            {
              q: '거실 아이 첫 걸음마',
              tags: ['👶 인물: 아이 ✓', '🏠 장소: 우리집 거실 ✓', '👣 상황: 첫 걸음마 순간 ✓'],
              result: '우리집 거실 첫 걸음마 순간 원본 (3840×2160)',
            },
            {
              q: '공원 반려동물 주말 산책',
              tags: ['🐶 반려동물: 강아지 ✓', '🌳 장소: 주말 공원 ✓', '☀️ 상황: 야외 산책 ✓'],
              result: '주말 공원 잔디밭 반려동물 스냅 원본 (4000×3000)',
            },
          ],
    [loungeType]
  );

  const stepsMeta: Array<{ badge: string; shortTitle: string; subBadge: string }> = [
    { badge: 'STEP 1', shortTitle: '얼굴 인식키 자동 선별', subBadge: '사생활 제외' },
    { badge: 'STEP 2', shortTitle: '초대 수락 ➔ 썸네일 즉시 쏙', subBadge: '원본 전송 없음' },
    { badge: 'STEP 3', shortTitle: `${memberGroupRoleKo}도 사진 추가 & 원본 정돈`, subBadge: '용량 걱정 없음' },
    { badge: 'STEP 4', shortTitle: '등록 이름으로 1초 검색', subBadge: '귀신검색 연동' },
    { badge: 'STEP 5', shortTitle: '10장으로 바로 실전 테스트', subBadge: '⚡ 1초 체험' },
  ];

  const activePreset = searchPresets[selectedQueryIdx] || searchPresets[0];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <h3 className="text-[16.5px] sm:text-[18.5px] font-extrabold text-slate-900 tracking-tight break-keep">
          {roomLabel} 자동 정리 및 실전 체험 5단계
        </h3>
      </div>

      {/* 상단 5단계 클릭 폴더 탭 ↔ 하단 다이어그램 스테이지 일체형 */}
      <div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 items-end">
          {stepsMeta.map((st, idx) => {
            const isActive = activeStep === idx;
            return (
              <button
                key={st.badge}
                type="button"
                onClick={() => setActiveStep(idx as 0 | 1 | 2 | 3 | 4)}
                className={`p-2.5 sm:p-3 text-left transition-all cursor-pointer flex flex-col gap-1 relative ${
                  isActive
                    ? 'bg-slate-50 border-2 border-teal-600 lg:border-b-0 rounded-xl lg:rounded-t-xl lg:rounded-b-none lg:pb-4 lg:-mb-[2px] text-teal-950 z-20 shadow-xs'
                    : 'bg-slate-100/90 hover:bg-white border border-slate-300 hover:border-slate-400 rounded-xl lg:mb-1.5 text-slate-700 opacity-85 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] sm:text-[10.5px] font-extrabold ${
                      isActive ? 'bg-teal-600 text-white' : 'bg-white border border-slate-300 text-teal-800'
                    }`}
                  >
                    {st.badge}
                  </span>
                  <span
                    className={`text-[9.5px] sm:text-[10px] font-semibold shrink-0 ${
                      isActive ? 'text-teal-700' : 'text-slate-500'
                    }`}
                  >
                    {st.subBadge}
                  </span>
                </div>
                <div className="text-[12px] sm:text-[13px] font-extrabold tracking-tight break-keep">
                  {st.shortTitle}
                </div>
              </button>
            );
          })}
        </div>

        {/* 하단 고정 높이 시각 다이어그램 스테이지 (선택된 STEP 탭과 2px 테두리 일체형) */}
        <div className="min-h-[270px] rounded-xl lg:rounded-t-none lg:rounded-b-2xl bg-slate-50 border-2 border-teal-600 p-4 sm:p-6 flex flex-col justify-center relative z-10 mt-2 lg:mt-0">
          {activeStep === 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-11 gap-3.5 items-center">
            {/* 입력 기기 */}
            <div className="lg:col-span-3 rounded-xl bg-white border border-slate-300 p-4 text-center space-y-1.5 shadow-2xs">
              <div className="text-[22px]">📱 💻</div>
              <div className="text-[13.5px] font-extrabold text-slate-900">내 폰 · PC 사진첩</div>
              <div className="text-[11.5px] text-slate-500 font-medium">
                일상 · 영수증 · 여행 수천 장 혼재
              </div>
            </div>

            <div className="lg:col-span-1 text-center font-extrabold text-teal-700 text-[18px]">
              ➔
            </div>

            {/* 필터 분기 */}
            <div className="lg:col-span-4 flex flex-col gap-2.5">
              <div className="rounded-xl bg-white/80 border border-dashed border-rose-300 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[16px]">🧾</span>
                  <span className="text-[12px] line-through text-slate-400 truncate">
                    영수증 · 캡처 · 서류 · 개인 사진
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold shrink-0">
                  자동 제외
                </span>
              </div>

              <div className="rounded-xl bg-teal-50 border-2 border-teal-500 px-3.5 py-3 space-y-1 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-extrabold text-teal-950">
                    🔑 얼굴 인식키 매칭 ({peopleTagExample})
                  </span>
                  <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[10.5px] font-bold shrink-0">
                    자동 추천
                  </span>
                </div>
                <div className="text-[11.5px] font-semibold text-teal-900">
                  🌅 같은 날 함께 찍은 여행 · 풍경 · 맛집 사진 동반 포함
                </div>
              </div>
            </div>

            <div className="lg:col-span-1 text-center font-extrabold text-[#EA580C] text-[18px]">
              ➔
            </div>

            {/* 최종 내 확인 */}
            <div className="lg:col-span-2 rounded-xl bg-[#FFF7ED] border-2 border-[#FB923C] p-4 text-center space-y-1.5 shadow-2xs">
              <div className="text-[20px]">👆 ✅</div>
              <div className="text-[13px] font-extrabold text-[#9A3412] break-keep">
                내가 눈으로 보고 [확인] 클릭
              </div>
              <div className="text-[11px] font-semibold text-slate-700 break-keep">
                허락 없이는 단 1장도 안 올라감
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: 초대 수락 ➔ 초경량 썸네일만 즉시 쏙 (가장 중요한 최초 공유 상황) */}
        {activeStep === 1 && (
          <div className="flex flex-col gap-3.5">
            <div className="grid grid-cols-1 lg:grid-cols-11 gap-3 items-center">
              {/* 방장 PC */}
              <div className="lg:col-span-3 rounded-xl bg-white border border-slate-300 p-3.5 space-y-1 text-center shadow-2xs">
                <div className="text-[11px] font-bold text-teal-700">방장 기기 (PC / 폰)</div>
                <div className="text-[14px] font-extrabold text-slate-900">
                  💻 고화질 원본 수천 장
                </div>
                <div className="text-[11.5px] text-slate-500">수십 GB 원본은 내 자리에 보존</div>
              </div>

              <div className="lg:col-span-1 text-center font-extrabold text-teal-700 text-[18px]">
                ➔
              </div>

              {/* 중매: 원본 전송 없이 썸네일만 */}
              <div className="lg:col-span-3 rounded-xl bg-teal-50 border-2 border-teal-600 p-3.5 space-y-1 text-center shadow-2xs">
                <div className="text-[11px] font-extrabold text-teal-800">초대 수락 즉시 동기화</div>
                <div className="text-[14px] font-extrabold text-teal-950">
                  ✨ 초경량 썸네일 & 태그 목록
                </div>
                <div className="text-[11.5px] font-bold text-teal-700">
                  원본 전송 없음 (수십 GB 전송 0회)
                </div>
              </div>

              <div className="lg:col-span-1 text-center font-extrabold text-teal-700 text-[18px]">
                ➔
              </div>

              {/* 참여자 기기 */}
              <div className="lg:col-span-3 rounded-xl bg-white border border-slate-300 p-3.5 space-y-1 text-center shadow-2xs">
                <div className="text-[11px] font-bold text-[#EA580C]">{memberTitleA}</div>
                <div className="text-[14px] font-extrabold text-slate-900">
                  📱 1초 만에 전체 앨범 구경
                </div>
                <div className="text-[11.5px] font-semibold text-slate-700">
                  용량 걱정 없음 (수천 장에 불과 몇 MB)
                </div>
              </div>
            </div>

            {/* 안내 배너 */}
            <div className="rounded-xl bg-teal-50/80 border border-teal-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
              <div className="flex items-center gap-2">
                <span className="text-[16px]">💌</span>
                <span className="font-extrabold text-teal-950">
                  방장이 초대장을 보내고 {memberGroupRoleKo}이 수락하면?
                </span>
                <span className="text-teal-900">
                  무거운 사진 원본 대신 <strong>가벼운 썸네일과 인물·장소 태그</strong>만 1초 만에 쏙 전달되어 폰 용량을 전혀 차지하지 않습니다.
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-teal-600 text-white text-[11px] font-bold shrink-0">
                방장 PC가 꺼져도 24시간 열람
              </span>
            </div>
          </div>
        )}

        {/* STEP 3: 구성원도 내 사진 추가 & 진짜 원본이나 고화질로 선별 정리 */}
        {activeStep === 2 && (
          <div className="flex flex-col gap-3.5">
            <div className="grid grid-cols-1 lg:grid-cols-11 gap-3 items-center">
              {/* 참여자 사진 추가 */}
              <div className="lg:col-span-3 rounded-xl bg-white border border-slate-300 p-3.5 space-y-1 text-center shadow-2xs">
                <div className="text-[11px] font-bold text-[#EA580C]">{memberGroupRoleKo} 기기에서</div>
                <div className="text-[14px] font-extrabold text-slate-900">
                  📸 내가 찍은 사진 1탭 추가
                </div>
                <div className="text-[11.5px] text-slate-500">새 사진 변화분만 가볍게 등록</div>
              </div>

              <div className="lg:col-span-1 text-center font-extrabold text-[#EA580C] text-[18px]">
                ＋
              </div>

              {/* 기존 방 사진과 비교 */}
              <div className="lg:col-span-3 rounded-xl bg-white border border-slate-300 p-3.5 space-y-1 text-center shadow-2xs">
                <div className="text-[11px] font-bold text-teal-700">스마트 중복 감별</div>
                <div className="text-[14px] font-extrabold text-slate-900">
                  ⚖️ 같은 순간 사진 대조
                </div>
                <div className="text-[11.5px] text-slate-500">카톡 전송본 vs 촬영 원본 비교</div>
              </div>

              <div className="lg:col-span-1 text-center font-extrabold text-[#EA580C] text-[18px]">
                ➔
              </div>

              {/* 진짜 원본 선별 정리 */}
              <div className="lg:col-span-3 rounded-xl bg-[#FFF7ED] border-2 border-[#FB923C] p-3.5 space-y-1 text-center shadow-2xs">
                <div className="text-[11px] font-extrabold text-[#9A3412]">진짜 원본 선별 정리</div>
                <div className="text-[14px] font-extrabold text-[#9A3412]">
                  ✨ 진짜 원본 1장으로 자동 교체
                </div>
                <div className="text-[11.5px] font-bold text-slate-700">
                  중복 없이 앨범 자동 정돈
                </div>
              </div>
            </div>

            {/* 중복 자동 승격 예시 바 */}
            <div className="rounded-xl bg-[#FFF7ED] border border-[#FDBA74] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-600 font-semibold line-through">
                  📱 먼저 올라와 있던 카톡 저화질본
                </span>
                <span className="font-bold text-[#EA580C]">➔</span>
                <span className="px-2 py-0.5 rounded bg-[#EA580C] text-white font-bold">
                  📸 다른 {memberGroupRoleKo}이 올린 4K 진짜 원본 감지!
                </span>
              </div>
              <span className="font-extrabold text-[#9A3412] break-keep">
                ✓ 댓글 · 반응은 그대로 보존한 채 진짜 원본 1장으로 자동 교체 선별 정리됩니다!
              </span>
            </div>
          </div>
        )}

        {activeStep === 3 && (
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-bold text-slate-600">예시 검색어 눌러보기:</span>
              {searchPresets.map((sp, idx) => {
                const on = selectedQueryIdx === idx;
                return (
                  <button
                    key={sp.q}
                    type="button"
                    onClick={() => setSelectedQueryIdx(idx)}
                    className={`px-3 py-1.5 rounded-lg text-[12.5px] font-bold border cursor-pointer transition-colors ${
                      on
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                    }`}
                  >
                    “{sp.q}”
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-center">
              <div className="lg:col-span-5 rounded-xl bg-white border-2 border-slate-300 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                  <span className="text-[14.5px] font-extrabold text-slate-900">
                    🔎 {activePreset.q}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[11px] font-bold shrink-0">
                    1초 소환
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activePreset.tags.map((tg) => (
                    <span
                      key={tg}
                      className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-900 text-[11.5px] font-bold"
                    >
                      {tg}
                    </span>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-1 text-center font-extrabold text-teal-700 text-[18px]">
                ➔
              </div>

              <div className="lg:col-span-6 rounded-xl bg-[#FFF7ED] border border-[#FDBA74] p-4 space-y-1.5">
                <div className="text-[13.5px] font-extrabold text-[#9A3412]">
                  ✓ {activePreset.result} 즉시 발견!
                </div>
                <div className="text-[12px] font-semibold text-slate-800 leading-relaxed break-keep">
                  이 {roomLabel} 안에서는 물론, 내 PC 전용 폴더에 받아둔 타인 공유 원본까지 바탕화면{' '}
                  <strong className="text-teal-800">Ctrl+0 『귀신검색』</strong>에서 한 번에 검색됩니다.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: 10장으로 바로 실전 테스트 */}
        {activeStep === 4 && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 lg:grid-cols-11 gap-3 items-center">
              {/* 1) 10장만 가볍게 선택 */}
              <div className="lg:col-span-3 rounded-xl bg-white border border-slate-300 p-4 space-y-1.5 text-center shadow-2xs">
                <div className="text-[22px]">📸 🔟</div>
                <div className="text-[14px] font-extrabold text-slate-900">
                  아무 생각 없이 10장만 콕!
                </div>
                <div className="text-[11.5px] text-slate-500 font-medium break-keep">
                  수천 장 고민 없이 최근 일상·여행 사진 10장만 선택
                </div>
              </div>

              <div className="lg:col-span-1 text-center font-extrabold text-[#EA580C] text-[18px]">
                ➔
              </div>

              {/* 2) 가족 1명 or 내 다른 계정(폰/PC) 초대 */}
              <div className="lg:col-span-4 rounded-xl bg-[#FFF7ED] border-2 border-[#FB923C] p-4 space-y-1.5 shadow-2xs">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[13px] font-extrabold text-[#9A3412]">
                    💌 딱 1명만 링크 초대해 보기
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#EA580C] text-white text-[10px] font-bold shrink-0">
                    부담 0%
                  </span>
                </div>
                <div className="text-[12px] text-slate-700 leading-relaxed break-keep">
                  · <strong>가족 1명</strong>에게 초대장 카톡으로 톡 보내거나,
                  <br />· <strong>내 다른 계정</strong>을 초대해 내 핸드폰 ⇄ PC 간에 1초 만에 썸네일 뜨는 걸 바로 테스트해 보세요!
                </div>
              </div>

              <div className="lg:col-span-1 text-center font-extrabold text-teal-700 text-[18px]">
                ➔
              </div>

              {/* 3) 즉시 실감 */}
              <div className="lg:col-span-2 rounded-xl bg-teal-50 border-2 border-teal-600 p-4 space-y-1.5 text-center shadow-2xs">
                <div className="text-[20px]">⚡ 😲</div>
                <div className="text-[13px] font-extrabold text-teal-950">
                  “아! 이렇게 가볍네!”
                </div>
                <div className="text-[11px] font-semibold text-teal-800 break-keep">
                  폰 용량 0% · 1초 열람 실감
                </div>
              </div>
            </div>

            {/* 바로 해보기 액션 안내 */}
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-3">
              <span className="text-[12.5px] font-bold text-slate-700 break-keep">
                복잡한 설정 없이, 아래 [방 만들기] 버튼으로 10장만 골라 바로 시작해보세요!
              </span>
              <button
                type="button"
                onClick={() => useSaySeeStore.getState().requestAddMyPhotosToSharedRoom()}
                className="ghosti-signature-orange-cta px-4 py-2 rounded-xl text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-md transition-all"
              >
                <span>지금 10장 골라 바로 실전 테스트해보기</span>
                <span className="ghosti-cta-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            </div>
          </div>
        )}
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
    <div id="photo-share-main-top" className="flex flex-col gap-5 scroll-mt-24" data-allow-secretary-jump="true">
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
            onClick={() => {
              setShowOnboardingPreview((prev) => {
                const nextState = !prev;
                // 펼쳐진 상태(▴)에서 접을 때나 클릭 시 상단(#photo-share-main-top)으로 부드럽게 복귀
                if (!nextState) {
                  const targetEl = document.getElementById('photo-share-main-top');
                  if (targetEl) {
                    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  } else {
                    scrollAppToTop();
                  }
                }
                return nextState;
              });
            }}
            className={`px-4 py-2.5 rounded-xl border text-[13px] font-bold cursor-pointer transition-colors ${
              showOnboardingPreview
                ? 'bg-slate-900 border-slate-900 text-white'
                : 'bg-teal-50/80 hover:bg-teal-100/80 border-teal-300 text-teal-900'
            }`}
          >
            {showOnboardingPreview
              ? `${dedicatedRoomLabel} 작동 안내 ▴`
              : `${dedicatedRoomLabel} 작동 안내 ▾`}
          </button>

          {!showOnboardingPreview && (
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
          )}
        </div>

        {showOnboardingPreview && (
          <div className="pt-5 border-t border-slate-200 flex flex-col gap-5">
            <PhotoShareInfographicBriefing
              loungeType={loungeType}
              dedicatedRoomLabel={dedicatedRoomLabel}
            />

            {/* 하단 단일 안내 & 액션 바 (중복 멘트 제거 및 깔끔 통합) */}
            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-[13px] font-bold text-slate-800 break-keep">
                  💡 처음엔 부담 없이 일상 사진 10장만 골라 가볍게 공유해 보세요!
                </span>
                <span className="text-[12px] text-slate-500 break-keep">
                  폰 용량 걱정 없이 얼마나 가볍고 편리하게 우리 {dedicatedRoomLabel}이 완성되는지 바로 감이 옵니다.
                </span>
              </div>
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
