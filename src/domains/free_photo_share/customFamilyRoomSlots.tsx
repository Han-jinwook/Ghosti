import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FamilyRoomId, LoungeType } from '../../types/saysee';
import { useSaySeeStore } from '../../store/useSaySeeStore';

export interface CustomFamilyRoomSlot {
  id: FamilyRoomId;
  label: string;
}

export type ClubCategoryId =
  | 'hiking'
  | 'golf'
  | 'sports'
  | 'faith'
  | 'hobby'
  | 'local';

export interface ClubCategoryOption {
  id: ClubCategoryId;
  emoji: string;
  label: string;
  shortLabel: string;
}

export const CLUB_CATEGORY_OPTIONS: ClubCategoryOption[] = [
  { id: 'hiking', emoji: '⛰️', label: '등산/산악', shortLabel: '산악모임' },
  { id: 'golf', emoji: '⛳', label: '골프', shortLabel: '골프모임' },
  { id: 'sports', emoji: '⚽', label: '운동/레저', shortLabel: '운동모임' },
  { id: 'faith', emoji: '⛪', label: '종교/신앙', shortLabel: '신앙모임' },
  { id: 'hobby', emoji: '🎨', label: '취미/문화', shortLabel: '취미모임' },
  { id: 'local', emoji: '🏫', label: '학부모/지역', shortLabel: '지역모임' },
];

export interface RoomDoorMeta {
  clubCategory?: ClubCategoryId;
  clubNotice?: string;
  alumniSchool?: string;
  alumniClass?: string;
}

const ROOM_DOOR_META_KEY = 'ghosti_room_door_meta_v1';

export function loadRoomDoorMeta(
  loungeType: LoungeType,
  slotId: FamilyRoomId
): RoomDoorMeta {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(
      `${ROOM_DOOR_META_KEY}::${normalizePhotoShareLoungeKey(loungeType)}::${slotId}`
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw) as RoomDoorMeta;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveRoomDoorMeta(
  loungeType: LoungeType,
  slotId: FamilyRoomId,
  patch: RoomDoorMeta
): RoomDoorMeta {
  const prev = loadRoomDoorMeta(loungeType, slotId);
  const next: RoomDoorMeta = { ...prev, ...patch };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(
        `${ROOM_DOOR_META_KEY}::${normalizePhotoShareLoungeKey(loungeType)}::${slotId}`,
        JSON.stringify(next)
      );
    } catch {
      /* ignore */
    }
  }
  return next;
}

const CUSTOM_FAMILY_ROOM_SLOTS_KEY = 'ghosti_custom_family_room_slots_v1';
const CUSTOM_FAMILY_ROOM_EVENT = 'ghosti_custom_family_rooms_changed';

export const FAMILY_ROOM_NAME_TEMPLATES: string[] = [
  '우리집',
  '본가(친가)',
  '처가(친정)',
  '부모님댁',
  '우리 남매·형제방',
  '반려견 가족방',
];

export const ROOM_NAME_TEMPLATES_BY_LOUNGE: Record<'family' | 'club' | 'student', string[]> = {
  family: FAMILY_ROOM_NAME_TEMPLATES,
  club: [
    '주말 산악·골프 모임',
    '러닝·테니스 크루',
    '여행·취미 모임방',
    '캠핑·낚시 동호회',
    '우리 동네 모임방',
  ],
  student: [
    '성동고 1989 동창회',
    '우리 반 동창방',
    '대학 동기 모임방',
    '초등 동창 추억방',
    '학창시절 친구방',
  ],
};

export function getRoomDoorplateAccent(loungeType: LoungeType): {
  modeLabel: string;
  badgeClass: string;
  dotClass: string;
  doorplateClass: string;
  chipSelectedClass: string;
  inputFocusClass: string;
  submitBtnClass: string;
} {
  if (loungeType === 'club') {
    return {
      modeLabel: '동호회·모임 공유방',
      badgeClass: 'bg-blue-50 border-blue-200 text-blue-800',
      dotClass: 'bg-blue-600 ring-2 ring-blue-600/20',
      doorplateClass: 'bg-white text-blue-700 border-[1.5px] border-blue-500 font-extrabold shadow-2xs',
      chipSelectedClass: 'bg-blue-600 border-blue-600 text-white',
      inputFocusClass: 'focus:border-blue-600',
      submitBtnClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    };
  }
  if (loungeType === 'student') {
    return {
      modeLabel: '동창회 공유방',
      badgeClass: 'bg-violet-50 border-violet-200 text-violet-800',
      dotClass: 'bg-violet-600 ring-2 ring-violet-600/20',
      doorplateClass: 'bg-white text-violet-700 border-[1.5px] border-violet-500 font-extrabold shadow-2xs',
      chipSelectedClass: 'bg-violet-600 border-violet-600 text-white',
      inputFocusClass: 'focus:border-violet-600',
      submitBtnClass: 'bg-violet-600 hover:bg-violet-700 text-white',
    };
  }
  return {
    modeLabel: '가족 공유방',
    badgeClass: 'bg-teal-50 border-teal-200 text-teal-800',
    dotClass: 'bg-teal-600 ring-2 ring-teal-600/20',
    doorplateClass: 'bg-white text-teal-700 border-[1.5px] border-teal-500 font-extrabold shadow-2xs',
    chipSelectedClass: 'bg-teal-600 border-teal-600 text-white',
    inputFocusClass: 'focus:border-teal-600',
    submitBtnClass: 'bg-teal-600 hover:bg-teal-700 text-white',
  };
}

export const MAX_OWN_SHARED_ROOM_SLOTS = 5;
const ALL_FAMILY_SLOT_IDS: FamilyRoomId[] = ['우리집', '본가(친가)', '처가(친정)', '가족방4', '가족방5'];

const CUSTOM_ROOM_SLOTS_KEY_BY_LOUNGE: Record<'family' | 'club' | 'student', string> = {
  family: CUSTOM_FAMILY_ROOM_SLOTS_KEY,
  club: 'ghosti_custom_club_room_slots_v1',
  student: 'ghosti_custom_student_room_slots_v1',
};

function normalizePhotoShareLoungeKey(loungeType?: LoungeType): 'family' | 'club' | 'student' {
  if (loungeType === 'club') return 'club';
  if (loungeType === 'student') return 'student';
  return 'family';
}

function defaultPrimarySlotLabel(loungeKey: 'family' | 'club' | 'student'): string {
  if (loungeKey === 'club') {
    const t = useSaySeeStore.getState().clubBannerTitle?.trim();
    return t || '동호회·모임 사진방';
  }
  if (loungeKey === 'student') {
    const t = useSaySeeStore.getState().alumniBannerTitle?.trim();
    return t || '동창회 사진방';
  }
  return '우리집';
}

export function loadCustomSharedRoomSlots(loungeType: LoungeType = 'family'): CustomFamilyRoomSlot[] {
  const loungeKey = normalizePhotoShareLoungeKey(loungeType);
  const primaryLabel = defaultPrimarySlotLabel(loungeKey);
  const defaultSlots: CustomFamilyRoomSlot[] = [{ id: '우리집', label: primaryLabel }];
  if (typeof window === 'undefined') return defaultSlots;
  try {
    const raw = localStorage.getItem(CUSTOM_ROOM_SLOTS_KEY_BY_LOUNGE[loungeKey]);
    if (!raw) return defaultSlots;
    const parsed = JSON.parse(raw) as CustomFamilyRoomSlot[];
    if (!Array.isArray(parsed) || parsed.length === 0) return defaultSlots;
    const cleaned: CustomFamilyRoomSlot[] = [];
    const seenIds = new Set<FamilyRoomId>();
    for (const item of parsed) {
      if (
        item &&
        ALL_FAMILY_SLOT_IDS.includes(item.id) &&
        !seenIds.has(item.id) &&
        typeof item.label === 'string' &&
        item.label.trim().length > 0
      ) {
        seenIds.add(item.id);
        cleaned.push({ id: item.id, label: item.label.trim().slice(0, 24) });
      }
    }
    if (!seenIds.has('우리집')) {
      cleaned.unshift({ id: '우리집', label: primaryLabel });
    }
    return cleaned.slice(0, MAX_OWN_SHARED_ROOM_SLOTS);
  } catch {
    return defaultSlots;
  }
}

export function saveCustomSharedRoomSlots(
  loungeType: LoungeType,
  slots: CustomFamilyRoomSlot[]
): void {
  if (typeof window === 'undefined') return;
  const loungeKey = normalizePhotoShareLoungeKey(loungeType);
  try {
    localStorage.setItem(
      CUSTOM_ROOM_SLOTS_KEY_BY_LOUNGE[loungeKey],
      JSON.stringify(slots.slice(0, MAX_OWN_SHARED_ROOM_SLOTS))
    );
    window.dispatchEvent(new CustomEvent(CUSTOM_FAMILY_ROOM_EVENT));
  } catch {
    /* ignore */
  }
}

export function loadCustomFamilyRoomSlots(): CustomFamilyRoomSlot[] {
  return loadCustomSharedRoomSlots('family');
}

export function saveCustomFamilyRoomSlots(slots: CustomFamilyRoomSlot[]): void {
  saveCustomSharedRoomSlots('family', slots);
}

export function ensureFamilyRoomSlotVisible(
  roomId: FamilyRoomId,
  preferredLabel?: string
): CustomFamilyRoomSlot[] {
  const current = loadCustomFamilyRoomSlots();
  if (current.some((s) => s.id === roomId)) {
    return current;
  }
  if (current.length >= MAX_OWN_SHARED_ROOM_SLOTS) {
    return current;
  }
  const next: CustomFamilyRoomSlot[] = [
    ...current,
    {
      id: roomId,
      label: (preferredLabel || roomId).trim().slice(0, 18) || roomId,
    },
  ];
  saveCustomFamilyRoomSlots(next);
  return next;
}

export function getFamilyRoomDisplayName(roomId: FamilyRoomId): string {
  const slots = loadCustomFamilyRoomSlots();
  const found = slots.find((s) => s.id === roomId);
  return found?.label || roomId;
}

export function renameSharedRoomSlot(
  loungeType: LoungeType,
  roomId: FamilyRoomId,
  rawNewLabel: string
): string | null {
  const cleanLabel = (rawNewLabel || '').trim().slice(0, 24);
  if (!cleanLabel) return null;
  const current = loadCustomSharedRoomSlots(loungeType);
  let updated = false;
  const nextSlots: CustomFamilyRoomSlot[] = current.map((s) => {
    if (s.id === roomId) {
      updated = true;
      return { ...s, label: cleanLabel };
    }
    return s;
  });
  if (!updated && ALL_FAMILY_SLOT_IDS.includes(roomId) && nextSlots.length < MAX_OWN_SHARED_ROOM_SLOTS) {
    nextSlots.push({ id: roomId, label: cleanLabel });
    updated = true;
  }
  if (!updated) return null;
  saveCustomSharedRoomSlots(loungeType, nextSlots);
  return cleanLabel;
}

export function renameFamilyRoomSlot(
  roomId: FamilyRoomId,
  rawNewLabel: string
): string | null {
  return renameSharedRoomSlot('family', roomId, rawNewLabel);
}

export function removeSharedRoomSlot(
  loungeType: LoungeType,
  roomId: FamilyRoomId
): CustomFamilyRoomSlot[] {
  const current = loadCustomSharedRoomSlots(loungeType);
  const nextSlots = current.filter((s) => s.id !== roomId);
  saveCustomSharedRoomSlots(loungeType, nextSlots);
  return nextSlots;
}

export function useCustomSharedRoomSlots(loungeType: LoungeType = 'family') {
  const loungeKey = normalizePhotoShareLoungeKey(loungeType);
  const activeLoungeType = useSaySeeStore((s) => s.activeLoungeType);
  const activeFamilyRoom = useSaySeeStore((s) => s.activeFamilyRoom);
  const clubBannerTitle = useSaySeeStore((s) => s.clubBannerTitle);
  const alumniBannerTitle = useSaySeeStore((s) => s.alumniBannerTitle);
  const sharedRoomAddedPhotos = useSaySeeStore((s) => s.sharedRoomAddedPhotos);
  const sharedRoomHostPhotos = useSaySeeStore((s) => s.sharedRoomHostPhotos);
  const [slots, setSlots] = useState<CustomFamilyRoomSlot[]>(() =>
    loadCustomSharedRoomSlots(loungeKey)
  );

  useEffect(() => {
    const sync = () => {
      const next = loadCustomSharedRoomSlots(loungeKey);
      setSlots((prev) =>
        prev.length === next.length &&
        prev.every((s, idx) => s.id === next[idx].id && s.label === next[idx].label)
          ? prev
          : next
      );
    };
    sync();
    window.addEventListener(CUSTOM_FAMILY_ROOM_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CUSTOM_FAMILY_ROOM_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [loungeKey, clubBannerTitle, alumniBannerTitle]);

  // 이미 사진이 실제로 존재하는 슬롯만 노출 보장 + 과거 탭 전환 버그로 자동 생성된 빈 유령 슬롯(모임방 2·3, 동창방 2, 가족방4 등) 1회 자동 정리
  useEffect(() => {
    let updated = false;
    let current = loadCustomSharedRoomSlots(loungeKey);
    const hasPhotoInSlot = (slotId: FamilyRoomId) =>
      sharedRoomAddedPhotos.some(
        (p) =>
          !p.quarantined &&
          (p.sharedLoungeType ?? 'family') === loungeKey &&
          p.sharedFamilyRoom === slotId
      ) ||
      sharedRoomHostPhotos.some(
        (p) =>
          !p.quarantined &&
          (p.sharedLoungeType ?? 'family') === loungeKey &&
          p.sharedFamilyRoom === slotId
      );

    // 1) 과거 자동 생성 유령 라벨('모임방 2', '모임방 3', '동창방 2', '가족방4', '가족방5') 중 사진이 0장인 빈 유령 탭 자동 정리
    const autoGhostLabelRe = /^(?:모임방\s*[2-5]|동창방\s*[2-5]|가족방\s*[4-5])$/;
    const pruned = current.filter((slot) => {
      if (slot.id === '우리집') return true;
      if (autoGhostLabelRe.test(slot.label.trim()) && !hasPhotoInSlot(slot.id)) {
        updated = true;
        return false;
      }
      return true;
    });
    current = pruned;

    // 2) 실제 사진이 1장 이상 들어 있는 슬롯만 자동 복구 (단순 activeFamilyRoom 전환으로는 절대 유령 방을 생성하지 않음)
    for (const slotId of ['본가(친가)', '처가(친정)', '가족방4', '가족방5'] as FamilyRoomId[]) {
      if (current.some((s) => s.id === slotId) || current.length >= MAX_OWN_SHARED_ROOM_SLOTS) continue;
      if (hasPhotoInSlot(slotId)) {
        const fallbackLbl =
          loungeKey === 'family'
            ? slotId
            : loungeKey === 'club'
            ? `모임방 ${current.length + 1}`
            : `동창방 ${current.length + 1}`;
        current = [...current, { id: slotId, label: fallbackLbl }];
        updated = true;
      }
    }
    if (updated) {
      saveCustomSharedRoomSlots(loungeKey, current);
      setSlots(current);
      if (
        activeLoungeType === loungeKey &&
        activeFamilyRoom &&
        !current.some((s) => s.id === activeFamilyRoom)
      ) {
        useSaySeeStore.getState().selectOwnSharedRoom(loungeKey, '우리집');
      }
    }
  }, [loungeKey, activeLoungeType, activeFamilyRoom, sharedRoomAddedPhotos, sharedRoomHostPhotos]);

  const addRoomWithCustomLabel = (rawLabel: string): FamilyRoomId | null => {
    const cleanLabel = rawLabel.trim().slice(0, 24);
    if (!cleanLabel) return null;
    const current = loadCustomSharedRoomSlots(loungeKey);
    if (current.length >= MAX_OWN_SHARED_ROOM_SLOTS) return null;

    const usedIds = new Set(current.map((s) => s.id));
    let nextId: FamilyRoomId | undefined;
    if (loungeKey === 'family') {
      if (
        (cleanLabel.includes('처가') || cleanLabel.includes('친정')) &&
        !usedIds.has('처가(친정)')
      ) {
        nextId = '처가(친정)';
      } else if (
        (cleanLabel.includes('본가') || cleanLabel.includes('친가') || cleanLabel.includes('부모')) &&
        !usedIds.has('본가(친가)')
      ) {
        nextId = '본가(친가)';
      } else {
        nextId = ALL_FAMILY_SLOT_IDS.find((id) => !usedIds.has(id));
      }
    } else {
      nextId = ALL_FAMILY_SLOT_IDS.find((id) => !usedIds.has(id));
    }

    if (!nextId) return null;
    const nextSlots = [...current, { id: nextId, label: cleanLabel }];
    saveCustomSharedRoomSlots(loungeKey, nextSlots);
    setSlots(nextSlots);
    return nextId;
  };

  const renameRoom = (roomId: FamilyRoomId, rawNewLabel: string): string | null => {
    const applied = renameSharedRoomSlot(loungeKey, roomId, rawNewLabel);
    if (applied) {
      setSlots(loadCustomSharedRoomSlots(loungeKey));
    }
    return applied;
  };

  return {
    slots,
    canAddMore: slots.length < MAX_OWN_SHARED_ROOM_SLOTS,
    addFamilyRoomWithCustomLabel: addRoomWithCustomLabel,
    addRoomWithCustomLabel,
    renameRoom,
    getDisplayName: (roomId: FamilyRoomId) => {
      const found = slots.find((s) => s.id === roomId)?.label;
      if (found) return found;
      if (roomId === '우리집') return defaultPrimarySlotLabel(loungeKey);
      return roomId;
    },
  };
}

export function useCustomFamilyRoomSlots() {
  return useCustomSharedRoomSlots('family');
}

export const AddFamilyRoomModal: React.FC<{
  open: boolean;
  loungeType?: LoungeType;
  existingSlots: CustomFamilyRoomSlot[];
  onClose: () => void;
  onAddRoom: (customLabel: string, doorMeta?: RoomDoorMeta) => void;
}> = ({ open, loungeType = 'family', existingSlots, onClose, onAddRoom }) => {
  const loungeKey = normalizePhotoShareLoungeKey(loungeType);
  const accent = getRoomDoorplateAccent(loungeKey);
  const templates = ROOM_NAME_TEMPLATES_BY_LOUNGE[loungeKey];
  const shortNoun =
    loungeKey === 'club' ? '모임/동호회방' : loungeKey === 'student' ? '동창회방' : '가족방';
  const existingLabels = new Set(existingSlots.map((s) => s.label));
  const availableTemplates = templates.filter((t) => !existingLabels.has(t));
  const [roomNameDraft, setRoomNameDraft] = useState<string>(
    () => availableTemplates[0] || `새 ${shortNoun}`
  );
  const [clubCategoryDraft, setClubCategoryDraft] = useState<ClubCategoryId>('hiking');
  const [alumniSchoolDraft, setAlumniSchoolDraft] = useState<string>('');
  const [alumniClassDraft, setAlumniClassDraft] = useState<string>('');

  useEffect(() => {
    if (open) {
      const nextDefault =
        templates.find((t) => !existingSlots.some((s) => s.label === t)) || `새 ${shortNoun}`;
      setRoomNameDraft(nextDefault);
      setClubCategoryDraft('hiking');
      setAlumniSchoolDraft('');
      setAlumniClassDraft('');
    }
  }, [open, existingSlots, loungeKey, shortNoun, templates]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loungeKey === 'student') {
      const school = alumniSchoolDraft.trim();
      const cls = alumniClassDraft.trim();
      if (!school || !cls) return;
      const formatted = `🎓 ${school} ${cls} 동창방`;
      onAddRoom(formatted, { alumniSchool: school, alumniClass: cls });
      onClose();
      return;
    }
    const trimmed = roomNameDraft.trim();
    if (!trimmed) return;
    if (loungeKey === 'club') {
      onAddRoom(trimmed, { clubCategory: clubCategoryDraft });
    } else {
      onAddRoom(trimmed);
    }
    onClose();
  };

  return createPortal(
    <div
      onClick={onClose}
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.48)' }}
      className="fixed inset-0 z-[160] backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white border border-slate-300 p-5 sm:p-6 shadow-2xl flex flex-col gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span
              className={`inline-flex self-start px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${accent.badgeClass}`}
            >
              {accent.modeLabel} 추가 ({existingSlots.length}/{MAX_OWN_SHARED_ROOM_SLOTS})
            </span>
            <h3 className="text-[17px] font-extrabold text-slate-900">
              새로 만들 {shortNoun} 이름을 정해 주세요
            </h3>
            <p className="text-[12.5px] text-slate-500 break-keep">
              추천 이름을 누르거나 원하는 이름을 직접 입력하면 상단 탭에 새 {shortNoun}이 바로 추가됩니다. (최대 {MAX_OWN_SHARED_ROOM_SLOTS}개)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center text-xs font-bold cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {loungeKey === 'club' && (
          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-semibold text-slate-700">
              모임 종목 필수 선택 <span className="text-emerald-600">*</span>
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {CLUB_CATEGORY_OPTIONS.map((opt) => {
                const selected = clubCategoryDraft === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setClubCategoryDraft(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[12px] font-bold border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white hover:bg-emerald-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    {opt.emoji} {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {loungeKey !== 'student' && (
          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-semibold text-slate-600">
              추천 이름 선택
            </span>
            <div className="flex flex-wrap gap-1.5">
              {templates.map((tpl) => {
                const alreadyUsed = existingLabels.has(tpl);
                const isSelected = roomNameDraft.trim() === tpl;
                return (
                  <button
                    key={tpl}
                    type="button"
                    disabled={alreadyUsed}
                    onClick={() => setRoomNameDraft(tpl)}
                    className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold border transition-colors ${
                      alreadyUsed
                        ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                        : isSelected
                        ? `${accent.chipSelectedClass} cursor-pointer`
                        : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700 cursor-pointer'
                    }`}
                  >
                    {tpl}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-3 pt-1">
          {loungeKey === 'student' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-slate-700">
                  학교명 필수 입력 <span className="text-indigo-600">*</span>
                </span>
                <input
                  type="text"
                  value={alumniSchoolDraft}
                  onChange={(e) => setAlumniSchoolDraft(e.target.value)}
                  placeholder="예: 성동고"
                  maxLength={24}
                  required
                  className={`w-full px-3 py-2 rounded-xl border border-slate-300 text-[13px] text-slate-900 focus:outline-none ${accent.inputFocusClass}`}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-slate-700">
                  졸업회차/학번 필수 입력 <span className="text-indigo-600">*</span>
                </span>
                <input
                  type="text"
                  value={alumniClassDraft}
                  onChange={(e) => setAlumniClassDraft(e.target.value)}
                  placeholder="예: 32회 / 94학번"
                  maxLength={20}
                  required
                  className={`w-full px-3 py-2 rounded-xl border border-slate-300 text-[13px] text-slate-900 focus:outline-none ${accent.inputFocusClass}`}
                />
              </label>
              <div className="sm:col-span-2 px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-[12px] font-bold text-indigo-900">
                대문 명패 미리보기: 🎓 {alumniSchoolDraft.trim() || '○○고'}{' '}
                {alumniClassDraft.trim() || '32회'} 동창방
              </div>
            </div>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-slate-700">
                {shortNoun} 이름 직접 입력
              </span>
              <input
                type="text"
                value={roomNameDraft}
              onChange={(e) => setRoomNameDraft(e.target.value)}
              maxLength={24}
              placeholder="추천 외에 원하는 방 이름을 자유롭게 입력하세요"
              className={`px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 text-[13.5px] font-semibold outline-none ${accent.inputFocusClass}`}
              autoFocus
              />
            </label>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-[12.5px] font-semibold cursor-pointer"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={
                loungeKey === 'student'
                  ? !alumniSchoolDraft.trim() || !alumniClassDraft.trim()
                  : !roomNameDraft.trim()
              }
              className={`px-4 py-2 rounded-xl disabled:opacity-40 text-[12.5px] font-bold cursor-pointer shadow-xs ${accent.submitBtnClass}`}
            >
              이 이름으로 {shortNoun} 추가
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export const RenameSharedRoomModal: React.FC<{
  open: boolean;
  loungeType: LoungeType;
  currentName: string;
  onClose: () => void;
  onSaveName: (newName: string) => void;
}> = ({ open, loungeType, currentName, onClose, onSaveName }) => {
  const safeLounge: 'family' | 'club' | 'student' =
    loungeType === 'club' ? 'club' : loungeType === 'student' ? 'student' : 'family';
  const accent = getRoomDoorplateAccent(safeLounge);
  const templates = ROOM_NAME_TEMPLATES_BY_LOUNGE[safeLounge];
  const activeSlotId = useSaySeeStore((s) => s.activeFamilyRoom) || '우리집';
  const [nameDraft, setNameDraft] = useState<string>(currentName);
  const [alumniSchoolDraft, setAlumniSchoolDraft] = useState<string>('');
  const [alumniClassDraft, setAlumniClassDraft] = useState<string>('');

  useEffect(() => {
    if (open) {
      setNameDraft(currentName);
      if (safeLounge === 'student') {
        const meta = loadRoomDoorMeta('student', activeSlotId);
        setAlumniSchoolDraft(meta.alumniSchool || '');
        setAlumniClassDraft(meta.alumniClass || '');
      }
    }
  }, [open, currentName, safeLounge, activeSlotId]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const trimmedPreview =
    safeLounge === 'student'
      ? `🎓 ${alumniSchoolDraft.trim() || '○○고'} ${alumniClassDraft.trim() || '32회'} 동창방`
      : nameDraft.trim() || currentName;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (safeLounge === 'student') {
      const school = alumniSchoolDraft.trim();
      const cls = alumniClassDraft.trim();
      if (!school || !cls) return;
      saveRoomDoorMeta('student', activeSlotId, {
        alumniSchool: school,
        alumniClass: cls,
      });
      onSaveName(`🎓 ${school} ${cls} 동창방`);
      onClose();
      return;
    }
    const clean = nameDraft.trim().slice(0, 28);
    if (!clean) return;
    onSaveName(clean);
    onClose();
  };

  return createPortal(
    <div
      onClick={onClose}
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.48)' }}
      className="fixed inset-0 z-[165] backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white border border-slate-300 p-5 sm:p-6 shadow-2xl flex flex-col gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span
              className={`inline-flex self-start px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${accent.badgeClass}`}
            >
              {accent.modeLabel} · 공유방 이름 변경
            </span>
            <h3 className="text-[17px] font-extrabold text-slate-900">
              공유방 이름을 자유롭게 지정해 주세요
            </h3>
            <p className="text-[12.5px] text-slate-500 break-keep">
              추천 이름 외에 어떤 이름이든 직접 지을 수 있으며, {accent.modeLabel} 속성과 고유 테마 색상은 그대로 유지됩니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center text-xs font-bold cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        <div className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
          <span className="text-[11.5px] font-semibold text-slate-500 shrink-0">
            표시 미리보기
          </span>
          <span
            className={`px-3 py-1 rounded-lg text-[12.5px] inline-flex items-center gap-1.5 truncate max-w-[70%] ${accent.doorplateClass}`}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${accent.dotClass}`} />
            <span className="truncate">{trimmedPreview}</span>
          </span>
        </div>

        {safeLounge !== 'student' && (
          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-semibold text-slate-600">
              추천 이름 빠른 선택
            </span>
            <div className="flex flex-wrap gap-1.5">
              {templates.map((tpl) => {
                const isSelected = nameDraft.trim() === tpl;
                return (
                  <button
                    key={tpl}
                    type="button"
                    onClick={() => setNameDraft(tpl)}
                    className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold border transition-colors cursor-pointer ${
                      isSelected
                        ? accent.chipSelectedClass
                        : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    {tpl}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-3 pt-1">
          {safeLounge === 'student' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-slate-700">
                  학교명 필수 입력 <span className="text-indigo-600">*</span>
                </span>
                <input
                  type="text"
                  value={alumniSchoolDraft}
                  onChange={(e) => setAlumniSchoolDraft(e.target.value)}
                  placeholder="예: 성동고"
                  maxLength={24}
                  required
                  autoFocus
                  className={`w-full px-3 py-2 rounded-xl border border-slate-300 text-[13px] text-slate-900 focus:outline-none ${accent.inputFocusClass}`}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-slate-700">
                  졸업회차/학번 필수 입력 <span className="text-indigo-600">*</span>
                </span>
                <input
                  type="text"
                  value={alumniClassDraft}
                  onChange={(e) => setAlumniClassDraft(e.target.value)}
                  placeholder="예: 32회 / 94학번"
                  maxLength={20}
                  required
                  className={`w-full px-3 py-2 rounded-xl border border-slate-300 text-[13px] text-slate-900 focus:outline-none ${accent.inputFocusClass}`}
                />
              </label>
            </div>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-slate-700">
                원하는 공유방 이름 직접 입력
              </span>
              <input
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={28}
                placeholder="추천 외에 어떤 이름이든 자유롭게 입력하세요"
                className={`px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 text-[13.5px] font-semibold outline-none ${accent.inputFocusClass}`}
                autoFocus
              />
            </label>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-[12.5px] font-semibold cursor-pointer"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={
                safeLounge === 'student'
                  ? !alumniSchoolDraft.trim() || !alumniClassDraft.trim()
                  : !nameDraft.trim()
              }
              className={`px-4 py-2 rounded-xl disabled:opacity-40 text-[12.5px] font-bold cursor-pointer shadow-xs ${accent.submitBtnClass}`}
            >
              이름 저장
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
