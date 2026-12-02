export type PhotoShareLoungeId = 'family' | 'club' | 'student';

export interface PhotoShareTheme {
  id: PhotoShareLoungeId;
  createLabel: string;
  addLabel: string;
  sidebarActiveText: string;
  sidebarActiveUnderline: string;
  sidebarActiveDot: string;
  createBtn: string;
  createBtnPlusBadge: string;
  activeTab: string;
  mobileActivePill: string;
  headerBadge: string;
}

export const PHOTO_SHARE_THEMES: Record<PhotoShareLoungeId, PhotoShareTheme> = {
  family: {
    id: 'family',
    createLabel: '가족방 추가',
    addLabel: '가족방 추가',
    sidebarActiveText: 'text-teal-700 font-extrabold',
    sidebarActiveUnderline: 'border-b-[2.5px] border-teal-600 pb-0.5',
    sidebarActiveDot: 'bg-teal-600 ring-2 ring-teal-600/20',
    createBtn:
      'bg-white hover:bg-teal-50 text-teal-700 border-[1.5px] border-teal-500 hover:border-teal-600 shadow-2xs',
    createBtnPlusBadge: 'bg-teal-50 text-teal-700 border border-teal-200',
    activeTab: 'bg-white text-teal-700 border-[1.5px] border-teal-500 font-extrabold shadow-2xs',
    mobileActivePill: 'bg-white border-[1.5px] border-teal-500 text-teal-700 font-extrabold',
    headerBadge: 'bg-teal-50 border-teal-200 text-teal-800',
  },
  club: {
    id: 'club',
    createLabel: '모임/동호회방 추가',
    addLabel: '모임/동호회방 추가',
    sidebarActiveText: 'text-blue-700 font-extrabold',
    sidebarActiveUnderline: 'border-b-[2.5px] border-blue-600 pb-0.5',
    sidebarActiveDot: 'bg-blue-600 ring-2 ring-blue-600/20',
    createBtn:
      'bg-white hover:bg-blue-50 text-blue-700 border-[1.5px] border-blue-500 hover:border-blue-600 shadow-2xs',
    createBtnPlusBadge: 'bg-blue-50 text-blue-700 border border-blue-200',
    activeTab: 'bg-white text-blue-700 border-[1.5px] border-blue-500 font-extrabold shadow-2xs',
    mobileActivePill: 'bg-white border-[1.5px] border-blue-500 text-blue-700 font-extrabold',
    headerBadge: 'bg-blue-50 border-blue-200 text-blue-800',
  },
  student: {
    id: 'student',
    createLabel: '동창회방 추가',
    addLabel: '동창회방 추가',
    sidebarActiveText: 'text-violet-700 font-extrabold',
    sidebarActiveUnderline: 'border-b-[2.5px] border-violet-600 pb-0.5',
    sidebarActiveDot: 'bg-violet-600 ring-2 ring-violet-600/20',
    createBtn:
      'bg-white hover:bg-violet-50 text-violet-700 border-[1.5px] border-violet-500 hover:border-violet-600 shadow-2xs',
    createBtnPlusBadge: 'bg-violet-50 text-violet-700 border border-violet-200',
    activeTab: 'bg-white text-violet-700 border-[1.5px] border-violet-500 font-extrabold shadow-2xs',
    mobileActivePill: 'bg-white border-[1.5px] border-violet-500 text-violet-700 font-extrabold',
    headerBadge: 'bg-violet-50 border-violet-200 text-violet-800',
  },
};

export function getPhotoShareTheme(loungeType: string): PhotoShareTheme {
  if (loungeType === 'club') return PHOTO_SHARE_THEMES.club;
  if (loungeType === 'student') return PHOTO_SHARE_THEMES.student;
  return PHOTO_SHARE_THEMES.family;
}
