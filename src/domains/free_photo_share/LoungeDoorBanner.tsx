import React, { useEffect, useState } from 'react';
import type { FamilyRoomId, LoungeType } from '../../types/saysee';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import {
  CLUB_CATEGORY_OPTIONS,
  loadRoomDoorMeta,
  saveRoomDoorMeta,
  type ClubCategoryId,
} from './customFamilyRoomSlots';

interface LoungeDoorBannerProps {
  loungeType: 'family' | 'club' | 'student';
  roomSlotId: FamilyRoomId;
  roomTitle: string;
  isHost: boolean;
  memberNames?: string[];
  onOpenFacePassport?: () => void;
  onTriggerBigScreenCast?: () => void;
}

const BANNER_IMAGE_PATH: Record<'family' | 'club' | 'student', string> = {
  family: '/assets/lounge_headers/family_door_banner.webp',
  club: '/assets/lounge_headers/club_door_banner.webp',
  student: '/assets/lounge_headers/alumni_door_banner.webp',
};

export const LoungeDoorBanner: React.FC<LoungeDoorBannerProps> = ({
  loungeType,
  roomSlotId,
  roomTitle,
  isHost,
  memberNames = [],
  onOpenFacePassport,
  onTriggerBigScreenCast,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [doorMeta, setDoorMeta] = useState(() => loadRoomDoorMeta(loungeType, roomSlotId));
  const [editingNotice, setEditingNotice] = useState(false);
  const [noticeDraft, setNoticeDraft] = useState(doorMeta.clubNotice || '');
  const [alumniEraFilter, setAlumniEraFilter] = useState<'all' | 'retro' | 'recent'>('all');

  useEffect(() => {
    setImgFailed(false);
    const loaded = loadRoomDoorMeta(loungeType, roomSlotId);
    setDoorMeta(loaded);
    setNoticeDraft(loaded.clubNotice || '');
    setEditingNotice(false);
  }, [loungeType, roomSlotId]);

  const imgSrc = BANNER_IMAGE_PATH[loungeType];

  const handleSaveClubNotice = () => {
    const clean = noticeDraft.trim().slice(0, 80);
    const updated = saveRoomDoorMeta(loungeType, roomSlotId, { clubNotice: clean });
    setDoorMeta(updated);
    setEditingNotice(false);
    useSaySeeStore.getState().showToast('📌 모임 한줄 공지가 저장되었습니다.');
  };

  const handleChangeClubCategory = (catId: ClubCategoryId) => {
    const updated = saveRoomDoorMeta(loungeType, roomSlotId, { clubCategory: catId });
    setDoorMeta(updated);
  };

  const theme =
    loungeType === 'family'
      ? {
          wrapClass:
            'border-amber-200/90 bg-gradient-to-r from-[#FFFBF2] via-[#FEF3C7]/75 to-[#FDE68A]/55 text-amber-950',
          overlayClass:
            'bg-gradient-to-r from-[#FFFBF2]/95 via-[#FFFBF2]/80 to-[#FFFBF2]/20',
          badgeClass: 'bg-amber-600 text-white',
          subTextClass: 'text-amber-900/80',
        }
      : loungeType === 'club'
      ? {
          wrapClass:
            'border-emerald-200/90 bg-gradient-to-r from-[#ECFDF5] via-[#D1FAE5]/75 to-[#CCFBF1]/60 text-emerald-950',
          overlayClass:
            'bg-gradient-to-r from-[#ECFDF5]/95 via-[#ECFDF5]/80 to-[#ECFDF5]/20',
          badgeClass: 'bg-emerald-700 text-white',
          subTextClass: 'text-emerald-900/80',
        }
      : {
          wrapClass:
            'border-indigo-900/30 bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#312E81] text-amber-50',
          overlayClass:
            'bg-gradient-to-r from-[#0F172A]/92 via-[#0F172A]/78 to-[#0F172A]/25',
          badgeClass: 'bg-amber-400 text-slate-950',
          subTextClass: 'text-amber-100/85',
        };

  const clubCatOption =
    CLUB_CATEGORY_OPTIONS.find((o) => o.id === doorMeta.clubCategory) ||
    CLUB_CATEGORY_OPTIONS[0];

  const alumniDisplayTitle =
    loungeType === 'student' && doorMeta.alumniSchool && doorMeta.alumniClass
      ? `🎓 ${doorMeta.alumniSchool} ${doorMeta.alumniClass} 동창방`
      : roomTitle.startsWith('🎓')
      ? roomTitle
      : `🎓 ${roomTitle}`;

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border shadow-xs min-h-[118px] sm:min-h-[132px] flex flex-col justify-between p-4 sm:p-5 ${theme.wrapClass}`}
    >
      {/* 배경 아트워크 슬롯 (16:5 권장 · 파일 미배치 시 onError 자동 CSS 그라데이션 폴백) */}
      {!imgFailed && (
        <img
          src={imgSrc}
          alt=""
          aria-hidden="true"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-right pointer-events-none select-none"
        />
      )}
      {!imgFailed && (
        <div className={`absolute inset-0 pointer-events-none ${theme.overlayClass}`} />
      )}

      {/* 상단: 전용 명패 & 종목/분위기 배지 */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {loungeType === 'family' && (
            <>
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${theme.badgeClass}`}>
                🏠 가족 액자 대문
              </span>
              <h3 className="text-[17px] sm:text-[19px] font-extrabold tracking-tight truncate">
                {roomTitle}
              </h3>
            </>
          )}

          {loungeType === 'club' && (
            <>
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${theme.badgeClass}`}>
                [{clubCatOption.emoji} {clubCatOption.shortLabel}]
              </span>
              <h3 className="text-[17px] sm:text-[19px] font-extrabold tracking-tight truncate">
                {roomTitle}
              </h3>
              {isHost && (
                <select
                  aria-label="모임 종목 선택"
                  value={clubCatOption.id}
                  onChange={(e) => handleChangeClubCategory(e.target.value as ClubCategoryId)}
                  className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-white/90 border border-emerald-300 text-emerald-900 cursor-pointer"
                >
                  {CLUB_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.emoji} {opt.label}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}

          {loungeType === 'student' && (
            <>
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${theme.badgeClass}`}>
                교표 · 기수 명패
              </span>
              <h3 className="text-[17px] sm:text-[19px] font-extrabold tracking-tight truncate text-amber-100">
                {alumniDisplayTitle}
              </h3>
              {isHost && (
                <button
                  type="button"
                  onClick={() => useSaySeeStore.getState().setShowRenameSharedRoomModal(true)}
                  className="px-2 py-0.5 rounded-lg bg-white/15 hover:bg-white/25 border border-amber-300/40 text-amber-100 text-[11px] font-bold cursor-pointer transition-colors"
                >
                  ✏️ 학교·기수 설정
                </button>
              )}
            </>
          )}
        </div>

        {/* 우측 특화 퀵 액션 */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {loungeType === 'family' && (
            <>
              {onOpenFacePassport && (
                <button
                  type="button"
                  onClick={onOpenFacePassport}
                  className="px-2.5 py-1 rounded-lg bg-white/90 hover:bg-amber-50 border border-amber-300 text-amber-900 text-[11.5px] font-bold cursor-pointer transition-colors"
                >
                  🪪 가족 얼굴 인식키
                </button>
              )}
              {onTriggerBigScreenCast && (
                <button
                  type="button"
                  onClick={onTriggerBigScreenCast}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11.5px] font-bold cursor-pointer transition-colors shadow-2xs"
                >
                  💻 거실 모니터로 크게 보기
                </button>
              )}
            </>
          )}

          {loungeType === 'student' && (
            <div className="inline-flex items-center rounded-lg bg-white/10 border border-amber-300/30 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => {
                  setAlumniEraFilter('retro');
                  useSaySeeStore.getState().showToast('🎓 학창시절 추억 모드 — 검색창에 졸업연도나 친구 이름을 입력해 1초 만에 찾아보세요!');
                }}
                className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                  alumniEraFilter === 'retro'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-amber-100 hover:bg-white/10'
                }`}
              >
                학창시절 추억
              </button>
              <button
                type="button"
                onClick={() => {
                  setAlumniEraFilter('recent');
                  useSaySeeStore.getState().showToast('🎓 최근 동창 모임 사진 전체를 표시합니다.');
                }}
                className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                  alumniEraFilter === 'recent'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-amber-100 hover:bg-white/10'
                }`}
              >
                최근 모임
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 하단: 카테고리별 전용 서브바 */}
      <div className="relative z-10 mt-2.5 flex flex-wrap items-center justify-between gap-2">
        {loungeType === 'family' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(memberNames.length > 0 ? memberNames.slice(0, 6) : ['우리 가족']).map((name, idx) => (
              <span
                key={`${name}-${idx}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/85 border border-amber-200 text-[11px] font-bold text-amber-900"
              >
                <span className="w-4 h-4 rounded-full bg-amber-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center">
                  {name.trim().slice(0, 1) || '가'}
                </span>
                <span>{name}</span>
              </span>
            ))}
            <span className={`text-[11px] font-medium ${theme.subTextClass}`}>
              · 따뜻한 거실 액자처럼 가족 사진만 1초 만에 모아보세요
            </span>
          </div>
        )}

        {loungeType === 'club' && (
          <div className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white/85 border border-emerald-200/90 text-[12px] text-emerald-950">
            {editingNotice ? (
              <div className="flex items-center gap-1.5 w-full">
                <span className="shrink-0 font-bold">📌</span>
                <input
                  type="text"
                  value={noticeDraft}
                  onChange={(e) => setNoticeDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveClubNotice();
                    if (e.key === 'Escape') setEditingNotice(false);
                  }}
                  placeholder="예: 이번 주 토요일 오전 7시 북한산성 입구 집결!"
                  maxLength={80}
                  className="flex-1 min-w-0 px-2 py-0.5 rounded-md border border-emerald-300 bg-white text-[12px] text-slate-900 focus:outline-none focus:border-emerald-600"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={handleSaveClubNotice}
                  className="px-2.5 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
                >
                  저장
                </button>
              </div>
            ) : (
              <>
                <span className="font-semibold truncate">
                  📌 {doorMeta.clubNotice || '모임 한줄 공지·다음 정모 일정을 여기에 적어두세요.'}
                </span>
                {isHost && (
                  <button
                    type="button"
                    onClick={() => setEditingNotice(true)}
                    className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 underline shrink-0 cursor-pointer"
                  >
                    공지 편집
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {loungeType === 'student' && (
          <p className={`text-[11.5px] font-medium ${theme.subTextClass}`}>
            🎓 학교명·기수 명패가 고정된 동창 전용 추억방입니다 · 연도/이름 검색으로 학창시절 사진과 최근 모임 사진을 1초 만에 찾아보세요.
          </p>
        )}
      </div>
    </div>
  );
};
