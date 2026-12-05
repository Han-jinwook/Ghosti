import React, { useEffect, useMemo, useState } from 'react';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import { isMobileOrStoreRuntime } from '../../store/slices/storeSharedRefs';
import {
  getThisDeviceIdentity,
  pullRecentDirectPhotoToPc,
  readCurrentOsClipboardForDevice,
  writeTextToLocalOsClipboard,
  type GhostiDirectPhotoDropItem,
} from '../../services/deviceIntegrationService';
import {
  collectCrossDeviceTierATrashPhotoIds,
  loadRemotePhotoCleanupLedger,
  PHOTO_CLEANUP_LEDGER_EVENT,
} from '../../services/photoCleanupLedger';
import { getZCoreUrl, zCoreBridge } from '../../services/zCoreBridge';
import { formatKoreaDateShort } from '../../services/subscriptionPlanCatalog';
import { getEffectiveProAccessStatus } from '../../services/proFeatureGate';

export const CrossDeviceClipboardAndPairingBar: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  const {
    merlinAuth,
    isStoreAppMode,
    connectedDevices,
    devicePairingCode6,
    deviceEntitlement,
    syncedClipboardItems,
    thisDeviceRevoked,
    deviceLimitExceeded,
    freeDeviceLimit,
    lastRevokedPeerDevice,
    lastPhoneBackupFolderPath,
    refreshDeviceIntegrationState,
    pairWithSixDigitCode,
    unlinkConnectedDevice,
    reconnectThisDevice,
    reconnectPeerDevice,
    sendTextToPairedClipboard,
    sendClipToPhoneNotification,
    openLocalFolder,
    setShowProModal,
    openSubscriptionCheckout,
    photos,
    quarantineMoving,
    moveSelectedToQuarantine,
  } = useSaySeeStore();

  const [ledgerTick, setLedgerTick] = useState(0);
  const [proTick, setProTick] = useState(0);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onLedger = () => setLedgerTick((n) => n + 1);
    const onProUpdated = () => setProTick((n) => n + 1);
    window.addEventListener(PHOTO_CLEANUP_LEDGER_EVENT, onLedger);
    window.addEventListener('ghosti_pro_entitlement_updated', onProUpdated);
    return () => {
      window.removeEventListener(PHOTO_CLEANUP_LEDGER_EVENT, onLedger);
      window.removeEventListener('ghosti_pro_entitlement_updated', onProUpdated);
    };
  }, []);

  const crossDeviceTierATrashIds = useMemo(() => {
    void ledgerTick;
    const remoteLedger = loadRemotePhotoCleanupLedger();
    if (!remoteLedger) return [] as string[];
    const origin = getThisDeviceIdentity().deviceKind === 'mobile' ? 'mobile' : 'pc';
    const remoteEntries = Object.values(remoteLedger.entries || {});
    return collectCrossDeviceTierATrashPhotoIds(photos, remoteEntries, origin);
  }, [photos, ledgerTick]);

  const [codeInput, setCodeInput] = useState('');
  const [clipDraft, setClipDraft] = useState('');
  const [sendingClip, setSendingClip] = useState(false);
  const [pullingLocalClip, setPullingLocalClip] = useState(false);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [revokingDeviceId, setRevokingDeviceId] = useState<string | null>(null);
  const [reconnectingBusy, setReconnectingBusy] = useState(false);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const [sentPhoneHash, setSentPhoneHash] = useState<string | null>(null);
  const [zCoreConnected, setZCoreConnected] = useState<boolean>(zCoreBridge.isConnected);
  const [clipSearchQuery, setClipSearchQuery] = useState('');
  const [showAllClips, setShowAllClips] = useState(false);
  const [recentDirectPhoto, setRecentDirectPhoto] = useState<GhostiDirectPhotoDropItem | null>(
    null
  );
  const [reloadingPhotoClip, setReloadingPhotoClip] = useState(false);
  const [showClipboardGuide, setShowClipboardGuide] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [confirmCrossDeviceCleanup, setConfirmCrossDeviceCleanup] = useState(false);

  const formatRecentSeenKo = (iso?: string | null): string => {
    if (!iso) return '최근 접속 확인';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '최근 접속 확인';
    const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
    if (diffMin < 1) return '방금 전 접속';
    if (diffMin < 60) return `${diffMin}분 전 접속`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour}시간 전 접속`;
    const diffDay = Math.floor(diffHour / 24);
    return `${diffDay}일 전 접속`;
  };

  const backedUpVerifiedCount = useMemo(() => {
    const remoteShadowCount = photos.filter((p) => String(p.id || '').startsWith('shadow-remote-')).length;
    const ledgerCount = crossDeviceTierATrashIds.length;
    return Math.max(remoteShadowCount, ledgerCount);
  }, [photos, crossDeviceTierATrashIds.length]);

  // [1안 정공법: 백업 중 새로고침(F5) 시 자동 이어받기]
  useEffect(() => {
    const authedEmail = (merlinAuth?.email || '').trim().toLowerCase();
    if (!authedEmail || !merlinAuth?.userId || merlinAuth.userId === 'guest' || typeof window === 'undefined') return;
    const raw = localStorage.getItem('ghosti_pending_device_sync_resume_v1');
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { email?: string; startedAt?: number };
      const ageMs = Date.now() - Number(parsed?.startedAt || 0);
      if (
        parsed?.email &&
        parsed.email.toLowerCase() === authedEmail &&
        ageMs >= 0 &&
        ageMs <= 15 * 60 * 1000
      ) {
        const tid = window.setTimeout(() => {
          const st = useSaySeeStore.getState();
          if (!st.syncState.syncing) {
            useSaySeeStore.setState({
              lastQuarantineToast: '새로고침 전 진행 중이던 사진 백업을 남은 파일부터 자동으로 이어서 진행합니다.',
            });
            void st.triggerSyncNow();
          }
        }, 2400);
        return () => window.clearTimeout(tid);
      }
      localStorage.removeItem('ghosti_pending_device_sync_resume_v1');
    } catch {
      localStorage.removeItem('ghosti_pending_device_sync_resume_v1');
    }
  }, [merlinAuth?.email, merlinAuth?.userId]);

  // [PC에서 '지금 일치시키기' 클릭 시 켜져 있는 스마트폰이 자동으로 새 원본 사진을 PC 백업 폴더로 직통 전송 — 전역 GhostCastAndLiveSystem과 이중 안전망]
  useEffect(() => {
    if (typeof window === 'undefined' || !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return;
    const onPcTunnelReady = (ev: Event) => {
      const detail = (ev as CustomEvent<{ requestedStrategy?: 'shadow' | 'mirror' }>).detail;
      const st = useSaySeeStore.getState();
      if (!st.merlinAuth?.email) return;
      if (detail?.requestedStrategy === 'mirror' && st.syncState.privateSyncStrategy !== 'mirror') {
        st.setPrivateSyncStrategy('mirror');
      }
      if (!useSaySeeStore.getState().syncState.syncing) {
        void useSaySeeStore.getState().triggerSyncNow();
      }
    };
    window.addEventListener('ghosti_pc_p2p_tunnel_ready', onPcTunnelReady);
    return () => window.removeEventListener('ghosti_pc_p2p_tunnel_ready', onPcTunnelReady);
  }, []);

  useEffect(() => zCoreBridge.subscribe((alive) => setZCoreConnected(alive)), []);

  const isLoggedIn = Boolean(
    merlinAuth?.email && merlinAuth.userId && merlinAuth.userId !== 'guest'
  );
  const hidePricingForStore = Boolean(isStoreAppMode) || isMobileOrStoreRuntime();
  const effectivePro = useMemo(() => {
    void proTick;
    return getEffectiveProAccessStatus();
  }, [deviceEntitlement, proTick]);
  const isEffectivePro = Boolean(deviceEntitlement?.isPaidUnlimited || effectivePro.isPro);
  const thisDeviceIdentity = getThisDeviceIdentity();
  const isMobileDevice = thisDeviceIdentity.deviceKind === 'mobile';

  useEffect(() => {
    if (!isLoggedIn || isMobileDevice || thisDeviceRevoked) {
      setRecentDirectPhoto(null);
      return;
    }
    let cancelled = false;
    void pullRecentDirectPhotoToPc().then((item) => {
      if (!cancelled && item) {
        setRecentDirectPhoto(item);
      }
    });
    const onDirectPhoto = (ev: Event) => {
      const detail = (ev as CustomEvent<GhostiDirectPhotoDropItem>).detail;
      if (!detail || !detail.dropId || !detail.signedDownloadUrl) return;
      setRecentDirectPhoto(detail);
      useSaySeeStore.setState({
        lastQuarantineToast: `🖼️ 스마트폰 사진 도착 (${detail.fileName || '사진'}) — 바로 Ctrl+V로 붙여넣으세요!`,
      });
    };
    window.addEventListener('ghosti_direct_photo_arrived', onDirectPhoto as EventListener);
    return () => {
      cancelled = true;
      window.removeEventListener('ghosti_direct_photo_arrived', onDirectPhoto as EventListener);
    };
  }, [isLoggedIn, isMobileDevice, thisDeviceRevoked, merlinAuth?.email]);

  const openLoginModal = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('openLoginModal'));
    }
  };

  const handlePairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoggedIn) {
      useSaySeeStore.setState({
        lastQuarantineToast: isMobileDevice
          ? '현재 게스트(비로그인) 상태입니다. PC와 같은 이메일로 먼저 로그인한 뒤 기기를 연결해 주세요.'
          : '현재 게스트(비로그인) 상태입니다. 먼저 로그인한 뒤 스마트폰과 기기를 연결해 주세요.',
      });
      openLoginModal();
      return;
    }
    const clean = codeInput.replace(/\D/g, '').slice(0, 6);
    if (clean.length !== 6) return;
    setPairingBusy(true);
    const ok = await pairWithSixDigitCode(clean);
    setPairingBusy(false);
    if (ok) setCodeInput('');
  };

  const handleSendClip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoggedIn) {
      useSaySeeStore.setState({
        lastQuarantineToast: isMobileDevice
          ? '현재 게스트(비로그인) 상태입니다. PC와 같은 이메일로 먼저 로그인해 주세요.'
          : '현재 게스트(비로그인) 상태입니다. 먼저 로그인해 주세요.',
      });
      openLoginModal();
      return;
    }
    const trimmed = clipDraft.trim();
    if (!trimmed) return;
    setSendingClip(true);
    const ok = await sendTextToPairedClipboard(trimmed);
    setSendingClip(false);
    if (ok) setClipDraft('');
  };

  const handleSendCurrentOsClipboardToPhone = async () => {
    if (!isLoggedIn || !merlinAuth?.email || !merlinAuth?.userId) {
      openLoginModal();
      return;
    }
    setPullingLocalClip(true);
    try {
      const draftClean = clipDraft.trim();
      if (draftClean) {
        const ok = await sendClipToPhoneNotification(draftClean);
        if (ok) setClipDraft('');
        return;
      }
      const read = await readCurrentOsClipboardForDevice({ isUserGesture: true });
      const text = (read.text || '').trim();
      if (text) {
        await sendClipToPhoneNotification(text);
      } else {
        useSaySeeStore.setState({
          lastQuarantineToast: '전송할 텍스트를 입력하거나 먼저 복사(Ctrl+C)해 주세요.',
        });
      }
    } finally {
      setPullingLocalClip(false);
    }
  };

  return (
    <div
      className={`rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-3 ${
        compact ? 'p-3.5' : 'p-4 md:p-5'
      }`}
    >
      {/* 0. 다른 기기에서 이미 비운 100% 동일 사진 1줄 안내 배너 + 비우기 직전 3중 안전핀 확인창 */}
      {isLoggedIn && crossDeviceTierATrashIds.length > 0 && (
        <div className="px-3.5 py-2.5 rounded-xl bg-cyan-50 border border-cyan-200 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] text-cyan-950 font-semibold break-keep">
              💻 다른 기기에서 이미 비운 100% 동일 사진 {crossDeviceTierATrashIds.length}장이 남아 있습니다. (살려둔 베스트 컷은 자동 보호됨)
            </span>
            {!confirmCrossDeviceCleanup && (
              <button
                type="button"
                disabled={quarantineMoving}
                onClick={() => setConfirmCrossDeviceCleanup(true)}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                {crossDeviceTierATrashIds.length}장 함께 비우기
              </button>
            )}
          </div>
          {confirmCrossDeviceCleanup && (
            <div className="p-3 rounded-lg bg-white border border-cyan-300 flex flex-col gap-2 text-[11.5px] text-slate-700 leading-relaxed break-keep">
              <div className="font-bold text-slate-900 text-[12px]">
                🛡️ 사진 비우기 전 3중 안전 확인
              </div>
              <ul className="flex flex-col gap-1 list-none pl-0">
                <li>
                  ✅ <strong>PC 백업·정리 확인 완료</strong>: {backedUpVerifiedCount > 0 ? `PC 저장·동기화 ${backedUpVerifiedCount.toLocaleString()}장 확인됨 · ` : ''}중복 정리 대상 <strong>{crossDeviceTierATrashIds.length}장</strong> (베스트 컷 자동 보호)
                </li>
                <li>
                  ♻️ <strong>30일 휴지통 안전 보관</strong>: 폰에서 비워도 휴대폰 기본 사진첩 <strong>‘최근 삭제된 항목(휴지통)’</strong>에 30일간 안전하게 보관됩니다.
                </li>
                <li className="flex flex-wrap items-center gap-1.5">
                  <span>
                    📂 <strong>PC 백업 경로</strong>:{' '}
                    <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-[11px]">
                      {lastPhoneBackupFolderPath || 'Pictures\\Ghosti_Phone_Backup'}
                    </code>
                  </span>
                  {!isMobileDevice && (
                    <button
                      type="button"
                      onClick={() => void openLocalFolder('phone_backup')}
                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-[11px] font-semibold cursor-pointer"
                    >
                      📂 백업 폴더 열기
                    </button>
                  )}
                </li>
              </ul>
              <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmCrossDeviceCleanup(false)}
                  className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-50 border border-slate-300 text-slate-600 text-[11.5px] font-medium cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={quarantineMoving}
                  onClick={() => {
                    if (crossDeviceTierATrashIds.length === 0 || quarantineMoving) return;
                    setConfirmCrossDeviceCleanup(false);
                    useSaySeeStore.setState({ selectedTrashIds: new Set(crossDeviceTierATrashIds) });
                    void moveSelectedToQuarantine(crossDeviceTierATrashIds);
                  }}
                  className="px-3 py-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  ✅ 확인 · 휴지통으로 {crossDeviceTierATrashIds.length}장 안전 비우기
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 1. 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[14px] font-semibold text-slate-900">내 기기 연결 및 실시간 동기화</h3>
          {isLoggedIn && (
            <span className="text-[12px] text-slate-500">
              {thisDeviceRevoked
                ? '· 이 기기 연결 해제됨'
                : connectedDevices.length >= 2
                ? `· 기기 ${connectedDevices.length}대 연결됨`
                : '· 현재 기기만 로그인됨 (다른 기기 연결 대기)'}
              {!thisDeviceRevoked && !isMobileDevice && !zCoreConnected
                ? ' (외부 앱 자동 감지는 PC 엔진 필요)'
                : ''}
            </span>
          )}
          {isLoggedIn && isEffectivePro && !hidePricingForStore && (
            <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
              {effectivePro.badge || '👑 귀신 Pro'} 이용 중
              {deviceEntitlement?.isPaidUnlimited && deviceEntitlement.paidExpiresAt
                ? ` (${formatKoreaDateShort(deviceEntitlement.paidExpiresAt)}까지)`
                : ''}
            </span>
          )}
          {isLoggedIn && !isEffectivePro && (
            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium">
              {hidePricingForStore
                ? '기본 연동 중 (2대 연결)'
                : '🆓 기본 무료 (2대 연결 · 썸네일 검색 · 텍스트 복붙)'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isLoggedIn && !hidePricingForStore && !isEffectivePro && (
            <button
              type="button"
              onClick={() => openSubscriptionCheckout('personal_sub_3900')}
              className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer transition-colors"
            >
              👑 귀신 Pro 구독
            </button>
          )}
          {isLoggedIn && !hidePricingForStore && deviceEntitlement?.isPaidUnlimited && (
            <button
              type="button"
              onClick={() => openSubscriptionCheckout('personal_sub_3900')}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer"
            >
              기간 연장
            </button>
          )}
          {isLoggedIn && !hidePricingForStore && !isEffectivePro && (
            <button
              type="button"
              onClick={() => setShowProModal(true)}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer"
            >
              요금제 안내
            </button>
          )}
        </div>
      </div>

      {/* 1.2. PC 전원 의존 정직 선고지 (서버 저장 0% 보안 직통 구조 안내) */}
      {isLoggedIn && (
        <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/90 text-[11.5px] text-slate-600 leading-snug break-keep">
          🔒 보안을 위해 서버에 원본을 올리지 않고 직통 연결하므로, <strong>고화질 원본 추출·백업은 연결된 PC가 켜져 있을 때 작동</strong>합니다. (썸네일 검색·7일 텍스트 클립보드는 상시 작동)
        </div>
      )}

      {/* 1.3. 무료 2대 초과 시 기존 연결된 기기 목록 + 최근 접속 시각 + 1클릭 연결 해제 즉시 제공 */}
      {isLoggedIn && deviceLimitExceeded && (
        <div className="px-3.5 py-3 rounded-xl bg-amber-50 border border-amber-300 flex flex-col gap-2 text-[12px]">
          <div className="flex flex-col gap-0.5">
            <span className="font-bold text-amber-950">
              ⚠️ 연결 기기 {freeDeviceLimit}대 상한에 도달했습니다
            </span>
            <span className="text-[11.5px] text-amber-900 leading-snug break-keep">
              {hidePricingForStore
                ? `기본 연동은 최대 ${freeDeviceLimit}대까지 연결됩니다. 브라우저 변경·앱 재설치로 옛날 기기가 남아 있다면 아래에서 1클릭으로 해제한 뒤 바로 연결하세요.`
                : `평생 무료는 최대 ${freeDeviceLimit}대까지 기본 연결됩니다. 브라우저 변경·앱 재설치로 옛날 기기가 남아 있다면 아래에서 1클릭으로 해제하거나 👑 귀신 Pro로 3대 이상 무제한 연결할 수 있습니다.`}
            </span>
          </div>
          {connectedDevices.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {connectedDevices.map((dev) => {
                const isBusy = revokingDeviceId === dev.device_id;
                return (
                  <div
                    key={dev.device_id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-amber-200 text-[12px]"
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="font-semibold text-slate-900 truncate">
                        {dev.display_name}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {formatRecentSeenKo(dev.last_seen_at)}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setRevokingDeviceId(dev.device_id);
                        const ok = await unlinkConnectedDevice(dev.device_id);
                        setRevokingDeviceId(null);
                        if (ok) {
                          await reconnectThisDevice();
                        }
                      }}
                      className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {isBusy ? '해제 중...' : '연결 해제 후 이 기기 연결'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 1.5. 연결 해제 상태(현재 기기 또는 방금 해제한 상대 기기) 또는 연결된 기기 목록 */}
      {isLoggedIn && (thisDeviceRevoked || Boolean(lastRevokedPeerDevice)) && (
        <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="text-slate-700">
            {thisDeviceRevoked
              ? '이 기기의 연결이 해제되어 있습니다.'
              : `${lastRevokedPeerDevice?.displayName || '상대 기기'}의 연결이 해제되어 있습니다.`}
          </span>
          <button
            type="button"
            disabled={reconnectingBusy}
            onClick={async () => {
              setReconnectingBusy(true);
              if (thisDeviceRevoked) {
                await reconnectThisDevice();
              } else if (lastRevokedPeerDevice) {
                await reconnectPeerDevice(lastRevokedPeerDevice.deviceId);
              }
              setReconnectingBusy(false);
            }}
            className="px-2.5 py-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-semibold cursor-pointer disabled:opacity-50 shrink-0"
          >
            {reconnectingBusy ? '연결 중...' : '다시 연결'}
          </button>
        </div>
      )}

      {isLoggedIn && !thisDeviceRevoked && connectedDevices.length > 0 && (
        <div className="flex flex-col gap-2 py-1 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 font-medium">연결된 기기 ({connectedDevices.length}대)</span>
            {connectedDevices.filter((d) => d.device_id !== thisDeviceIdentity.deviceId).length >= 2 && (
              <button
                type="button"
                disabled={Boolean(revokingDeviceId)}
                onClick={async () => {
                  const others = connectedDevices.filter(
                    (d) => d.device_id !== thisDeviceIdentity.deviceId
                  );
                  for (const dev of others) {
                    setRevokingDeviceId(dev.device_id);
                    await unlinkConnectedDevice(dev.device_id);
                  }
                  setRevokingDeviceId(null);
                }}
                className="px-2 py-0.5 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-500 hover:text-slate-800 text-[11px] font-medium cursor-pointer disabled:opacity-50 shrink-0"
              >
                다른 기기 전체 정리
              </button>
            )}
          </div>
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-1.5">
            {connectedDevices.map((dev) => {
              const isCurrent = dev.device_id === thisDeviceIdentity.deviceId;
              const isBusy = revokingDeviceId === dev.device_id;
              return (
                <div
                  key={dev.device_id}
                  className="flex items-center justify-between gap-3 w-full sm:w-auto px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[12px] text-slate-800"
                >
                  <span className="font-medium truncate min-w-0 flex-1">
                    {dev.display_name}
                    {isCurrent ? ' (현재 기기)' : ''}
                  </span>
                  <button
                    type="button"
                    disabled={isBusy}
                    data-testid={`unlink-device-${dev.device_id}`}
                    onClick={async () => {
                      setRevokingDeviceId(dev.device_id);
                      await unlinkConnectedDevice(dev.device_id);
                      setRevokingDeviceId(null);
                    }}
                    className="text-slate-400 hover:text-rose-600 text-[11px] font-medium cursor-pointer disabled:opacity-50 transition-colors shrink-0 whitespace-nowrap"
                  >
                    {isBusy ? '해제 중' : '연결 해제'}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            같은 이메일 계정으로 연결된 모든 기기(PC · 아이폰 · 안드로이드)가 함께 표시됩니다.
          </p>
        </div>
      )}

      {/* 2. 6자리 연결 번호 (비로그인 게스트일 때는 이메일 계정 자동 연결 표준 안내) */}
      {!isLoggedIn ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg bg-amber-50/80 border border-amber-200 text-[12px]">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-semibold text-amber-900">
              이메일 계정 하나로 자동 연결됩니다
            </span>
            <span className="text-amber-800/90 text-[11.5px] leading-snug break-keep">
              {isMobileDevice
                ? 'PC와 같은 이메일 계정 하나로 로그인하면 별도 번호 입력 없이 내 기기가 자동 연결됩니다.'
                : 'PC와 스마트폰에서 같은 이메일 계정 하나로 로그인하면 사진·문서 통합 검색과 클립보드 공유가 자동 연결됩니다.'}
            </span>
          </div>
          {isMobileDevice && (
            <button
              type="button"
              data-allow-secretary-jump="true"
              onClick={openLoginModal}
              className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer shrink-0 whitespace-nowrap self-start sm:self-center"
            >
              PC와 같은 이메일로 로그인
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            {devicePairingCode6 ? (
              <>
                <span className="text-slate-600 font-medium">기기 연결 번호</span>
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-900 font-mono text-[13px] font-semibold tracking-wider">
                  {devicePairingCode6.slice(0, 3)}-{devicePairingCode6.slice(3, 6)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void refreshDeviceIntegrationState({ forceRefreshPairingCode: true })
                  }
                  className="text-[11.5px] text-slate-500 hover:text-slate-800 underline cursor-pointer whitespace-nowrap"
                >
                  새 번호 발급
                </button>
              </>
            ) : (
              <span className="text-slate-500">
                같은 이메일로 로그인하거나 6자리 연결 번호로 기기를 등록할 수 있습니다.
              </span>
            )}
          </div>

          <form onSubmit={handlePairSubmit} className="flex items-center gap-1.5 shrink-0">
            <input
              type="text"
              inputMode="numeric"
              maxLength={7}
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="6자리 번호"
              className="w-24 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-900 font-mono text-[12px] placeholder-slate-400 focus:outline-none focus:border-slate-400"
            />
            <button
              type="submit"
              disabled={pairingBusy}
              className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11.5px] font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {pairingBusy ? '확인 중...' : '연결'}
            </button>
          </form>
        </div>
      )}

      {/* 3.1. PC 웹 전용: 평소엔 1줄로 깔끔하게 접어두는 폰 ↔ PC 복사·붙여넣기 사용법 */}
      {!isMobileDevice && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setShowClipboardGuide((v) => !v)}
            className="w-fit inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[12px] font-semibold text-slate-700 cursor-pointer transition-colors"
          >
            <span>📋 폰 ↔ PC 복사·붙여넣기 사용법 보기</span>
            <span className="text-[11px] text-slate-500">{showClipboardGuide ? '▴' : '▾'}</span>
          </button>
          {showClipboardGuide && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50/90 border border-slate-200 text-[11.5px] text-slate-700 leading-relaxed break-keep">
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/80">
                <div className="font-bold text-slate-900 mb-1">💻 PC ↔ PC (무버튼 자동 · 0.12초)</div>
                <p>한 PC에서 평소대로 <strong>Ctrl+C</strong>만 누르면, 연결된 다른 PC에서 바로 <strong>Ctrl+V</strong>로 붙여넣기 됩니다.</p>
              </div>
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/80">
                <div className="font-bold text-slate-900 mb-1">🤖 안드로이드 (상단바 1탭)</div>
                <p>폰 앱에서 <strong>[PC에서 가져오기] · [PC로 보내기]</strong>를 상단바에 1번 추가해 두면, 카톡 중 화면 위를 내려 1탭으로 앱 열림 없이 바로 주고받습니다.</p>
              </div>
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/80">
                <div className="font-bold text-slate-900 mb-1">🍎 아이폰 (공유 2탭 · 알림 1탭)</div>
                <p>글자·사진을 PC로 보낼 때는 <strong>[공유... ➔ 귀신같이]</strong> 2탭으로 즉시 PC Ctrl+V에 도착합니다. PC 글자는 <strong>[📱 폰으로 보내기]</strong>로 보내면 폰 알림 1탭으로 복사됩니다.</p>
              </div>
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/80">
                <div className="font-bold text-slate-900 mb-1">🖼️ 폰 사진·글자 ➔ PC 바로 보내기</div>
                <p>갤러리·카톡에서 사진은 <strong>[공유 ➔ 귀신같이]</strong> 2탭, 안드로이드 글자는 드래그 후 <strong>[PC로 보내기]</strong> 1탭으로 PC Ctrl+V에 즉시 도착합니다.</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3.2. 모바일 전용: PC ⇄ 폰 1탭 복사·붙여넣기 OS 단축키 등록 */}
      {isLoggedIn && isMobileDevice && (() => {
        const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
        const isIos = /iPhone|iPad|iPod/i.test(ua);
        const isAndroid = /Android/i.test(ua);
        if (!isAndroid && !isIos) return null;
        return (
          <div className="px-3.5 py-3 rounded-xl bg-teal-50/70 border border-teal-200/80 flex flex-col gap-2.5">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-bold text-teal-950 leading-snug break-keep">
                  {isAndroid
                    ? '⚡ 상단바 1탭으로 PC ⇄ 폰 복사·붙여넣기'
                    : '🍎 아이폰 ➔ PC 글자·사진 바로 보내기'}
                </span>
                {isIos && (
                  <button
                    type="button"
                    onClick={() => setShowIosGuide((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-teal-50 border border-teal-300 text-teal-800 text-[11px] font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    {showIosGuide ? '사용법 접기 ▴' : '사용법 보기 ▾'}
                  </button>
                )}
              </div>
              <p className="text-[11.5px] text-teal-900/90 leading-relaxed break-keep">
                {isAndroid ? (
                  <>
                    아래 버튼으로 상단 빠른 설정에 한 번만 등록해 두면, 카톡·메모 중에 화면 위를 내려{' '}
                    <span className="whitespace-nowrap font-semibold">[PC에서 가져오기]</span> ·{' '}
                    <span className="whitespace-nowrap font-semibold">[PC로 보내기]</span> 1탭으로 바로 주고받습니다.
                  </>
                ) : (
                  <>
                    사파리·카톡·메모에서 글자나 사진을 선택해{' '}
                    <span className="whitespace-nowrap font-semibold">[공유... ➔ 귀신같이]</span>를 누르면 앱을 열지 않고 PC{' '}
                    <strong>Ctrl+V</strong>로 즉시 도착합니다.
                  </>
                )}
              </p>
            </div>
            {isAndroid && (
              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                {(
                  [
                    { mode: 'pull' as const, label: '📥 PC에서 가져오기 추가' },
                    { mode: 'send' as const, label: '📤 PC로 보내기 추가' },
                  ]
                ).map((btn) => (
                  <button
                    key={btn.mode}
                    type="button"
                    onClick={async () => {
                      const tileName = btn.mode === 'send' ? 'PC로 보내기' : 'PC에서 가져오기';
                      try {
                        const cap = (window as unknown as {
                          Capacitor?: {
                            Plugins?: {
                              GhostiMobileCare?: {
                                requestAddPcClipTile?: (opts?: { mode?: 'pull' | 'send' }) => Promise<{
                                  ok?: boolean;
                                  alreadyAdded?: boolean;
                                  manualRequired?: boolean;
                                }>;
                              };
                            };
                          };
                        }).Capacitor;
                        const res = await cap?.Plugins?.GhostiMobileCare?.requestAddPcClipTile?.({
                          mode: btn.mode,
                        });
                        if (res?.alreadyAdded) {
                          useSaySeeStore.setState({
                            lastQuarantineToast: `이미 상단 빠른 설정에 [${tileName}] 버튼이 추가되어 있습니다.`,
                          });
                        } else if (res?.manualRequired) {
                          useSaySeeStore.setState({
                            lastQuarantineToast: `화면 위를 두 번 내려 [편집(연필)]에서 [${tileName}] 버튼을 추가해 주세요.`,
                          });
                        } else if (res?.ok) {
                          useSaySeeStore.setState({
                            lastQuarantineToast: `상단바에 [${tileName}] 버튼이 추가되었습니다! 이제 화면 위를 내려 1탭으로 사용하세요.`,
                          });
                        }
                      } catch {
                        useSaySeeStore.setState({
                          lastQuarantineToast: `화면 위를 내려 빠른 설정 편집에서 [${tileName}] 버튼을 추가해 주세요.`,
                        });
                      }
                    }}
                    className="w-full px-2 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-semibold text-center whitespace-nowrap cursor-pointer transition-colors"
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            )}
            {isIos && showIosGuide && (
              <div className="p-2.5 rounded-lg bg-white border border-teal-200/80 text-[11px] text-slate-700 leading-relaxed flex flex-col gap-1.5 break-keep">
                <div>
                  <strong className="text-slate-900">1. 아이폰 ➔ PC 글자·사진 보내기 (앱 열림 없음)</strong>
                  <p>
                    카톡·사파리·메모·사진첩에서 글자를 드래그하거나 사진을 선택한 뒤{' '}
                    <strong>[공유... ➔ 귀신같이]</strong>를 누르면 PC <strong>Ctrl+V</strong>에 0.3초 만에 장전됩니다.
                  </p>
                </div>
                <div className="pt-1 border-t border-slate-100">
                  <strong className="text-slate-900">2. PC ➔ 아이폰 글자 받기 (알림 1탭 복사)</strong>
                  <p>
                    PC 웹 <strong>[3. 내 기기 통합]</strong>에서 <strong>[📱 폰으로 보내기]</strong>를 누르면 아이폰 상단에 도착한 알림을 아래로 당겨{' '}
                    <strong>[📋 복사]</strong> 1탭으로 바로 붙여넣을 수 있습니다.
                  </p>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 3.5. 스마트폰 [공유 ➔ 귀신같이] 최근 직송 도착 사진 (3. 내 기기 통합 화면 즉시 표시) */}
      {isLoggedIn && !isMobileDevice && recentDirectPhoto && (
        <div className="px-3 py-2.5 rounded-lg bg-teal-50/60 border border-teal-200/90 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <a
              href={recentDirectPhoto.signedDownloadUrl}
              target="_blank"
              rel="noreferrer"
              className="w-12 h-12 rounded-lg overflow-hidden border border-teal-200 bg-white shrink-0 block"
              title="원본 크게 보기"
            >
              <img
                src={recentDirectPhoto.signedDownloadUrl}
                alt={recentDirectPhoto.fileName}
                className="w-full h-full object-cover"
              />
            </a>
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-teal-800">
                🖼️ 스마트폰 사진 직송 도착 · 바로 Ctrl+V 가능
              </span>
              <span className="text-[12.5px] font-medium text-slate-900 truncate">
                {recentDirectPhoto.fileName}
              </span>
              <span className="text-[11px] text-slate-500 truncate">
                {recentDirectPhoto.senderName || '내 스마트폰'} · PC 클립보드(Ctrl+V) 및 내 기기 백업 폴더에 저장됨
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {zCoreConnected && (
              <button
                type="button"
                disabled={reloadingPhotoClip}
                onClick={async () => {
                  setReloadingPhotoClip(true);
                  try {
                    await fetch(getZCoreUrl('/__sync/direct-photo-drop'), {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        ...recentDirectPhoto,
                        dropId: `${recentDirectPhoto.dropId}_reload_${Date.now()}`,
                        accountEmail: merlinAuth?.email || '',
                      }),
                    });
                    useSaySeeStore.setState({
                      lastQuarantineToast: '사진을 PC에 다시 복사했습니다. 바로 붙여넣기(Ctrl+V)하세요.',
                    });
                  } catch {
                    /* ignore */
                  } finally {
                    setReloadingPhotoClip(false);
                  }
                }}
                className="px-2.5 py-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {reloadingPhotoClip ? '복사 중...' : '다시 복사하기'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void openLocalFolder('phone_backup')}
              className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11.5px] font-medium cursor-pointer"
            >
              백업 폴더 열기
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
