import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSaySeeStore } from '../store/useSaySeeStore';
import { hasActiveGhostiLoginSession, zCoreBridge } from '../services/zCoreBridge';
import { AutonomousCanvasFaceAvatar } from './FaceMemberRegistryModal';
import { openRealGhostSearchWindowViaDaemon } from './ghostDojo/GhostSearchTrainingPage';
import {
  isRelationTagOnly,
  loadGhostPassportBook,
  loadGhostSecretaryState,
} from '../services/ghostSecretaryEngine';
import type { FaceMemberCluster, YearlyFaceBestCut } from '../types/saysee';
import {
  PASSPORT_MANUAL_UPLOAD_EVENT,
  PASSPORT_REG_OPEN_EVENT,
  PASSPORT_REG_STATE_EVENT,
  clearSelfClusterPick,
  confirmedCutsFor,
  consumeForceManualPassportOpen,
  consumePendingPassportOpen,
  cutKey,
  deletePassportCut,
  dismissFamilyCandidateImmediately,
  familyCandidates,
  findSelfCluster,
  getConfirmedFamilyPassportViews,
  getConfirmedSelfPassportView,
  getSavedPassportPanelMode,
  loadPassportRegState,
  mergeFamilyCandidateImmediately,
  pendingCutsFor,
  pickSelfCluster,
  rankFaceClusters,
  registeredMergeTargets,
  savePassportPanelMode,
  submitPassportRegistration,
  triggerGlobalPassportFileInputClick,
  undoDismissFamilyCandidate,
  updateSelfPassportRealName,
  validateClusterMergeCompatibility,
  type PassportManualUploadEventDetail,
  type PassportRegMode,
} from '../services/passportRegistrationFlow';

export const PASSPORT_REG_DEFERRED_EVENT = 'ghosti_passport_reg_deferred';

export const PassportRegistrationPanel: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const faceClusters = useSaySeeStore((s) => s.faceClusters);
  const [modeState, setModeState] = useState<PassportRegMode | null>(() => {
    const saved = getSavedPassportPanelMode();
    if (saved) return saved;
    if (!embedded) return null;
    const regInit = loadPassportRegState();
    const famInit = getConfirmedFamilyPassportViews(regInit);
    const selfInit = getConfirmedSelfPassportView();
    return famInit.length > 0 && selfInit.cuts.length > 0 ? 'family' : 'self';
  });
  const mode: PassportRegMode | null = embedded ? modeState || 'self' : modeState;
  const setMode = useCallback(
    (next: PassportRegMode | null) => {
      setModeState(next);
      if (next) {
        savePassportPanelMode(next);
      } else if (!embedded) {
        savePassportPanelMode(null);
      }
    },
    [embedded]
  );
  const [forceManualOpen, setForceManualOpen] = useState<boolean>(embedded);
  const [manualUploading, setManualUploading] = useState<boolean>(false);
  const [manualRealName, setManualRealName] = useState<string>('');
  const [selfNameDraft, setSelfNameDraft] = useState<string>(() => (loadGhostPassportBook().self?.realName || '').trim());
  const [regTick, setRegTick] = useState(0);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [names, setNames] = useState<Record<string, string>>({});
  const [justDismissed, setJustDismissed] = useState<
    Record<string, { cluster: FaceMemberCluster; cuts: YearlyFaceBestCut[] }>
  >({});
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [pendingDeleteCutKey, setPendingDeleteCutKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!mode || embedded) return;
    const raf = requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    return () => cancelAnimationFrame(raf);
  }, [mode, embedded]);

  useEffect(() => {
    const pending = consumePendingPassportOpen();
    const pendingForce = consumeForceManualPassportOpen();
    if (pending) {
      setMode(pending);
      setForceManualOpen(pendingForce);
    }
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ mode?: PassportRegMode; forceManualOpen?: boolean }>).detail;
      const m = detail?.mode;
      consumePendingPassportOpen();
      const forced = Boolean(detail?.forceManualOpen) || consumeForceManualPassportOpen();
      if (m === 'self' || m === 'family') {
        setUnchecked(new Set());
        setNames({});
        setJustDismissed({});
        setMergeTargets({});
        setInlineNotice(null);
        setPendingDeleteCutKey(null);
        setForceManualOpen(forced);
        setMode(m);
      }
    };
    const onState = () => {
      setSelfNameDraft((loadGhostPassportBook().self?.realName || '').trim());
      setRegTick((n) => n + 1);
    };
    const onManualUpload = (e: Event) => {
      const detail = (e as CustomEvent<PassportManualUploadEventDetail>).detail;
      if (!detail) return;
      if (detail.phase === 'busy') {
        setManualUploading(true);
        setInlineNotice('선택하신 사진에서 얼굴을 확인하고 있어요...');
      } else if (detail.phase === 'done') {
        setManualUploading(false);
        setInlineNotice(`✅ ${detail.message || '내 얼굴 인식키 사진이 등록되었어요.'}`);
        setRegTick((n) => n + 1);
      } else if (detail.phase === 'error') {
        setManualUploading(false);
        setInlineNotice(`⚠️ ${detail.message || '얼굴을 찾지 못했어요. 다른 사진을 골라 주세요.'}`);
      }
    };
    window.addEventListener(PASSPORT_REG_OPEN_EVENT, onOpen);
    window.addEventListener(PASSPORT_REG_STATE_EVENT, onState);
    window.addEventListener(PASSPORT_MANUAL_UPLOAD_EVENT, onManualUpload);
    return () => {
      window.removeEventListener(PASSPORT_REG_OPEN_EVENT, onOpen);
      window.removeEventListener(PASSPORT_REG_STATE_EVENT, onState);
      window.removeEventListener(PASSPORT_MANUAL_UPLOAD_EVENT, onManualUpload);
    };
  }, []);

  const regState = useMemo(() => loadPassportRegState(), [regTick, faceClusters, mode]);
  const selfCluster = useMemo(() => findSelfCluster(regState), [regState, faceClusters]);
  const confirmedSelfView = useMemo(
    () => getConfirmedSelfPassportView(),
    [regTick, faceClusters, mode]
  );
  const confirmedFamilyViews = useMemo(
    () => getConfirmedFamilyPassportViews(regState),
    [regState, regTick, faceClusters, mode]
  );
  const nickname = (loadGhostSecretaryState().nickname || '').trim();
  const savedRealName = (loadGhostPassportBook().self?.realName || '').trim();

  const people: FaceMemberCluster[] = useMemo(() => {
    if (mode === 'self') return selfCluster ? [selfCluster] : [];
    if (mode === 'family') return familyCandidates(regState);
    return [];
  }, [mode, selfCluster, regState]);

  const dismissedList = useMemo(
    () => (mode === 'family' ? Object.values(justDismissed) : []),
    [mode, justDismissed]
  );

  const availableMergeTargets = useMemo(() => {
    if (mode !== 'family') return [];
    return registeredMergeTargets(regState);
  }, [mode, regState]);
  const selfMergeTarget = availableMergeTargets.find((t) => t.isSelf) || null;
  const familyMergeTargets = availableMergeTargets.filter((t) => !t.isSelf);

  const pickCandidates = useMemo(
    () => (mode === 'self' && !selfCluster ? rankFaceClusters(faceClusters || []) : []),
    [mode, selfCluster, faceClusters]
  );

  const launchPersonSearchResults = useCallback((personName: string) => {
    const cleanTarget = String(personName || '').trim();
    if (!cleanTarget) return;
    const st = useSaySeeStore.getState();
    if (st.layout === 'mobile') {
      st.setMobileTab('search');
      void st.runTextQuery(cleanTarget);
      return;
    }
    if (zCoreBridge.isConnected) {
      void openRealGhostSearchWindowViaDaemon('large', cleanTarget);
      return;
    }
    try {
      sessionStorage.setItem('ghosti_pending_ghost_search_query', cleanTarget);
    } catch {
      /* ignore */
    }
    st.setDesktopTab('dashboard');
    void st.runTextQuery(cleanTarget);
  }, []);

  const close = useCallback(
    (deferred: boolean) => {
      if (embedded) {
        setUnchecked(new Set());
        setNames({});
        setJustDismissed({});
        setMergeTargets({});
        setInlineNotice(null);
        setPendingDeleteCutKey(null);
        return;
      }
      const closingMode = mode;
      setMode(null);
      setForceManualOpen(false);
      setUnchecked(new Set());
      setNames({});
      setJustDismissed({});
      setMergeTargets({});
      setInlineNotice(null);
      setPendingDeleteCutKey(null);
      if (deferred && closingMode) {
        window.dispatchEvent(new CustomEvent(PASSPORT_REG_DEFERRED_EVENT, { detail: { mode: closingMode } }));
      }
    },
    [mode, embedded, setMode]
  );

  const effectiveMode: PassportRegMode | null = embedded ? mode || 'self' : mode;
  const allowSelfManualFallback =
    embedded ||
    (effectiveMode === 'self' && (forceManualOpen || confirmedSelfView.cuts.length > 0 || (!selfCluster && pickCandidates.length === 0))) ||
    effectiveMode === 'family';
  const hasSessionFeedback = dismissedList.length > 0 || Boolean(inlineNotice) || manualUploading;
  const nothingToShow =
    !embedded &&
    effectiveMode !== null &&
    !allowSelfManualFallback &&
    !hasSessionFeedback &&
    pickCandidates.length === 0 &&
    people.every((c) => pendingCutsFor(c, regState).length === 0) &&
    !(effectiveMode === 'self' && selfCluster && !savedRealName && people.length > 0);
  useEffect(() => {
    if (!embedded && nothingToShow) setMode(null);
  }, [embedded, nothingToShow, setMode]);

  const [isEngineLive, setIsEngineLive] = useState<boolean>(zCoreBridge.isConnected);
  const [familyManualError, setFamilyManualError] = useState<string | null>(null);
  const familyNameInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    setIsEngineLive(zCoreBridge.isConnected);
    return zCoreBridge.subscribe((conn) => setIsEngineLive(conn));
  }, []);

  if (!effectiveMode || nothingToShow) return null;

  const isMobileLayout = useSaySeeStore.getState().layout === 'mobile';
  const isLoggedIn = hasActiveGhostiLoginSession();
  if (!isMobileLayout && (!isEngineLive || !isLoggedIn)) {
    return (
      <div
        data-allow-secretary-jump="true"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-start gap-3">
          <span className="text-2xl leading-none">🔒</span>
          <div className="min-w-0 flex-1 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">
              {!isEngineLive
                ? 'PC 엔진(멀린 Z-코어) 설치·연결 후 얼굴 인식키를 등록할 수 있습니다'
                : '로그인 후 나와 가족·지인 얼굴 인식키를 등록할 수 있습니다'}
            </h3>
            <p className="text-xs leading-relaxed text-slate-600">
              {!isEngineLive
                ? '아직 내 컴퓨터에 PC 엔진(멀린 Z-코어)이 연결되어 있지 않습니다. 먼저 PC 엔진을 내려받아 실행하고 로그인하시면 본인·가족·지인 얼굴 인식키를 안전하게 등록할 수 있습니다.'
                : '얼굴 인식키는 로그인된 계정에 안전하게 보관됩니다. 상단에서 로그인하신 뒤 본인·가족·지인 얼굴 인식키를 등록해 주세요.'}
            </p>
            {!isEngineLive && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  href="/Merlin_Z_Core.zip"
                  download="Merlin_Z_Core.zip"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  ⬇️ PC 엔진(Merlin_Z_Core.zip) 내려받기
                </a>
                <button
                  type="button"
                  onClick={() => void zCoreBridge.checkHealth(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  🔄 연결 다시 확인
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const toggleCut = (k: string) =>
    setUnchecked((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const totalPendingCutCount = people.reduce((acc, c) => acc + pendingCutsFor(c, regState).length, 0);
  const selectedCutCount = people.reduce((acc, c) => {
    const cuts = pendingCutsFor(c, regState);
    return acc + cuts.filter((cut) => !unchecked.has(cutKey(c.clusterId, cut))).length;
  }, 0);
  const mergedSelectedCutCount = people.reduce((acc, c) => {
    if (!mergeTargets[c.clusterId]) return acc;
    const cuts = pendingCutsFor(c, regState);
    return acc + cuts.filter((cut) => !unchecked.has(cutKey(c.clusterId, cut))).length;
  }, 0);
  const nameOnlySelfUpdate =
    mode === 'self' &&
    Boolean(selfCluster) &&
    totalPendingCutCount === 0 &&
    Boolean((names[selfCluster!.clusterId] ?? '').trim());
  const confirmedFamilyIdSet = new Set(confirmedFamilyViews.map((fv) => fv.cluster.clusterId));
  const familyReadyCardCount =
    mode === 'family'
      ? people.filter((c) => {
          const cuts = pendingCutsFor(c, regState);
          const checkedCount = cuts.filter((cut) => !unchecked.has(cutKey(c.clusterId, cut))).length;
          if (checkedCount === 0) return false;
          if (mergeTargets[c.clusterId]) return true;
          const fallbackName = confirmedFamilyIdSet.has(c.clusterId) ? c.registeredName || '' : '';
          const nm = (names[c.clusterId] ?? fallbackName).trim();
          return Boolean(nm) && !isRelationTagOnly(nm);
        }).length
      : 0;
  const hasInvalidRelationInput = people.some((c) => {
    if (mergeTargets[c.clusterId]) return false;
    const nm = (names[c.clusterId] ?? '').trim();
    return Boolean(nm) && isRelationTagOnly(nm);
  });
  const canSubmit =
    !hasInvalidRelationInput &&
    (mode === 'self' ? selectedCutCount > 0 || nameOnlySelfUpdate : selectedCutCount > 0 && familyReadyCardCount > 0);

  const trySelectMergeTarget = (sourceCluster: FaceMemberCluster, targetId: string) => {
    if (!targetId) return;
    if (sourceCluster.clusterId === targetId) {
      void handleRegisterSingleFamilyCard(sourceCluster);
      return;
    }
    const targetObj = (faceClusters || []).find((fc) => fc.clusterId === targetId);
    const meta = availableMergeTargets.find((t) => t.clusterId === targetId);
    const compat = validateClusterMergeCompatibility(
      sourceCluster,
      targetObj,
      Boolean(meta?.isSelf),
      meta?.label || targetObj?.registeredName || '',
      regState
    );
    if (!compat.ok) {
      setInlineNotice(`⚠️ ${compat.message}`);
      return;
    }
    setInlineNotice(null);
    setMergeTargets((prev) => ({ ...prev, [sourceCluster.clusterId]: targetId }));
  };

  const handleInstantMerge = async (c: FaceMemberCluster, targetId: string) => {
    if (busy || !targetId) return;
    const cuts = pendingCutsFor(c, regState);
    const accepted: YearlyFaceBestCut[] = [];
    const rejected: YearlyFaceBestCut[] = [];
    cuts.forEach((cut) => {
      if (unchecked.has(cutKey(c.clusterId, cut))) rejected.push(cut);
      else accepted.push(cut);
    });
    if (accepted.length === 0) {
      setInlineNotice('합칠 사진이 1장 이상 체크되어 있어야 해요.');
      return;
    }
    setBusy(true);
    try {
      const res = await mergeFamilyCandidateImmediately(c, targetId, accepted, rejected);
      setMergeTargets((prev) => {
        const next = { ...prev };
        delete next[c.clusterId];
        return next;
      });
      setRegTick((n) => n + 1);
      if (res.blockedMessage) {
        setInlineNotice(`⚠️ ${res.blockedMessage}`);
      } else if (res.merged > 0) {
        setInlineNotice(
          res.isSelf
            ? `✅ 선택한 ${res.merged}장을 내 얼굴 인식키(${res.targetLabel})에 합쳤어요! 상단 [👤 내 얼굴 인식키] 탭에서 바로 확인하실 수 있어요.`
            : `✅ 선택한 ${res.merged}장을 ${res.targetLabel}님 얼굴 인식키에 하나로 합쳤어요.`
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterSingleFamilyCard = async (c: FaceMemberCluster) => {
    if (busy || mode !== 'family') return;
    const isConfirmed = confirmedFamilyIdSet.has(c.clusterId);
    const cleanName = (names[c.clusterId] ?? (isConfirmed ? c.registeredName || '' : '')).trim();
    if (!cleanName) {
      setInlineNotice('⚠️ 새 가족으로 등록할 실제 이름(예: 홍길동)을 먼저 입력해 주세요.');
      return;
    }
    if (isRelationTagOnly(cleanName)) {
      setInlineNotice(`⚠️ '${cleanName}' 같은 관계·호칭 대신 실제 이름(실명, 예: 홍길동)으로 입력해 주세요!`);
      return;
    }
    const cuts = pendingCutsFor(c, regState);
    const accepted: YearlyFaceBestCut[] = [];
    const rejected: YearlyFaceBestCut[] = [];
    cuts.forEach((cut) => {
      if (unchecked.has(cutKey(c.clusterId, cut))) rejected.push(cut);
      else accepted.push(cut);
    });
    if (accepted.length === 0) {
      setInlineNotice('⚠️ 등록할 사진을 1장 이상 체크해 주세요.');
      return;
    }
    setBusy(true);
    try {
      const res = await submitPassportRegistration('family', [
        {
          clusterId: c.clusterId,
          acceptedCuts: accepted,
          rejectedCuts: rejected,
          realName: cleanName,
        },
      ]);
      if (res.blockedMessage) {
        setInlineNotice(`⚠️ ${res.blockedMessage}`);
        return;
      }
      setNames((prev) => {
        const next = { ...prev };
        delete next[c.clusterId];
        return next;
      });
      setRegTick((n) => n + 1);
      setInlineNotice(
        isConfirmed
          ? `✅ '${cleanName}'님 얼굴 인식키에 선택한 사진 ${accepted.length}장을 추가했어요!`
          : `✅ '${cleanName}'님을 새 가족 얼굴 인식키로 등록했어요! 위 등록 목록에서 바로 확인하실 수 있어요.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (busy || !canSubmit || !mode) return;
    setBusy(true);
    try {
      const res = await submitPassportRegistration(
        mode,
        people.map((c) => {
          const cuts = pendingCutsFor(c, regState);
          const mergeIntoClusterId = mergeTargets[c.clusterId] || undefined;
          const accepted: YearlyFaceBestCut[] = [];
          const rejected: YearlyFaceBestCut[] = [];
          cuts.forEach((cut) => {
            if (unchecked.has(cutKey(c.clusterId, cut))) rejected.push(cut);
            else accepted.push(cut);
          });
          return {
            clusterId: c.clusterId,
            acceptedCuts: accepted,
            rejectedCuts: rejected,
            realName: (
              names[c.clusterId] ??
              (mode === 'self'
                ? savedRealName
                : confirmedFamilyIdSet.has(c.clusterId)
                  ? c.registeredName || ''
                  : '')
            ).trim(),
            mergeIntoClusterId,
          };
        })
      );
      if (res.blockedMessage) {
        setInlineNotice(`⚠️ ${res.blockedMessage}`);
        return;
      }
      if (mode === 'family') {
        setUnchecked(new Set());
        setNames({});
        setMergeTargets({});
        setRegTick((n) => n + 1);
        setInlineNotice('✅ 가족·지인 얼굴 인식키 등록이 완료되었어요! 바로 아래 목록에서 등록된 사진을 확인하실 수 있어요.');
        requestAnimationFrame(() => {
          sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      } else if (embedded) {
        setUnchecked(new Set());
        setNames({});
        setRegTick((n) => n + 1);
        setInlineNotice('✅ 내 얼굴 인식키 등록이 완료되었어요!');
      } else {
        close(false);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      ref={sectionRef}
      data-allow-secretary-jump="true"
      className="p-4 sm:p-5 rounded-xl bg-white border border-slate-200 shadow-xs flex flex-col gap-3.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5 min-w-0">
          <h2 className="text-[15px] sm:text-[16px] font-bold text-slate-900 break-keep">
            나와 가족·지인 얼굴 인식키
          </h2>
          <p className="text-[12.5px] text-slate-500 break-keep">
            {effectiveMode === 'self'
              ? selfCluster
                ? `${nickname ? `${nickname}님` : '내'} 얼굴 인식키를 확인·추가하고 이름으로 내 사진을 1초 만에 찾을 수 있어요.`
                : `${nickname ? `${nickname}님` : '내'} 얼굴을 선택하거나 독사진 1장을 골라 내 얼굴 인식키를 등록해 주세요.`
              : '가족·친구·지인의 얼굴 인식키를 한곳에서 확인·추가할 수 있어요. 이름 옆 [🔍 검색 결과 보기]를 누르면 귀신검색창에 해당 인물의 사진만 바로 뜹니다.'}
          </p>
        </div>
        <span className="text-[11px] font-medium text-slate-500 shrink-0">내 기기에서만 처리</span>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={() => {
            setInlineNotice(null);
            setPendingDeleteCutKey(null);
            setForceManualOpen(true);
            setMode('self');
          }}
          className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer border transition-colors ${
            effectiveMode === 'self'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          👤 내 얼굴 인식키{confirmedSelfView.cuts.length > 0 ? ` (${confirmedSelfView.cuts.length}장)` : ''}
        </button>
        <button
          type="button"
          onClick={() => {
            setInlineNotice(null);
            setPendingDeleteCutKey(null);
            setForceManualOpen(true);
            setMode('family');
          }}
          className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer border transition-colors ${
            effectiveMode === 'family'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          👨‍👩‍👧 가족·지인 얼굴 인식키{confirmedFamilyViews.length > 0 ? ` (${confirmedFamilyViews.length}명)` : ''}
        </button>
      </div>

      {inlineNotice && (
        <div
          className={`px-3 py-2 rounded-lg text-[12px] font-medium break-keep border ${
            inlineNotice.startsWith('⚠️')
              ? 'bg-amber-50 border-amber-300 text-amber-900'
              : 'bg-teal-50 border-teal-200 text-teal-900'
          }`}
        >
          {inlineNotice}
        </div>
      )}

      {mode === 'self' && !selfCluster && pickCandidates.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
          {pickCandidates.map((c, idx) => (
            <button
              key={c.clusterId}
              type="button"
              onClick={() => {
                pickSelfCluster(c.clusterId);
                setRegTick((n) => n + 1);
              }}
              className={`flex flex-col items-center gap-1 p-1.5 rounded-lg cursor-pointer transition-colors border ${
                idx === 0
                  ? 'bg-teal-50/70 border-teal-200 hover:bg-teal-50'
                  : 'hover:bg-slate-50 border-transparent hover:border-slate-200'
              }`}
            >
              <AutonomousCanvasFaceAvatar
                photoFile={c.representativePhoto}
                boundingBox={c.boundingBox}
                fallbackAvatarUrl={c.avatarUrl || c.cropUrl}
                altText="얼굴 후보"
                sizeClass="w-16 h-16"
                shape="square"
              />
              <span className={`text-[11px] font-semibold ${idx === 0 ? 'text-teal-800' : 'text-slate-600'}`}>
                {idx === 0 ? `가장 많음 (${c.matchedPhotoCount || 0}장)` : `내 얼굴 (${c.matchedPhotoCount || 0}장)`}
              </span>
            </button>
          ))}
        </div>
      )}

      {mode === 'self' && !selfCluster && pickCandidates.length === 0 && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-2.5">
          <p className="text-[12.5px] text-slate-700 leading-relaxed break-keep">
            아직 내 기기에서 자동으로 묶인 인물 후보(3장 이상)가 없어요.{' '}
            <strong>내 얼굴만 단독으로 나온 독사진 1장</strong>을 직접 골라 주시면 바로 내 얼굴 인식키를 만들고, 기기에 있던 1~2장짜리 내 사진도 함께 찾아 연결해 드릴게요.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {!savedRealName && (
              <input
                type="text"
                value={manualRealName}
                maxLength={18}
                onChange={(e) => setManualRealName(e.target.value)}
                placeholder="인식키 이름 (실명 · 선택)"
                className="flex-1 min-w-[140px] h-9 px-3 rounded-lg bg-white border border-slate-300 focus:border-slate-600 outline-none text-[13px] text-slate-900 placeholder:text-slate-400"
              />
            )}
            <button
              type="button"
              disabled={manualUploading}
              onClick={() => triggerGlobalPassportFileInputClick(manualRealName || savedRealName, 'self')}
              className="h-9 px-3.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {manualUploading ? '얼굴 확인 중...' : '📁 내 기기에서 사진 1장 직접 고르기'}
            </button>
          </div>
        </div>
      )}

      {effectiveMode === 'family' && confirmedFamilyViews.length > 0 && (
        <div className="p-3.5 rounded-xl bg-teal-50/40 border border-teal-200/80 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[13px] font-bold text-slate-900 break-keep">
              현재 등록된 가족·지인 얼굴 인식키 ({confirmedFamilyViews.length}명 · 이름순)
            </span>
            <span className="text-[11.5px] text-slate-500 break-keep">
              이름 옆 [🔍 검색 결과 보기]를 누르면 귀신검색창에 해당 인물의 사진만 바로 표시돼요
            </span>
          </div>
          <div className="flex flex-col gap-2.5">
            {confirmedFamilyViews.map((fam) => (
              <div
                key={`reg_fam_${fam.cluster.clusterId}`}
                className="p-3 rounded-lg bg-white border border-slate-200 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] font-bold text-slate-900">{fam.name}</span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-medium text-slate-600">
                      인식키 {fam.cuts.length}장 · 귀신검색 매칭 사진 {fam.matchedPhotoCount}장
                    </span>
                    {fam.matchedPhotoCount > 0 && (
                      <button
                        type="button"
                        onClick={() => launchPersonSearchResults(fam.name)}
                        className="px-2.5 py-1 rounded-md border border-teal-300 bg-teal-50/70 hover:bg-teal-100 text-teal-900 text-[11px] font-semibold cursor-pointer"
                      >
                        🔍 검색 결과 보기
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={manualUploading}
                    onClick={() => triggerGlobalPassportFileInputClick(fam.name, 'family')}
                    className="px-2.5 py-1 rounded-md border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    + 독사진 1장 추가
                  </button>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {fam.cuts.map((cut) => {
                    const delKey = cutKey(fam.cluster.clusterId, cut);
                    const confirmingDel = pendingDeleteCutKey === delKey;
                    return (
                      <div key={`fam_cut_${delKey}`} className="relative flex flex-col items-center gap-1">
                        <AutonomousCanvasFaceAvatar
                          photoFile={cut.representativePhoto || fam.cluster.representativePhoto}
                          boundingBox={cut.boundingBox || fam.cluster.boundingBox}
                          fallbackAvatarUrl={cut.cropUrl || cut.avatarUrl || fam.cluster.avatarUrl}
                          altText={`${fam.name} ${cut.year}년`}
                          sizeClass="w-14 h-14"
                          shape="square"
                        />
                        <span className="text-[10.5px] font-medium text-slate-500">
                          {cut.year}
                          {cut.conditionShortKo && cut.conditionShortKo !== '정면' ? ` · ${cut.conditionShortKo}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!confirmingDel) {
                              setPendingDeleteCutKey(delKey);
                              return;
                            }
                            deletePassportCut(fam.cluster.clusterId, cut);
                            setPendingDeleteCutKey(null);
                            setRegTick((n) => n + 1);
                          }}
                          title="지우기"
                          className={`absolute -top-1 -right-1 h-5 rounded-full text-[10.5px] font-bold flex items-center justify-center cursor-pointer border ${
                            confirmingDel
                              ? 'px-1.5 bg-rose-500 border-rose-400 text-white'
                              : 'w-5 bg-white/95 border-slate-300 text-slate-500 hover:text-rose-600'
                          }`}
                        >
                          {confirmingDel ? '지우기' : '🗑'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {effectiveMode === 'family' && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-2.5">
          <p className="text-[12.5px] text-slate-700 leading-relaxed break-keep">
            {people.length === 0
              ? confirmedFamilyViews.length > 0
                ? '위 목록에서 등록된 가족·지인 얼굴 인식키를 확인하실 수 있어요. 다른 가족·친구·지인을 더 추가하시려면 아래에 실제 이름을 입력하고 1명만 나온 독사진 1장을 골라 주세요!'
                : '아직 내 기기에서 자동으로 묶인 새 인물 후보(3장 이상)가 없어요. 등록할 가족·친구·지인의 실제 이름을 입력하고 그분 1명만 단독으로 나온 독사진 1장을 직접 골라 바로 얼굴 인식키로 등록할 수 있어요!'
              : '아래 자동 묶인 후보에 실제 이름을 적어 등록하거나, 목록에 없는 가족·친구·지인은 아래에서 이름을 입력하고 1명만 나온 독사진 1장을 직접 골라 추가할 수 있어요.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={familyNameInputRef}
              type="text"
              value={manualRealName}
              maxLength={18}
              onChange={(e) => {
                setManualRealName(e.target.value);
                if (familyManualError) setFamilyManualError(null);
              }}
              placeholder="가족·지인 실제 이름 입력 (예: 홍길동)"
              className={`flex-1 min-w-[140px] h-9 px-3 rounded-lg bg-white border outline-none text-[13px] text-slate-900 placeholder:text-slate-400 ${
                familyManualError
                  ? 'border-rose-500 ring-2 ring-rose-200 focus:border-rose-500'
                  : manualRealName.trim() && isRelationTagOnly(manualRealName.trim())
                  ? 'border-amber-400 focus:border-amber-500'
                  : 'border-slate-300 focus:border-slate-600'
              }`}
            />
            <button
              type="button"
              disabled={manualUploading}
              onClick={() => {
                const cleanManual = manualRealName.trim();
                if (!cleanManual) {
                  const msg = '⚠️ 먼저 왼쪽 입력칸에 등록할 분의 실제 이름(예: 홍길동)을 입력한 뒤 버튼을 눌러주세요!';
                  setFamilyManualError(msg);
                  setInlineNotice(msg);
                  familyNameInputRef.current?.focus();
                  return;
                }
                if (isRelationTagOnly(cleanManual)) {
                  const msg = `⚠️ '${cleanManual}' 같은 관계·호칭 대신 실제 이름(실명, 예: 홍길동)으로 입력해 주세요!`;
                  setFamilyManualError(msg);
                  setInlineNotice(msg);
                  familyNameInputRef.current?.focus();
                  return;
                }
                setFamilyManualError(null);
                const opened = triggerGlobalPassportFileInputClick(cleanManual, 'family');
                if (!opened) {
                  const msg = '⚠️ 파일 선택 창을 열지 못했습니다. 브라우저 팝업 차단 설정을 확인한 뒤 다시 눌러주세요.';
                  setFamilyManualError(msg);
                  setInlineNotice(msg);
                }
              }}
              className="h-9 px-3.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {manualUploading ? '얼굴 확인 중...' : '📁 사진 1장 직접 골라 가족·지인 등록'}
            </button>
          </div>
          {familyManualError && (
            <span className="text-[12px] font-semibold text-rose-600 break-keep">
              {familyManualError}
            </span>
          )}
          {manualRealName.trim() && isRelationTagOnly(manualRealName.trim()) && (
            <span className="text-[11.5px] font-semibold text-amber-700 break-keep">
              ⚠️ &apos;{manualRealName.trim()}&apos; 같은 관계·호칭 대신 실제 이름(실명, 예: 홍길동)으로 입력해 주세요!
            </span>
          )}
        </div>
      )}

      {effectiveMode === 'self' && selfCluster && confirmedSelfView.cuts.length > 0 && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const clean = selfNameDraft.trim();
              if (!clean || clean === savedRealName) return;
              if (isRelationTagOnly(clean)) {
                setInlineNotice(`⚠️ '${clean}' 같은 관계·호칭 대신 실제 이름(실명, 예: 홍길동)으로 입력해 주세요!`);
                return;
              }
              await updateSelfPassportRealName(clean);
              setRegTick((n) => n + 1);
              setInlineNotice(`✅ 내 얼굴 인식키 이름('${clean}')이 저장되었어요.`);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={selfNameDraft}
              maxLength={18}
              onChange={(e) => setSelfNameDraft(e.target.value)}
              placeholder="내 인식키 이름 (실명 · 사진 검색용)"
              className="flex-1 min-w-[160px] h-9 px-3 rounded-lg bg-white border border-slate-300 focus:border-slate-600 outline-none text-[13px] text-slate-900 placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={!selfNameDraft.trim() || selfNameDraft.trim() === savedRealName}
              className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-40 shrink-0"
            >
              이름 저장
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[12.5px] font-semibold text-slate-800 break-keep">
                현재 등록된 내 얼굴 인식키 사진 ({confirmedSelfView.cuts.length}장)
              </span>
              {(savedRealName || nickname) && (selfCluster.matchedPhotoCount || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => launchPersonSearchResults(savedRealName || nickname)}
                  className="px-2.5 py-1 rounded-md border border-teal-300 bg-teal-50/70 hover:bg-teal-100 text-teal-900 text-[11px] font-semibold cursor-pointer"
                >
                  🔍 검색 결과 보기 ({selfCluster.matchedPhotoCount}장)
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={manualUploading}
              onClick={() =>
                triggerGlobalPassportFileInputClick(
                  (names[selfCluster.clusterId] ?? savedRealName).trim()
                )
              }
              className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50 shrink-0"
            >
              {manualUploading ? '얼굴 확인 중...' : '📁 새 사진 직접 골라 추가·변경'}
            </button>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
            {confirmedSelfView.cuts.map((cut) => {
              const delKey = cutKey(selfCluster.clusterId, cut);
              const confirmingDel = pendingDeleteCutKey === delKey;
              return (
                <div
                  key={`confirmed_${delKey}`}
                  className="relative flex flex-col items-center gap-1"
                >
                  <AutonomousCanvasFaceAvatar
                    photoFile={cut.representativePhoto || selfCluster.representativePhoto}
                    boundingBox={cut.boundingBox || selfCluster.boundingBox}
                    fallbackAvatarUrl={cut.cropUrl || cut.avatarUrl || selfCluster.avatarUrl}
                    altText={`${cut.year}년`}
                    sizeClass="w-14 h-14"
                    shape="square"
                  />
                  <span className="text-[10.5px] font-medium text-slate-500">
                    {cut.year}
                    {cut.conditionShortKo && cut.conditionShortKo !== '정면' ? ` · ${cut.conditionShortKo}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!confirmingDel) {
                        setPendingDeleteCutKey(delKey);
                        return;
                      }
                      deletePassportCut(selfCluster.clusterId, cut);
                      setPendingDeleteCutKey(null);
                      setRegTick((n) => n + 1);
                    }}
                    title="지우기"
                    className={`absolute -top-1 -right-1 h-5 rounded-full text-[10.5px] font-bold flex items-center justify-center cursor-pointer border ${
                      confirmingDel
                        ? 'px-1.5 bg-rose-500 border-rose-400 text-white'
                        : 'w-5 bg-white/95 border-slate-300 text-slate-500 hover:text-rose-600'
                    }`}
                  >
                    {confirmingDel ? '지우기' : '🗑'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {effectiveMode === 'self' && confirmedSelfView.cuts.length > 0 && people.length > 0 && (
        <div className="text-[12px] font-semibold text-teal-800 px-0.5 pt-1">
          ✨ 추가로 발견된 내 얼굴 후보 ({totalPendingCutCount}장 · 체크해 인식키에 더 추가할 수 있어요)
        </div>
      )}

      {people.map((c) => {
        const cuts = pendingCutsFor(c, regState);
        const mergeTargetId = mergeTargets[c.clusterId] || '';
        const mergedTarget = mergeTargetId
          ? availableMergeTargets.find((t) => t.clusterId === mergeTargetId) || null
          : null;
        const checkedCountForCard = cuts.filter((cut) => !unchecked.has(cutKey(c.clusterId, cut))).length;
        const isAlreadyConfirmedFamily = confirmedFamilyViews.some(
          (fv) => fv.cluster.clusterId === c.clusterId
        );
        const cardFamilyMergeTargets = familyMergeTargets;
        const nameValue =
          names[c.clusterId] ??
          (mode === 'self' ? savedRealName : isAlreadyConfirmedFamily ? c.registeredName || '' : '');
        const showNameInput = (mode === 'family' || !savedRealName) && !mergedTarget;
        return (
          <div
            key={c.clusterId}
            className={`flex flex-col gap-2.5 p-3 rounded-lg border ${
              mergedTarget ? 'border-teal-300 bg-teal-50/60' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-2 flex-wrap">
              {mode === 'family' && (
                <AutonomousCanvasFaceAvatar
                  photoFile={c.representativePhoto}
                  boundingBox={c.boundingBox}
                  fallbackAvatarUrl={c.avatarUrl || c.cropUrl}
                  altText="가족 얼굴"
                  sizeClass="w-11 h-11"
                />
              )}
              {mergedTarget && (
                <div className="flex-1 min-w-[180px] flex items-center gap-1.5 px-3 min-h-9 py-1.5 rounded-lg bg-teal-100/80 border border-teal-300 text-teal-900 text-[12px] font-semibold break-keep">
                  <span>🔗</span>
                  <span>
                    {mergedTarget.isSelf
                      ? `내 사진으로 선택됨 — 체크된 ${checkedCountForCard}장을 내 얼굴 인식키(${mergedTarget.label})에 합쳐요`
                      : `이미 등록한 ${mergedTarget.label}님과 같은 분으로 선택됨 — 체크된 ${checkedCountForCard}장을 원래 얼굴 인식키에 합쳐요`}
                  </span>
                </div>
              )}
              {showNameInput && (
                <div className="flex-1 min-w-[140px] flex flex-col gap-1">
                  <input
                    type="text"
                    value={nameValue}
                    maxLength={18}
                    onChange={(e) => setNames((prev) => ({ ...prev, [c.clusterId]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && mode === 'family' && nameValue.trim() && !isRelationTagOnly(nameValue.trim())) {
                        e.preventDefault();
                        void handleRegisterSingleFamilyCard(c);
                      }
                    }}
                    placeholder={mode === 'family' ? '가족 실제 이름 입력 (예: 홍길동)' : '이름 (실명 · 선택)'}
                    className={`w-full h-9 px-3 rounded-lg bg-white border outline-none text-[13px] text-slate-900 placeholder:text-slate-400 ${
                      nameValue.trim() && isRelationTagOnly(nameValue.trim())
                        ? 'border-amber-400 focus:border-amber-500'
                        : 'border-slate-300 focus:border-slate-600'
                    }`}
                  />
                  {nameValue.trim() && isRelationTagOnly(nameValue.trim()) && (
                    <span className="text-[11px] font-semibold text-amber-700 break-keep">
                      &apos;{nameValue.trim()}&apos; 같은 관계 호칭 대신 실제 이름을 적어 주세요!
                    </span>
                  )}
                </div>
              )}
              {mode === 'family' && (
                <div className="ml-auto flex items-center gap-1.5 flex-wrap">
                  {mergedTarget ? (
                    <>
                      <button
                        type="button"
                        disabled={busy || checkedCountForCard === 0}
                        onClick={() => void handleInstantMerge(c, mergedTarget.clusterId)}
                        className="px-3 py-1.5 rounded-md text-[11.5px] font-bold bg-teal-700 hover:bg-teal-800 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        {mergedTarget.isSelf ? '✅ 내 얼굴 인식키에 바로 합치기' : '✅ 원래 얼굴 인식키에 바로 합치기'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setMergeTargets((prev) => {
                            const next = { ...prev };
                            delete next[c.clusterId];
                            return next;
                          })
                        }
                        className="px-2.5 py-1.5 rounded-md text-[11.5px] font-medium border border-slate-200 bg-white text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        취소
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={
                          busy ||
                          checkedCountForCard === 0 ||
                          !nameValue.trim() ||
                          isRelationTagOnly(nameValue.trim())
                        }
                        title={
                          !nameValue.trim()
                            ? '왼쪽 칸에 실제 이름을 입력하면 바로 등록할 수 있어요'
                            : isAlreadyConfirmedFamily
                              ? '선택한 사진을 기존 얼굴 인식키에 추가 등록해요'
                              : '입력한 이름으로 새 가족 얼굴 인식키를 바로 등록해요'
                        }
                        onClick={() => void handleRegisterSingleFamilyCard(c)}
                        className="px-2.5 py-1.5 rounded-md text-[11.5px] font-bold bg-teal-600 hover:bg-teal-700 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        {isAlreadyConfirmedFamily ? '✅ 사진 추가 등록' : '✅ 새 가족 등록'}
                      </button>
                      {selfMergeTarget && (
                        <button
                          type="button"
                          onClick={() => trySelectMergeTarget(c, selfMergeTarget.clusterId)}
                          className="px-2.5 py-1.5 rounded-md text-[11.5px] font-semibold border border-teal-300 bg-white text-teal-800 hover:bg-teal-50 cursor-pointer transition-colors"
                        >
                          👤 내 사진이에요 (내 얼굴 인식키에 합치기)
                        </button>
                      )}
                      {cardFamilyMergeTargets.length > 0 && (
                        <select
                          aria-label="이미 등록한 같은 분 얼굴 인식키에 합치기"
                          value=""
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) return;
                            trySelectMergeTarget(c, val);
                          }}
                          className="h-[30px] px-2 rounded-md text-[11.5px] font-medium border border-slate-200 bg-white text-slate-700 hover:border-slate-400 outline-none cursor-pointer"
                        >
                          <option value="">이미 등록한 같은 분과 합치기</option>
                          {cardFamilyMergeTargets.map((t) => (
                            <option key={t.clusterId} value={t.clusterId}>
                              {t.label}님과 같은 분이에요 (합치기)
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          dismissFamilyCandidateImmediately(c, cuts);
                          setJustDismissed((prev) => ({ ...prev, [c.clusterId]: { cluster: c, cuts } }));
                          setMergeTargets((mt) => {
                            if (!mt[c.clusterId]) return mt;
                            const copy = { ...mt };
                            delete copy[c.clusterId];
                            return copy;
                          });
                          setRegTick((n) => n + 1);
                        }}
                        className="px-2.5 py-1.5 rounded-md text-[11.5px] font-medium border border-slate-200 bg-white text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        제외
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            {cuts.length > 0 && (
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                {cuts.map((cut) => {
                  const k = cutKey(c.clusterId, cut);
                  const checked = !unchecked.has(k);
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => toggleCut(k)}
                      className={`relative flex flex-col items-center gap-1 cursor-pointer transition-opacity ${checked ? '' : 'opacity-40'}`}
                    >
                      <AutonomousCanvasFaceAvatar
                        photoFile={cut.representativePhoto || c.representativePhoto}
                        boundingBox={cut.boundingBox || c.boundingBox}
                        fallbackAvatarUrl={cut.cropUrl || cut.avatarUrl || c.avatarUrl}
                        altText={`${cut.year}년`}
                        isHighlighted={checked}
                        sizeClass="w-14 h-14"
                        shape="square"
                      />
                      <span
                        className={`absolute top-0.5 right-0.5 w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center ${
                          checked ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        {checked ? '✓' : ''}
                      </span>
                      <span className="text-[10.5px] font-medium text-slate-500">
                        {cut.year}
                        {cut.conditionShortKo && cut.conditionShortKo !== '정면' ? ` · ${cut.conditionShortKo}` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {mode === 'family' &&
        dismissedList.map(({ cluster: c, cuts }) => (
          <div
            key={`dismissed_${c.clusterId}`}
            className="flex items-center gap-2.5 p-3 rounded-lg border border-dashed border-slate-300 opacity-65"
          >
            <AutonomousCanvasFaceAvatar
              photoFile={c.representativePhoto}
              boundingBox={c.boundingBox}
              fallbackAvatarUrl={c.avatarUrl || c.cropUrl}
              altText="제외된 얼굴"
              sizeClass="w-10 h-10"
            />
            <span className="text-[12px] text-slate-600 break-keep">
              제외 완료 — 앞으로 이 얼굴은 다시 묻지 않아요.
            </span>
            <button
              type="button"
              onClick={() => {
                undoDismissFamilyCandidate(c, cuts);
                setJustDismissed((prev) => {
                  const next = { ...prev };
                  delete next[c.clusterId];
                  return next;
                });
                setRegTick((n) => n + 1);
              }}
              className="ml-auto px-2.5 py-1.5 rounded-md text-[11.5px] font-medium border border-slate-200 bg-white text-slate-700 hover:text-slate-900 cursor-pointer shrink-0"
            >
              되돌리기
            </button>
          </div>
        ))}

      {mode === 'self' && selfCluster && totalPendingCutCount > 0 && selectedCutCount === 0 && (
        <p className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 break-keep">
          선택된 내 사진이 0장입니다. 내 사진이 1장 이상 체크되어 있어야 등록되며, 다른 분 사진이라면 왼쪽 아래 <strong>[다른 얼굴 고르기]</strong>를 눌러 주세요.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
        {mode === 'self' &&
          selfCluster &&
          confirmedCutsFor(selfCluster, regState).length === 0 &&
          rankFaceClusters(faceClusters || []).length > 1 && (
            <button
              type="button"
              onClick={() => {
                clearSelfClusterPick();
                setUnchecked(new Set());
                setRegTick((n) => n + 1);
              }}
              className="px-3 py-2 rounded-lg text-[12.5px] font-medium border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              다른 얼굴 고르기
            </button>
          )}
        {mode === 'self' && (pickCandidates.length > 0 || totalPendingCutCount > 0) && (
          <button
            type="button"
            disabled={manualUploading}
            onClick={() =>
              triggerGlobalPassportFileInputClick(
                (selfCluster ? names[selfCluster.clusterId] : manualRealName) || savedRealName
              )
            }
            className="mr-auto px-3 py-2 rounded-lg text-[12px] font-semibold border border-teal-200 bg-teal-50/70 hover:bg-teal-100/70 text-teal-800 cursor-pointer disabled:opacity-50"
          >
            {manualUploading ? '얼굴 확인 중...' : '📁 사진 1장 직접 고르기'}
          </button>
        )}
        {!embedded && (
          <button
            type="button"
            onClick={() => close(people.length > 0)}
            className="px-3.5 py-2 rounded-lg text-[12.5px] font-medium border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            {people.length === 0 ? '닫기' : effectiveMode === 'self' ? '나중에' : '다음에'}
          </button>
        )}
        {people.length > 0 && (
          <button
            type="button"
            disabled={busy || !canSubmit}
            onClick={() => void handleSubmit()}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {busy
              ? '등록 중...'
              : hasInvalidRelationInput
              ? '실제 이름으로 수정해 주세요'
              : mode === 'family' && selectedCutCount > 0 && familyReadyCardCount === 0
              ? '이름 입력 후 등록'
              : !canSubmit
              ? '1장 이상 선택'
              : mode === 'family' && mergedSelectedCutCount > 0 && mergedSelectedCutCount === selectedCutCount
              ? '원래 얼굴 인식키에 합쳐서 저장'
              : '등록'}
          </button>
        )}
      </div>
    </section>
  );
};

export default PassportRegistrationPanel;
