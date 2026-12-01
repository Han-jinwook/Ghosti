export type PhotoShareLoungeId = 'family' | 'club' | 'student';

export interface PhotoShareTheme {
  id: PhotoShareLoungeId;
  createLabel: string;
  sidebarActiveText: string;
  sidebarActiveUnderline: string;
  sidebarActiveDot: string;
  createBtn: string;
  activeTab: string;
  mobileActivePill: string;
}

export const PHOTO_SHARE_THEMES: Record<PhotoShareLoungeId, PhotoShareTheme> = {
  family: {
    id: 'family',
    createLabel: '가족방 만들기',
    sidebarActiveText: 'text-teal-700 font-extrabold',
    sidebarActiveUnderline: 'border-b-[2.5px] border-teal-600 pb-0.5',
    sidebarActiveDot: 'bg-teal-600 ring-2 ring-teal-600/20',
    createBtn:
      'bg-gradient-to-b from-teal-500 to-teal-700 hover:from-teal-600 hover:to-teal-800 text-white border-teal-700 shadow-[0_3px_10px_rgba(13,148,136,0.28)]',
    activeTab: 'bg-teal-600 text-white border-teal-700 font-semibold',
    mobileActivePill: 'bg-teal-600 border-teal-600 text-white font-semibold',
  },
  club: {
    id: 'club',
    createLabel: '모임/동호회방 만들기',
    sidebarActiveText: 'text-blue-700 font-extrabold',
    sidebarActiveUnderline: 'border-b-[2.5px] border-blue-600 pb-0.5',
    sidebarActiveDot: 'bg-blue-600 ring-2 ring-blue-600/20',
    createBtn:
      'bg-gradient-to-b from-blue-500 to-blue-700 hover:from-blue-600 hover:to-blue-800 text-white border-blue-700 shadow-[0_3px_10px_rgba(37,99,235,0.28)]',
    activeTab: 'bg-blue-600 text-white border-blue-700 font-semibold',
    mobileActivePill: 'bg-blue-600 border-blue-600 text-white font-semibold',
  },
  student: {
    id: 'student',
    createLabel: '동창회방 만들기',
    sidebarActiveText: 'text-violet-700 font-extrabold',
    sidebarActiveUnderline: 'border-b-[2.5px] border-violet-600 pb-0.5',
    sidebarActiveDot: 'bg-violet-600 ring-2 ring-violet-600/20',
    createBtn:
      'bg-gradient-to-b from-violet-500 to-violet-700 hover:from-violet-600 hover:to-violet-800 text-white border-violet-700 shadow-[0_3px_10px_rgba(124,58,237,0.28)]',
    activeTab: 'bg-violet-600 text-white border-violet-700 font-semibold',
    mobileActivePill: 'bg-violet-600 border-violet-600 text-white font-semibold',
  },
};

export function getPhotoShareTheme(loungeType: string): PhotoShareTheme {
  if (loungeType === 'club') return PHOTO_SHARE_THEMES.club;
  if (loungeType === 'student') return PHOTO_SHARE_THEMES.student;
  return PHOTO_SHARE_THEMES.family;
}
