import React, { useEffect, useState } from 'react';
import type { FamilyRoomId } from '../../types/saysee';
import { useSaySeeStore } from '../../store/useSaySeeStore';

export interface CustomFamilyRoomSlot {
  id: FamilyRoomId;
  label: string;
}

const CUSTOM_FAMILY_ROOM_SLOTS_KEY = 'ghosti_custom_family_room_slots_v1';
const CUSTOM_FAMILY_ROOM_EVENT = 'ghosti_custom_family_rooms_changed';

export const FAMILY_ROOM_NAME_TEMPLATES: string[] = [
  '본가(친가)',
  '처가(친정)',
  '부모님댁',
  '우리 남매·형제방',
  '반려견 가족방',
];

const ALL_FAMILY_SLOT_IDS: FamilyRoomId[] = ['우리집', '본가(친가)', '처가(친정)'];

export function loadCustomFamilyRoomSlots(): CustomFamilyRoomSlot[] {
  const defaultSlots: CustomFamilyRoomSlot[] = [{ id: '우리집', label: '우리집' }];
  if (typeof window === 'undefined') return defaultSlots;
  try {
    const raw = localStorage.getItem(CUSTOM_FAMILY_ROOM_SLOTS_KEY);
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
        cleaned.push({ id: item.id, label: item.label.trim().slice(0, 18) });
      }
    }
    if (!seenIds.has('우리집')) {
      cleaned.unshift({ id: '우리집', label: '우리집' });
    }
    return cleaned.slice(0, 3);
  } catch {
    return defaultSlots;
  }
}

export function saveCustomFamilyRoomSlots(slots: CustomFamilyRoomSlot[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_FAMILY_ROOM_SLOTS_KEY, JSON.stringify(slots.slice(0, 3)));
    window.dispatchEvent(new CustomEvent(CUSTOM_FAMILY_ROOM_EVENT));
  } catch {
    /* ignore */
  }
}

export function ensureFamilyRoomSlotVisible(
  roomId: FamilyRoomId,
  preferredLabel?: string
): CustomFamilyRoomSlot[] {
  const current = loadCustomFamilyRoomSlots();
  if (current.some((s) => s.id === roomId)) {
    return current;
  }
  if (current.length >= 3) {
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

export function useCustomFamilyRoomSlots() {
  const activeFamilyRoom = useSaySeeStore((s) => s.activeFamilyRoom);
  const sharedRoomAddedPhotos = useSaySeeStore((s) => s.sharedRoomAddedPhotos);
  const sharedRoomHostPhotos = useSaySeeStore((s) => s.sharedRoomHostPhotos);
  const [slots, setSlots] = useState<CustomFamilyRoomSlot[]>(() => loadCustomFamilyRoomSlots());

  useEffect(() => {
    const sync = () => setSlots(loadCustomFamilyRoomSlots());
    window.addEventListener(CUSTOM_FAMILY_ROOM_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CUSTOM_FAMILY_ROOM_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // 외부 초대 링크나 이미 사진이 등록된 슬롯으로 진입한 경우 해당 탭이 상단에 자동 노출되도록 보장
  useEffect(() => {
    let updated = false;
    let current = loadCustomFamilyRoomSlots();
    if (activeFamilyRoom && !current.some((s) => s.id === activeFamilyRoom) && current.length < 3) {
      current = [...current, { id: activeFamilyRoom, label: activeFamilyRoom }];
      updated = true;
    }
    for (const slotId of ['본가(친가)', '처가(친정)'] as FamilyRoomId[]) {
      if (current.some((s) => s.id === slotId) || current.length >= 3) continue;
      const hasPhotosInSlot =
        sharedRoomAddedPhotos.some((p) => p.sharedFamilyRoom === slotId && !p.quarantined) ||
        sharedRoomHostPhotos.some((p) => p.sharedFamilyRoom === slotId && !p.quarantined);
      if (hasPhotosInSlot) {
        current = [...current, { id: slotId, label: slotId }];
        updated = true;
      }
    }
    if (updated) {
      saveCustomFamilyRoomSlots(current);
      setSlots(current);
    }
  }, [activeFamilyRoom, sharedRoomAddedPhotos, sharedRoomHostPhotos]);

  const addFamilyRoomWithCustomLabel = (rawLabel: string): FamilyRoomId | null => {
    const cleanLabel = rawLabel.trim().slice(0, 18);
    if (!cleanLabel) return null;
    const current = loadCustomFamilyRoomSlots();
    if (current.length >= 3) return null;

    // 템플릿 이름과 어울리는 내부 슬롯 ID 매핑 (최대 3개: '우리집', '본가(친가)', '처가(친정)')
    const usedIds = new Set(current.map((s) => s.id));
    let nextId: FamilyRoomId | undefined;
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

    if (!nextId) return null;
    const nextSlots = [...current, { id: nextId, label: cleanLabel }];
    saveCustomFamilyRoomSlots(nextSlots);
    setSlots(nextSlots);
    return nextId;
  };

  return {
    slots,
    canAddMore: slots.length < 3,
    addFamilyRoomWithCustomLabel,
    getDisplayName: (roomId: FamilyRoomId) =>
      slots.find((s) => s.id === roomId)?.label || roomId,
  };
}

export const AddFamilyRoomModal: React.FC<{
  open: boolean;
  existingSlots: CustomFamilyRoomSlot[];
  onClose: () => void;
  onAddRoom: (customLabel: string) => void;
}> = ({ open, existingSlots, onClose, onAddRoom }) => {
  const existingLabels = new Set(existingSlots.map((s) => s.label));
  const availableTemplates = FAMILY_ROOM_NAME_TEMPLATES.filter((t) => !existingLabels.has(t));
  const [roomNameDraft, setRoomNameDraft] = useState<string>(() => availableTemplates[0] || '본가(친가)');

  useEffect(() => {
    if (open) {
      const nextDefault =
        FAMILY_ROOM_NAME_TEMPLATES.find((t) => !existingSlots.some((s) => s.label === t)) ||
        '새 가족방';
      setRoomNameDraft(nextDefault);
    }
  }, [open, existingSlots]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = roomNameDraft.trim();
    if (!trimmed) return;
    onAddRoom(trimmed);
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[130] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white border border-slate-300 p-5 sm:p-6 shadow-2xl flex flex-col gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="inline-flex self-start px-2.5 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold">
              가족 공유방 추가 ({existingSlots.length}/3)
            </span>
            <h3 className="text-[17px] font-extrabold text-slate-900">
              새로 만들 가족방 이름을 정해 주세요
            </h3>
            <p className="text-[12.5px] text-slate-500 break-keep">
              추천 템플릿을 누르거나 원하는 이름을 직접 입력하면 상단 탭에 새 가족방이 바로 추가됩니다. (최대 3개)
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

        <div className="flex flex-col gap-2">
          <span className="text-[12px] font-semibold text-slate-600">
            추천 템플릿 선택
          </span>
          <div className="flex flex-wrap gap-1.5">
            {FAMILY_ROOM_NAME_TEMPLATES.map((tpl) => {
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
                      ? 'bg-teal-600 border-teal-600 text-white cursor-pointer'
                      : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700 cursor-pointer'
                  }`}
                >
                  {tpl}
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3 pt-1">
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-slate-700">
              가족방 이름 직접 입력
            </span>
            <input
              type="text"
              value={roomNameDraft}
              onChange={(e) => setRoomNameDraft(e.target.value)}
              maxLength={18}
              placeholder="예: 본가(친가), 처가(친정), 부모님댁, 우리 남매방"
              className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 text-[13.5px] font-semibold outline-none focus:border-teal-600"
              autoFocus
            />
          </label>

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
              disabled={!roomNameDraft.trim()}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-[12.5px] font-bold cursor-pointer shadow-xs"
            >
              이 이름으로 가족방 만들기
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
