import React from 'react';
import {
  removeWorkRoomMemberOnServer,
  reviewWorkRoomMemberApprovalOnServer,
  updateWorkRoomMemberRoleOnServer,
  type WorkBackupServerNodeDto,
  type WorkBackupVersionItemDto,
  type WorkRoomServerMemberDto,
} from '../../services/workRoomSyncService';

export interface WorkTeamMemberViewItem {
  id: string;
  email: string;
  name: string;
  realName?: string;
  jobTitle?: string;
  approvalStatus?: 'approved' | 'pending';
  dept: string;
  role: 'host' | 'editor' | 'viewer' | string;
  sDriveConnected: boolean;
  statusText: string;
}

export interface WorkLoungeHostAdminPanelsProps {
  showBackupManager: boolean;
  hostTunnelStatus: string;
  masterWorkPcName: string;
  driveTargetPath: string;
  onPickCustomWorkFolder?: () => Promise<void>;
  onMigrateGoogleDriveToLocalFolder?: () => Promise<void>;
  onImportFromGoogleDriveFolder?: () => Promise<void>;
  onApplyCustomWorkFolderPath?: (rawPath: string) => Promise<void>;
  onResetDefaultWorkFolder?: () => Promise<void>;
  backupServers: WorkBackupServerNodeDto[];
  backupVersions?: WorkBackupVersionItemDto[];
  backupLowDiskMsg?: string;
  currentUserEmail?: string;
  lastBackupSyncedAt: string | null;
  lastBackupSyncedCount: number;
  newBackupServerName: string;
  setNewBackupServerName: React.Dispatch<React.SetStateAction<string>>;
  localBackupDir: string;
  setLocalBackupDir: React.Dispatch<React.SetStateAction<string>>;
  isMobileOrStore: boolean;
  syncingBackupNow: boolean;
  handleSaveBackupServerConfig: (
    nextMasterName: string,
    nextNodes: WorkBackupServerNodeDto[],
    nextBackupDir?: string
  ) => Promise<void>;
  handleRunBackupSyncNow: () => Promise<void>;
  onPromoteBackupPcToMaster?: (preferredLabel?: string) => Promise<void>;
  onRestoreBackupVersion?: (versionId: string, fileName: string) => Promise<void>;
  onRefreshBackupVersions?: () => Promise<void>;
  showMemberPermissions: boolean;
  teamMembers: WorkTeamMemberViewItem[];
  roomSeatLimit: number;
  isStoreAppMode: boolean;
  myRoomRole: 'host' | 'editor' | 'viewer';
  activeWorkRoomId: string;
  setServerMembers: React.Dispatch<React.SetStateAction<WorkRoomServerMemberDto[]>>;
  onPersistMembersCache?: (members: WorkRoomServerMemberDto[]) => void;
  onBroadcastMembersUpdated?: (members: WorkRoomServerMemberDto[]) => void;
  onMarkMemberMutation?: (kickedEmail?: string) => void;
  showToast: (msg: string) => void;
  workDisplayName?: string;
  actorNickname?: string;
  editingDisplayName?: boolean;
  setEditingDisplayName?: (editing: boolean) => void;
  displayNameDraft?: string;
  setDisplayNameDraft?: (draft: string) => void;
  handleSaveWorkDisplayName?: () => void;
  requireHostApproval?: boolean;
  togglingHostApproval?: boolean;
  onToggleRequireHostApproval?: (nextEnabled: boolean) => Promise<void>;
  onSaveWorkMemberProfile?: (realName: string, jobTitle: string) => Promise<boolean>;
  onInviteTokenRotated?: (newToken?: string) => void;
}

export const WorkLoungeHostAdminPanels: React.FC<WorkLoungeHostAdminPanelsProps> = ({
  showBackupManager,
  hostTunnelStatus,
  masterWorkPcName,
  driveTargetPath,
  onPickCustomWorkFolder,
  onMigrateGoogleDriveToLocalFolder,
  onImportFromGoogleDriveFolder,
  onApplyCustomWorkFolderPath,
  onResetDefaultWorkFolder,
  backupServers,
  backupVersions = [],
  backupLowDiskMsg = '',
  currentUserEmail = '',
  lastBackupSyncedAt,
  lastBackupSyncedCount,
  newBackupServerName,
  setNewBackupServerName,
  localBackupDir,
  setLocalBackupDir,
  isMobileOrStore,
  syncingBackupNow,
  handleSaveBackupServerConfig,
  handleRunBackupSyncNow,
  onPromoteBackupPcToMaster,
  onRestoreBackupVersion,
  onRefreshBackupVersions,
  showMemberPermissions,
  teamMembers,
  roomSeatLimit,
  isStoreAppMode,
  myRoomRole,
  activeWorkRoomId,
  setServerMembers,
  onPersistMembersCache,
  onBroadcastMembersUpdated,
  onMarkMemberMutation,
  showToast,
  workDisplayName = '',
  actorNickname = '',
  editingDisplayName = false,
  setEditingDisplayName,
  displayNameDraft = '',
  setDisplayNameDraft,
  handleSaveWorkDisplayName,
  requireHostApproval = false,
  togglingHostApproval = false,
  onToggleRequireHostApproval,
  onSaveWorkMemberProfile,
  onInviteTokenRotated,
}) => {
  const [pendingKickMember, setPendingKickMember] = React.useState<WorkTeamMemberViewItem | null>(
    null
  );
  const [isKickingMember, setIsKickingMember] = React.useState<boolean>(false);
  const [showVersionHistory, setShowVersionHistory] = React.useState<boolean>(false);
  const [selectedBackupMemberEmail, setSelectedBackupMemberEmail] = React.useState<string>('');
  const [promotingMasterNow, setPromotingMasterNow] = React.useState<boolean>(false);
  const [confirmingPromote, setConfirmingPromote] = React.useState<boolean>(false);
  const [promotedMasterBanner, setPromotedMasterBanner] = React.useState<string>('');
  const [reviewingEmail, setReviewingEmail] = React.useState<string>('');
  const [realNameDraft, setRealNameDraft] = React.useState<string>('');
  const [jobTitleDraft, setJobTitleDraft] = React.useState<string>('');
  const [savingProfileNow, setSavingProfileNow] = React.useState<boolean>(false);

  const pendingApprovalMembers = React.useMemo(
    () => teamMembers.filter((m) => m.role !== 'host' && m.approvalStatus === 'pending'),
    [teamMembers]
  );
  const approvedTeamMembers = React.useMemo(
    () => teamMembers.filter((m) => m.role === 'host' || m.approvalStatus !== 'pending'),
    [teamMembers]
  );

  const handleReviewApproval = async (
    member: WorkTeamMemberViewItem,
    decision: 'approve' | 'reject'
  ) => {
    if (!activeWorkRoomId || !member.email || reviewingEmail) return;
    setReviewingEmail(member.email);
    onMarkMemberMutation?.(decision === 'reject' ? member.email : undefined);
    try {
      const res = await reviewWorkRoomMemberApprovalOnServer({
        roomId: activeWorkRoomId,
        memberEmail: member.email,
        decision,
      });
      onMarkMemberMutation?.(decision === 'reject' ? member.email : undefined);
      if (res.ok && Array.isArray(res.members)) {
        setServerMembers(res.members);
        onPersistMembersCache?.(res.members);
        onBroadcastMembersUpdated?.(res.members);
        showToast(
          decision === 'approve'
            ? `✓ ${member.name}님의 업무 공유방 입장을 승인했습니다.`
            : `${member.name}님의 입장 요청을 거절했습니다.`
        );
      } else {
        showToast('승인 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.');
      }
    } finally {
      setReviewingEmail('');
    }
  };

  const cleanCurrentEmail = currentUserEmail.trim().toLowerCase();
  const isCurrentPcDesignatedBackup = Boolean(
    cleanCurrentEmail &&
      backupServers.some(
        (b) => (b.memberEmail || '').trim().toLowerCase() === cleanCurrentEmail
      )
  );
  const eligibleBackupCandidates = React.useMemo(
    () =>
      teamMembers.filter(
        (m) =>
          m.role !== 'host' &&
          Boolean(m.email) &&
          !backupServers.some(
            (b) => (b.memberEmail || '').trim().toLowerCase() === m.email.trim().toLowerCase()
          )
      ),
    [teamMembers, backupServers]
  );

  React.useEffect(() => {
    if (!pendingKickMember) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isKickingMember) {
        setPendingKickMember(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingKickMember, isKickingMember]);

  const handleConfirmKickMember = async () => {
    if (!pendingKickMember || isKickingMember) return;
    const target = pendingKickMember;
    const targetEmailLow = (target.email || '').trim().toLowerCase();
    setIsKickingMember(true);
    // 진행 중이던 이전 주기 조회(loadRemoteState / fetchMyJoinedWorkRooms)가 뒤늦게 도착해 내보낸 카드를 되살리는 경합 원천 차단
    onMarkMemberMutation?.(targetEmailLow);
    try {
      const kickRes = await removeWorkRoomMemberOnServer({
        roomId: activeWorkRoomId,
        memberEmail: targetEmailLow,
      });
      if (kickRes.ok) {
        onMarkMemberMutation?.(targetEmailLow);
        onInviteTokenRotated?.(kickRes.inviteToken);
        setServerMembers((prev) => {
          const base =
            kickRes.members && kickRes.members.length > 0 ? kickRes.members : prev;
          const next = base.filter((sm) => sm.email.toLowerCase() !== targetEmailLow);
          onPersistMembersCache?.(next);
          onBroadcastMembersUpdated?.(next);
          return next;
        });
        setPendingKickMember(null);
        showToast(`${target.name}님을 업무 공유방에서 내보냈습니다.`);
      } else {
        showToast('팀원 내보내기 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.');
      }
    } finally {
      setIsKickingMember(false);
    }
  };

  return (
    <>
      {showBackupManager && (
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/80 border border-slate-200 flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-[14px] text-slate-900 font-semibold">
                메인 서버 PC(S: 드라이브) 및 예비 서버 백업 관리
              </span>
              <span className="text-[12px] text-slate-500">
                메인 PC 점검 시 이어받을 수 있도록 예비 서버(최대 2대)와 백업 폴더에 공용 폴더 원본을 함께 보관합니다.
              </span>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium">
              삭제 시 휴지통 이동 · 실행 취소 지원
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[10.5px] font-medium">
                  메인 서버 PC
                </span>
                <span className="text-[11px] text-slate-600 font-medium">
                  {hostTunnelStatus === 'connected' ? '연결됨' : 'S: 드라이브 기준'}
                </span>
              </div>
              <div className="text-[14px] text-slate-900 font-semibold">
                {masterWorkPcName}
              </div>
              <p className="text-[11.5px] text-slate-500 break-all">
                업무 폴더: <code className="text-slate-700 font-mono">{driveTargetPath}</code>
              </p>
              {!isMobileOrStore && myRoomRole === 'host' && (
                <div className="flex flex-col gap-1.5 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onPickCustomWorkFolder && (
                      <button
                        type="button"
                        onClick={() => void onPickCustomWorkFolder()}
                        className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-medium cursor-pointer transition-colors"
                      >
                        구글드라이브·지정 폴더 선택
                      </button>
                    )}
                    {onMigrateGoogleDriveToLocalFolder &&
                      /(내 드라이브|My Drive|Google Drive|공유 드라이브|Shared drives)/i.test(
                        driveTargetPath
                      ) && (
                        <button
                          type="button"
                          onClick={() => void onMigrateGoogleDriveToLocalFolder()}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-semibold cursor-pointer transition-colors"
                        >
                          내 PC 로컬 폴더로 통째 복사·전환 (.gsheet 포함)
                        </button>
                      )}
                    {onImportFromGoogleDriveFolder &&
                      !/(내 드라이브|My Drive|Google Drive|공유 드라이브|Shared drives)/i.test(
                        driveTargetPath
                      ) && (
                        <button
                          type="button"
                          onClick={() => void onImportFromGoogleDriveFolder()}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-semibold cursor-pointer transition-colors"
                        >
                          구글 드라이브 파일·시트 가져오기 (.gsheet 포함)
                        </button>
                      )}
                    {onResetDefaultWorkFolder && !driveTargetPath.includes('업무공유폴더_S') && (
                      <button
                        type="button"
                        onClick={() => void onResetDefaultWorkFolder()}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-medium cursor-pointer transition-colors"
                      >
                        기본 폴더 복원
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const nextName = masterWorkPcName.includes('사내 방장')
                          ? '사무실 메인 업무 서버 (S:)'
                          : '사내 방장 PC (S: 드라이브)';
                        void handleSaveBackupServerConfig(nextName, backupServers);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11.5px] font-medium cursor-pointer transition-colors"
                    >
                      표시 이름 변경
                    </button>
                  </div>
                  {onApplyCustomWorkFolderPath && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const fd = new FormData(e.currentTarget);
                        const val = String(fd.get('customTargetDir') || '').trim();
                        if (val) {
                          void onApplyCustomWorkFolderPath(val);
                          e.currentTarget.reset();
                        }
                      }}
                      className="flex items-center gap-1.5 pt-0.5"
                    >
                      <input
                        type="text"
                        name="customTargetDir"
                        placeholder="예: G:\내 드라이브\테스트폴더"
                        className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-900 text-[11px] font-mono outline-none focus:border-teal-600"
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-medium shrink-0 cursor-pointer"
                      >
                        경로 연결
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>

            <div className="lg:col-span-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12.5px] text-slate-900 font-semibold">
                  🛡️ 예비 서버 ({backupServers.length}/2대 지정됨 · 단방향 자동 미러링 &amp; 최근 5버전 타임머신)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11.5px] text-slate-500">
                    {lastBackupSyncedAt
                      ? `최근 백업: ${lastBackupSyncedCount}건 완료`
                      : '무인 자동 승계(Split-Brain) 없이 안전하게 단방향 미러링합니다'}
                  </span>
                  {!isMobileOrStore && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextOpen = !showVersionHistory;
                        setShowVersionHistory(nextOpen);
                        if (nextOpen) void onRefreshBackupVersions?.();
                      }}
                      className="px-2.5 py-1 rounded-md bg-white hover:bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold cursor-pointer"
                    >
                      🕰️ 5버전 타임머신 {showVersionHistory ? '닫기' : `보기 (${backupVersions.length})`}
                    </button>
                  )}
                </div>
              </div>

              {backupLowDiskMsg && (
                <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11.5px] font-bold">
                  {backupLowDiskMsg}
                </div>
              )}

              {promotedMasterBanner && (
                <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 text-[11.5px] font-bold">
                  {promotedMasterBanner}
                </div>
              )}

              {!isMobileOrStore && (isCurrentPcDesignatedBackup || myRoomRole === 'host') && onPromoteBackupPcToMaster && (
                <div className="p-2.5 rounded-lg bg-amber-50/80 border border-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11.5px] text-amber-900 font-medium break-keep">
                    방장 PC 전원 OFF·점검 시, 미러링된 백업본을 손실 없이 즉시 사내 방장 PC(S:)로 전환합니다 (1클릭 수동 승격).
                  </span>
                  {confirmingPromote ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={promotingMasterNow}
                        onClick={async () => {
                          const myNode = backupServers.find(
                            (b) => (b.memberEmail || '').trim().toLowerCase() === cleanCurrentEmail
                          );
                          const baseName =
                            myNode?.label ||
                            backupServers[0]?.label ||
                            '예비 서버 1호';
                          const nextLabel = baseName.includes('방장 승격')
                            ? baseName
                            : `${baseName} (방장 승격 PC)`;
                          setPromotingMasterNow(true);
                          try {
                            await onPromoteBackupPcToMaster(nextLabel);
                            setPromotedMasterBanner(
                              `⚡ 방장 승격 완료: '${nextLabel}'가 현재 메인 방장 PC(S:)로 가동 중입니다.`
                            );
                            setConfirmingPromote(false);
                          } finally {
                            setPromotingMasterNow(false);
                          }
                        }}
                        data-testid="work-promote-confirm-btn"
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-bold cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        {promotingMasterNow ? '⚡ 방장 승격 중...' : '✅ 지금 방장 PC로 승격 확정'}
                      </button>
                      <button
                        type="button"
                        disabled={promotingMasterNow}
                        onClick={() => setConfirmingPromote(false)}
                        className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11.5px] font-medium cursor-pointer"
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={promotingMasterNow}
                      onClick={() => setConfirmingPromote(true)}
                      data-testid="work-promote-this-backup-pc-btn"
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11.5px] font-bold shrink-0 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      ⚡ 이 백업 PC를 방장 PC로 즉시 승격
                    </button>
                  )}
                </div>
              )}

              {backupServers.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {backupServers.map((node, idx) => (
                    <div
                      key={node.id}
                      className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="text-[12px] text-slate-900 font-semibold truncate">
                          예비 서버 {idx + 1}호 · {node.label}
                        </span>
                        {node.memberEmail && (
                          <span className="text-[10.5px] text-slate-400 font-mono truncate">
                            {node.memberEmail}
                          </span>
                        )}
                        <span className="text-[11px] text-slate-500 truncate">
                          {node.status}
                        </span>
                      </div>
                      {myRoomRole === 'host' && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = backupServers.filter((item) => item.id !== node.id);
                            void handleSaveBackupServerConfig(masterWorkPcName, next);
                          }}
                          className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 text-[11px] font-medium shrink-0 cursor-pointer"
                        >
                          해제
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {showVersionHistory && !isMobileOrStore && (
                <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-bold text-slate-800">
                      🕰️ 파일당 최근 5개 버전 보관 목록 (_versions/)
                    </span>
                    <button
                      type="button"
                      onClick={() => void onRefreshBackupVersions?.()}
                      className="text-[11px] text-teal-700 hover:underline font-semibold cursor-pointer"
                    >
                      새로고침
                    </button>
                  </div>
                  {backupVersions.length === 0 ? (
                    <span className="text-[11.5px] text-slate-500 py-2">
                      아직 보관된 백업 버전이 없습니다. [지금 백업 실행]을 누르면 파일당 최근 5개 버전이 자동 기록됩니다.
                    </span>
                  ) : (
                    backupVersions.map((ver) => (
                      <div
                        key={ver.versionId}
                        className="px-2 py-1.5 rounded bg-slate-50 border border-slate-100 flex items-center justify-between gap-2 text-[11.5px]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-slate-900 truncate">{ver.relPath}</div>
                          <div className="text-[10.5px] text-slate-500">
                            보관 시각: {ver.savedAtFormatted} · {ver.sizeFormatted}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onRestoreBackupVersion?.(ver.versionId, ver.fileName)}
                          className="px-2.5 py-1 rounded bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                        >
                          이 버전 복원
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                {myRoomRole === 'host' &&
                  (eligibleBackupCandidates.length > 0 ? (
                    <select
                      value={selectedBackupMemberEmail}
                      onChange={(e) => setSelectedBackupMemberEmail(e.target.value)}
                      className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-900 text-[12px] outline-none focus:border-slate-900 cursor-pointer"
                    >
                      <option value="">예비 서버로 지정할 팀원 PC 선택...</option>
                      {eligibleBackupCandidates.map((cand) => (
                        <option key={cand.email} value={cand.email}>
                          {cand.name} ({cand.email})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={newBackupServerName}
                      onChange={(e) => setNewBackupServerName(e.target.value)}
                      placeholder="예비 서버 PC·외장 드라이브 별칭 (팀원 합류 시 팀원 PC 선택 지원)"
                      className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-900 text-[12px] outline-none focus:border-slate-900"
                    />
                  ))}
                {!isMobileOrStore && (
                  <input
                    type="text"
                    value={localBackupDir}
                    onChange={(e) => setLocalBackupDir(e.target.value)}
                    placeholder="백업 폴더 경로 (비워두면 기본 백업 폴더 · <10GB 시 2호 자동 우회)"
                    className="flex-1 min-w-[190px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-900 text-[12px] font-mono outline-none focus:border-slate-900"
                  />
                )}
                {myRoomRole === 'host' && (
                  <button
                    type="button"
                    disabled={
                      backupServers.length >= 2 ||
                      (eligibleBackupCandidates.length > 0 && !selectedBackupMemberEmail)
                    }
                    onClick={() => {
                      if (backupServers.length >= 2) return;
                      const pickedMember = eligibleBackupCandidates.find(
                        (c) => c.email === selectedBackupMemberEmail
                      );
                      const label = pickedMember
                        ? `${pickedMember.name} PC`
                        : newBackupServerName.trim() || `예비 백업 ${backupServers.length + 1}호`;
                      const next: WorkBackupServerNodeDto[] = [
                        ...backupServers,
                        {
                          id: pickedMember
                            ? `backup-${pickedMember.email.toLowerCase()}`
                            : `backup-${Date.now()}`,
                          slot: backupServers.length + 1,
                          memberEmail: pickedMember?.email.toLowerCase(),
                          label,
                          role: `예비 서버 ${backupServers.length + 1}호`,
                          status: pickedMember
                            ? '✓ 팀원 PC 단방향 자동 백업 미러링 대기'
                            : '✓ 로컬·외장 백업 슬롯 등록됨',
                        },
                      ];
                      setSelectedBackupMemberEmail('');
                      setNewBackupServerName('');
                      void handleSaveBackupServerConfig(masterWorkPcName, next, localBackupDir);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-medium cursor-pointer shrink-0 disabled:opacity-40 transition-colors"
                  >
                    + 예비 서버 지정
                  </button>
                )}
                {!isMobileOrStore && (
                  <button
                    type="button"
                    disabled={syncingBackupNow}
                    onClick={() => void handleRunBackupSyncNow()}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer shrink-0 disabled:opacity-50 transition-colors"
                  >
                    {syncingBackupNow ? '백업 진행 중...' : '지금 백업 실행'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showMemberPermissions && (
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/80 border border-slate-200 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-[14px] text-slate-900 font-semibold">
                팀원 권한 및 S: 드라이브 연결 관리 ({approvedTeamMembers.length}/{roomSeatLimit}명)
              </span>
              <span className="text-[12px] text-slate-500">
                방장 1인 구독으로 초대된 팀원은 추가 비용 없이 공용 드라이브(S:)를 함께 사용합니다.
              </span>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium">
              정원 {approvedTeamMembers.length} / {roomSeatLimit}인
            </span>
          </div>

          {/* 방장 전용 보안 설정: [🔒 방장 승인 후 열람] 토글 (기본 OFF) */}
          {myRoomRole === 'host' && onToggleRequireHostApproval && (
            <div className="p-3 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                <span className="text-[12.5px] text-slate-900 font-bold">
                  🔒 방장 승인 후 열람
                </span>
                <span className="text-[11.5px] text-slate-500 break-keep">
                  {requireHostApproval
                    ? '켜짐: 초대 링크로 실명·직책을 입력한 신규 팀원은 방장이 [승인] 버튼을 누를 때까지 문서 열람과 S: 연결이 차단됩니다.'
                    : '꺼짐(기본): 초대 링크로 실명·직책을 입력하면 대기 없이 즉시 업무 공유방에 합류합니다.'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={requireHostApproval}
                disabled={togglingHostApproval}
                data-testid="work-require-host-approval-toggle"
                onClick={() => void onToggleRequireHostApproval(!requireHostApproval)}
                className={`px-3 py-1.5 rounded-lg border text-[12px] font-bold cursor-pointer shrink-0 transition-colors disabled:opacity-50 ${
                  requireHostApproval
                    ? 'bg-teal-600 hover:bg-teal-700 border-teal-600 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                }`}
              >
                {togglingHostApproval
                  ? '저장 중...'
                  : requireHostApproval
                  ? 'ON (승인 후 열람)'
                  : 'OFF (즉시 합류)'}
              </button>
            </div>
          )}

          {/* 방장 전용: 승인 대기 중인 신규 팀원 요청 목록 */}
          {myRoomRole === 'host' && pendingApprovalMembers.length > 0 && (
            <div
              data-testid="work-pending-approval-list"
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-amber-950 font-extrabold">
                  🔔 입장 승인 대기 요청 ({pendingApprovalMembers.length}명)
                </span>
                <span className="text-[11px] text-amber-800 font-medium">
                  승인 전까지 문서 열람·S: 연결이 차단됩니다
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {pendingApprovalMembers.map((pm) => {
                  const busy = reviewingEmail === pm.email;
                  return (
                    <div
                      key={pm.id}
                      className="p-2.5 rounded-lg bg-white border border-amber-200 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="text-[13px] text-slate-900 font-bold truncate">
                          {pm.name}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono truncate">
                          {pm.email}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewApproval(pm, 'approve')}
                          data-testid={`work-approve-member-btn-${pm.email}`}
                          className="px-3 py-1.5 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          ✓ 승인
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewApproval(pm, 'reject')}
                          data-testid={`work-reject-member-btn-${pm.email}`}
                          className="px-2.5 py-1.5 rounded-md bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          ✕ 거절
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {approvedTeamMembers.map((member) => {
              const cleanCurEmail = currentUserEmail.trim().toLowerCase();
              const isMe = Boolean(
                (cleanCurEmail && member.email.toLowerCase() === cleanCurEmail) ||
                member.name.includes('(나)')
              );

              return (
              <div
                key={member.id}
                className="p-3 rounded-xl bg-white border border-slate-200 flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-col min-w-0">
                    <span className="text-[13px] text-slate-900 font-semibold truncate">
                      {member.name}
                    </span>
                    <span className="text-[11px] text-slate-500 truncate">{member.dept}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-700 text-[10.5px] font-medium shrink-0">
                    {member.role === 'host'
                      ? '👑 방장'
                      : isStoreAppMode
                      ? '연결된 팀원'
                      : '팀원'}
                  </span>
                </div>

                {/* 내 팀원 카드일 때 실명 + 직책 2칸 변경 인라인 UI 제공 */}
                {isMe && (
                  <div className="mt-1 p-2 rounded-lg bg-teal-50/70 border border-teal-200/80 flex flex-col gap-1.5">
                    {editingDisplayName ? (
                      <div className="flex flex-col gap-1.5">
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={realNameDraft}
                            onChange={(e) => setRealNameDraft(e.target.value)}
                            placeholder="실명 (예: 김민지)"
                            maxLength={16}
                            autoFocus
                            className="px-2 py-1 rounded bg-white border border-teal-300 text-[12px] text-slate-900 placeholder:text-slate-400 outline-none focus:ring-1 focus:ring-teal-500"
                          />
                          <input
                            type="text"
                            value={jobTitleDraft}
                            onChange={(e) => setJobTitleDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') setEditingDisplayName?.(false);
                            }}
                            placeholder="직책 (예: 대리)"
                            maxLength={16}
                            className="px-2 py-1 rounded bg-white border border-teal-300 text-[12px] text-slate-900 placeholder:text-slate-400 outline-none focus:ring-1 focus:ring-teal-500"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10.5px] text-teal-700 truncate">
                            표시: {realNameDraft.trim() || '실명'} {jobTitleDraft.trim() || '직책'}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={
                                savingProfileNow ||
                                !realNameDraft.trim() ||
                                !jobTitleDraft.trim()
                              }
                              onClick={async () => {
                                const rName = realNameDraft.trim();
                                const jTitle = jobTitleDraft.trim();
                                if (!rName || !jTitle) return;
                                if (onSaveWorkMemberProfile) {
                                  setSavingProfileNow(true);
                                  try {
                                    const ok = await onSaveWorkMemberProfile(rName, jTitle);
                                    if (ok) setEditingDisplayName?.(false);
                                  } finally {
                                    setSavingProfileNow(false);
                                  }
                                } else {
                                  setDisplayNameDraft?.(`${rName} ${jTitle}`);
                                  handleSaveWorkDisplayName?.();
                                }
                              }}
                              className="px-2.5 py-1 rounded bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-45"
                            >
                              {savingProfileNow ? '저장 중' : '저장'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDisplayName?.(false)}
                              className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-medium cursor-pointer"
                            >
                              취소
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className="text-[10.5px] text-teal-800 font-semibold break-keep">
                            내 표시 이름: {actorNickname || workDisplayName || '기본 닉네임'}
                          </span>
                          <span className="text-[10px] text-teal-600 leading-snug break-keep">
                            실명과 직책으로 팀원들에게 표시됩니다
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const curParts = (
                              member.realName && member.jobTitle
                                ? `${member.realName} ${member.jobTitle}`
                                : workDisplayName || actorNickname || ''
                            )
                              .trim()
                              .split(/\s+/);
                            setRealNameDraft(member.realName || curParts[0] || '');
                            setJobTitleDraft(
                              member.jobTitle || (curParts.length > 1 ? curParts.slice(1).join(' ') : '')
                            );
                            setDisplayNameDraft?.(workDisplayName || actorNickname);
                            setEditingDisplayName?.(true);
                          }}
                          className="px-2.5 py-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold cursor-pointer shrink-0 shadow-xs flex items-center gap-1"
                        >
                          <span>✏️ 이름 변경</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200">
                  <span className="text-[11px] text-slate-600 font-medium truncate min-w-0">
                    {member.statusText}
                  </span>
                  {member.role === 'host' ? (
                    <span className="px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-800 text-[10.5px] font-medium shrink-0">
                      전체 관리
                    </span>
                  ) : myRoomRole === 'host' && member.email ? (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={member.role}
                        onChange={async (e) => {
                          const prevRole: 'editor' | 'viewer' =
                            member.role === 'viewer' ? 'viewer' : 'editor';
                          const nextRole: 'editor' | 'viewer' =
                            e.target.value === 'viewer' ? 'viewer' : 'editor';
                          onMarkMemberMutation?.();
                          let optimisticNext: WorkRoomServerMemberDto[] = [];
                          setServerMembers((prev) => {
                            optimisticNext = prev.map((sm) =>
                              sm.email.toLowerCase() === member.email.toLowerCase()
                                ? { ...sm, role: nextRole }
                                : sm
                            );
                            return optimisticNext;
                          });
                          if (optimisticNext.length > 0) {
                            onBroadcastMembersUpdated?.(optimisticNext);
                          }
                          const roleRes = await updateWorkRoomMemberRoleOnServer({
                            roomId: activeWorkRoomId,
                            memberEmail: member.email,
                            role: nextRole,
                          });
                          onMarkMemberMutation?.();
                          if (!roleRes.ok) {
                            setServerMembers((prev) => {
                              const reverted: WorkRoomServerMemberDto[] = prev.map((sm) =>
                                sm.email.toLowerCase() === member.email.toLowerCase()
                                  ? { ...sm, role: prevRole }
                                  : sm
                              );
                              onPersistMembersCache?.(reverted);
                              onBroadcastMembersUpdated?.(reverted);
                              return reverted;
                            });
                            showToast('권한 변경 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                            return;
                          }
                          if (roleRes.members && roleRes.members.length > 0) {
                            setServerMembers(roleRes.members);
                            onPersistMembersCache?.(roleRes.members);
                            onBroadcastMembersUpdated?.(roleRes.members);
                          } else if (optimisticNext.length > 0) {
                            onPersistMembersCache?.(optimisticNext);
                          }
                          showToast(
                            `✓ ${member.name}님의 권한을 [${
                              nextRole === 'viewer' ? '읽기·다운로드 전용' : '편집·업로드 허용'
                            }]으로 변경했습니다.`
                          );
                        }}
                        className="px-2 py-1 rounded-md bg-white border border-slate-300 text-slate-800 text-[11px] font-medium shrink-0 cursor-pointer"
                      >
                        <option value="editor">편집·업로드 허용</option>
                        <option value="viewer">읽기·다운로드 전용</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setPendingKickMember(member)}
                        data-testid={`work-member-kick-btn-${member.email}`}
                        className="px-2 py-1 rounded-md bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-[10.5px] font-medium cursor-pointer"
                      >
                        내보내기
                      </button>
                    </div>
                  ) : (
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold shrink-0 ${
                        member.role === 'viewer'
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-teal-50 border-teal-200 text-teal-800'
                      }`}
                    >
                      {member.role === 'viewer' ? '읽기·다운로드 전용' : '편집·업로드 허용'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}

      {pendingKickMember && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="work-member-kick-confirm-modal"
          onClick={() => {
            if (!isKickingMember) setPendingKickMember(null);
          }}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 flex flex-col gap-3.5"
          >
            <div className="flex flex-col gap-1">
              <span className="inline-flex self-start px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                팀원 내보내기 재확인
              </span>
              <h3 className="text-[16px] text-slate-900 font-extrabold tracking-tight mt-0.5">
                {pendingKickMember.name}님을 업무 공유방에서 내보내시겠습니까?
              </h3>
              {pendingKickMember.email && (
                <span className="text-[11.5px] text-slate-500 font-mono truncate">
                  계정: {pendingKickMember.email}
                </span>
              )}
            </div>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              내보내기를 확인하면 이 팀원의 업무 공유방 문서 열람 및 S: 드라이브 연결 권한이 즉시 해제됩니다.
              (실수로 내보내더라도 다시 초대 링크를 보내면 언제든 재합류할 수 있습니다)
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isKickingMember}
                onClick={() => setPendingKickMember(null)}
                data-testid="work-member-kick-cancel-btn"
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12.5px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
              >
                취소
              </button>
              <button
                type="button"
                disabled={isKickingMember}
                onClick={() => void handleConfirmKickMember()}
                data-testid="work-member-kick-confirm-btn"
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[12.5px] font-bold cursor-pointer disabled:opacity-60 shadow-sm transition-colors"
              >
                {isKickingMember ? '내보내는 중...' : '내보내기 확인'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
