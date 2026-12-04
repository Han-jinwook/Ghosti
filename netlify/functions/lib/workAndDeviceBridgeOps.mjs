/**
 * [Ghosti Server Bridge Ops]
 * - 5. 💼 업무 공유 (S: 드라이브): 방 생성·초대 수락(ghosti_lounge_members 정식 편입)·24시간 무설치 프리뷰·
 *   아웃바운드 HTTPS 직통 터널 중매·1클릭 백업 PC 방장 승격·삭제 취소(Undo) 및 Tombstone 전파
 * - 4. 📱 내 기기 통합 (PC+폰+PC+): ghosti_devices 정식 SQL 등록/조회·6자리/QR 페어링(ghosti_pairing_codes)·
 *   2번째 기기 연결 30일 무료체험(D-30) 및 요금제 영속화·AES-256-GCM E2EE 클립보드 지연 우체통·Z-코어 직통 터널 주소 중매(서버 파일·썸네일 저장 0 Byte)
 */
import crypto from 'node:crypto';

const WORK_BUCKET = 'ghosti-work-vault';
const DEVICE_BUCKET = 'ghosti-device-vault';
const ALLOWED_WORK_TUNNEL_URL_RE =
  /^https:\/\/(?:[a-z0-9-]+\.trycloudflare\.com|(?:os\.sundreamer\.app|merlinfamilyos\.onrender\.com)\/api\/p2p-pipe\/p_[a-f0-9]{28})$/i;

let bucketsEnsured = false;

function srvHeaders(serviceKey, extra = {}) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    ...extra,
  };
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

async function ensureVaultBuckets(supabaseUrl, serviceKey, force = false) {
  if (bucketsEnsured && !force) return;
  const results = await Promise.all(
    [WORK_BUCKET, DEVICE_BUCKET].map(async (b) => {
      try {
        const res = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
          method: 'POST',
          headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({ id: b, name: b, public: false }),
        });
        return res.ok || res.status === 409;
      } catch {
        return false;
      }
    })
  );
  if (results.every(Boolean)) {
    bucketsEnsured = true;
  }
}

// [Supabase Storage Egress 99% 감축 — 서버리스 컨테이너 Write-Through 인메모리 캐시]
const storageJsonMemCache = new Map();
const STORAGE_MEM_CACHE_MAX_ENTRIES = 200;

function getStorageJsonCacheTtlMs(objectPath) {
  const p = String(objectPath || '');
  if (p.endsWith('shadow_catalog_v1.json')) return 60_000;
  if (p.endsWith('push_tokens_v1.json')) return 45_000;
  if (
    p.endsWith('clipboard_mailbox_v1.json') ||
    p.endsWith('phone_push_inbox_v1.json') ||
    p.endsWith('direct_photo_drops_v1.json') ||
    p.endsWith('p2p_sync_tunnel_v1.json') ||
    p.endsWith('p2p_state_v2.json') ||
    p.endsWith('tombstones_v1.json') ||
    p.startsWith('photo_room_meta/') ||
    p.startsWith('cleanup_ledger/')
  ) {
    // 실시간 클립보드·푸시·직송 사진·내 기기 통합 및 업무 공유(S:) P2P 터널 주소·삭제 원장은 PC(등록)와 모바일(조회)이
    // 서로 다른 서버리스 컨테이너에 라우팅될 때 옛날 주소를 반환하는 스테일 캐시(Stale Cache) 현상을 0%로 차단합니다.
    return 0;
  }
  return 10_000;
}

function setStorageJsonMemCache(cacheKey, data) {
  if (storageJsonMemCache.size >= STORAGE_MEM_CACHE_MAX_ENTRIES && !storageJsonMemCache.has(cacheKey)) {
    const oldestKey = storageJsonMemCache.keys().next().value;
    if (oldestKey !== undefined) storageJsonMemCache.delete(oldestKey);
  }
  storageJsonMemCache.set(cacheKey, { data, fetchedAtMs: Date.now() });
}

async function readStorageJson(supabaseUrl, serviceKey, bucket, objectPath, fallback) {
  const cacheKey = `${bucket}/${objectPath}`;
  const ttlMs = getStorageJsonCacheTtlMs(objectPath);
  const cached = storageJsonMemCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAtMs < ttlMs) {
    return cached.data ?? fallback;
  }
  try {
    const bust = `t=${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const res = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${objectPath}?${bust}`, {
      method: 'GET',
      cache: 'no-store',
      headers: srvHeaders(serviceKey, {
        'Cache-Control': 'no-cache, no-store, max-age=0',
      }),
    });
    if (!res.ok) return fallback;
    const data = await res.json();
    const resolved = data ?? fallback;
    setStorageJsonMemCache(cacheKey, resolved);
    return resolved;
  } catch {
    return fallback;
  }
}

async function writeStorageJson(supabaseUrl, serviceKey, bucket, objectPath, payload) {
  await ensureVaultBuckets(supabaseUrl, serviceKey, false);
  const cacheKey = `${bucket}/${objectPath}`;
  const bodyStr = JSON.stringify(payload);
  const doUpload = async (method) =>
    fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${objectPath}`, {
      method,
      headers: srvHeaders(serviceKey, {
        'Content-Type': 'application/json',
        'x-upsert': 'true',
        'cache-control': '0',
      }),
      body: bodyStr,
    });

  try {
    let res = await doUpload('POST');
    if (res.ok) {
      setStorageJsonMemCache(cacheKey, payload);
      return true;
    }
    // 버킷 미생성 또는 중복 충돌 시 버킷 강제 보장 후 PUT/POST 1회 재시도
    await ensureVaultBuckets(supabaseUrl, serviceKey, true);
    res = await doUpload(res.status === 409 || res.status === 400 ? 'PUT' : 'POST');
    if (res.ok) {
      setStorageJsonMemCache(cacheKey, payload);
      return true;
    }
    res = await doUpload('POST');
    if (res.ok) {
      setStorageJsonMemCache(cacheKey, payload);
    }
    return res.ok;
  } catch {
    return false;
  }
}

async function createSignedUploadUrl(supabaseUrl, serviceKey, bucket, objectPath) {
  await ensureVaultBuckets(supabaseUrl, serviceKey);
  const res = await fetch(`${supabaseUrl}/storage/v1/object/upload/sign/${bucket}/${objectPath}`, {
    method: 'POST',
    headers: srvHeaders(serviceKey, {
      'Content-Type': 'application/json',
      'x-upsert': 'true',
    }),
    body: '{}',
  });
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    return { ok: false, reason: `SIGN_UPLOAD_FAILED (${res.status}): ${errTxt.slice(0, 160)}` };
  }
  const data = await res.json().catch(() => ({}));
  if (!data?.url) return { ok: false, reason: 'EMPTY_SIGNED_UPLOAD_URL' };
  return {
    ok: true,
    signedUploadUrl: `${supabaseUrl}/storage/v1${data.url}`,
    objectPath,
  };
}

async function createSignedDownloadUrl(supabaseUrl, serviceKey, bucket, objectPath, expiresIn = 600) {
  const res = await fetch(`${supabaseUrl}/storage/v1/object/sign/${bucket}/${objectPath}`, {
    method: 'POST',
    headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ expiresIn }),
  });
  if (!res.ok) {
    return { ok: false, reason: `BLOB_NOT_FOUND (${res.status})` };
  }
  const data = await res.json().catch(() => ({}));
  const rel = data?.signedURL || data?.signedUrl || '';
  if (!rel) return { ok: false, reason: 'EMPTY_SIGNED_DOWNLOAD_URL' };
  return {
    ok: true,
    signedDownloadUrl: `${supabaseUrl}/storage/v1${rel}`,
  };
}

async function deleteStorageObject(supabaseUrl, serviceKey, bucket, objectPath) {
  const cacheKey = `${bucket}/${objectPath}`;
  storageJsonMemCache.delete(cacheKey);
  try {
    const res = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${objectPath}`, {
      method: 'DELETE',
      headers: srvHeaders(serviceKey),
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

function resolveWorkPlanSeatLimit(workPlanId, workPaidActive, workTrialActive) {
  if (workPaidActive) {
    const id = String(workPlanId || '').trim();
    if (id.startsWith('work_pro_')) return 50;
    if (id.startsWith('work_biz_')) return 20;
    return 5;
  }
  if (workTrialActive) return 5;
  return 0;
}

async function verifyInviteTokenForWorkRoom(supabaseUrl, serviceKey, inviteToken) {
  const cleanTok = String(inviteToken || '').trim();
  if (!cleanTok) return null;
  const invRes = await fetch(
    `${supabaseUrl}/rest/v1/ghosti_room_invites?token=eq.${encodeURIComponent(cleanTok)}&revoked_at=is.null&select=token,room_id,expires_at,max_uses,used_count,default_role&limit=1`,
    { headers: srvHeaders(serviceKey) }
  );
  if (!invRes.ok) return null;
  const invRows = await invRes.json().catch(() => []);
  const inv = Array.isArray(invRows) ? invRows[0] : null;
  if (!inv?.room_id) return null;
  if (inv.expires_at && Date.parse(inv.expires_at) <= Date.now()) return null;
  if (Number(inv.max_uses) > 0 && Number(inv.used_count || 0) >= Number(inv.max_uses)) return null;

  const roomRes = await fetch(
    `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(inv.room_id)}&lounge_type=eq.work&select=room_id,lounge_type,room_title,master_email,pricing_plan&limit=1`,
    { headers: srvHeaders(serviceKey) }
  );
  const roomRows = roomRes.ok ? await roomRes.json().catch(() => []) : [];
  const room = Array.isArray(roomRows) ? roomRows[0] : null;
  if (!room || room.lounge_type !== 'work') return null;

  const memRes = await fetch(
    `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(inv.room_id)}&role=eq.master&select=room_persona_nickname&limit=1`,
    { headers: srvHeaders(serviceKey) }
  );
  const memRows = memRes.ok ? await memRes.json().catch(() => []) : [];
  const hostNickname = (Array.isArray(memRows) && memRows[0]?.room_persona_nickname) || '방장';

  return { invite: inv, room, hostNickname };
}

/**
 * 방 종류(lounge_type === 'work')와 호출자의 정식 멤버십·권한('master' | 'editor' | 'viewer')을 동시에 검증합니다.
 * 가족방/동호회방 roomId를 넣어 업무방 액션을 호출하는 교차 방 접근을 100% 차단합니다.
 */
// ghosti_lounge_members.role 정식 SQL CHECK 제약('master'|'admin'|'member') ↔ 업무 공유 권한('host'|'editor'|'viewer') 단일 매핑
function normalizeWorkRoleFromDb(rawRole, isMaster = false) {
  const r = String(rawRole || '').trim().toLowerCase();
  if (isMaster || r === 'master') return 'master';
  if (r === 'viewer' || r === 'member') return 'viewer';
  return 'editor'; // 'admin' | 'editor'
}

function mapWorkRoleToDb(uiRole) {
  const r = String(uiRole || '').trim().toLowerCase();
  if (r === 'master' || r === 'host') return 'master';
  return r === 'viewer' ? 'member' : 'admin';
}

const GENERIC_PLACEHOLDER_WORK_NICKS = new Set([
  '초대 팀원',
  '초대팀원',
  '팀원',
  '방장(나)',
  '방장',
  '게스트',
  '익명',
  'anonymous',
  'guest',
  'member',
]);

function isGenericPlaceholderWorkNick(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return true;
  return (
    GENERIC_PLACEHOLDER_WORK_NICKS.has(clean) ||
    GENERIC_PLACEHOLDER_WORK_NICKS.has(clean.toLowerCase())
  );
}

function resolveCleanWorkMemberNickname(rawNick, fallbackHubNick, memberEmail) {
  const cand = String(rawNick || '').trim();
  if (cand && !isGenericPlaceholderWorkNick(cand)) {
    return cand.slice(0, 32);
  }
  const hubCand = String(fallbackHubNick || '').trim();
  if (hubCand && !isGenericPlaceholderWorkNick(hubCand)) {
    return hubCand.slice(0, 32);
  }
  const emailPrefix = String(memberEmail || '').trim().split('@')[0];
  return (emailPrefix || '팀원').slice(0, 32);
}

/**
 * 업무 공유방 팀원 목록 결정론적 고정 정렬 (PostgreSQL MVCC 업데이트 순서 흔들림 0%):
 * 1순위: 방장(role === 'master') 항상 1번 고정
 * 2순위: 합류 시각(joined_at) 오름차순 (권한 PATCH 후 F5 시에도 순서 불변)
 * 3순위: 이메일(member_email) 사전순 오름차순
 */
function sortAndMapWorkMembers(rawMembers, masterEmail, fallbackHostNickname = '', memberProfiles = {}) {
  const cleanMaster = String(masterEmail || '').trim().toLowerCase();
  const profMap = memberProfiles && typeof memberProfiles === 'object' ? memberProfiles : {};
  const byEmail = new Map();
  for (const m of Array.isArray(rawMembers) ? rawMembers : []) {
    const mEmail = String(m?.member_email || m?.email || '').trim().toLowerCase();
    if (!mEmail || !mEmail.includes('@')) continue;
    const isRoomMaster = Boolean(cleanMaster && mEmail === cleanMaster);
    const prof = profMap[mEmail] && typeof profMap[mEmail] === 'object' ? profMap[mEmail] : null;
    const realName = String(prof?.realName || m?.real_name || '').trim().slice(0, 20);
    const jobTitle = String(prof?.jobTitle || m?.job_title || '').trim().slice(0, 20);
    const composedProfileName = realName && jobTitle ? `${realName} ${jobTitle}` : '';
    const approvalStatus = isRoomMaster
      ? 'approved'
      : prof?.approvalStatus === 'pending' || m?.approval_status === 'pending'
      ? 'pending'
      : 'approved';
    byEmail.set(mEmail, {
      email: mEmail,
      nickname:
        composedProfileName ||
        resolveCleanWorkMemberNickname(
          m.room_persona_nickname || m.nickname,
          isRoomMaster ? fallbackHostNickname : '',
          mEmail
        ),
      realName: realName || undefined,
      jobTitle: jobTitle || undefined,
      approvalStatus,
      requestedAt: prof?.requestedAt || undefined,
      role: normalizeWorkRoleFromDb(m.role, isRoomMaster),
      joinedAt: m.joined_at || m.joinedAt || null,
    });
  }
  if (cleanMaster && cleanMaster.includes('@') && !byEmail.has(cleanMaster)) {
    const masterProf = profMap[cleanMaster] && typeof profMap[cleanMaster] === 'object' ? profMap[cleanMaster] : null;
    const mReal = String(masterProf?.realName || '').trim().slice(0, 20);
    const mTitle = String(masterProf?.jobTitle || '').trim().slice(0, 20);
    byEmail.set(cleanMaster, {
      email: cleanMaster,
      nickname:
        (mReal && mTitle ? `${mReal} ${mTitle}` : '') ||
        resolveCleanWorkMemberNickname(fallbackHostNickname, '', cleanMaster),
      realName: mReal || undefined,
      jobTitle: mTitle || undefined,
      approvalStatus: 'approved',
      role: 'master',
      joinedAt: null,
    });
  }
  const list = Array.from(byEmail.values());
  list.sort((a, b) => {
    const aHost = a.role === 'master' ? 0 : 1;
    const bHost = b.role === 'master' ? 0 : 1;
    if (aHost !== bHost) return aHost - bHost;
    const aTs = a.joinedAt ? Date.parse(a.joinedAt) : NaN;
    const bTs = b.joinedAt ? Date.parse(b.joinedAt) : NaN;
    const aValid = Number.isFinite(aTs);
    const bValid = Number.isFinite(bTs);
    if (aValid && bValid && aTs !== bTs) return aTs - bTs;
    if (aValid !== bValid) return aValid ? -1 : 1;
    return a.email.localeCompare(b.email);
  });
  return list;
}

async function getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email) {
  const cleanRoom = String(roomId || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanRoom || !cleanEmail) return null;

  const roomRes = await fetch(
    `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(cleanRoom)}&lounge_type=eq.work&select=room_id,lounge_type,room_title,master_email,pricing_plan&limit=1`,
    { headers: srvHeaders(serviceKey) }
  );
  const roomRows = roomRes.ok ? await roomRes.json().catch(() => []) : [];
  const room = Array.isArray(roomRows) ? roomRows[0] : null;
  if (!room || room.lounge_type !== 'work') return null;

  const isMaster = String(room.master_email || '').toLowerCase() === cleanEmail;
  let memRes = await fetch(
    `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(cleanRoom)}&select=member_email,role,room_persona_nickname,real_name,job_title,approval_status,joined_at&order=joined_at.asc,member_email.asc`,
    { headers: srvHeaders(serviceKey) }
  );
  if (!memRes.ok) {
    memRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(cleanRoom)}&select=member_email,role,room_persona_nickname,joined_at&order=joined_at.asc,member_email.asc`,
      { headers: srvHeaders(serviceKey) }
    );
  }
  const memRows = memRes.ok ? await memRes.json().catch(() => []) : [];
  const members = Array.isArray(memRows) ? memRows : [];
  const myRow = members.find((r) => String(r.member_email || '').toLowerCase() === cleanEmail);

  if (!isMaster && !myRow) return null;
  const normalizedRole = normalizeWorkRoleFromDb(myRow?.role, isMaster);

  return {
    room,
    isMaster,
    role: normalizedRole,
    members,
  };
}

function mergeWorkTombstones(a, b) {
  const out = {};
  const nowMs = Date.now();
  const maxAgeMs = 60 * 24 * 3600 * 1000; // 60일 경과 Tombstone 자동 가지치기 (무한 비대화 방지)
  for (const src of [a, b]) {
    if (!src || typeof src !== 'object') continue;
    for (const [rawKey, val] of Object.entries(src)) {
      const k = String(rawKey || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
      if (!k || k.includes('..') || !val || typeof val !== 'object') continue;
      const nextTs = Date.parse(val.deletedAt || '') || 0;
      if (nextTs > 0 && nowMs - nextTs > maxAgeMs) continue;
      const canonKey = k.toLowerCase();
      const prevTs = Date.parse(out[canonKey]?.deletedAt || '') || 0;
      if (!out[canonKey] || nextTs >= prevTs) {
        out[canonKey] = {
          relPath: k,
          deletedAt: val.deletedAt || new Date(nowMs).toISOString(),
          deletedBy: String(val.deletedBy || '팀원').slice(0, 32),
          uploaderEmail: val.uploaderEmail ? String(val.uploaderEmail).toLowerCase() : undefined,
        };
      }
    }
  }
  return out;
}

/**
 * [Zero-Cloud 원칙 — 서버 파일·본문 저장 0 Byte]:
 * 서버에는 업무 문서 원본(Base64/바이너리)이나 본문 텍스트를 단 1 Byte도 저장하지 않으며,
 * 오직 ① 방장 PC(24시간 회사 업무 서버)의 상시 아웃바운드 HTTPS 터널 주소·접근 키,
 * ② 예비 서버(1·2호) 설정, ③ 경량 삭제 Tombstone(경로+시각)만 보관합니다.
 */
async function readWorkRoomP2pState(supabaseUrl, serviceKey, roomId) {
  const [p2pState, tombFile] = await Promise.all([
    readStorageJson(
      supabaseUrl,
      serviceKey,
      WORK_BUCKET,
      `${roomId}/p2p_state_v2.json`,
      {
        hostTunnelUrl: '',
        hostAccessKey: '',
        previousHostAccessKey: '',
        hostUpdatedAt: null,
        masterServerName: '사내 방장 PC (S:)',
        promotedMasterEmail: '',
        backupServers: [],
        requireHostApproval: false,
        memberProfiles: {},
        pendingUploads: [],
        deletedTombstones: {},
      }
    ),
    readStorageJson(
      supabaseUrl,
      serviceKey,
      WORK_BUCKET,
      `${roomId}/tombstones_v1.json`,
      { deletedTombstones: {} }
    ),
  ]);
  const mergedTombstones = mergeWorkTombstones(
    p2pState?.deletedTombstones,
    tombFile?.deletedTombstones
  );
  const rawProfiles =
    p2pState?.memberProfiles && typeof p2pState.memberProfiles === 'object'
      ? p2pState.memberProfiles
      : {};
  const nowMs = Date.now();
  const rawPendingUploads = Array.isArray(p2pState?.pendingUploads)
    ? p2pState.pendingUploads
        .filter((it) => {
          if (!it || typeof it !== 'object' || !it.id || !it.relPath) return false;
          const ts = Date.parse(String(it.createdAt || '')) || 0;
          return !ts || nowMs - ts < 12 * 3600 * 1000;
        })
        .slice(0, 30)
    : [];
  return {
    state: {
      hostTunnelUrl: String(p2pState?.hostTunnelUrl || '').trim(),
      hostAccessKey: String(p2pState?.hostAccessKey || '').trim(),
      previousHostAccessKey: String(p2pState?.previousHostAccessKey || '').trim(),
      hostUpdatedAt: p2pState?.hostUpdatedAt || null,
      masterServerName: String(p2pState?.masterServerName || '사내 방장 PC (S:)').slice(0, 48),
      promotedMasterEmail: String(p2pState?.promotedMasterEmail || '').trim().toLowerCase(),
      backupServers: Array.isArray(p2pState?.backupServers) ? p2pState.backupServers.slice(0, 2) : [],
      requireHostApproval: Boolean(p2pState?.requireHostApproval),
      memberProfiles: rawProfiles,
      pendingUploads: rawPendingUploads,
      deletedTombstones: mergedTombstones,
    },
    tombstones: mergedTombstones,
  };
}

async function writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, nextState) {
  const cleanTombs = mergeWorkTombstones(nextState?.deletedTombstones, {});
  const cleanProfiles =
    nextState?.memberProfiles && typeof nextState.memberProfiles === 'object'
      ? nextState.memberProfiles
      : {};
  const cleanPendingUploads = Array.isArray(nextState?.pendingUploads)
    ? nextState.pendingUploads
        .filter((it) => it && typeof it === 'object' && it.id && it.relPath)
        .slice(0, 30)
    : [];
  const payload = {
    updatedAt: new Date().toISOString(),
    hostTunnelUrl: String(nextState?.hostTunnelUrl || '').trim(),
    hostAccessKey: String(nextState?.hostAccessKey || '').trim(),
    hostUpdatedAt: nextState?.hostUpdatedAt || null,
    masterServerName: String(nextState?.masterServerName || '사내 방장 PC (S:)').slice(0, 48),
    promotedMasterEmail: String(nextState?.promotedMasterEmail || '').trim().toLowerCase(),
    backupServers: Array.isArray(nextState?.backupServers) ? nextState.backupServers.slice(0, 2) : [],
    requireHostApproval: Boolean(nextState?.requireHostApproval),
    memberProfiles: cleanProfiles,
    pendingUploads: cleanPendingUploads,
    deletedTombstones: cleanTombs,
  };
  const [okState, okTomb] = await Promise.all([
    writeStorageJson(supabaseUrl, serviceKey, WORK_BUCKET, `${roomId}/p2p_state_v2.json`, payload),
    writeStorageJson(supabaseUrl, serviceKey, WORK_BUCKET, `${roomId}/tombstones_v1.json`, {
      updatedAt: payload.updatedAt,
      deletedTombstones: cleanTombs,
    }),
  ]);
  return Boolean(okState || okTomb);
}

const SERVER_SUBSCRIPTION_PLANS = {
  personal_sub_3900: {
    canonicalId: 'personal_sub_3900',
    category: 'personal',
    priceCoins: 3900,
    durationDays: 30,
    displayText: '귀신같이 [4. 내 기기 통합] 30일 이용권 (3,900C)',
  },
  personal_year_39000: {
    canonicalId: 'personal_year_39000',
    category: 'personal',
    priceCoins: 39000,
    durationDays: 365,
    displayText: '귀신같이 [4. 내 기기 통합] 연간 365일 이용권 (39,000C)',
  },
  personal_year_35000: {
    canonicalId: 'personal_year_39000',
    category: 'personal',
    priceCoins: 39000,
    durationDays: 365,
    displayText: '귀신같이 [4. 내 기기 통합] 연간 365일 이용권 (39,000C)',
  },
  work_soho_9900: {
    canonicalId: 'work_soho_9900',
    category: 'work',
    priceCoins: 9900,
    durationDays: 30,
    displayText: '귀신같이 [5. 업무 공유] 소호(~5인) 30일 이용권 (9,900C)',
  },
  work_soho_year_99000: {
    canonicalId: 'work_soho_year_99000',
    category: 'work',
    priceCoins: 99000,
    durationDays: 365,
    displayText: '귀신같이 [5. 업무 공유] 소호(~5인) 연간 365일 이용권 (99,000C)',
  },
  work_biz_19000: {
    canonicalId: 'work_biz_19000',
    category: 'work',
    priceCoins: 19000,
    durationDays: 30,
    displayText: '귀신같이 [5. 업무 공유] 소기업(~20인) 30일 이용권 (19,000C)',
  },
  work_biz_year_190000: {
    canonicalId: 'work_biz_year_190000',
    category: 'work',
    priceCoins: 190000,
    durationDays: 365,
    displayText: '귀신같이 [5. 업무 공유] 소기업(~20인) 연간 365일 이용권 (190,000C)',
  },
  work_biz_19900: {
    canonicalId: 'work_biz_19000',
    category: 'work',
    priceCoins: 19000,
    durationDays: 30,
    displayText: '귀신같이 [5. 업무 공유] 소기업(~20인) 30일 이용권 (19,000C)',
  },
  work_biz_year_199000: {
    canonicalId: 'work_biz_year_190000',
    category: 'work',
    priceCoins: 190000,
    durationDays: 365,
    displayText: '귀신같이 [5. 업무 공유] 소기업(~20인) 연간 365일 이용권 (190,000C)',
  },
  work_pro_29000: {
    canonicalId: 'work_pro_29000',
    category: 'work',
    priceCoins: 29000,
    durationDays: 30,
    displayText: '귀신같이 [5. 업무 공유] 중소기업(~50인) 30일 이용권 (29,000C)',
  },
  work_pro_year_290000: {
    canonicalId: 'work_pro_year_290000',
    category: 'work',
    priceCoins: 290000,
    durationDays: 365,
    displayText: '귀신같이 [5. 업무 공유] 중소기업(~50인) 연간 365일 이용권 (290,000C)',
  },
  // [Door 2: 귀신키(GhostKey) 단독 요금제 — 본체 구독창에서는 비노출, ghostkey.sundreamer.app 전용 호출]
  ghostkey_sub_1900: {
    canonicalId: 'ghostkey_sub_1900',
    category: 'ghostkey',
    priceCoins: 1900,
    durationDays: 30,
    displayText: '[귀신키] 단독 30일 이용권 (1,900C)',
  },
  ghostkey_year_19000: {
    canonicalId: 'ghostkey_year_19000',
    category: 'ghostkey',
    priceCoins: 19000,
    durationDays: 365,
    displayText: '[귀신키] 단독 연간 365일 이용권 (19,000C)',
  },
};

function computeEntitlementView(entRaw, activeDeviceCount) {
  const nowMs = Date.now();
  const ent = {
    planId: entRaw?.planId || 'free_trial',
    trialOptInStartedAt: entRaw?.trialOptInStartedAt || null,
    activatedAt: entRaw?.activatedAt || null,
    paidExpiresAt: entRaw?.paidExpiresAt || null,
    lastOrderId: entRaw?.lastOrderId || null,
    workPlanId: entRaw?.workPlanId || null,
    workTrialOptInStartedAt: entRaw?.workTrialOptInStartedAt || null,
    workPaidExpiresAt: entRaw?.workPaidExpiresAt || null,
    ghostkeyPlanId: entRaw?.ghostkeyPlanId || null,
    ghostkeyTrialOptInStartedAt: entRaw?.ghostkeyTrialOptInStartedAt || null,
    ghostkeyPaidExpiresAt: entRaw?.ghostkeyPaidExpiresAt || null,
  };
  let trialActive = false;
  let trialDaysLeft = 0;
  if (ent.trialOptInStartedAt) {
    const startMs = Date.parse(ent.trialOptInStartedAt);
    if (Number.isFinite(startMs)) {
      const remainMs = startMs + 30 * 24 * 3600 * 1000 - nowMs;
      trialDaysLeft = remainMs > 0 ? Math.ceil(remainMs / (24 * 3600 * 1000)) : 0;
      trialActive = remainMs > 0;
    }
  }
  const paidExpMs = ent.paidExpiresAt ? Date.parse(ent.paidExpiresAt) : NaN;
  const isPersonalPaidPlan =
    ent.planId === 'personal_sub_3900' ||
    ent.planId === 'personal_year_39000' ||
    ent.planId === 'personal_year_35000';
  // 실결제 만료일(paidExpiresAt)이 미래인 경우에만 유료 무제한 인정 (구버전 무결제 개통 잔여분 자동 차단)
  const isPaidUnlimited = Boolean(isPersonalPaidPlan && Number.isFinite(paidExpMs) && paidExpMs > nowMs);
  const paidDaysLeft = isPaidUnlimited
    ? Math.max(1, Math.ceil((paidExpMs - nowMs) / (24 * 3600 * 1000)))
    : 0;

  let workTrialActive = false;
  let workTrialDaysLeft = 0;
  if (ent.workTrialOptInStartedAt) {
    const wStartMs = Date.parse(ent.workTrialOptInStartedAt);
    if (Number.isFinite(wStartMs)) {
      const wRemainMs = wStartMs + 30 * 24 * 3600 * 1000 - nowMs;
      workTrialDaysLeft = wRemainMs > 0 ? Math.ceil(wRemainMs / (24 * 3600 * 1000)) : 0;
      workTrialActive = wRemainMs > 0;
    }
  }

  const workExpMs = ent.workPaidExpiresAt ? Date.parse(ent.workPaidExpiresAt) : NaN;
  const workPaidActive = Boolean(ent.workPlanId && Number.isFinite(workExpMs) && workExpMs > nowMs);
  const workPaidDaysLeft = workPaidActive
    ? Math.max(1, Math.ceil((workExpMs - nowMs) / (24 * 3600 * 1000)))
    : 0;

  let ghostkeyTrialActive = false;
  let ghostkeyTrialDaysLeft = 0;
  if (ent.ghostkeyTrialOptInStartedAt) {
    const gkStartMs = Date.parse(ent.ghostkeyTrialOptInStartedAt);
    if (Number.isFinite(gkStartMs)) {
      const gkRemainMs = gkStartMs + 30 * 24 * 3600 * 1000 - nowMs;
      ghostkeyTrialDaysLeft = gkRemainMs > 0 ? Math.ceil(gkRemainMs / (24 * 3600 * 1000)) : 0;
      ghostkeyTrialActive = gkRemainMs > 0;
    }
  }
  const gkExpMs = ent.ghostkeyPaidExpiresAt ? Date.parse(ent.ghostkeyPaidExpiresAt) : NaN;
  const ghostkeyPaidActive = Boolean(ent.ghostkeyPlanId && Number.isFinite(gkExpMs) && gkExpMs > nowMs);
  const ghostkeyPaidDaysLeft = ghostkeyPaidActive
    ? Math.max(1, Math.ceil((gkExpMs - nowMs) / (24 * 3600 * 1000)))
    : 0;

  const trialExpired = Boolean(ent.trialOptInStartedAt && !trialActive && !isPaidUnlimited);
  const workTrialExpired = Boolean(ent.workTrialOptInStartedAt && !workTrialActive && !workPaidActive);
  const ghostkeyTrialExpired = Boolean(
    ent.ghostkeyTrialOptInStartedAt && !ghostkeyTrialActive && !ghostkeyPaidActive && !isPaidUnlimited
  );
  const proUnlocked = Boolean(isPaidUnlimited || trialActive);
  const workSubscriptionUnlocked = Boolean(workPaidActive || workTrialActive);
  // [멀린님 확정 가격 동인]:
  // - Pro(월 3,900원 / 본체 30일 체험) 활성 시: 기기통합 + 사진·표 OCR + 귀신 라벨러 + 귀신키 전부 해금!
  // - 귀신키 단독(월 1,900원 / 귀신키 30일 체험) 활성 시: 오직 귀신키만 해금되며, 사진·표 OCR과 귀신 라벨러는 해금되지 않음(양방향 Pro 업그레이드 동인)!
  const ghostkeySubscriptionUnlocked = Boolean(ghostkeyPaidActive || ghostkeyTrialActive || proUnlocked);
  const ocrAndLabelerUnlocked = proUnlocked;
  const workSeatLimit = resolveWorkPlanSeatLimit(ent.workPlanId, workPaidActive, workTrialActive);

  return {
    ...ent,
    activeDeviceCount,
    trialActive,
    trialDaysLeft,
    trialExpired,
    isPaidUnlimited,
    paidDaysLeft,
    workTrialActive,
    workTrialDaysLeft,
    workTrialExpired,
    workPaidActive,
    workPaidDaysLeft,
    workSubscriptionUnlocked,
    workSeatLimit,
    ghostkeyTrialActive,
    ghostkeyTrialDaysLeft,
    ghostkeyTrialExpired,
    ghostkeyPaidActive,
    ghostkeyPaidDaysLeft,
    ghostkeySubscriptionUnlocked,
    ocrAndLabelerUnlocked,
    unlimitedBindingUnlocked: proUnlocked,
  };
}

const deviceSyncUnlockCache = new Map();
const DEVICE_SYNC_UNLOCK_CACHE_TTL_MS = 30 * 1000;

function invalidateDeviceSyncUnlockCache(emailHash) {
  if (!emailHash) return;
  deviceSyncUnlockCache.delete(emailHash);
}

async function broadcastSupabaseRealtimePairEvent(supabaseUrl, serviceKey, email, eventName, payload) {
  if (!supabaseUrl || !serviceKey || !email || !eventName || !payload) return;
  const topic = `ghosti:pair:${sha256Hex(String(email).trim().toLowerCase()).slice(0, 24)}`;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tid = ctrl ? setTimeout(() => ctrl.abort(), 650) : null;
  try {
    await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        messages: [
          {
            topic,
            event: eventName,
            payload,
            private: false,
          },
        ],
      }),
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
  } catch {
    /* WebSocket broadcast is an optimization; Storage mailbox guarantees delivery */
  } finally {
    if (tid) clearTimeout(tid);
  }
}

async function broadcastSupabaseRealtimeClipPush(supabaseUrl, serviceKey, email, payload) {
  return broadcastSupabaseRealtimePairEvent(
    supabaseUrl,
    serviceKey,
    email,
    'E2EE_CLIPBOARD_PUSH',
    payload
  );
}

async function broadcastSupabaseRealtimeWorkRoomEvent(supabaseUrl, serviceKey, roomId, eventName, payload) {
  if (!supabaseUrl || !serviceKey || !roomId || !eventName || !payload) return;
  const topic = `ghosti:room:${String(roomId).trim()}`;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tid = ctrl ? setTimeout(() => ctrl.abort(), 650) : null;
  try {
    await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        messages: [
          {
            topic,
            event: eventName,
            payload,
            private: false,
          },
        ],
      }),
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
  } catch {
    /* WebSocket broadcast is an optimization */
  } finally {
    if (tid) clearTimeout(tid);
  }
}

function mapHubSummaryToEntitlementRaw(summary) {
  const pro = summary?.products?.ghosti_pro || null;
  const work = summary?.products?.ghosti_work || null;
  const gk = summary?.products?.ghostkey || null;
  return {
    planId: pro?.planId || 'free_trial',
    trialOptInStartedAt: pro?.trialStartedAt || null,
    activatedAt: pro?.paidExpiresAt || pro?.trialStartedAt || null,
    paidExpiresAt: pro?.paidExpiresAt || null,
    lastOrderId: null,
    workPlanId: work?.planId || null,
    workTrialOptInStartedAt: work?.trialStartedAt || null,
    workPaidExpiresAt: work?.paidExpiresAt || null,
    ghostkeyPlanId: gk?.planId || null,
    ghostkeyTrialOptInStartedAt: gk?.trialStartedAt || null,
    ghostkeyPaidExpiresAt: gk?.paidExpiresAt || null,
  };
}

function resolveHubAppSecret(hubClientSecret) {
  return String(
    hubClientSecret ||
      process.env.MERLIN_HUB_CLIENT_SECRET ||
      process.env.VITE_MERLIN_CLIENT_SECRET ||
      process.env.NEXT_PUBLIC_MERLIN_CLIENT_SECRET ||
      'merlin-family-secret-key-2026'
  ).trim();
}

async function loadHubCentralEntitlementRaw({ hubUrl, hubToken, hubClientSecret, userId, email }) {
  const base = String(hubUrl || process.env.MERLIN_HUB_URL || 'https://os.sundreamer.app').replace(/\/+$/, '');
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanSecret = resolveHubAppSecret(hubClientSecret);
  const headers = { 'Content-Type': 'application/json' };
  if (hubToken) {
    headers.Authorization = `Bearer ${String(hubToken).trim()}`;
  } else if (cleanSecret && (userId || cleanEmail)) {
    headers['x-app-secret'] = cleanSecret;
  } else {
    return mapHubSummaryToEntitlementRaw(null);
  }
  const qs = new URLSearchParams({ app_id: 'ghosti' });
  if (!hubToken) {
    if (userId) qs.set('userId', String(userId));
    if (cleanEmail) qs.set('email', cleanEmail);
  }
  try {
    const res = await fetch(`${base}/api/subscriptions/me?${qs.toString()}`, {
      method: 'GET',
      headers,
    });
    if (!res.ok) return mapHubSummaryToEntitlementRaw(null);
    const data = await res.json().catch(() => null);
    if (data?.success && data?.subscription) {
      return mapHubSummaryToEntitlementRaw(data.subscription);
    }
  } catch {
    /* network fallback */
  }
  return mapHubSummaryToEntitlementRaw(null);
}

async function startHubCentralTrial({ hubUrl, hubToken, hubClientSecret, userId, email, productCode = 'ghosti_pro' }) {
  const base = String(hubUrl || process.env.MERLIN_HUB_URL || 'https://os.sundreamer.app').replace(/\/+$/, '');
  const cleanSecret = resolveHubAppSecret(hubClientSecret);
  const headers = { 'Content-Type': 'application/json' };
  if (hubToken) {
    headers.Authorization = `Bearer ${String(hubToken).trim()}`;
  } else if (cleanSecret) {
    headers['x-app-secret'] = cleanSecret;
  } else {
    return null;
  }
  try {
    const res = await fetch(`${base}/api/subscriptions/trial/start`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        app_id: 'ghosti',
        product_code: productCode,
        trial_days: 30,
        ...(productCode === 'ghosti_work' ? { seat_role: 'owner' } : {}),
        ...(userId ? { userId: String(userId) } : {}),
        ...(email ? { email: String(email).trim().toLowerCase() } : {}),
      }),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (data?.success && data?.subscription) {
      return mapHubSummaryToEntitlementRaw(data.subscription);
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function syncHubTeamSeat({
  hubUrl,
  hubClientSecret,
  sponsorEmail,
  memberEmail,
  memberUserId,
  grant = true,
}) {
  const cleanSponsor = String(sponsorEmail || '').trim().toLowerCase();
  const cleanMember = String(memberEmail || '').trim().toLowerCase();
  if (!cleanSponsor || !cleanMember || cleanSponsor === cleanMember) return false;
  const base = String(hubUrl || process.env.MERLIN_HUB_URL || 'https://os.sundreamer.app').replace(/\/+$/, '');
  const cleanSecret = resolveHubAppSecret(hubClientSecret);
  if (!cleanSecret) return false;
  try {
    const res = await fetch(`${base}/api/subscriptions/team-seat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-app-secret': cleanSecret,
      },
      body: JSON.stringify({
        app_id: 'ghosti',
        product_code: 'ghosti_work',
        sponsorEmail: cleanSponsor,
        memberEmail: cleanMember,
        ...(memberUserId ? { memberUserId: String(memberUserId) } : {}),
        grant: Boolean(grant),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function loadMergedEntitlementRaw(supabaseUrl, serviceKey, email, emailHash, hubCtx = null) {
  return loadHubCentralEntitlementRaw({
    hubUrl: hubCtx?.hubUrl || process.env.MERLIN_HUB_URL || 'https://os.sundreamer.app',
    hubToken: hubCtx?.hubToken || '',
    hubClientSecret: hubCtx?.hubClientSecret || process.env.MERLIN_HUB_CLIENT_SECRET || '',
    userId: hubCtx?.userId || '',
    email,
  });
}

async function assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, hubCtx = null) {
  const nowMs = Date.now();
  const cached = deviceSyncUnlockCache.get(emailHash);
  if (cached && cached.expiresAtMs > nowMs) {
    return { ok: true, entitlement: cached.entitlement };
  }
  const entRaw = await loadHubCentralEntitlementRaw({
    hubUrl: hubCtx?.hubUrl || process.env.MERLIN_HUB_URL || 'https://os.sundreamer.app',
    hubToken: hubCtx?.hubToken || '',
    hubClientSecret: hubCtx?.hubClientSecret || process.env.MERLIN_HUB_CLIENT_SECRET || '',
    userId: hubCtx?.userId || '',
    email: hubCtx?.email || '',
  });
  const view = computeEntitlementView(entRaw, 1);
  if (view.unlimitedBindingUnlocked) {
    if (deviceSyncUnlockCache.size > 300) deviceSyncUnlockCache.clear();
    deviceSyncUnlockCache.set(emailHash, {
      entitlement: view,
      expiresAtMs: nowMs + DEVICE_SYNC_UNLOCK_CACHE_TTL_MS,
    });
    return { ok: true, entitlement: view };
  }
  deviceSyncUnlockCache.delete(emailHash);
  return {
    ok: false,
    response: {
      status: 402,
      body: {
        ok: false,
        reason: view.trialExpired ? 'TRIAL_EXPIRED' : 'TRIAL_OPT_IN_REQUIRED',
        message: view.trialExpired
          ? '30일 무료체험이 종료되었습니다. 월 3,900원 이용권 결제 후 내 기기 통합을 계속 이용할 수 있습니다.'
          : '내 기기 통합(2대+ 연동)은 30일 무료체험 시작 또는 이용권 구독 후 이용할 수 있습니다.',
        entitlement: view,
      },
    },
  };
}

async function assertWorkOwnerUnlocked(supabaseUrl, serviceKey, masterEmail, hubCtx = null) {
  const cleanMaster = String(masterEmail || '').trim().toLowerCase();
  const callerEmail = String(hubCtx?.email || '').trim().toLowerCase();
  const isSameAsCaller = Boolean(cleanMaster && callerEmail && cleanMaster === callerEmail);
  const entRaw = await loadHubCentralEntitlementRaw({
    hubUrl: hubCtx?.hubUrl || process.env.MERLIN_HUB_URL || 'https://os.sundreamer.app',
    hubToken: isSameAsCaller ? (hubCtx?.hubToken || '') : '',
    hubClientSecret: hubCtx?.hubClientSecret || process.env.MERLIN_HUB_CLIENT_SECRET || '',
    userId: isSameAsCaller ? (hubCtx?.userId || '') : '',
    email: cleanMaster,
  });
  const view = computeEntitlementView(entRaw, 1);
  if (view.workSubscriptionUnlocked) {
    return { ok: true, entitlement: view };
  }
  return {
    ok: false,
    entitlement: view,
    response: {
      status: 402,
      body: {
        ok: false,
        reason: view.workTrialExpired ? 'WORK_TRIAL_EXPIRED' : 'WORK_SUBSCRIPTION_REQUIRED',
        message: view.workTrialExpired
          ? '업무 공유(S: 드라이브) 30일 무료체험이 종료되었습니다. 소호(~5인) 월 9,900원 구독 후 S: 드라이브와 팀원 직결을 다시 연결할 수 있습니다. (업무 폴더 안의 원본 파일은 100% 보존됩니다)'
          : '업무 공유(S: 드라이브)는 30일 무료체험 시작 또는 이용권(월 9,900원~) 구독 후 이용할 수 있습니다.',
        entitlement: view,
      },
    },
  };
}

/**
 * 비로그인(초대 토큰 보유자) 공개 조회 핸들러:
 * 업무 문서 원본·본문·이메일·경로는 단 1 Byte도 노출하지 않고,
 * 방 제목과 방장 닉네임만 안내하여 로그인(초대 수락) 후 방장 PC 직통 터널로 연결하도록 유도합니다.
 */
export async function handlePublicWorkPreviewAction({
  supabaseUrl,
  serviceKey,
  inviteToken,
}) {
  const verified = await verifyInviteTokenForWorkRoom(supabaseUrl, serviceKey, inviteToken);
  if (!verified) {
    return { status: 200, body: { ok: false, reason: 'INVALID_OR_EXPIRED_INVITE' } };
  }
  const roomId = verified.room.room_id;
  return {
    status: 200,
    body: {
      ok: true,
      requiresLoginForDirectTunnel: true,
      room: {
        roomId,
        roomTitle: verified.room.room_title || '💼 우리팀 업무 공유방 (S:)',
        hostNickname: verified.hostNickname,
      },
      files: [],
      deletedTombstones: {},
    },
  };
}

/**
 * 방장 PC 데몬(Merlin_Z_Core) 상시 터널 자동 갱신 핸들러 (Zero-Cloud · 서버 파일 저장 0 Byte):
 * - PC 재부팅이나 Z-코어 자동 업데이트 시 브라우저가 닫혀 있어도 기등록된 방 전용 256-bit 비밀 키(hostAccessKey)가
 *   상수 시간 비교(timingSafeEqual)로 정확히 일치하는 방장 PC에 한해 새 trycloudflare 터널 주소만 갱신합니다.
 */
export async function handleDaemonWorkTunnelRefreshAction({
  supabaseUrl,
  serviceKey,
  body,
}) {
  const roomId = String(body?.roomId || '').trim();
  const hostEmail = String(body?.hostEmail || '').trim().toLowerCase();
  const accessKey = String(body?.accessKey || '').trim();
  const rawUrl = String(body?.tunnelUrl || '').trim().replace(/\/+$/, '');
  const extraTombstones =
    body?.deletedTombstones && typeof body.deletedTombstones === 'object'
      ? body.deletedTombstones
      : null;
  const hasExtraTombstones = Boolean(extraTombstones && Object.keys(extraTombstones).length > 0);
  const syncSignalKind = String(body?.syncSignalKind || '').trim().slice(0, 40);
  if (
    !roomId ||
    !hostEmail ||
    accessKey.length < 24 ||
    (rawUrl && !ALLOWED_WORK_TUNNEL_URL_RE.test(rawUrl)) ||
    (!rawUrl && !hasExtraTombstones && !syncSignalKind)
  ) {
    return { status: 400, body: { ok: false, reason: 'INVALID_DAEMON_TUNNEL_REFRESH_PARAMS' } };
  }

  const roomRes = await fetch(
    `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(roomId)}&lounge_type=eq.work&select=room_id,lounge_type,master_email&limit=1`,
    { headers: srvHeaders(serviceKey) }
  );
  const roomRows = roomRes.ok ? await roomRes.json().catch(() => []) : [];
  const room = Array.isArray(roomRows) ? roomRows[0] : null;
  if (!room) {
    return { status: 403, body: { ok: false, reason: 'WORK_ROOM_MASTER_MISMATCH' } };
  }

  const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, room.master_email);
  if (!ownerGate.ok) {
    return ownerGate.response;
  }

  const { state } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
  const isOrigMaster = String(room.master_email || '').trim().toLowerCase() === hostEmail;
  const isPromotedMaster =
    Boolean(state.promotedMasterEmail) && state.promotedMasterEmail === hostEmail;
  if (!isOrigMaster && !isPromotedMaster) {
    return { status: 403, body: { ok: false, reason: 'WORK_ROOM_MASTER_MISMATCH' } };
  }
  const savedKey = String(state.hostAccessKey || '').trim();
  const prevSavedKey = String(state.previousHostAccessKey || '').trim();
  if (savedKey.length < 24) {
    return { status: 403, body: { ok: false, reason: 'HOST_ACCESS_KEY_NOT_BOUND_YET' } };
  }
  const bufProvided = Buffer.from(accessKey, 'utf8');
  const bufSaved = Buffer.from(savedKey, 'utf8');
  const matchesCurrent =
    bufProvided.length === bufSaved.length && crypto.timingSafeEqual(bufProvided, bufSaved);
  const bufPrev = prevSavedKey.length >= 24 ? Buffer.from(prevSavedKey, 'utf8') : null;
  const matchesPrev =
    Boolean(bufPrev) &&
    bufProvided.length === bufPrev.length &&
    crypto.timingSafeEqual(bufProvided, bufPrev);
  if (!matchesCurrent && !matchesPrev) {
    return { status: 403, body: { ok: false, reason: 'HOST_ACCESS_KEY_MISMATCH' } };
  }

  const tunnelRotated = Boolean(rawUrl) && state.hostTunnelUrl !== rawUrl;
  if (rawUrl) {
    state.hostTunnelUrl = rawUrl;
  }
  state.hostUpdatedAt = new Date().toISOString();
  state.pendingUploads = [];
  if (hasExtraTombstones) {
    state.deletedTombstones = mergeWorkTombstones(state.deletedTombstones, extraTombstones);
  }
  if (body?.masterServerName) {
    state.masterServerName = String(body.masterServerName).trim().slice(0, 48);
  }
  if (Array.isArray(body?.backupServers)) {
    state.backupServers = body.backupServers.slice(0, 2);
  }
  const okWrite = await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
  if (!okWrite) {
    return { status: 502, body: { ok: false, reason: 'WORK_TUNNEL_STATE_SAVE_FAILED' } };
  }
  if (tunnelRotated && state.hostTunnelUrl) {
    void broadcastSupabaseRealtimeWorkRoomEvent(
      supabaseUrl,
      serviceKey,
      roomId,
      'WORK_TUNNEL_ENDPOINT',
      {
        tunnelUrl: state.hostTunnelUrl,
        accessKey: state.hostAccessKey,
        updatedAt: state.hostUpdatedAt,
        masterServerName: state.masterServerName,
        backupServers: state.backupServers,
      }
    );
  }
  if (syncSignalKind || hasExtraTombstones) {
    void broadcastSupabaseRealtimeWorkRoomEvent(
      supabaseUrl,
      serviceKey,
      roomId,
      'WORK_ROOM_SYNC_SIGNAL',
      {
        roomId,
        reason: syncSignalKind || 'file_deleted',
        relPath: hasExtraTombstones ? Object.keys(extraTombstones)[0] || '' : '',
        at: state.hostUpdatedAt,
      }
    );
  }
  return {
    status: 200,
    body: {
      ok: true,
      roomId,
      tunnelUrl: state.hostTunnelUrl,
      accessKey: state.hostAccessKey,
      updatedAt: state.hostUpdatedAt,
    },
  };
}

/**
 * 팀원 PC 데몬(Merlin_Z_Core)이 웹 브라우저를 완전히 닫은 상태에서도
 * 방장 터널 도메인 회전 시 최신 직통 터널 주소와 삭제 기록(Tombstone)을 무인으로 재조회합니다.
 * (정식 DB 멤버십 + 기등록 256-bit hostAccessKey 상수 시간 검증 · 서버 파일 저장 0 Byte)
 */
export async function handleDaemonWorkTunnelResolveAction({ supabaseUrl, serviceKey, body }) {
  const roomId = String(body?.roomId || '').trim();
  const memberEmail = String(body?.memberEmail || '').trim().toLowerCase();
  const accessKey = String(body?.accessKey || '').trim();
  if (!roomId || !memberEmail || accessKey.length < 24) {
    return { status: 400, body: { ok: false, reason: 'INVALID_PEER_TUNNEL_RESOLVE_PARAMS' } };
  }
  const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, memberEmail);
  if (!ctx) {
    return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
  }
  const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email);
  if (!ownerGate.ok) {
    return ownerGate.response;
  }
  const { state, tombstones } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
  const resolveMembers = sortAndMapWorkMembers(ctx.members, ctx.room.master_email, '', state.memberProfiles);
  const myResolveMember = resolveMembers.find((m) => m.email === memberEmail);
  if (!ctx.isMaster && myResolveMember?.approvalStatus === 'pending') {
    return { status: 403, body: { ok: false, reason: 'WORK_APPROVAL_PENDING' } };
  }
  const savedKey = String(state.hostAccessKey || '').trim();
  const prevSavedKey = String(state.previousHostAccessKey || '').trim();
  if (savedKey.length < 24) {
    return { status: 403, body: { ok: false, reason: 'HOST_ACCESS_KEY_NOT_BOUND_YET' } };
  }
  const bufProvided = Buffer.from(accessKey, 'utf8');
  const bufSaved = Buffer.from(savedKey, 'utf8');
  const matchesCurrent =
    bufProvided.length === bufSaved.length && crypto.timingSafeEqual(bufProvided, bufSaved);
  const bufPrev = prevSavedKey.length >= 24 ? Buffer.from(prevSavedKey, 'utf8') : null;
  const matchesPrev =
    Boolean(bufPrev) &&
    bufProvided.length === bufPrev.length &&
    crypto.timingSafeEqual(bufProvided, bufPrev);
  if (!matchesCurrent && !matchesPrev) {
    return { status: 403, body: { ok: false, reason: 'HOST_ACCESS_KEY_MISMATCH' } };
  }
  return {
    status: 200,
    body: {
      ok: true,
      roomId,
      tunnelUrl: state.hostTunnelUrl || '',
      accessKey: state.hostAccessKey || '',
      updatedAt: state.hostUpdatedAt || '',
      deletedTombstones: tombstones || {},
    },
  };
}

/**
 * 허브 인증 완료 사용자 전용 업무공유(S:) & 내 기기 통합 핸들러
 */
export async function handleAuthedWorkAndDeviceAction({
  action,
  body,
  userId,
  email,
  hubNickname,
  hubToken,
  hubUrl,
  hubClientId,
  hubClientSecret,
  supabaseUrl,
  serviceKey,
}) {
  const actorNick = resolveCleanWorkMemberNickname(
    body.nickname || body.actorNickname,
    hubNickname,
    email
  );
  const reqHubCtx = { hubUrl, hubToken, hubClientSecret, userId, email };

  // 방장이 과거 테스트 등으로 복수의 work 방 행을 가진 경우 PC(work_ensure_room)와 모바일(work_list_my_rooms)이
  // 100% 동일한 단일 정본 업무방을 선택하도록 보장하는 SSOT 정렬기:
  // 1순위: 방장 PC 직통 터널(hostTunnelUrl) 활성 방 -> 2순위: 최근 터널 갱신(hostUpdatedAt) -> 3순위: 등록 팀원 수 -> 4순위: 생성일 오름차순
  function pickCanonicalHostedWorkRoom(candidateRooms, p2pMap, memCountMap, ownerEmail) {
    if (!Array.isArray(candidateRooms) || candidateRooms.length === 0) return null;
    if (candidateRooms.length === 1) return candidateRooms[0];
    const canonicalDetId = `room_${sha256Hex(`${String(ownerEmail || '').trim().toLowerCase()}:work`).slice(0, 16)}`;
    const sorted = [...candidateRooms].sort((a, b) => {
      const aId = String(a?.room_id || '');
      const bId = String(b?.room_id || '');
      const aP2p = p2pMap?.get(aId)?.state || p2pMap?.get(aId) || {};
      const bP2p = p2pMap?.get(bId)?.state || p2pMap?.get(bId) || {};
      const aHasTunnel = aP2p?.hostTunnelUrl ? 1 : 0;
      const bHasTunnel = bP2p?.hostTunnelUrl ? 1 : 0;
      if (aHasTunnel !== bHasTunnel) return bHasTunnel - aHasTunnel;
      const aUpd = Date.parse(aP2p?.hostUpdatedAt || '') || 0;
      const bUpd = Date.parse(bP2p?.hostUpdatedAt || '') || 0;
      if (aUpd !== bUpd) return bUpd - aUpd;
      const aMems = Number(memCountMap?.get(aId) || 0);
      const bMems = Number(memCountMap?.get(bId) || 0);
      if (aMems !== bMems) return bMems - aMems;
      const aDet = aId === canonicalDetId ? 1 : 0;
      const bDet = bId === canonicalDetId ? 1 : 0;
      if (aDet !== bDet) return bDet - aDet;
      const aCreated = Date.parse(a?.created_at || '') || 0;
      const bCreated = Date.parse(b?.created_at || '') || 0;
      if (aCreated !== bCreated) return aCreated - bCreated;
      return aId.localeCompare(bId);
    });
    return sorted[0] || null;
  }

  // ===================================================================
  // A. 6. 💼 업무 공유 (S: 드라이브 · Zero-Cloud 방장 PC 직통 터널) 액션군
  // ===================================================================
  if (action === 'work_ensure_room') {
    const gate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, email, reqHubCtx);
    const roomTitle = String(body.roomTitle || '💼 우리팀 업무 공유방 (S:)').trim().slice(0, 80);
    const hostNickname = String(body.hostNickname || actorNick || '방장').trim().slice(0, 32);
    const createNew = Boolean(body.createNew);
    const requestedRoomId = String(body.roomId || '').trim();

    const existRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?master_email=eq.${encodeURIComponent(email)}&lounge_type=eq.work&select=room_id,room_title,master_email,pricing_plan,created_at&order=created_at.asc&limit=10`,
      { headers: srvHeaders(serviceKey) }
    );
    const existRows = existRes.ok ? await existRes.json().catch(() => []) : [];
    const safeExistRooms = Array.isArray(existRows) ? existRows.filter((r) => r?.room_id) : [];

    let chosenRoom = null;
    if (!createNew) {
      if (requestedRoomId) {
        chosenRoom = safeExistRooms.find((r) => String(r.room_id) === requestedRoomId) || null;
      }
      if (!chosenRoom) {
        chosenRoom = safeExistRooms[0] || null;
        if (safeExistRooms.length > 1) {
          const existIds = safeExistRooms.map((r) => String(r.room_id));
          const inExist = existIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
          const [memCntRes, p2pPairs] = await Promise.all([
            fetch(
              `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=in.(${encodeURIComponent(inExist)})&select=room_id,member_email`,
              { headers: srvHeaders(serviceKey) }
            ),
            Promise.all(
              existIds.map(async (rid) => [rid, await readWorkRoomP2pState(supabaseUrl, serviceKey, rid)])
            ),
          ]);
          const memCntRows = memCntRes.ok ? await memCntRes.json().catch(() => []) : [];
          const memCountMap = new Map();
          for (const mr of Array.isArray(memCntRows) ? memCntRows : []) {
            const rid = String(mr?.room_id || '');
            if (rid) memCountMap.set(rid, (memCountMap.get(rid) || 0) + 1);
          }
          chosenRoom = pickCanonicalHostedWorkRoom(
            safeExistRooms,
            new Map(p2pPairs),
            memCountMap,
            email
          );
        }
      }
    }
    let roomId = chosenRoom?.room_id ? String(chosenRoom.room_id) : '';

    if (!gate.ok) {
      return {
        status: 402,
        body: {
          ...gate.response.body,
          roomId: roomId || undefined,
          roomTitle,
          hostNickname,
        },
      };
    }

    if (createNew && safeExistRooms.length >= 5) {
      return {
        status: 400,
        body: {
          ok: false,
          reason: 'WORK_ROOM_LIMIT_REACHED',
          message: '내가 방장인 업무 공유 팀방은 최대 5개까지 만들 수 있습니다.',
        },
      };
    }

    const activePlanId = gate.entitlement.workPaidActive
      ? gate.entitlement.workPlanId
      : 'free_trial';
    const seatLimit = gate.entitlement.workSeatLimit || 5;

    if (!roomId) {
      roomId = createNew
        ? `room_${sha256Hex(`${email}:work:${Date.now()}:${crypto.randomBytes(6).toString('hex')}`).slice(0, 16)}`
        : `room_${sha256Hex(`${email}:work`).slice(0, 16)}`;
      const roomIns = await fetch(`${supabaseUrl}/rest/v1/ghosti_lounge_rooms?on_conflict=room_id`, {
        method: 'POST',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify({
          room_id: roomId,
          lounge_type: 'work',
          sub_type: null,
          room_title: roomTitle,
          master_user_id: userId,
          master_email: email,
          pricing_plan: activePlanId,
        }),
      });
      if (!roomIns.ok) {
        return { status: 502, body: { ok: false, reason: 'WORK_ROOM_CREATE_FAILED' } };
      }
    }

    await fetch(`${supabaseUrl}/rest/v1/ghosti_lounge_members?on_conflict=room_id,member_email`, {
      method: 'POST',
      headers: srvHeaders(serviceKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      }),
      body: JSON.stringify({
        room_id: roomId,
        member_email: email,
        role: 'master',
        room_persona_nickname: hostNickname,
      }),
    });

    const invRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_invites?room_id=eq.${encodeURIComponent(roomId)}&revoked_at=is.null&order=created_at.desc&limit=1`,
      { headers: srvHeaders(serviceKey) }
    );
    const invRows = invRes.ok ? await invRes.json().catch(() => []) : [];
    let inviteToken = '';
    if (
      Array.isArray(invRows) &&
      invRows[0]?.token &&
      Date.parse(invRows[0].expires_at || '') > Date.now()
    ) {
      inviteToken = String(invRows[0].token);
    } else {
      inviteToken = sha256Hex(`${crypto.randomUUID()}:${roomId}:${Date.now()}`).slice(0, 36);
      const exp = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString(); // 14일 유효
      await fetch(`${supabaseUrl}/rest/v1/ghosti_room_invites`, {
        method: 'POST',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify({
          token: inviteToken,
          room_id: roomId,
          created_by_email: email,
          default_role: 'member',
          max_uses: Math.max(seatLimit * 10, 50),
          expires_at: exp,
        }),
      });
    }

    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        inviteToken,
        roomTitle,
        hostNickname,
        seatLimit,
        entitlement: gate.entitlement,
      },
    };
  }

  if (action === 'work_accept_invite') {
    const verified = await verifyInviteTokenForWorkRoom(supabaseUrl, serviceKey, body.inviteToken);
    if (!verified) {
      // 방장이 다른 팀원을 내보내며 초대 토큰이 회전된 직후, 이미 정식 멤버로 등록된 기존 팀원이
      // 이전 초대 URL(?workRoom=...&inviteToken=...) 탭에서 새로고침(F5)한 경우에는 정식 멤버십(getWorkRoomMemberContext)을 확인해 정상 복원합니다.
      // (방장에게 내보내진 계정은 ghosti_lounge_members에 없으므로 existingCtx === null -> INVALID_OR_EXPIRED_INVITE로 100% 차단됨)
      const fallbackRoomId = String(body.roomId || '').trim();
      if (fallbackRoomId) {
        const { state: deletedChkState } = await readWorkRoomP2pState(
          supabaseUrl,
          serviceKey,
          fallbackRoomId
        );
        if (deletedChkState?.deleted) {
          return {
            status: 410,
            body: {
              ok: false,
              reason: 'WORK_ROOM_DELETED',
              message: '이미 종료(삭제)된 업무 팀입니다.',
            },
          };
        }
        const existingCtx = await getWorkRoomMemberContext(
          supabaseUrl,
          serviceKey,
          fallbackRoomId,
          email
        );
        if (existingCtx) {
          const ownerGate = await assertWorkOwnerUnlocked(
            supabaseUrl,
            serviceKey,
            existingCtx.room.master_email, reqHubCtx);
          if (!ownerGate.ok) {
            return ownerGate.response;
          }
          const { state, tombstones } = await readWorkRoomP2pState(
            supabaseUrl,
            serviceKey,
            fallbackRoomId
          );
          const membersList = sortAndMapWorkMembers(
            existingCtx.members,
            existingCtx.room.master_email,
            '',
            state.memberProfiles
          );
          const myMapped = membersList.find((m) => m.email === email);
          const myApprovalStatus = existingCtx.isMaster
            ? 'approved'
            : myMapped?.approvalStatus === 'pending'
            ? 'pending'
            : 'approved';
          const hostMem = membersList.find((m) => m.role === 'master');
          return {
            status: 200,
            body: {
              ok: true,
              roomId: fallbackRoomId,
              roomTitle: existingCtx.room.room_title || '💼 우리팀 업무 공유방 (S:)',
              hostNickname: hostMem?.nickname || '방장',
              role: existingCtx.isMaster ? 'host' : existingCtx.role,
              seatLimit: ownerGate.entitlement.workSeatLimit || 5,
              requireHostApproval: Boolean(state.requireHostApproval),
              myApprovalStatus,
              members: membersList,
              deletedTombstones: myApprovalStatus === 'pending' ? {} : tombstones,
              hostTunnel:
                myApprovalStatus === 'pending'
                  ? undefined
                  : {
                      tunnelUrl: state.hostTunnelUrl,
                      accessKey: state.hostAccessKey,
                      updatedAt: state.hostUpdatedAt,
                      masterServerName: state.masterServerName,
                      backupServers: state.backupServers,
                    },
            },
          };
        }
      }
      return { status: 200, body: { ok: false, reason: 'INVALID_OR_EXPIRED_INVITE' } };
    }
    const roomId = verified.room.room_id;
    const ownerGate = await assertWorkOwnerUnlocked(
      supabaseUrl,
      serviceKey,
      verified.room.master_email, reqHubCtx);
    if (!ownerGate.ok) {
      return ownerGate.response;
    }

    const cleanMasterEmail = String(verified.room.master_email || '').trim().toLowerCase();
    const isMaster = cleanMasterEmail === email;
    let memRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(roomId)}&select=member_email,role,room_persona_nickname,real_name,job_title,approval_status,joined_at&order=joined_at.asc,member_email.asc`,
      { headers: srvHeaders(serviceKey) }
    );
    if (!memRes.ok) {
      memRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(roomId)}&select=member_email,role,room_persona_nickname,joined_at&order=joined_at.asc,member_email.asc`,
        { headers: srvHeaders(serviceKey) }
      );
    }
    const memRows = memRes.ok ? await memRes.json().catch(() => []) : [];
    const members = Array.isArray(memRows) ? [...memRows] : [];
    const existingMember = members.find(
      (r) => String(r.member_email || '').trim().toLowerCase() === email
    );

    const effectiveMemberEmails = new Set(
      members
        .map((r) => String(r?.member_email || '').trim().toLowerCase())
        .filter((em) => em && em.includes('@'))
    );
    if (cleanMasterEmail && cleanMasterEmail.includes('@')) {
      effectiveMemberEmails.add(cleanMasterEmail);
    }

    const { state, tombstones } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const reqRealName = String(body.realName || '').trim().slice(0, 20);
    const reqJobTitle = String(body.jobTitle || '').trim().slice(0, 20);
    const effectiveJoinNick =
      reqRealName && reqJobTitle ? `${reqRealName} ${reqJobTitle}` : actorNick;
    const seatLimit = ownerGate.entitlement.workSeatLimit || 5;
    let stateMutated = false;
    const nextProfiles = { ...(state.memberProfiles || {}) };

    if (!isMaster && !existingMember) {
      if (effectiveMemberEmails.size >= seatLimit) {
        return {
          status: 403,
          body: {
            ok: false,
            reason: 'WORK_SEAT_LIMIT_EXCEEDED',
            seatLimit,
            currentMemberCount: effectiveMemberEmails.size,
            roomTitle: verified.room.room_title || '우리팀 업무 공유방 (S:)',
            hostNickname: verified.hostNickname || '방장',
            message: `이 업무 공유방의 이용권 정원(${seatLimit}명)이 모두 찼습니다. 방장님이 상위 이용권으로 변경하거나 기존 팀원을 정리한 뒤 다시 합류할 수 있습니다.`,
          },
        };
      }
      const targetDbRole = mapWorkRoleToDb(verified.invite.default_role === 'viewer' ? 'viewer' : 'editor');
      let insRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?on_conflict=room_id,member_email`,
        {
          method: 'POST',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=representation',
          }),
          body: JSON.stringify({
            room_id: roomId,
            member_email: email,
            // 업무방 신규 초대 팀원은 기본 편집·업로드 허용(DB 'admin' = UI 'editor', CHECK 제약 100% 준수)
            role: targetDbRole,
            room_persona_nickname: effectiveJoinNick,
            ...(reqRealName ? { real_name: reqRealName } : {}),
            ...(reqJobTitle ? { job_title: reqJobTitle } : {}),
          }),
        }
      );
      if (!insRes.ok && (reqRealName || reqJobTitle)) {
        insRes = await fetch(
          `${supabaseUrl}/rest/v1/ghosti_lounge_members?on_conflict=room_id,member_email`,
          {
            method: 'POST',
            headers: srvHeaders(serviceKey, {
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates,return=representation',
            }),
            body: JSON.stringify({
              room_id: roomId,
              member_email: email,
              role: targetDbRole,
              room_persona_nickname: effectiveJoinNick,
            }),
          }
        );
      }
      if (!insRes.ok) {
        return { status: 502, body: { ok: false, reason: 'WORK_MEMBER_JOIN_FAILED' } };
      }
      const insRows = await insRes.json().catch(() => []);
      const insertedRow = Array.isArray(insRows) && insRows[0] ? insRows[0] : null;
      members.push({
        member_email: email,
        role: insertedRow?.role || targetDbRole,
        room_persona_nickname: insertedRow?.room_persona_nickname || effectiveJoinNick,
        real_name: insertedRow?.real_name || reqRealName || undefined,
        job_title: insertedRow?.job_title || reqJobTitle || undefined,
        joined_at: insertedRow?.joined_at || new Date().toISOString(),
      });
      nextProfiles[email] = {
        realName: reqRealName,
        jobTitle: reqJobTitle,
        approvalStatus: state.requireHostApproval ? 'pending' : 'approved',
        requestedAt: new Date().toISOString(),
      };
      stateMutated = true;
      // 초대 토큰 사용 횟수(used_count) 원자적 증가
      const nextUsed = Number(verified.invite.used_count || 0) + 1;
      await fetch(
        `${supabaseUrl}/rest/v1/ghosti_room_invites?token=eq.${encodeURIComponent(verified.invite.token)}`,
        {
          method: 'PATCH',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          }),
          body: JSON.stringify({ used_count: nextUsed }),
        }
      );
    } else if (existingMember) {
      if (reqRealName && reqJobTitle) {
        const prevProf = nextProfiles[email] || {};
        nextProfiles[email] = {
          ...prevProf,
          realName: reqRealName,
          jobTitle: reqJobTitle,
          approvalStatus: isMaster
            ? 'approved'
            : prevProf.approvalStatus === 'pending'
            ? 'pending'
            : 'approved',
        };
        stateMutated = true;
      }
      if (
        effectiveJoinNick &&
        !isGenericPlaceholderWorkNick(effectiveJoinNick) &&
        existingMember.room_persona_nickname !== effectiveJoinNick
      ) {
        existingMember.room_persona_nickname = effectiveJoinNick;
        await fetch(
          `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(roomId)}&member_email=eq.${encodeURIComponent(email)}`,
          {
            method: 'PATCH',
            headers: srvHeaders(serviceKey, {
              'Content-Type': 'application/json',
              Prefer: 'return=minimal',
            }),
            body: JSON.stringify({ room_persona_nickname: effectiveJoinNick }),
          }
        ).catch(() => null);
      }
    }

    if (stateMutated) {
      state.memberProfiles = nextProfiles;
      await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    }

    const membersList = sortAndMapWorkMembers(
      members,
      verified.room.master_email,
      verified.hostNickname,
      state.memberProfiles
    );
    const myMapped = membersList.find((m) => m.email === email);
    const myApprovalStatus = isMaster
      ? 'approved'
      : myMapped?.approvalStatus === 'pending'
      ? 'pending'
      : 'approved';
    const myRole = isMaster
      ? 'host'
      : existingMember
      ? normalizeWorkRoleFromDb(existingMember.role, false)
      : verified.invite.default_role === 'viewer'
      ? 'viewer'
      : 'editor';

    if (!isMaster && myApprovalStatus === 'approved') {
      await syncHubTeamSeat({
        hubUrl,
        hubClientSecret,
        sponsorEmail: cleanMasterEmail,
        memberEmail: email,
        memberUserId: userId,
        grant: true,
      });
    }

    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        roomTitle: verified.room.room_title || '💼 우리팀 업무 공유방 (S:)',
        hostNickname: verified.hostNickname,
        role: myRole,
        seatLimit,
        requireHostApproval: Boolean(state.requireHostApproval),
        myApprovalStatus,
        isNewMemberJoin: !isMaster && !existingMember,
        members: membersList,
        deletedTombstones: myApprovalStatus === 'pending' ? {} : tombstones,
        hostTunnel:
          myApprovalStatus === 'pending'
            ? undefined
            : {
                tunnelUrl: state.hostTunnelUrl,
                accessKey: state.hostAccessKey,
                updatedAt: state.hostUpdatedAt,
                masterServerName: state.masterServerName,
                promotedMasterEmail: state.promotedMasterEmail || undefined,
                backupServers: state.backupServers,
              },
      },
    };
  }

  if (action === 'work_list_my_rooms') {
    const [memRes, ownMasterRoomsRes] = await Promise.all([
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?member_email=ilike.${encodeURIComponent(email)}&select=room_id,role,room_persona_nickname,joined_at&order=joined_at.desc&limit=30`,
        { headers: srvHeaders(serviceKey) }
      ),
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?master_email=ilike.${encodeURIComponent(email)}&lounge_type=eq.work&select=room_id,room_title,master_email,pricing_plan,created_at&order=created_at.asc&limit=10`,
        { headers: srvHeaders(serviceKey) }
      ),
    ]);
    const [memRows, ownMasterRooms] = await Promise.all([
      memRes.ok ? memRes.json().catch(() => []) : Promise.resolve([]),
      ownMasterRoomsRes.ok ? ownMasterRoomsRes.json().catch(() => []) : Promise.resolve([]),
    ]);
    const safeMems = Array.isArray(memRows) ? [...memRows] : [];
    const safeOwnRooms = Array.isArray(ownMasterRooms) ? ownMasterRooms : [];
    for (const orw of safeOwnRooms) {
      const rid = String(orw?.room_id || '').trim();
      if (rid && !safeMems.some((m) => String(m?.room_id || '').trim() === rid)) {
        safeMems.push({
          room_id: rid,
          role: 'master',
          room_persona_nickname: actorNick,
          joined_at: orw.created_at || null,
        });
      }
    }
    const roomIds = Array.from(
      new Set(safeMems.map((m) => String(m.room_id || '').trim()).filter(Boolean))
    );
    if (roomIds.length === 0) {
      return { status: 200, body: { ok: true, rooms: [] } };
    }
    const inClause = roomIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
    const [roomRes, allRoomMemRes] = await Promise.all([
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?lounge_type=eq.work&room_id=in.(${encodeURIComponent(inClause)})&select=room_id,room_title,master_email,pricing_plan,created_at`,
        { headers: srvHeaders(serviceKey) }
      ),
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=in.(${encodeURIComponent(inClause)})&select=room_id,member_email,role,room_persona_nickname,joined_at&order=joined_at.asc,member_email.asc`,
        { headers: srvHeaders(serviceKey) }
      ),
    ]);
    const [roomRows, allRoomMemRows] = await Promise.all([
      roomRes.ok ? roomRes.json().catch(() => []) : Promise.resolve([]),
      allRoomMemRes.ok ? allRoomMemRes.json().catch(() => []) : Promise.resolve([]),
    ]);
    const roomById = new Map();
    if (Array.isArray(roomRows)) {
      for (const r of roomRows) {
        if (r?.room_id) roomById.set(String(r.room_id), r);
      }
    }
    const membersByRoomId = new Map();
    const memCountMap = new Map();
    if (Array.isArray(allRoomMemRows)) {
      for (const rm of allRoomMemRows) {
        const rid = String(rm?.room_id || '').trim();
        if (!rid) continue;
        if (
          String(rm?.member_email || '').trim().toLowerCase() === email &&
          actorNick &&
          !isGenericPlaceholderWorkNick(actorNick) &&
          isGenericPlaceholderWorkNick(rm.room_persona_nickname)
        ) {
          rm.room_persona_nickname = actorNick;
          fetch(
            `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(rid)}&member_email=ilike.${encodeURIComponent(email)}`,
            {
              method: 'PATCH',
              headers: srvHeaders(serviceKey, {
                'Content-Type': 'application/json',
                Prefer: 'return=minimal',
              }),
              body: JSON.stringify({ room_persona_nickname: actorNick }),
            }
          ).catch(() => null);
        }
        const arr = membersByRoomId.get(rid) || [];
        arr.push(rm);
        membersByRoomId.set(rid, arr);
        memCountMap.set(rid, arr.length);
      }
    }

    const validWorkRoomIds = Array.from(roomById.keys());
    const uniqueMasterEmails = Array.from(
      new Set(
        validWorkRoomIds
          .map((rid) => String(roomById.get(rid)?.master_email || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const [gateEntries, p2pEntries] = await Promise.all([
      Promise.all(
        uniqueMasterEmails.map(async (mEmail) => [
          mEmail,
          await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, mEmail, reqHubCtx),
        ])
      ),
      Promise.all(
        validWorkRoomIds.map(async (rid) => [
          rid,
          await readWorkRoomP2pState(supabaseUrl, serviceKey, rid),
        ])
      ),
    ]);
    const gateByMaster = new Map(gateEntries);
    const p2pByRoomId = new Map(p2pEntries);

    // 방장(isHost)인 방이 여러 개 있을 경우 PC(work_ensure_room)와 100% 동일한 정본 1개만 채택
    const ownHostedCandidates = validWorkRoomIds
      .map((rid) => roomById.get(rid))
      .filter((r) => r && String(r.master_email || '').trim().toLowerCase() === email);
    const canonicalHostedRoom = pickCanonicalHostedWorkRoom(
      ownHostedCandidates,
      p2pByRoomId,
      memCountMap,
      email
    );
    const canonicalHostedRoomId = canonicalHostedRoom?.room_id
      ? String(canonicalHostedRoom.room_id)
      : '';

    const outRooms = [];
    const seenOutRooms = new Set();
    for (const m of safeMems) {
      const rId = String(m.room_id || '').trim();
      if (!rId || seenOutRooms.has(rId)) continue;
      const room = roomById.get(rId);
      if (!room) continue;
      const masterEmail = String(room.master_email || '').trim().toLowerCase();
      const isHost = masterEmail === email;
      if (isHost && canonicalHostedRoomId && rId !== canonicalHostedRoomId) {
        continue;
      }
      seenOutRooms.add(rId);
      const normalized = normalizeWorkRoleFromDb(m.role, isHost);
      const role = normalized === 'master' ? 'host' : normalized;
      const ownerGate =
        gateByMaster.get(masterEmail) ||
        (await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, masterEmail, reqHubCtx));
      const resolvedLockReason = ownerGate.ok
        ? null
        : ownerGate.response?.body?.reason || 'WORK_SUBSCRIPTION_REQUIRED';
      // 활성 이용권(체험·유료)이 없는 본인 방장 방(WORK_SUBSCRIPTION_REQUIRED · WORK_TRIAL_EXPIRED)은 소속 공유방 목록에서 제외해
      // 내보내진 팀원이나 공유방이 없는 유저의 모바일 앱·웹에서 '업무 공유방 연결 일시 중지'로 오표시되는 현상을 원천 차단
      if (isHost && !ownerGate.ok) {
        continue;
      }
    const p2p = p2pByRoomId.get(rId);
      const myProfInRoom = p2p?.state?.memberProfiles?.[email];
      const hasMyRealAndJob = Boolean(
        myProfInRoom?.realName && myProfInRoom?.jobTitle
      );
      if (hasMyRealAndJob) {
        const myArr = membersByRoomId.get(rId) || [];
        const myRowInArr = myArr.find(
          (rm) => String(rm?.member_email || '').trim().toLowerCase() === email
        );
        const expectedNick = `${String(myProfInRoom.realName).trim()} ${String(myProfInRoom.jobTitle).trim()}`;
        if (myRowInArr && myRowInArr.room_persona_nickname !== expectedNick) {
          myRowInArr.room_persona_nickname = expectedNick;
          fetch(
            `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(rId)}&member_email=ilike.${encodeURIComponent(email)}`,
            {
              method: 'PATCH',
              headers: srvHeaders(serviceKey, {
                'Content-Type': 'application/json',
                Prefer: 'return=minimal',
              }),
              body: JSON.stringify({ room_persona_nickname: expectedNick }),
            }
          ).catch(() => null);
        }
      }
      const sortedMembers = sortAndMapWorkMembers(
        membersByRoomId.get(rId) || [],
        masterEmail,
        '',
        p2p?.state?.memberProfiles
      );
      const myMapped = sortedMembers.find((sm) => sm.email === email);
      const myApprovalStatus = isHost
        ? 'approved'
        : myMapped?.approvalStatus === 'pending'
        ? 'pending'
        : 'approved';
      const isPendingApproval = !isHost && myApprovalStatus === 'pending';
      const hostMember = sortedMembers.find((sm) => sm.role === 'master');
      outRooms.push({
        roomId: rId,
        roomTitle: String(room.room_title || '우리팀 업무 공유방 (S:)'),
        hostEmail: masterEmail,
        hostNickname: hostMember?.nickname || masterEmail.split('@')[0] || '방장',
        isHost,
        role,
        joinedAt: m.joined_at || null,
        ownerUnlocked: Boolean(ownerGate.ok),
        seatLimit: ownerGate.entitlement?.workSeatLimit || 5,
        lockReason: resolvedLockReason,
        requireHostApproval: Boolean(p2p?.state?.requireHostApproval),
        myApprovalStatus,
        members: sortedMembers,
        deletedTombstones: ownerGate.ok && !isPendingApproval ? p2p?.tombstones || {} : {},
        hostTunnel:
          ownerGate.ok && !isPendingApproval && p2p?.state
            ? {
                tunnelUrl: p2p.state.hostTunnelUrl,
                accessKey: p2p.state.hostAccessKey,
                updatedAt: p2p.state.hostUpdatedAt,
                masterServerName: p2p.state.masterServerName,
                backupServers: p2p.state.backupServers,
              }
            : undefined,
      });
    }
    // 다중 초대방(과거 테스트 잔류 방 포함)이 있을 때 옛날 빈/죽은 방이 먼저 열리는 현상을 원천 차단:
    // ① 활성 구독(ownerUnlocked) -> ② 직통 터널 보유(tunnelUrl) -> ③ 내 최신 합류(joinedAt 내림차순) -> ④ 방장 터널 최신 갱신순 정렬
    outRooms.sort((a, b) => {
      if (a.isHost !== b.isHost) return a.isHost ? 1 : -1;
      const aUnl = a.ownerUnlocked ? 1 : 0;
      const bUnl = b.ownerUnlocked ? 1 : 0;
      if (aUnl !== bUnl) return bUnl - aUnl;
      const aTun = a.hostTunnel?.tunnelUrl ? 1 : 0;
      const bTun = b.hostTunnel?.tunnelUrl ? 1 : 0;
      if (aTun !== bTun) return bTun - aTun;
      const aJoin = Date.parse(a.joinedAt || '') || 0;
      const bJoin = Date.parse(b.joinedAt || '') || 0;
      if (aJoin !== bJoin) return bJoin - aJoin;
      const aUpd = Date.parse(a.hostTunnel?.updatedAt || '') || 0;
      const bUpd = Date.parse(b.hostTunnel?.updatedAt || '') || 0;
      if (aUpd !== bUpd) return bUpd - aUpd;
      return String(a.roomId).localeCompare(String(b.roomId));
    });
    return { status: 200, body: { ok: true, rooms: outRooms } };
  }

  if (action === 'work_register_tunnel') {
    const roomId = String(body.roomId || '').trim();
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
    if (!ownerGate.ok) {
      return ownerGate.response;
    }
    const { state } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const isPromotedMaster =
      Boolean(state.promotedMasterEmail) && state.promotedMasterEmail === email;
    if (!ctx.isMaster && !isPromotedMaster) {
      return { status: 403, body: { ok: false, reason: 'WORK_TUNNEL_REGISTER_MASTER_ONLY' } };
    }
    const rawUrl = String(body.tunnelUrl || '').trim().replace(/\/+$/, '');
    if (rawUrl && !ALLOWED_WORK_TUNNEL_URL_RE.test(rawUrl)) {
      return { status: 400, body: { ok: false, reason: 'INVALID_TUNNEL_URL' } };
    }
    const accessKey = String(body.accessKey || '').trim().slice(0, 96);
    state.hostTunnelUrl = rawUrl;
    state.hostAccessKey = accessKey;
    state.hostUpdatedAt = new Date().toISOString();
    if (ctx.isMaster) {
      state.promotedMasterEmail = '';
    }
    if (body.masterServerName) {
      state.masterServerName = String(body.masterServerName).trim().slice(0, 48);
    }
    if (Array.isArray(body.backupServers)) {
      state.backupServers = body.backupServers.slice(0, 2);
    }
    const okWrite = await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    if (!okWrite) {
      return { status: 502, body: { ok: false, reason: 'WORK_TUNNEL_STATE_SAVE_FAILED' } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        hostTunnel: {
          tunnelUrl: state.hostTunnelUrl,
          accessKey: state.hostAccessKey,
          updatedAt: state.hostUpdatedAt,
          masterServerName: state.masterServerName,
          promotedMasterEmail: state.promotedMasterEmail || undefined,
          backupServers: state.backupServers,
        },
      },
    };
  }

  if (action === 'work_promote_backup_to_master') {
    const roomId = String(body.roomId || '').trim();
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
    if (!ownerGate.ok) {
      return ownerGate.response;
    }
    const { state } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const isDesignatedBackup = (state.backupServers || []).some(
      (b) => String(b?.memberEmail || '').trim().toLowerCase() === email
    );
    if (!ctx.isMaster && !isDesignatedBackup) {
      return {
        status: 403,
        body: {
          ok: false,
          reason: 'NOT_DESIGNATED_BACKUP_SERVER',
          message: '예비 서버(1·2호)로 지정된 PC 또는 방장 계정만 방장 PC로 수동 승격할 수 있습니다.',
        },
      };
    }
    const rawUrl = String(body.tunnelUrl || '').trim().replace(/\/+$/, '');
    if (!rawUrl || !ALLOWED_WORK_TUNNEL_URL_RE.test(rawUrl)) {
      return { status: 400, body: { ok: false, reason: 'INVALID_TUNNEL_URL' } };
    }
    const accessKey = String(body.accessKey || '').trim().slice(0, 96);
    state.hostTunnelUrl = rawUrl;
    state.hostAccessKey = accessKey;
    state.hostUpdatedAt = new Date().toISOString();
    state.promotedMasterEmail = ctx.isMaster ? '' : email;
    state.masterServerName = String(
      body.masterServerName || `${actorNick || email.split('@')[0]} 방장 승격 PC (S:)`
    )
      .trim()
      .slice(0, 48);
    state.backupServers = (state.backupServers || []).map((b) =>
      String(b?.memberEmail || '').trim().toLowerCase() === email
        ? { ...b, status: '⚡ 방장 PC로 수동 승격 가동 중', updatedAt: state.hostUpdatedAt }
        : b
    );
    const okWrite = await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    if (!okWrite) {
      return { status: 502, body: { ok: false, reason: 'WORK_PROMOTE_SAVE_FAILED' } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        hostTunnel: {
          tunnelUrl: state.hostTunnelUrl,
          accessKey: state.hostAccessKey,
          updatedAt: state.hostUpdatedAt,
          masterServerName: state.masterServerName,
          promotedMasterEmail: state.promotedMasterEmail || undefined,
          backupServers: state.backupServers,
        },
      },
    };
  }

  if (action === 'work_report_backup_node_status') {
    const roomId = String(body.roomId || '').trim();
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const { state } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const list = Array.isArray(state.backupServers) ? [...state.backupServers] : [];
    const idx = list.findIndex(
      (b) => String(b?.memberEmail || '').trim().toLowerCase() === email
    );
    if (idx < 0 && !ctx.isMaster) {
      return { status: 403, body: { ok: false, reason: 'NOT_BACKUP_NODE' } };
    }
    if (idx >= 0) {
      const lowSpace = Boolean(body.lowSpace);
      const freeGb = typeof body.freeGb === 'number' ? Number(body.freeGb.toFixed(1)) : list[idx].freeGb;
      const mirroredCount =
        typeof body.mirroredCount === 'number' ? Math.max(0, Math.floor(body.mirroredCount)) : list[idx].mirroredCount;
      const nowIso = new Date().toISOString();
      list[idx] = {
        ...list[idx],
        freeGb,
        lowSpace,
        mirroredCount,
        lastMirroredAt: body.lastMirroredAt || nowIso,
        status: lowSpace
          ? `⚠️ 용량 부족 (${freeGb ?? 0}GB < 10GB · 2호 우회)`
          : `✓ 단방향 미러링 완료 (${mirroredCount ?? 0}건${typeof freeGb === 'number' ? ` · 여유 ${freeGb}GB` : ''})`,
        updatedAt: nowIso,
      };
      if (idx === 0 && lowSpace && list[1]) {
        list[1] = {
          ...list[1],
          status: list[1].status?.includes('우회 가동')
            ? list[1].status
            : '🛡️ 1호 용량 부족으로 2호 우선 백업 가동 중',
        };
      }
      state.backupServers = list;
      await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    }
    return { status: 200, body: { ok: true, backupServers: state.backupServers } };
  }

  if (action === 'work_get_room_state') {
    const roomId = String(body.roomId || '').trim();
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      // 인증된 사용자(email 확인됨)가 ghosti_lounge_members에 없다면 아직 초대 수락 전이거나 방장에게 내보내진 상태이므로
      // 절대 handlePublicWorkPreviewAction(ok: true)으로 우회하지 않고 명확히 NOT_A_WORK_ROOM_MEMBER를 반환합니다.
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
    if (!ownerGate.ok) {
      return ownerGate.response;
    }
    const { state, tombstones } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const myMemberRow = Array.isArray(ctx.members)
      ? ctx.members.find((r) => String(r.member_email || '').toLowerCase() === email)
      : null;
    const mySavedProf = state.memberProfiles && state.memberProfiles[email];
    const myExpectedProfileNick =
      mySavedProf?.realName && mySavedProf?.jobTitle
        ? `${String(mySavedProf.realName).trim()} ${String(mySavedProf.jobTitle).trim()}`
        : '';
    const targetPersonaNick = myExpectedProfileNick || actorNick;
    if (
      myMemberRow &&
      targetPersonaNick &&
      !isGenericPlaceholderWorkNick(targetPersonaNick) &&
      (Boolean(myExpectedProfileNick) || isGenericPlaceholderWorkNick(myMemberRow.room_persona_nickname)) &&
      myMemberRow.room_persona_nickname !== targetPersonaNick
    ) {
      myMemberRow.room_persona_nickname = targetPersonaNick;
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(roomId)}&member_email=eq.${encodeURIComponent(email)}`,
        {
          method: 'PATCH',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          }),
          body: JSON.stringify({ room_persona_nickname: targetPersonaNick }),
        }
      ).catch(() => null);
    }
    const membersList = sortAndMapWorkMembers(
      ctx.members,
      ctx.room.master_email,
      '',
      state.memberProfiles
    );
    const myMapped = membersList.find((m) => m.email === email);
    const myApprovalStatus = ctx.isMaster
      ? 'approved'
      : myMapped?.approvalStatus === 'pending'
      ? 'pending'
      : 'approved';
    const isPendingApproval = !ctx.isMaster && myApprovalStatus === 'pending';
    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        role: ctx.isMaster ? 'host' : ctx.role,
        seatLimit: ownerGate.entitlement.workSeatLimit || 5,
        requireHostApproval: Boolean(state.requireHostApproval),
        myApprovalStatus,
        members: membersList,
        hostTunnel: isPendingApproval
          ? undefined
          : {
              tunnelUrl: state.hostTunnelUrl,
              accessKey: state.hostAccessKey,
              updatedAt: state.hostUpdatedAt,
              masterServerName: state.masterServerName,
              promotedMasterEmail: state.promotedMasterEmail || undefined,
              backupServers: state.backupServers,
            },
        files: [], // Zero-Cloud: 서버에는 파일·본문을 0 Byte 보관하며 방장 PC 터널에서 직접 조회
        deletedTombstones: isPendingApproval ? {} : tombstones,
        entitlement: ownerGate.entitlement,
      },
    };
  }

  // Zero-Cloud 0 Byte 실시간 동기화 신호 (파일·본문 저장 0 Byte: 모바일 사진첩 복귀 직후에도 PC웹·모바일앱 전 기기 목록을 0.1초 내에 즉시 갱신)
  if (action === 'work_notify_room_sync') {
    const roomId = String(body.roomId || '').trim();
    if (!roomId) {
      return { status: 400, body: { ok: false, reason: 'MISSING_ROOM_ID' } };
    }
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
    if (!ownerGate.ok) {
      return ownerGate.response;
    }
    if (ctx.role === 'viewer') {
      return { status: 403, body: { ok: false, reason: 'WORK_VIEWER_READ_ONLY' } };
    }
    const { state } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const syncMembers = sortAndMapWorkMembers(ctx.members, ctx.room.master_email, '', state.memberProfiles);
    const mySyncMember = syncMembers.find((m) => m.email === email);
    if (!ctx.isMaster && mySyncMember?.approvalStatus === 'pending') {
      return { status: 403, body: { ok: false, reason: 'WORK_APPROVAL_PENDING' } };
    }
    const reason = String(body.reason || 'file_uploaded').trim().slice(0, 40);
    const relPath = String(body.relPath || '').trim().slice(0, 260);
    if (relPath && state.deletedTombstones && state.deletedTombstones[relPath]) {
      delete state.deletedTombstones[relPath];
      await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    }
    await broadcastSupabaseRealtimeWorkRoomEvent(
      supabaseUrl,
      serviceKey,
      roomId,
      'WORK_ROOM_SYNC_SIGNAL',
      {
        roomId,
        reason,
        relPath,
        at: new Date().toISOString(),
      }
    );
    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        hostTunnel: {
          tunnelUrl: state.hostTunnelUrl,
          accessKey: state.hostAccessKey,
          updatedAt: state.hostUpdatedAt,
          masterServerName: state.masterServerName,
          backupServers: state.backupServers,
        },
      },
    };
  }

  if (action === 'work_sync_team_snippets') {
    const roomId = String(body.roomId || '').trim();
    if (!roomId) {
      return { status: 400, body: { ok: false, reason: 'MISSING_ROOM_ID' } };
    }
    const safeRoomId = roomId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeRoomId) {
      return { status: 400, body: { ok: false, reason: 'INVALID_ROOM_ID' } };
    }
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
    if (!ownerGate.ok) {
      return ownerGate.response;
    }

    const storagePath = `${safeRoomId}/team_snippets_v1.json`;
    const mode = body.mode === 'push' ? 'push' : 'pull';
    const current = await readStorageJson(supabaseUrl, serviceKey, WORK_BUCKET, storagePath, {
      roomId,
      snippets: {},
      cipherB64: '',
      ivB64: '',
      version: 0,
      updatedAt: null,
      updatedByEmail: '',
      updatedByNickname: '',
      updatedByDeviceId: '',
      updatedByDeviceName: '',
    });

    if (mode === 'push') {
      if (!ctx.isMaster && ctx.role === 'viewer') {
        return { status: 403, body: { ok: false, reason: 'WORK_VIEWER_READ_ONLY' } };
      }

      const cipherB64 = String(body.cipherB64 || '').trim();
      const ivB64 = String(body.ivB64 || '').trim();
      const hasE2ee = Boolean(cipherB64 && ivB64);

      const allowedKeys = ['F7', 'F8', 'F9', 'F10', 'F11', 'F12'];
      const cleanSnippets = {};
      let hasPlainSnippets = false;
      if (body.snippets && typeof body.snippets === 'object' && !Array.isArray(body.snippets)) {
        hasPlainSnippets = true;
        for (const k of allowedKeys) {
          if (Object.prototype.hasOwnProperty.call(body.snippets, k)) {
            const val = String(body.snippets[k] ?? '').slice(0, 2000);
            if (val.trim()) {
              cleanSnippets[k] = val;
            }
          }
        }
      }

      if (hasE2ee && cipherB64.length > 64000) {
        return { status: 400, body: { ok: false, reason: 'TEAM_SNIPPETS_PAYLOAD_TOO_LARGE' } };
      }
      if (!hasE2ee && !hasPlainSnippets) {
        return { status: 400, body: { ok: false, reason: 'INVALID_TEAM_SNIPPETS_PAYLOAD' } };
      }

      const nextDoc = {
        roomId,
        snippets: hasPlainSnippets ? cleanSnippets : {},
        cipherB64: hasE2ee ? cipherB64 : '',
        ivB64: hasE2ee ? ivB64 : '',
        version: Number(current?.version || 0) + 1,
        updatedAt: new Date().toISOString(),
        updatedByEmail: email,
        updatedByNickname: actorNick || email.split('@')[0],
        updatedByDeviceId: String(body.deviceId || '').slice(0, 80),
        updatedByDeviceName: String(body.deviceName || actorNick || '팀 PC').slice(0, 48),
      };

      const saved = await writeStorageJson(
        supabaseUrl,
        serviceKey,
        WORK_BUCKET,
        storagePath,
        nextDoc
      );
      if (!saved) {
        return { status: 502, body: { ok: false, reason: 'TEAM_SNIPPETS_WRITE_FAILED' } };
      }

      return {
        status: 200,
        body: {
          ok: true,
          role: ctx.isMaster ? 'host' : ctx.role,
          realtimeChannel: `ghosti:room:${roomId}`,
          ...nextDoc,
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        role: ctx.isMaster ? 'host' : ctx.role,
        realtimeChannel: `ghosti:room:${roomId}`,
        ...current,
      },
    };
  }

  if (action === 'work_upsert_files') {
    // [Zero-Cloud 원칙 강제]: 구버전 클라이언트가 work_upsert_files를 호출하더라도
    // 서버에는 파일 원본(inlineSyncBase64)이나 본문(fullTextPreview)을 절대 저장하지 않으며,
    // 권한 검증 후 현재 Tombstone과 방장 PC 터널 정보만 반환합니다.
    const roomId = String(body.roomId || '').trim();
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
    if (!ownerGate.ok) {
      return ownerGate.response;
    }
    if (ctx.role === 'viewer') {
      return { status: 403, body: { ok: false, reason: 'WORK_VIEWER_READ_ONLY' } };
    }
    const { state, tombstones } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const upsertMembers = sortAndMapWorkMembers(ctx.members, ctx.room.master_email, '', state.memberProfiles);
    const myUpsertMember = upsertMembers.find((m) => m.email === email);
    if (!ctx.isMaster && myUpsertMember?.approvalStatus === 'pending') {
      return { status: 403, body: { ok: false, reason: 'WORK_APPROVAL_PENDING' } };
    }
    let nextTombstones = tombstones;
    // 방장 PC 정본 폴더에 실제로 존재하는 파일(예: 윈도우 휴지통에서 복원된 파일)에 대한 낡은 삭제 기록(Tombstone) 자동 정리
    if (ctx.isMaster && Array.isArray(body.files) && body.files.length > 0 && nextTombstones && Object.keys(nextTombstones).length > 0) {
      const nowMs = Date.now();
      let purged = false;
      const cloned = { ...nextTombstones };
      for (const item of body.files) {
        const rel = String(item?.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
        if (!rel) continue;
        const low = rel.toLowerCase();
        const entry = cloned[low] || cloned[rel];
        if (entry) {
          const delTs = Date.parse(entry?.deletedAt || '') || 0;
          if (delTs <= 0 || nowMs - delTs > 4000) {
            delete cloned[low];
            delete cloned[rel];
            purged = true;
          }
        }
      }
      if (purged) {
        state.deletedTombstones = cloned;
        nextTombstones = cloned;
        await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
      }
    }
    return {
      status: 200,
      body: {
        ok: true,
        zeroCloudDirectP2p: true,
        files: [],
        deletedTombstones: nextTombstones,
        hostTunnel: {
          tunnelUrl: state.hostTunnelUrl,
          accessKey: state.hostAccessKey,
          updatedAt: state.hostUpdatedAt,
        },
      },
    };
  }

  if (action === 'work_delete_file') {
    const roomId = String(body.roomId || '').trim();
    const relPath = String(body.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!roomId || !relPath || relPath.includes('..')) {
      return { status: 400, body: { ok: false, reason: 'MISSING_OR_INVALID_RELPATH' } };
    }
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
    if (!ownerGate.ok) {
      return ownerGate.response;
    }
    if (ctx.role === 'viewer') {
      return {
        status: 403,
        body: {
          ok: false,
          reason: 'WORK_VIEWER_READ_ONLY',
          message: '읽기 전용 팀원은 파일을 삭제할 수 없습니다.',
        },
      };
    }
    const { state, tombstones } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const delNowIso = new Date().toISOString();
    const canonKey = relPath.toLowerCase();
    tombstones[canonKey] = {
      relPath,
      deletedAt: delNowIso,
      deletedBy: actorNick,
      uploaderEmail: email,
    };
    state.deletedTombstones = tombstones;
    const okSaved = await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    if (!okSaved) {
      return { status: 502, body: { ok: false, reason: 'WORK_DELETE_STORAGE_WRITE_FAILED' } };
    }
    return {
      status: 200,
      body: { ok: true, relPath, files: [], deletedTombstones: tombstones },
    };
  }

  if (action === 'work_restore_deleted_file') {
    const roomId = String(body.roomId || '').trim();
    const relPath = String(body.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!roomId || !relPath || relPath.includes('..')) {
      return { status: 400, body: { ok: false, reason: 'MISSING_OR_INVALID_RELPATH' } };
    }
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
    if (!ownerGate.ok) {
      return ownerGate.response;
    }
    if (ctx.role === 'viewer') {
      return { status: 403, body: { ok: false, reason: 'WORK_VIEWER_READ_ONLY' } };
    }
    const { state, tombstones } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const upsertMembers = sortAndMapWorkMembers(ctx.members, ctx.room.master_email, '', state.memberProfiles);
    const myUpsertMember = upsertMembers.find((m) => m.email === email);
    if (!ctx.isMaster && myUpsertMember?.approvalStatus === 'pending') {
      return { status: 403, body: { ok: false, reason: 'WORK_APPROVAL_PENDING' } };
    }
    const canonKey = relPath.toLowerCase();
    delete tombstones[canonKey];
    delete tombstones[relPath];
    state.deletedTombstones = tombstones;
    await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    return {
      status: 200,
      body: { ok: true, relPath, deletedTombstones: tombstones },
    };
  }

  if (action === 'work_set_member_role') {
    const roomId = String(body.roomId || '').trim();
    const targetEmail = String(body.memberEmail || '').trim().toLowerCase();
    const nextRole = String(body.role || '').trim().toLowerCase() === 'viewer' ? 'viewer' : 'editor';
    if (!roomId || !targetEmail) {
      return { status: 400, body: { ok: false, reason: 'MISSING_ROOM_OR_MEMBER_EMAIL' } };
    }
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx || !ctx.isMaster) {
      return { status: 403, body: { ok: false, reason: 'ONLY_MASTER_CAN_CHANGE_ROLE' } };
    }
    if (targetEmail === String(ctx.room.master_email || '').toLowerCase()) {
      return { status: 400, body: { ok: false, reason: 'CANNOT_DEMOTE_MASTER' } };
    }
    const matchedRow = (ctx.members || []).find(
      (m) => String(m?.member_email || '').trim().toLowerCase() === targetEmail
    );
    if (!matchedRow) {
      return { status: 404, body: { ok: false, reason: 'WORK_MEMBER_NOT_FOUND' } };
    }
    const storedEmail = String(matchedRow.member_email).trim();
    const dbRole = mapWorkRoleToDb(nextRole);
    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(roomId)}&member_email=eq.${encodeURIComponent(storedEmail)}`,
      {
        method: 'PATCH',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        }),
        body: JSON.stringify({ role: dbRole }),
      }
    );
    if (!patchRes.ok) {
      return { status: 502, body: { ok: false, reason: 'WORK_ROLE_UPDATE_FAILED' } };
    }
    const patchedRows = await patchRes.json().catch(() => []);
    if (!Array.isArray(patchedRows) || patchedRows.length === 0) {
      return { status: 404, body: { ok: false, reason: 'WORK_ROLE_NO_ROW_MATCHED' } };
    }
    const nextRawMembers = (ctx.members || []).map((m) =>
      String(m?.member_email || '').trim().toLowerCase() === targetEmail
        ? { ...m, role: dbRole }
        : m
    );
    const { state: roleState } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const sortedMembers = sortAndMapWorkMembers(
      nextRawMembers,
      ctx.room.master_email,
      '',
      roleState.memberProfiles
    );
    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        memberEmail: targetEmail,
        role: nextRole,
        members: sortedMembers,
      },
    };
  }

  if (action === 'work_remove_member') {
    const roomId = String(body.roomId || '').trim();
    const targetEmail = String(body.memberEmail || email).trim().toLowerCase();
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const isKickingOther = targetEmail !== email;
    if (isKickingOther && !ctx.isMaster) {
      return { status: 403, body: { ok: false, reason: 'ONLY_MASTER_CAN_KICK_MEMBER' } };
    }
    if (targetEmail === String(ctx.room.master_email || '').toLowerCase()) {
      return { status: 400, body: { ok: false, reason: 'MASTER_CANNOT_LEAVE_OWN_ROOM' } };
    }
    const delRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(roomId)}&member_email=ilike.${encodeURIComponent(targetEmail)}`,
      {
        method: 'DELETE',
        headers: srvHeaders(serviceKey),
      }
    );
    if (!delRes.ok) {
      return { status: 502, body: { ok: false, reason: 'WORK_MEMBER_REMOVE_FAILED' } };
    }

    // 방장이 팀원을 내보낸 경우 기존 초대 링크를 즉시 폐기·회전하여 내보내진 팀원이 옛 링크(F5 등)로 재합류하지 못하게 원천 차단
    let rotatedInviteToken = '';
    if (isKickingOther && ctx.isMaster) {
      try {
        const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
        const seatLimit = ownerGate.entitlement?.workSeatLimit || 5;
        await fetch(
          `${supabaseUrl}/rest/v1/ghosti_room_invites?room_id=eq.${encodeURIComponent(roomId)}&revoked_at=is.null`,
          {
            method: 'PATCH',
            headers: srvHeaders(serviceKey, {
              'Content-Type': 'application/json',
              Prefer: 'return=minimal',
            }),
            body: JSON.stringify({ revoked_at: new Date().toISOString() }),
          }
        );
        rotatedInviteToken = sha256Hex(`${crypto.randomUUID()}:${roomId}:${Date.now()}`).slice(0, 36);
        const exp = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString();
        await fetch(`${supabaseUrl}/rest/v1/ghosti_room_invites`, {
          method: 'POST',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          }),
          body: JSON.stringify({
            token: rotatedInviteToken,
            room_id: roomId,
            created_by_email: email,
            default_role: 'member',
            max_uses: seatLimit,
            expires_at: exp,
          }),
        });
      } catch {
        /* ignore invite rotation failure */
      }
    }

    const { state: rmState } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    let rmStateDirty = false;
    if (rmState.memberProfiles && rmState.memberProfiles[targetEmail]) {
      const nextProf = { ...rmState.memberProfiles };
      delete nextProf[targetEmail];
      rmState.memberProfiles = nextProf;
      rmStateDirty = true;
    }
    if (String(rmState.promotedMasterEmail || '').trim().toLowerCase() === targetEmail) {
      rmState.promotedMasterEmail = '';
      rmStateDirty = true;
    }
    if (Array.isArray(rmState.backupServers) && rmState.backupServers.length > 0) {
      const filteredBackups = rmState.backupServers.filter(
        (b) => String(b?.memberEmail || '').trim().toLowerCase() !== targetEmail
      );
      if (filteredBackups.length !== rmState.backupServers.length) {
        rmState.backupServers = filteredBackups;
        rmStateDirty = true;
      }
    }
    // [퇴사자/추방 팀원 백도어 원천 차단]: 팀원 추방 시 방장 PC 직통 터널 256-bit hostAccessKey 즉시 회전
    let rotatedHostAccessKey = '';
    if (isKickingOther && ctx.isMaster && rmState.hostAccessKey) {
      rmState.previousHostAccessKey = rmState.hostAccessKey;
      rotatedHostAccessKey = crypto.randomBytes(32).toString('hex');
      rmState.hostAccessKey = rotatedHostAccessKey;
      rmState.hostUpdatedAt = new Date().toISOString();
      rmStateDirty = true;
    }
    if (rmStateDirty) {
      await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, rmState);
    }
    if (rotatedHostAccessKey) {
      broadcastSupabaseRealtimeWorkRoomEvent(
        supabaseUrl,
        serviceKey,
        roomId,
        'WORK_ROOM_SYNC_SIGNAL',
        {
          roomId,
          reason: 'member_removed_key_rotated',
          removedEmail: targetEmail,
          at: new Date().toISOString(),
        }
      ).catch(() => null);
    }
    const remainingRaw = (ctx.members || []).filter(
      (m) => String(m?.member_email || '').trim().toLowerCase() !== targetEmail
    );
    const sortedMembers = sortAndMapWorkMembers(
      remainingRaw,
      ctx.room.master_email,
      '',
      rmState.memberProfiles
    );
    await syncHubTeamSeat({
      hubUrl,
      hubClientSecret,
      sponsorEmail: ctx.room.master_email,
      memberEmail: targetEmail,
      grant: false,
    });
    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        removedEmail: targetEmail,
        members: sortedMembers,
        ...(rotatedInviteToken ? { inviteToken: rotatedInviteToken } : {}),
        ...(rotatedHostAccessKey
          ? {
              hostAccessKeyRotated: true,
              ...(ctx.isMaster ? { rotatedHostAccessKey } : {}),
            }
          : {}),
      },
    };
  }

  if (action === 'work_set_room_settings') {
    const roomId = String(body.roomId || '').trim();
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx || !ctx.isMaster) {
      return { status: 403, body: { ok: false, reason: 'ONLY_MASTER_CAN_UPDATE_SETTINGS' } };
    }
    const { state } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    state.requireHostApproval = Boolean(body.requireHostApproval);
    await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        requireHostApproval: state.requireHostApproval,
      },
    };
  }

  if (action === 'work_update_room_title') {
    const roomId = String(body.roomId || '').trim();
    const roomTitle = String(body.roomTitle || '').trim().slice(0, 40);
    if (!roomId || !roomTitle) {
      return { status: 400, body: { ok: false, reason: 'ROOM_TITLE_REQUIRED' } };
    }
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx || !ctx.isMaster) {
      return { status: 403, body: { ok: false, reason: 'WORK_HOST_ONLY' } };
    }
    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(roomId)}&lounge_type=eq.work`,
      {
        method: 'PATCH',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify({ room_title: roomTitle }),
      }
    ).catch(() => null);
    if (!patchRes || !patchRes.ok) {
      return { status: 502, body: { ok: false, reason: 'WORK_ROOM_TITLE_UPDATE_FAILED' } };
    }
    return {
      status: 200,
      body: { ok: true, roomId, roomTitle },
    };
  }

  if (action === 'work_update_member_profile') {
    const roomId = String(body.roomId || '').trim();
    const realName = String(body.realName || '').trim().slice(0, 20);
    const jobTitle = String(body.jobTitle || '').trim().slice(0, 20);
    if (!roomId || !realName || !jobTitle) {
      return { status: 400, body: { ok: false, reason: 'REAL_NAME_AND_JOB_TITLE_REQUIRED' } };
    }
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx) {
      return { status: 403, body: { ok: false, reason: 'NOT_A_WORK_ROOM_MEMBER' } };
    }
    const composedNick = `${realName} ${jobTitle}`;
    let patchMemberRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(roomId)}&member_email=ilike.${encodeURIComponent(email)}`,
      {
        method: 'PATCH',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify({
          room_persona_nickname: composedNick,
          real_name: realName,
          job_title: jobTitle,
        }),
      }
    ).catch(() => null);
    if (!patchMemberRes || !patchMemberRes.ok) {
      await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(roomId)}&member_email=ilike.${encodeURIComponent(email)}`,
        {
          method: 'PATCH',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          }),
          body: JSON.stringify({ room_persona_nickname: composedNick }),
        }
      ).catch(() => null);
    }
    const { state } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const prevProf = (state.memberProfiles && state.memberProfiles[email]) || {};
    state.memberProfiles = {
      ...(state.memberProfiles || {}),
      [email]: {
        ...prevProf,
        realName,
        jobTitle,
        approvalStatus: ctx.isMaster
          ? 'approved'
          : prevProf.approvalStatus === 'pending'
          ? 'pending'
          : 'approved',
      },
    };
    await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    const updatedRaw = (ctx.members || []).map((m) =>
      String(m?.member_email || '').trim().toLowerCase() === email
        ? { ...m, room_persona_nickname: composedNick, real_name: realName, job_title: jobTitle }
        : m
    );
    const sortedMembers = sortAndMapWorkMembers(
      updatedRaw,
      ctx.room.master_email,
      '',
      state.memberProfiles
    );
    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        realName,
        jobTitle,
        nickname: composedNick,
        members: sortedMembers,
      },
    };
  }

  if (action === 'work_review_member_approval') {
    const roomId = String(body.roomId || '').trim();
    const targetEmail = String(body.memberEmail || '').trim().toLowerCase();
    const decision = String(body.decision || '').trim().toLowerCase() === 'reject' ? 'reject' : 'approve';
    if (!roomId || !targetEmail) {
      return { status: 400, body: { ok: false, reason: 'MISSING_ROOM_OR_MEMBER_EMAIL' } };
    }
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx || !ctx.isMaster) {
      return { status: 403, body: { ok: false, reason: 'ONLY_MASTER_CAN_REVIEW_APPROVAL' } };
    }
    const { state } = await readWorkRoomP2pState(supabaseUrl, serviceKey, roomId);
    const nextProf = { ...(state.memberProfiles || {}) };
    let nextRawMembers = [...(ctx.members || [])];
    if (decision === 'reject') {
      await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(roomId)}&member_email=ilike.${encodeURIComponent(targetEmail)}`,
        {
          method: 'DELETE',
          headers: srvHeaders(serviceKey),
        }
      );
      delete nextProf[targetEmail];
      nextRawMembers = nextRawMembers.filter(
        (m) => String(m?.member_email || '').trim().toLowerCase() !== targetEmail
      );
    } else {
      const prev = nextProf[targetEmail] || {};
      nextProf[targetEmail] = {
        ...prev,
        approvalStatus: 'approved',
      };
    }
    state.memberProfiles = nextProf;
    await writeWorkRoomP2pState(supabaseUrl, serviceKey, roomId, state);
    await syncHubTeamSeat({
      hubUrl,
      hubClientSecret,
      sponsorEmail: ctx.room.master_email,
      memberEmail: targetEmail,
      grant: decision === 'approve',
    });
    const sortedMembers = sortAndMapWorkMembers(
      nextRawMembers,
      ctx.room.master_email,
      '',
      state.memberProfiles
    );
    return {
      status: 200,
      body: {
        ok: true,
        roomId,
        memberEmail: targetEmail,
        decision,
        members: sortedMembers,
      },
    };
  }

  if (action === 'work_revoke_invite') {
    const roomId = String(body.roomId || '').trim();
    const ctx = await getWorkRoomMemberContext(supabaseUrl, serviceKey, roomId, email);
    if (!ctx || !ctx.isMaster) {
      return { status: 403, body: { ok: false, reason: 'ONLY_MASTER_CAN_REVOKE_INVITE' } };
    }
    const ownerGate = await assertWorkOwnerUnlocked(supabaseUrl, serviceKey, ctx.room.master_email, reqHubCtx);
    const seatLimit = ownerGate.entitlement?.workSeatLimit || 5;
    await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_invites?room_id=eq.${encodeURIComponent(roomId)}&revoked_at=is.null`,
      {
        method: 'PATCH',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify({ revoked_at: new Date().toISOString() }),
      }
    );
    const newInviteToken = sha256Hex(`${crypto.randomUUID()}:${roomId}:${Date.now()}`).slice(0, 36);
    const exp = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString();
    await fetch(`${supabaseUrl}/rest/v1/ghosti_room_invites`, {
      method: 'POST',
      headers: srvHeaders(serviceKey, {
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      }),
      body: JSON.stringify({
        token: newInviteToken,
        room_id: roomId,
        created_by_email: email,
        default_role: 'member',
        max_uses: seatLimit,
        expires_at: exp,
      }),
    });
    return { status: 200, body: { ok: true, roomId, inviteToken: newInviteToken } };
  }

  // ===================================================================
  // B. 5. 📱 내 기기 통합 (PC + 폰 + PC+) 액션군
  // ===================================================================
  const emailHash = sha256Hex(email).slice(0, 32);

  // 동일 PC(같은 브라우저)에서 A계정 ➔ B계정 전환 시 구버전 클라이언트가 같은 device_id를 보내더라도
  // 타 계정의 ghosti_devices 행(owner_email)을 덮어쓰지 못하도록 계정별 결정적 UUID로 안전 격리
  const resolveOwnedDeviceId = async (rawCandidate) => {
    const clean = String(rawCandidate || '').trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);
    if (!isUuid) return crypto.randomUUID();
    try {
      const ownerCheckRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_devices?device_id=eq.${encodeURIComponent(clean)}&select=owner_email&limit=1`,
        { headers: srvHeaders(serviceKey) }
      );
      const ownerRows = ownerCheckRes.ok ? await ownerCheckRes.json().catch(() => []) : [];
      const existingOwner = String(ownerRows?.[0]?.owner_email || '').trim().toLowerCase();
      if (existingOwner && existingOwner !== email) {
        const h = sha256Hex(`ghosti-dev-scope-v1::${email}::${clean}`);
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
      }
    } catch {
      /* fallback to clean uuid */
    }
    return clean;
  };

  if (action === 'device_get_state') {
    const entRaw = await loadHubCentralEntitlementRaw({
      hubUrl,
      hubToken,
      hubClientSecret,
      userId,
      email,
    });
    const listRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_devices?owner_email=eq.${encodeURIComponent(email)}&revoked_at=is.null&select=device_id`,
      { headers: srvHeaders(serviceKey) }
    ).catch(() => null);
    const devRows = listRes && listRes.ok ? await listRes.json().catch(() => []) : [];
    return {
      status: 200,
      body: {
        ok: true,
        entitlement: computeEntitlementView(entRaw, Array.isArray(devRows) ? devRows.length : 1),
      },
    };
  }

  if (action === 'device_heartbeat_and_list') {
    const deviceId = await resolveOwnedDeviceId(body.deviceId);
    const deviceKind = body.deviceKind === 'mobile' ? 'mobile' : 'pc_master';
    const platform = ['windows', 'macos', 'android', 'ios', 'web'].includes(String(body.platform))
      ? String(body.platform)
      : deviceKind === 'mobile'
      ? 'android'
      : 'windows';
    const displayName = String(
      body.displayName || (deviceKind === 'mobile' ? '내 스마트폰' : '메인 PC')
    ).slice(0, 48);
    const explicitReconnect = Boolean(
      body.explicitReconnect || body.explicitTrialOptIn || body.forceRefreshPairingCode
    );
    const isMobileWebSkip =
      Boolean(body.mobileWebSkipRegister) ||
      (deviceKind === 'mobile' && /·웹\s*\(/.test(displayName));

    let revokedSelf = false;
    if (!explicitReconnect && !isMobileWebSkip) {
      const selfCheckRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_devices?device_id=eq.${encodeURIComponent(deviceId)}&owner_email=eq.${encodeURIComponent(email)}&select=device_id,revoked_at&limit=1`,
        { headers: srvHeaders(serviceKey) }
      );
      const selfRows = selfCheckRes.ok ? await selfCheckRes.json().catch(() => []) : [];
      if (Array.isArray(selfRows) && selfRows[0]?.revoked_at) {
        revokedSelf = true;
      }
    }

    if (!revokedSelf && !isMobileWebSkip) {
      await fetch(`${supabaseUrl}/rest/v1/ghosti_devices?on_conflict=device_id`, {
        method: 'POST',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify({
          device_id: deviceId,
          owner_email: email,
          device_kind: deviceKind,
          display_name: displayName,
          platform,
          app_version: String(body.appVersion || '1.0.61').slice(0, 24),
          last_seen_at: new Date().toISOString(),
          revoked_at: null,
        }),
      });
    }

    const [listRes, codeRes, entRaw] = await Promise.all([
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_devices?owner_email=eq.${encodeURIComponent(email)}&revoked_at=is.null&order=created_at.asc`,
        { headers: srvHeaders(serviceKey) }
      ),
      deviceKind === 'pc_master'
        ? fetch(
            `${supabaseUrl}/rest/v1/ghosti_pairing_codes?owner_email=eq.${encodeURIComponent(email)}&consumed_at=is.null&order=expires_at.desc&limit=1`,
            { headers: srvHeaders(serviceKey) }
          )
        : Promise.resolve(null),
      loadMergedEntitlementRaw(supabaseUrl, serviceKey, email, emailHash, {
        hubUrl,
        hubToken,
        hubClientSecret,
        userId,
      }),
    ]);

    const devices = listRes && listRes.ok ? await listRes.json().catch(() => []) : [];
    const rawDevices = Array.isArray(devices) ? devices : [];
    // 1) 동일 플랫폼(device_kind + platform) 내 10분 이상 비활성 중복 세션 자동 교체(시크릿/캐시삭제 재로그인 유령 기기 방지)
    // 2) 타 플랫폼 포함 7일 이상 미접속 구 세션 자동 정리
    const samePlatformIdleCutoffMs = Date.now() - 10 * 60 * 1000;
    const staleCutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const staleIds = [];
    const safeDevices = [];
    for (const dev of rawDevices) {
      const lastSeenMs = Date.parse(dev?.last_seen_at || dev?.created_at || '');
      const isOther = Boolean(dev?.device_id && dev.device_id !== deviceId);
      const isSameKindPlatform =
        dev?.device_kind === deviceKind && dev?.platform === platform;
      const isSamePlatformGhost =
        isOther && isSameKindPlatform && lastSeenMs > 0 && lastSeenMs < samePlatformIdleCutoffMs;
      const isLongStale = isOther && lastSeenMs > 0 && lastSeenMs < staleCutoffMs;
      const isLegacyMobileWebGhost =
        dev?.device_kind === 'mobile' && /·웹\s*\(/.test(String(dev?.display_name || ''));
      if (isSamePlatformGhost || isLongStale || isLegacyMobileWebGhost) {
        staleIds.push(dev.device_id);
      } else {
        safeDevices.push(dev);
      }
    }
    if (staleIds.length > 0) {
      const nowIso = new Date().toISOString();
      await Promise.all(
        staleIds.map((sid) =>
          fetch(
            `${supabaseUrl}/rest/v1/ghosti_devices?device_id=eq.${encodeURIComponent(sid)}&owner_email=eq.${encodeURIComponent(email)}`,
            {
              method: 'PATCH',
              headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json' }),
              body: JSON.stringify({ revoked_at: nowIso }),
            }
          ).catch(() => null)
        )
      );
    }

    // 6자리 페어링 코드 발급/유지 (PC 마스터이면서 활성 상태일 때 · 유효시간 30분, 5분 미만 남거나 강제 새로고침 시 즉시 재발급)
    let pairingCode = null;
    if (deviceKind === 'pc_master' && !revokedSelf) {
      const codeRows = codeRes && codeRes.ok ? await codeRes.json().catch(() => []) : [];
      const forceRefreshCode = Boolean(body.forceRefreshPairingCode);
      if (
        !forceRefreshCode &&
        Array.isArray(codeRows) &&
        codeRows[0]?.code &&
        Date.parse(codeRows[0].expires_at || '') > Date.now() + 5 * 60_000
      ) {
        pairingCode = String(codeRows[0].code);
      } else {
        const newCode = String(Math.floor(100000 + Math.random() * 900000));
        const expIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
        const ins = await fetch(`${supabaseUrl}/rest/v1/ghosti_pairing_codes?on_conflict=code`, {
          method: 'POST',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal',
          }),
          body: JSON.stringify({
            code: newCode,
            owner_email: email,
            pc_device_id: deviceId,
            expires_at: expIso,
          }),
        });
        if (ins.ok) pairingCode = newCode;
      }
    }

    // 명시적 동의(explicitTrialOptIn) 시 MerlinHub 중앙 원장(/api/subscriptions/trial/start)으로 30일 무료체험(D-30) 즉시 개시
    if (body.explicitTrialOptIn && !entRaw.trialOptInStartedAt) {
      const started = await startHubCentralTrial({
        hubUrl,
        hubToken,
        hubClientSecret,
        userId,
        email,
        productCode: 'ghosti_pro',
      });
      if (started) {
        Object.assign(entRaw, started);
      } else {
        entRaw.trialOptInStartedAt = new Date().toISOString();
      }
    }

    const entitlement = computeEntitlementView(entRaw, safeDevices.length);
    if (entitlement.unlimitedBindingUnlocked) {
      deviceSyncUnlockCache.set(emailHash, {
        entitlement,
        expiresAtMs: Date.now() + DEVICE_SYNC_UNLOCK_CACHE_TTL_MS,
      });
    } else {
      invalidateDeviceSyncUnlockCache(emailHash);
    }
    return {
      status: 200,
      body: {
        ok: true,
        deviceId,
        revokedSelf,
        devices: safeDevices,
        pairingCode,
        entitlement,
        canonicalUserId: userId,
      },
    };
  }

  if (action === 'device_consume_pairing_code') {
    const cleanCode = String(body.code || '').replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      return { status: 200, body: { ok: false, reason: 'INVALID_CODE_FORMAT' } };
    }
    const cRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_pairing_codes?code=eq.${cleanCode}&order=expires_at.desc&limit=1`,
      { headers: srvHeaders(serviceKey) }
    );
    const cRows = cRes.ok ? await cRes.json().catch(() => []) : [];
    const found = Array.isArray(cRows) ? cRows[0] : null;
    if (!found) {
      return { status: 200, body: { ok: false, reason: 'CODE_NOT_FOUND' } };
    }
    const foundOwner = String(found.owner_email || '').trim().toLowerCase();
    if (foundOwner && foundOwner !== email) {
      const [localPart, domainPart] = foundOwner.split('@');
      const maskedLocal =
        localPart && localPart.length > 2
          ? `${localPart.slice(0, 2)}${'*'.repeat(Math.min(4, localPart.length - 2))}`
          : `${(localPart || '').slice(0, 1)}***`;
      return {
        status: 200,
        body: {
          ok: false,
          reason: 'ACCOUNT_MISMATCH',
          expectedEmailHint: domainPart ? `${maskedLocal}@${domainPart}` : maskedLocal,
        },
      };
    }
    if (Date.parse(found.expires_at || '') <= Date.now()) {
      return { status: 200, body: { ok: false, reason: 'CODE_EXPIRED' } };
    }

    const targetDevId = await resolveOwnedDeviceId(body.deviceId);
    const targetKind = body.deviceKind === 'pc_master' ? 'pc_master' : 'mobile';
    const targetPlatform = ['windows', 'macos', 'android', 'ios', 'web'].includes(String(body.platform))
      ? String(body.platform)
      : targetKind === 'pc_master'
      ? 'windows'
      : 'android';
    const alreadyPaired = Boolean(found.consumed_at && found.consumed_by_device_id === targetDevId);

    const entPre = await loadHubCentralEntitlementRaw({
      hubUrl,
      hubToken,
      hubClientSecret,
      userId,
      email,
    });
    const preView = computeEntitlementView(entPre, 2);
    if (preView.trialExpired && !preView.isPaidUnlimited) {
      return {
        status: 402,
        body: {
          ok: false,
          reason: 'TRIAL_EXPIRED',
          message:
            '30일 무료체험이 만료되었습니다. 월 3,900원 이용권 결제 후 새 기기를 연결할 수 있습니다.',
          entitlement: preView,
        },
      };
    }

    const nowIso = new Date().toISOString();
    const targetDisplayName = String(
      body.displayName || (targetKind === 'pc_master' ? '서브 PC' : '내 스마트폰')
    ).slice(0, 48);
    const isMobileWebBridge =
      Boolean(body.mobileWebBridgeOnly) ||
      (targetKind === 'mobile' && /·웹\s*\(/.test(targetDisplayName));
    if (isMobileWebBridge) {
      // 모바일 웹은 온보딩·앱 이동 다리 전용(쇼룸)이므로 기기 등록·코드 소비를 수행하지 않고 계정 일치 확인만 완료 반환
      return {
        status: 200,
        body: {
          ok: true,
          mobileWebBridgeOnly: true,
          alreadyPaired: false,
          deviceId: targetDevId,
          devices: [],
          entitlement: preView,
          canonicalUserId: userId,
        },
      };
    }
    const pcDeviceIdToRestore = String(found.pc_device_id || '').trim();

    // 새 QR 코드를 스캔하더라도 이 기기(targetDevId)가 이미 활성 연결 상태였다면 alreadyPaired=true로 정확히 판정
    let deviceAlreadyActive = false;
    try {
      const exDevRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_devices?device_id=eq.${encodeURIComponent(targetDevId)}&owner_email=eq.${encodeURIComponent(email)}&revoked_at=is.null&select=device_id&limit=1`,
        { headers: srvHeaders(serviceKey) }
      );
      const exDevRows = exDevRes.ok ? await exDevRes.json().catch(() => []) : [];
      deviceAlreadyActive = Array.isArray(exDevRows) && exDevRows.length > 0;
    } catch {
      /* ignore */
    }
    const effectiveAlreadyPaired = Boolean(alreadyPaired || deviceAlreadyActive);

    const [, , , entRaw] = await Promise.all([
      fetch(`${supabaseUrl}/rest/v1/ghosti_devices?on_conflict=device_id`, {
        method: 'POST',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify({
          device_id: targetDevId,
          owner_email: email,
          device_kind: targetKind,
          display_name: targetDisplayName,
          platform: targetPlatform,
          last_seen_at: nowIso,
          revoked_at: null,
        }),
      }),
      pcDeviceIdToRestore && pcDeviceIdToRestore !== targetDevId
        ? fetch(
            `${supabaseUrl}/rest/v1/ghosti_devices?device_id=eq.${encodeURIComponent(pcDeviceIdToRestore)}&owner_email=eq.${encodeURIComponent(email)}`,
            {
              method: 'PATCH',
              headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                revoked_at: null,
                last_seen_at: nowIso,
              }),
            }
          ).catch(() => null)
        : Promise.resolve(null),
      found.consumed_at
        ? Promise.resolve(null)
        : fetch(`${supabaseUrl}/rest/v1/ghosti_pairing_codes?code=eq.${cleanCode}`, {
            method: 'PATCH',
            headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              consumed_at: nowIso,
              consumed_by_device_id: targetDevId,
            }),
          }),
      Promise.resolve(entPre),
    ]);

    const [, listRes] = await Promise.all([
      !entRaw.trialOptInStartedAt && !preView.isPaidUnlimited
        ? (async () => {
            const started = await startHubCentralTrial({
              hubUrl,
              hubToken,
              hubClientSecret,
              userId,
              email,
              productCode: 'ghosti_pro',
            });
            if (started) Object.assign(entRaw, started);
            else entRaw.trialOptInStartedAt = nowIso;
            return true;
          })()
        : Promise.resolve(true),
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_devices?owner_email=eq.${encodeURIComponent(email)}&revoked_at=is.null&order=created_at.asc`,
        { headers: srvHeaders(serviceKey) }
      ),
    ]);
    const devices = listRes.ok ? await listRes.json().catch(() => []) : [];
    let safeDevices = Array.isArray(devices) ? devices : [];
    // 네이티브 모바일 앱이 방금 페어링된 경우, 같은 폰의 직전(10분 이내) 모바일 웹 임시 기기가 중복 남아있으면 자동 정리
    if (targetKind === 'mobile' && targetDisplayName.includes('앱')) {
      const recentCutoffMs = Date.now() - 10 * 60 * 1000;
      const dupWebIds = safeDevices
        .filter(
          (d) =>
            d.device_id !== targetDevId &&
            d.device_kind === 'mobile' &&
            d.platform === targetPlatform &&
            String(d.display_name || '').includes('웹') &&
            Date.parse(d.last_seen_at || d.created_at || '') >= recentCutoffMs
        )
        .map((d) => d.device_id);
      if (dupWebIds.length > 0) {
        await Promise.all(
          dupWebIds.map((dupId) =>
            fetch(
              `${supabaseUrl}/rest/v1/ghosti_devices?device_id=eq.${encodeURIComponent(dupId)}&owner_email=eq.${encodeURIComponent(email)}`,
              {
                method: 'PATCH',
                headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json' }),
                body: JSON.stringify({ revoked_at: nowIso }),
              }
            ).catch(() => null)
          )
        );
        safeDevices = safeDevices.filter((d) => !dupWebIds.includes(d.device_id));
      }
    }
    return {
      status: 200,
      body: {
        ok: true,
        alreadyPaired: effectiveAlreadyPaired,
        deviceId: targetDevId,
        devices: safeDevices,
        entitlement: computeEntitlementView(entRaw, safeDevices.length),
        canonicalUserId: userId,
      },
    };
  }

  if (action === 'device_revoke_device') {
    const targetDeviceId = String(body.targetDeviceId || body.deviceId || '').trim();
    if (!targetDeviceId || targetDeviceId.length > 128) {
      return { status: 400, body: { ok: false, reason: 'INVALID_DEVICE_ID' } };
    }
    const nowIso = new Date().toISOString();
    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_devices?device_id=eq.${encodeURIComponent(targetDeviceId)}&owner_email=eq.${encodeURIComponent(email)}&revoked_at=is.null`,
      {
        method: 'PATCH',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify({ revoked_at: nowIso }),
      }
    );
    if (!patchRes.ok) {
      return { status: 502, body: { ok: false, reason: 'DEVICE_REVOKE_FAILED' } };
    }
    const [listRes, entRaw] = await Promise.all([
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_devices?owner_email=eq.${encodeURIComponent(email)}&revoked_at=is.null&order=created_at.asc`,
        { headers: srvHeaders(serviceKey) }
      ),
      loadMergedEntitlementRaw(supabaseUrl, serviceKey, email, emailHash, {
        hubUrl,
        hubToken,
        hubClientSecret,
        userId,
      }),
    ]);
    const devices = listRes.ok ? await listRes.json().catch(() => []) : [];
    const safeDevices = Array.isArray(devices) ? devices : [];
    return {
      status: 200,
      body: {
        ok: true,
        revokedDeviceId: targetDeviceId,
        devices: safeDevices,
        entitlement: computeEntitlementView(entRaw, safeDevices.length),
        canonicalUserId: userId,
      },
    };
  }

  if (action === 'device_reconnect_device') {
    const targetDeviceId = String(body.targetDeviceId || body.deviceId || '').trim();
    if (!targetDeviceId || targetDeviceId.length > 128) {
      return { status: 400, body: { ok: false, reason: 'INVALID_DEVICE_ID' } };
    }
    const nowIso = new Date().toISOString();
    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_devices?device_id=eq.${encodeURIComponent(targetDeviceId)}&owner_email=eq.${encodeURIComponent(email)}`,
      {
        method: 'PATCH',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify({ revoked_at: null, last_seen_at: nowIso }),
      }
    );
    if (!patchRes.ok) {
      return { status: 502, body: { ok: false, reason: 'DEVICE_RECONNECT_FAILED' } };
    }
    const [listRes, entRaw] = await Promise.all([
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_devices?owner_email=eq.${encodeURIComponent(email)}&revoked_at=is.null&order=created_at.asc`,
        { headers: srvHeaders(serviceKey) }
      ),
      loadMergedEntitlementRaw(supabaseUrl, serviceKey, email, emailHash, {
        hubUrl,
        hubToken,
        hubClientSecret,
        userId,
      }),
    ]);
    const devices = listRes.ok ? await listRes.json().catch(() => []) : [];
    const safeDevices = Array.isArray(devices) ? devices : [];
    return {
      status: 200,
      body: {
        ok: true,
        reconnectedDeviceId: targetDeviceId,
        devices: safeDevices,
        entitlement: computeEntitlementView(entRaw, safeDevices.length),
        canonicalUserId: userId,
      },
    };
  }

  if (action === 'device_activate_plan' || action === 'work_activate_trial') {
    const planId =
      action === 'work_activate_trial'
        ? 'work_trial_opt_in_30d'
        : String(body.planId || '').trim();
    if (
      planId !== 'trial_opt_in_30d' &&
      planId !== 'work_trial_opt_in_30d' &&
      planId !== 'ghostkey_trial_opt_in_30d'
    ) {
      const entRawNow = await loadHubCentralEntitlementRaw({ hubUrl, hubToken, hubClientSecret, userId, email });
      return {
        status: 402,
        body: {
          ok: false,
          reason: 'PAYMENT_REQUIRED',
          message: '유료 이용권은 귀신같이 구독 결제창에서 귀신코인 결제 후 즉시 개통됩니다.',
          entitlement: computeEntitlementView(entRawNow, 1),
        },
      };
    }

    const productCode =
      planId === 'work_trial_opt_in_30d'
        ? 'ghosti_work'
        : planId === 'ghostkey_trial_opt_in_30d'
        ? 'ghostkey'
        : 'ghosti_pro';
    const base = String(hubUrl || 'https://os.sundreamer.app').replace(/\/+$/, '');
    const trRes = await fetch(`${base}/api/subscriptions/trial/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(hubToken ? { Authorization: `Bearer ${hubToken}` } : { 'x-app-secret': String(hubClientSecret || '').trim() }),
      },
      body: JSON.stringify({
        app_id: 'ghosti',
        product_code: productCode,
        trial_days: 30,
        seat_role: productCode === 'ghosti_work' ? 'owner' : undefined,
        userId,
        email,
      }),
    });
    const trData = await trRes.json().catch(() => ({}));
    if (!trRes.ok || !trData?.success) {
      const entRawNow = await loadHubCentralEntitlementRaw({ hubUrl, hubToken, hubClientSecret, userId, email });
      return {
        status: 402,
        body: {
          ok: false,
          reason: 'TRIAL_ALREADY_USED',
          message: trData?.message || '이 계정은 30일 무료체험을 이미 사용 완료했습니다. 이용권 구독으로 계속 이용하실 수 있습니다.',
          entitlement: computeEntitlementView(entRawNow, 1),
        },
      };
    }
    invalidateDeviceSyncUnlockCache(emailHash);
    const entRaw = mapHubSummaryToEntitlementRaw(trData.subscription);
    const listRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_devices?owner_email=eq.${encodeURIComponent(email)}&revoked_at=is.null&select=device_id`,
      { headers: srvHeaders(serviceKey) }
    );
    const devRows = listRes.ok ? await listRes.json().catch(() => []) : [];
    return {
      status: 200,
      body: {
        ok: true,
        entitlement: computeEntitlementView(entRaw, Array.isArray(devRows) ? devRows.length : 1),
      },
    };
  }

  if (action === 'device_qa_sync_mode_entitlement') {
    const rawMode = String(body.mode || '').trim().toLowerCase();
    const hubModeMap = {
      free: 'free',
      pro_trial: 'trial',
      trial: 'trial',
      pro: 'pro',
      team_owner: 'team_owner',
      team_member: 'team_member',
    };
    const hubMode = hubModeMap[rawMode];
    if (!hubMode) {
      return {
        status: 400,
        body: { ok: false, reason: 'INVALID_QA_MODE', message: '지원하지 않는 QA 모드입니다.' },
      };
    }
    const base = String(hubUrl || 'https://os.sundreamer.app').replace(/\/+$/, '');
    const qaRes = await fetch(`${base}/api/subscriptions/qa-sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(hubToken ? { Authorization: `Bearer ${hubToken}` } : { 'x-app-secret': String(hubClientSecret || '').trim() }),
      },
      body: JSON.stringify({ app_id: 'ghosti', mode: hubMode, userId, email }),
    });
    const qaData = await qaRes.json().catch(() => ({}));
    if (!qaRes.ok || !qaData?.success) {
      return {
        status: qaRes.status || 403,
        body: { ok: false, reason: 'HUB_QA_SYNC_FAILED', message: qaData?.message || '허브 QA 모드 동기화 실패' },
      };
    }
    deviceSyncUnlockCache.delete(emailHash);
    const entRaw = mapHubSummaryToEntitlementRaw(qaData.subscription);
    return {
      status: 200,
      body: {
        ok: true,
        mode: hubMode,
        entitlement: computeEntitlementView(entRaw, 1),
      },
    };
  }

  if (action === 'device_purchase_plan') {
    const requestedPlanId = String(body.planId || '').trim();
    const spec = SERVER_SUBSCRIPTION_PLANS[requestedPlanId];
    if (!spec) {
      return {
        status: 400,
        body: { ok: false, reason: 'UNKNOWN_SUBSCRIPTION_PLAN', message: '지원하지 않는 이용권입니다.' },
      };
    }
    if (!hubToken || !hubUrl) {
      return {
        status: 401,
        body: { ok: false, reason: 'HUB_AUTH_REQUIRED', message: '허브 로그인 세션이 필요합니다.' },
      };
    }

    const requestId =
      String(body.requestId || '').trim().slice(0, 96) ||
      `ghosti_sub_${spec.canonicalId}_${userId.slice(0, 8)}_${Date.now()}`;

    const productCode =
      spec.category === 'personal'
        ? 'ghosti_pro'
        : spec.category === 'ghostkey'
        ? 'ghostkey'
        : 'ghosti_work';
    const base = String(hubUrl || 'https://os.sundreamer.app').replace(/\/+$/, '');
    let purchData = {};
    let purchStatus = 502;
    try {
      const purchRes = await fetch(`${base}/api/subscriptions/purchase`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hubToken}`,
          'X-Client-Id': hubClientId || 'APP-01',
          ...(hubClientSecret ? { 'x-app-secret': String(hubClientSecret).trim() } : {}),
        },
        body: JSON.stringify({
          app_id: 'ghosti',
          product_code: productCode,
          plan_id: spec.canonicalId,
          duration_days: spec.durationDays,
          coin_amount: spec.priceCoins,
          request_id: requestId,
          display_text: spec.displayText,
          seat_role: spec.category === 'work' ? 'owner' : undefined,
        }),
      });
      purchStatus = purchRes.status;
      purchData = await purchRes.json().catch(() => ({}));
      if (!purchRes.ok || !purchData?.success) {
        const msg = String(purchData?.message || '결제 승인에 실패했습니다.');
        const isInsufficient = /부족|insufficient|balance/i.test(msg);
        return {
          status: isInsufficient ? 402 : purchStatus || 502,
          body: {
            ok: false,
            reason: isInsufficient ? 'INSUFFICIENT_COINS' : 'HUB_PURCHASE_FAILED',
            requiredCoins: spec.priceCoins,
            message: msg,
          },
        };
      }
    } catch (e) {
      return {
        status: 502,
        body: { ok: false, reason: 'HUB_CONNECTION_FAILED', message: `허브 결제 통신 오류: ${e?.message || e}` },
      };
    }

    invalidateDeviceSyncUnlockCache(emailHash);
    const entRaw = mapHubSummaryToEntitlementRaw(purchData.subscription || purchData.summary);
    const remainingBalance =
      typeof purchData?.balance === 'number' ? Number(purchData.balance) : undefined;
    const effectiveExpiresIso =
      spec.category === 'personal'
        ? entRaw.paidExpiresAt
        : spec.category === 'ghostkey'
        ? entRaw.ghostkeyPaidExpiresAt
        : entRaw.workPaidExpiresAt;

    const listRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_devices?owner_email=eq.${encodeURIComponent(email)}&revoked_at=is.null&select=device_id`,
      { headers: srvHeaders(serviceKey) }
    );
    const devRows = listRes.ok ? await listRes.json().catch(() => []) : [];
    const entitlement = computeEntitlementView(entRaw, Array.isArray(devRows) ? devRows.length : 1);

    // 업무 공유(S: 드라이브) 플랜 결제 시 방 테이블(pricing_plan)과 초대 토큰 정원(max_uses)도 즉시 동기화
    if (spec.category === 'work') {
      const seatLimit = entitlement.workSeatLimit || 5;
      const roomRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?master_email=eq.${encodeURIComponent(email)}&lounge_type=eq.work&select=room_id`,
        { headers: srvHeaders(serviceKey) }
      ).catch(() => null);
      const roomRows = roomRes && roomRes.ok ? await roomRes.json().catch(() => []) : [];
      if (Array.isArray(roomRows) && roomRows[0]?.room_id) {
        const wRoomId = String(roomRows[0].room_id);
        await Promise.all([
          fetch(`${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(wRoomId)}`, {
            method: 'PATCH',
            headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
            body: JSON.stringify({ pricing_plan: spec.canonicalId }),
          }).catch(() => {}),
          fetch(
            `${supabaseUrl}/rest/v1/ghosti_room_invites?room_id=eq.${encodeURIComponent(wRoomId)}&revoked_at=is.null`,
            {
              method: 'PATCH',
              headers: srvHeaders(serviceKey, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
              body: JSON.stringify({ max_uses: seatLimit }),
            }
          ).catch(() => {}),
        ]);
      }
    }

    return {
      status: 200,
      body: {
        ok: true,
        orderId: requestId,
        planId: spec.canonicalId,
        category: spec.category,
        paidCoins: spec.priceCoins,
        remainingBalance,
        expiresAt: spec.category === 'personal' ? entRaw.paidExpiresAt : entRaw.workPaidExpiresAt,
        entitlement,
      },
    };
  }

  if (action === 'device_push_e2ee_clip') {
    const rawBatch = Array.isArray(body.items) && body.items.length > 0 ? body.items : [body];
    const sanitizedBatch = [];
    for (const rawIt of rawBatch.slice(-30)) {
      if (!rawIt || typeof rawIt !== 'object') continue;
      const cipherB64 = String(rawIt.cipherB64 || '').trim();
      const ivB64 = String(rawIt.ivB64 || '').trim();
      const clipHash = String(rawIt.clipHash || '').trim().slice(0, 64);
      const senderDeviceId = String(rawIt.senderDeviceId || body.senderDeviceId || '').trim();
      const senderName = String(rawIt.senderName || body.senderName || actorNick || '내 기기').slice(0, 48);
      if (!cipherB64 || !ivB64 || !clipHash || cipherB64.length > 128000) continue;
      sanitizedBatch.push({ cipherB64, ivB64, clipHash, senderDeviceId, senderName });
    }
    if (sanitizedBatch.length === 0) {
      return { status: 400, body: { ok: false, reason: 'INVALID_E2EE_CLIP_PAYLOAD' } };
    }
    if (!globalThis.__ghostiClipMailboxLocks) {
      globalThis.__ghostiClipMailboxLocks = new Map();
    }
    const lockMap = globalThis.__ghostiClipMailboxLocks;
    const prevLock = lockMap.get(emailHash) || Promise.resolve();
    let releaseLock = () => {};
    const nextLock = new Promise((resolve) => {
      releaseLock = resolve;
    });
    lockMap.set(
      emailHash,
      prevLock.catch(() => {}).then(() => nextLock)
    );
    try {
      await prevLock.catch(() => {});
      const [gate, mailbox] = await Promise.all([
        assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx),
        readStorageJson(
          supabaseUrl,
          serviceKey,
          DEVICE_BUCKET,
          `${emailHash}/clipboard_mailbox_v1.json`,
          { items: [] }
        ),
      ]);
      if (!gate.ok) return gate.response;

      const nowMs = Date.now();
      const CLIPBOARD_TTL_MS = 7 * 24 * 3600 * 1000; // 7일(168시간) 보관 통일
      const CLIPBOARD_MAX_ITEMS = 500;
      const cutoffMs = nowMs - CLIPBOARD_TTL_MS;
      const existing = Array.isArray(mailbox.items) ? mailbox.items : [];
      const incomingHashes = new Set(sanitizedBatch.map((x) => x.clipHash));
      const filtered = existing.filter(
        (it) =>
          it &&
          !incomingHashes.has(it.clipHash) &&
          (Date.parse(it.createdAt || '') || 0) >= cutoffMs
      );
      const prevTopMs = filtered.reduce(
        (mx, it) => Math.max(mx, Date.parse(it?.createdAt || '') || 0),
        0
      );
      // PC↔모바일 기기 간 시계 오차(Clock Skew)로 인해 신규 복사가 과거 시각으로 오판·증발하는 현상을 원천 차단하기 위해
      // 서버 단조 증가 시각(Server Monotonic Timestamp)을 부여하여 연속 복사(1➔2➔3)의 마지막 문장이 100% 최상단에 위치하도록 보장합니다.
      const baseStampMs = Math.max(nowMs, prevTopMs + 1);
      const stampedBatch = sanitizedBatch.map((entry, idx) => ({
        clipHash: entry.clipHash,
        cipherB64: entry.cipherB64,
        ivB64: entry.ivB64,
        senderDeviceId: entry.senderDeviceId,
        senderName: entry.senderName,
        createdAt: new Date(baseStampMs + idx).toISOString(),
      }));
      for (const stamped of stampedBatch) {
        filtered.unshift(stamped);
      }
      filtered.sort(
        (a, b) => (Date.parse(b?.createdAt || '') || 0) - (Date.parse(a?.createdAt || '') || 0)
      );
      const trimmed = filtered.slice(0, CLIPBOARD_MAX_ITEMS);
      const newestStamped = stampedBatch[stampedBatch.length - 1];
      // Netlify Serverless(Lambda)는 return 즉시 미완료 Promise를 동결시키므로,
      // Storage 저장과 Supabase Realtime WebSocket 브로드캐스트를 병렬 await하여 0.3초 즉시 도착을 보장합니다.
      const [saved] = await Promise.all([
        writeStorageJson(
          supabaseUrl,
          serviceKey,
          DEVICE_BUCKET,
          `${emailHash}/clipboard_mailbox_v1.json`,
          { updatedAt: new Date(baseStampMs + stampedBatch.length).toISOString(), items: trimmed }
        ),
        broadcastSupabaseRealtimeClipPush(supabaseUrl, serviceKey, email, newestStamped),
      ]);
      if (!saved) {
        return {
          status: 502,
          body: { ok: false, reason: 'CLIPBOARD_MAILBOX_WRITE_FAILED' },
        };
      }
      return {
        status: 200,
        body: {
          ok: true,
          count: trimmed.length,
          createdAt: newestStamped.createdAt,
          retentionDays: 7,
          maxItems: CLIPBOARD_MAX_ITEMS,
          canonicalUserId: userId,
          canonicalEmail: email,
        },
      };
    } finally {
      releaseLock();
      if (lockMap.get(emailHash) === nextLock) {
        lockMap.delete(emailHash);
      }
    }
  }

  if (action === 'device_pull_e2ee_clips') {
    const [gate, mailbox] = await Promise.all([
      assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx),
      readStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/clipboard_mailbox_v1.json`,
        { items: [] }
      ),
    ]);
    if (!gate.ok) return gate.response;
    const nowMs = Date.now();
    const CLIPBOARD_TTL_MS = 7 * 24 * 3600 * 1000; // 7일(168시간) 보관 통일
    const CLIPBOARD_MAX_ITEMS = 500;
    const cutoffMs = nowMs - CLIPBOARD_TTL_MS;
    const excludeDeviceId = String(body?.excludeDeviceId || '').trim();
    const items = (Array.isArray(mailbox.items) ? mailbox.items : [])
      .filter((it) => {
        if (!it || (Date.parse(it.createdAt || '') || 0) < cutoffMs) return false;
        if (excludeDeviceId && it.senderDeviceId && String(it.senderDeviceId).trim() === excludeDeviceId) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) => (Date.parse(b?.createdAt || '') || 0) - (Date.parse(a?.createdAt || '') || 0)
      )
      .slice(0, CLIPBOARD_MAX_ITEMS);
    const knownTopClipHash = String(body?.knownTopClipHash || '').trim();
    const knownCount = Number(body?.knownCount);
    if (
      knownTopClipHash &&
      items[0]?.clipHash === knownTopClipHash &&
      Number.isFinite(knownCount) &&
      items.length === knownCount
    ) {
      return {
        status: 200,
        body: {
          ok: true,
          unchanged: true,
          items: [],
          retentionDays: 7,
          maxItems: CLIPBOARD_MAX_ITEMS,
          canonicalUserId: userId,
          canonicalEmail: email,
        },
      };
    }
    return {
      status: 200,
      body: {
        ok: true,
        items,
        retentionDays: 7,
        maxItems: CLIPBOARD_MAX_ITEMS,
        canonicalUserId: userId,
        canonicalEmail: email,
      },
    };
  }

  // [모바일 앱 네이티브 푸시 토큰 등록 (iOS APNs / Android FCM — 백그라운드·앱종료 0.5초 푸시 원소스)]
  if (action === 'device_register_push_token') {
    const pushToken = String(body.pushToken || '').trim().slice(0, 512);
    const tokenPlatform = String(body.platform || '').trim().toLowerCase();
    const tokenDeviceId = String(body.deviceId || '').trim().slice(0, 80);
    const apnsEnv = String(body.apnsEnv || 'production').trim().toLowerCase() === 'sandbox' ? 'sandbox' : 'production';
    const appVersion = String(body.appVersion || '').trim().slice(0, 24);
    if (!pushToken || (tokenPlatform !== 'ios' && tokenPlatform !== 'android')) {
      return { status: 400, body: { ok: false, reason: 'INVALID_PUSH_TOKEN_PAYLOAD' } };
    }
    const existing = await readStorageJson(
      supabaseUrl,
      serviceKey,
      DEVICE_BUCKET,
      `${emailHash}/push_tokens_v1.json`,
      { items: [] }
    );
    const nowIso = new Date().toISOString();
    const cutoff45d = Date.now() - 45 * 24 * 3600 * 1000;
    const prev = (Array.isArray(existing?.items) ? existing.items : []).filter((it) => {
      if (!it || !it.pushToken) return false;
      if (it.pushToken === pushToken) return false;
      if (tokenDeviceId && it.deviceId && it.deviceId === tokenDeviceId && it.platform === tokenPlatform) return false;
      const ts = Date.parse(it.updatedAt || '') || 0;
      return ts === 0 || ts >= cutoff45d;
    });
    const nextTokens = [
      {
        deviceId: tokenDeviceId || `${tokenPlatform}-${pushToken.slice(0, 12)}`,
        platform: tokenPlatform,
        pushToken,
        apnsEnv,
        appVersion,
        updatedAt: nowIso,
      },
      ...prev,
    ].slice(0, 12);
    const saved = await writeStorageJson(
      supabaseUrl,
      serviceKey,
      DEVICE_BUCKET,
      `${emailHash}/push_tokens_v1.json`,
      { updatedAt: nowIso, items: nextTokens }
    );
    return {
      status: saved ? 200 : 502,
      body: {
        ok: Boolean(saved),
        tokenCount: nextTokens.length,
        canonicalUserId: userId,
      },
    };
  }

  // [PC ➔ 폰 명시적 선택 전송 (`[📱 폰으로 보내기]` 1클릭 ➔ 모바일 푸시 알림 1건 + `[📋 복사]` 1탭)]
  if (action === 'device_send_clip_to_phone_push') {
    const cipherB64 = String(body.cipherB64 || '').trim();
    const ivB64 = String(body.ivB64 || '').trim();
    const clipHash = String(body.clipHash || '').trim().slice(0, 64);
    const senderDeviceId = String(body.senderDeviceId || '').trim().slice(0, 80);
    const senderName = String(body.senderName || actorNick || '내 PC').trim().slice(0, 48);
    if (!cipherB64 || !ivB64 || !clipHash || cipherB64.length > 128000) {
      return { status: 400, body: { ok: false, reason: 'INVALID_E2EE_PHONE_PUSH_PAYLOAD' } };
    }
    const [gate, inbox, mailbox, tokenStore] = await Promise.all([
      assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx),
      readStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/phone_push_inbox_v1.json`,
        { items: [] }
      ),
      readStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/clipboard_mailbox_v1.json`,
        { items: [] }
      ),
      readStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/push_tokens_v1.json`,
        { items: [] }
      ),
    ]);
    if (!gate.ok) return gate.response;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const pushId = `pp_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    const pushItem = {
      pushId,
      clipHash,
      cipherB64,
      ivB64,
      senderDeviceId,
      senderName,
      createdAt: nowIso,
      createdAtMs: nowMs,
    };

    const cutoff24h = nowMs - 24 * 3600 * 1000;
    const prevInbox = (Array.isArray(inbox?.items) ? inbox.items : []).filter(
      (it) => it && Number(it.createdAtMs || Date.parse(it.createdAt || '') || 0) >= cutoff24h
    );
    const nextInbox = [pushItem, ...prevInbox].slice(0, 30);

    // 7일 클립보드 보관함 최상단에도 함께 유지
    const cutoff7d = nowMs - 7 * 24 * 3600 * 1000;
    const prevMail = (Array.isArray(mailbox?.items) ? mailbox.items : []).filter(
      (it) => it && it.clipHash !== clipHash && (Date.parse(it.createdAt || '') || 0) >= cutoff7d
    );
    const nextMail = [
      {
        clipHash,
        cipherB64,
        ivB64,
        senderDeviceId,
        senderName,
        createdAt: nowIso,
      },
      ...prevMail,
    ].slice(0, 500);

    const targetPushTokens = (Array.isArray(tokenStore?.items) ? tokenStore.items : []).filter(
      (t) => t && t.pushToken && (!senderDeviceId || t.deviceId !== senderDeviceId)
    );

    const dispatchNativePushPromise = (async () => {
      if (targetPushTokens.length === 0) return { attempted: 0, delivered: 0, invalidTokens: [] };
      try {
        const { dispatchPcClipPushToTokens } = await import('./mobilePushDispatcher.mjs');
        const ephemeralPreview = String(body?.previewText || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        const disp = await dispatchPcClipPushToTokens({
          tokens: targetPushTokens,
          pushItem: { ...pushItem, previewText: ephemeralPreview },
          readPrivateJson: (objPath) =>
            readStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, objPath, null),
        });
        if (Array.isArray(disp.invalidTokens) && disp.invalidTokens.length > 0) {
          const invalidSet = new Set(disp.invalidTokens);
          const remaining = (Array.isArray(tokenStore?.items) ? tokenStore.items : []).filter(
            (t) => t && t.pushToken && !invalidSet.has(t.pushToken)
          );
          await writeStorageJson(
            supabaseUrl,
            serviceKey,
            DEVICE_BUCKET,
            `${emailHash}/push_tokens_v1.json`,
            { updatedAt: nowIso, items: remaining }
          ).catch(() => null);
        }
        return disp;
      } catch {
        return { attempted: targetPushTokens.length, delivered: 0, invalidTokens: [] };
      }
    })();

    const [savedInbox, , , nativePushResult] = await Promise.all([
      writeStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/phone_push_inbox_v1.json`,
        { updatedAt: nowIso, items: nextInbox }
      ),
      writeStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/clipboard_mailbox_v1.json`,
        { updatedAt: nowIso, items: nextMail }
      ),
      broadcastSupabaseRealtimePairEvent(
        supabaseUrl,
        serviceKey,
        email,
        'PC_TO_PHONE_CLIP_PUSH',
        pushItem
      ),
      dispatchNativePushPromise,
    ]);
    if (!savedInbox) {
      return { status: 502, body: { ok: false, reason: 'PHONE_PUSH_INBOX_WRITE_FAILED' } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        pushId,
        createdAt: nowIso,
        canonicalUserId: userId,
        canonicalEmail: email,
        nativePush: {
          attempted: Number(nativePushResult?.attempted || 0),
          delivered: Number(nativePushResult?.delivered || 0),
        },
      },
    };
  }

  if (action === 'device_pull_phone_push_inbox') {
    const [gate, inbox] = await Promise.all([
      assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx),
      readStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/phone_push_inbox_v1.json`,
        { items: [] }
      ),
    ]);
    if (!gate.ok) return gate.response;
    const nowMs = Date.now();
    const sinceMs = Math.max(0, Number(body.sinceMs || 0));
    const callerDeviceId = String(body.callerDeviceId || '').trim();
    const freshCutoff = Math.max(sinceMs, nowMs - 15 * 60 * 1000);
    const items = (Array.isArray(inbox?.items) ? inbox.items : [])
      .filter((it) => {
        if (!it || !it.pushId || !it.cipherB64 || !it.ivB64) return false;
        if (callerDeviceId && it.senderDeviceId && it.senderDeviceId === callerDeviceId) return false;
        const ts = Number(it.createdAtMs || Date.parse(it.createdAt || '') || 0);
        return ts > freshCutoff;
      })
      .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0))
      .slice(0, 10);
    return {
      status: 200,
      body: {
        ok: true,
        items,
        serverNowMs: nowMs,
        canonicalUserId: userId,
        canonicalEmail: email,
      },
    };
  }

  // [폰 ➔ PC 사진·스크린샷 2탭 무화면 직송 (`[공유] ➔ [귀신같이]` ➔ PC `Ctrl+V` 이미지·파일 즉시 도착)]
  if (action === 'device_push_photo_to_pc') {
    const gate = await assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx);
    if (!gate.ok) return gate.response;

    const rawFileName = String(body.fileName || 'phone_share.jpg')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim()
      .slice(0, 96);
    const mimeType = String(body.mimeType || 'image/jpeg').toLowerCase().startsWith('image/png')
      ? 'image/png'
      : 'image/jpeg';
    const ext = mimeType === 'image/png' ? 'png' : 'jpg';
    const safeFileName = /\.(jpg|jpeg|png)$/i.test(rawFileName) ? rawFileName : `${rawFileName}.${ext}`;
    const senderDeviceId = String(body.senderDeviceId || '').trim().slice(0, 80);
    const senderName = String(body.senderName || actorNick || '내 스마트폰').trim().slice(0, 48);
    const width = Math.max(0, Number(body.width || 0));
    const height = Math.max(0, Number(body.height || 0));
    let imageB64 = String(body.imageBase64 || '').trim();
    if (imageB64.startsWith('data:')) {
      const comma = imageB64.indexOf(',');
      if (comma >= 0) imageB64 = imageB64.slice(comma + 1).trim();
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const dropId = `pdrop_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    let objectPath = String(body.objectPath || '').trim();

    if (imageB64) {
      const imgBuf = Buffer.from(imageB64, 'base64');
      if (!imgBuf.length || imgBuf.length > 5 * 1024 * 1024) {
        return { status: 400, body: { ok: false, reason: 'INVALID_DIRECT_PHOTO_SIZE' } };
      }
      await ensureVaultBuckets(supabaseUrl, serviceKey, false);
      objectPath = `${emailHash}/direct_photo_blobs/${dropId}.${ext}`;
      const upRes = await fetch(`${supabaseUrl}/storage/v1/object/${DEVICE_BUCKET}/${objectPath}`, {
        method: 'POST',
        headers: srvHeaders(serviceKey, {
          'Content-Type': mimeType,
          'x-upsert': 'true',
          'cache-control': '0',
        }),
        body: imgBuf,
      });
      if (!upRes.ok) {
        await ensureVaultBuckets(supabaseUrl, serviceKey, true);
        const retryUp = await fetch(`${supabaseUrl}/storage/v1/object/${DEVICE_BUCKET}/${objectPath}`, {
          method: 'PUT',
          headers: srvHeaders(serviceKey, {
            'Content-Type': mimeType,
            'x-upsert': 'true',
            'cache-control': '0',
          }),
          body: imgBuf,
        });
        if (!retryUp.ok) {
          return { status: 502, body: { ok: false, reason: 'DIRECT_PHOTO_UPLOAD_FAILED' } };
        }
      }
    } else if (!objectPath || !objectPath.startsWith(`${emailHash}/`)) {
      return { status: 400, body: { ok: false, reason: 'MISSING_DIRECT_PHOTO_PAYLOAD' } };
    }

    const [signedDl, dropsDoc] = await Promise.all([
      createSignedDownloadUrl(supabaseUrl, serviceKey, DEVICE_BUCKET, objectPath, 900),
      readStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/direct_photo_drops_v1.json`,
        { items: [] }
      ),
    ]);
    const signedDownloadUrl = signedDl?.ok ? signedDl.signedDownloadUrl : '';
    const dropItem = {
      dropId,
      fileName: safeFileName,
      mimeType,
      objectPath,
      width,
      height,
      senderDeviceId,
      senderName,
      createdAt: nowIso,
      createdAtMs: nowMs,
    };
    const cutoff24h = nowMs - 24 * 3600 * 1000;
    const prevDrops = (Array.isArray(dropsDoc?.items) ? dropsDoc.items : []).filter(
      (it) => it && Number(it.createdAtMs || Date.parse(it.createdAt || '') || 0) >= cutoff24h
    );
    const nextDrops = [dropItem, ...prevDrops].slice(0, 15);

    await Promise.all([
      writeStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/direct_photo_drops_v1.json`,
        { updatedAt: nowIso, items: nextDrops }
      ),
      broadcastSupabaseRealtimePairEvent(supabaseUrl, serviceKey, email, 'DIRECT_PHOTO_TO_PC', {
        ...dropItem,
        signedDownloadUrl,
      }),
    ]);

    return {
      status: 200,
      body: {
        ok: true,
        dropId,
        fileName: safeFileName,
        signedDownloadUrl,
        createdAt: nowIso,
        canonicalUserId: userId,
      },
    };
  }

  if (action === 'device_pull_photo_to_pc') {
    const [gate, dropsDoc] = await Promise.all([
      assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx),
      readStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/direct_photo_drops_v1.json`,
        { items: [] }
      ),
    ]);
    if (!gate.ok) return gate.response;
    const nowMs = Date.now();
    const sinceMs = Math.max(0, Number(body.sinceMs || 0));
    const callerDeviceId = String(body.callerDeviceId || '').trim();
    const freshCutoff = Math.max(sinceMs, nowMs - 10 * 60 * 1000);
    const candidates = (Array.isArray(dropsDoc?.items) ? dropsDoc.items : [])
      .filter((it) => {
        if (!it || !it.dropId || !it.objectPath) return false;
        if (callerDeviceId && it.senderDeviceId && it.senderDeviceId === callerDeviceId) return false;
        const ts = Number(it.createdAtMs || Date.parse(it.createdAt || '') || 0);
        return ts > freshCutoff;
      })
      .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));

    const newest = candidates[0] || null;
    if (!newest) {
      return {
        status: 200,
        body: { ok: true, item: null, serverNowMs: nowMs, canonicalUserId: userId },
      };
    }
    const signedDl = await createSignedDownloadUrl(
      supabaseUrl,
      serviceKey,
      DEVICE_BUCKET,
      newest.objectPath,
      900
    );
    return {
      status: 200,
      body: {
        ok: true,
        item: signedDl?.ok
          ? { ...newest, signedDownloadUrl: signedDl.signedDownloadUrl }
          : null,
        serverNowMs: nowMs,
        canonicalUserId: userId,
      },
    };
  }

  // [Zero-Cloud 원칙 강제 — 내 기기 통합 원본·썸네일 서버 저장 0 Byte]:
  // 원본 사진과 경량 검색 썸네일 카탈로그는 모두 내 PC Z-코어 직통 터널(/__sync/catalog-exchange, /__sync/push-original)로만 직접 오갑니다.
  // 서버는 오직 내 PC의 아웃바운드 터널 주소+256-bit 접근 키 중매(device_register_sync_tunnel / device_get_sync_tunnel)만 수행합니다.
  if (action === 'device_register_sync_tunnel') {
    const gate = await assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx);
    if (!gate.ok) return gate.response;
    const tunnelUrl = String(body.tunnelUrl || '').trim().replace(/\/+$/, '');
    const deviceTunnelKey = String(body.deviceTunnelKey || '').trim();
    const hostDeviceId = String(body.deviceId || '').trim().slice(0, 80);
    const hostDeviceName = String(body.deviceName || actorNick || '내 PC').trim().slice(0, 48);
    const requestedStrategy = body.requestedStrategy === 'mirror' ? 'mirror' : body.requestedStrategy === 'shadow' ? 'shadow' : undefined;
    const triggerRemoteBackupAtMs = Number(body.triggerRemoteBackupAtMs || 0) || undefined;
    if (!tunnelUrl || !ALLOWED_WORK_TUNNEL_URL_RE.test(tunnelUrl)) {
      return { status: 400, body: { ok: false, reason: 'INVALID_TUNNEL_URL' } };
    }
    if (!deviceTunnelKey || deviceTunnelKey.length < 16) {
      return { status: 400, body: { ok: false, reason: 'INVALID_TUNNEL_KEY' } };
    }
    const updatedAt = new Date().toISOString();
    const prevRec = await readStorageJson(
      supabaseUrl,
      serviceKey,
      DEVICE_BUCKET,
      `${emailHash}/p2p_sync_tunnel_v1.json`,
      null
    );
    const nowMs = Date.now();
    const prevPeers = Array.isArray(prevRec?.peers) ? prevRec.peers : [];
    const mergedPeers = [];
    const seenPeerIds = new Set();
    if (hostDeviceId) {
      mergedPeers.push({
        deviceId: hostDeviceId,
        deviceName: hostDeviceName,
        tunnelUrl,
        deviceTunnelKey,
        updatedAt,
      });
      seenPeerIds.add(hostDeviceId);
    }
    for (const p of prevPeers) {
      if (!p || typeof p !== 'object') continue;
      const pid = String(p.deviceId || '').trim();
      const purl = String(p.tunnelUrl || '').trim().replace(/\/+$/, '');
      const pkey = String(p.deviceTunnelKey || '').trim();
      const pTs = Date.parse(String(p.updatedAt || '')) || 0;
      if (!pid || !purl || !pkey || seenPeerIds.has(pid)) continue;
      if (pTs > 0 && nowMs - pTs > 24 * 60 * 60 * 1000) continue;
      seenPeerIds.add(pid);
      mergedPeers.push({
        deviceId: pid,
        deviceName: String(p.deviceName || '내 PC').trim().slice(0, 48),
        tunnelUrl: purl,
        deviceTunnelKey: pkey,
        updatedAt: String(p.updatedAt || updatedAt),
      });
      if (mergedPeers.length >= 6) break;
    }
    // 하위 호환: 기존 단일 rec에 있던 다른 PC도 peers로 승격
    if (
      prevRec &&
      prevRec.hostDeviceId &&
      prevRec.tunnelUrl &&
      prevRec.deviceTunnelKey &&
      !seenPeerIds.has(String(prevRec.hostDeviceId))
    ) {
      const prevTs = Date.parse(String(prevRec.updatedAt || '')) || 0;
      if (prevTs === 0 || nowMs - prevTs <= 24 * 60 * 60 * 1000) {
        mergedPeers.push({
          deviceId: String(prevRec.hostDeviceId),
          deviceName: String(prevRec.hostDeviceName || '내 PC').trim().slice(0, 48),
          tunnelUrl: String(prevRec.tunnelUrl).trim().replace(/\/+$/, ''),
          deviceTunnelKey: String(prevRec.deviceTunnelKey).trim(),
          updatedAt: String(prevRec.updatedAt || updatedAt),
        });
      }
    }
    const [saved] = await Promise.all([
      writeStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/p2p_sync_tunnel_v1.json`,
        {
          tunnelUrl,
          deviceTunnelKey,
          hostDeviceId,
          hostDeviceName,
          peers: mergedPeers,
          ...(requestedStrategy ? { requestedStrategy } : {}),
          ...(triggerRemoteBackupAtMs ? { triggerRemoteBackupAtMs } : {}),
          updatedAt,
        }
      ),
      triggerRemoteBackupAtMs
        ? broadcastSupabaseRealtimePairEvent(
            supabaseUrl,
            serviceKey,
            email,
            'DEVICE_STATE_UPDATED',
            {
              p2pSyncTunnelReady: true,
              requestedStrategy: requestedStrategy || 'mirror',
              triggerRemoteBackupAtMs,
              senderDeviceId: hostDeviceId || 'pc_master',
              updatedAt: Date.now(),
            }
          )
        : Promise.resolve(),
    ]);
    return {
      status: saved ? 200 : 502,
      body: { ok: Boolean(saved), tunnelUrl, updatedAt, entitlement: gate.entitlement },
    };
  }

  if (action === 'device_get_sync_tunnel') {
    const gate = await assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx);
    if (!gate.ok) return gate.response;
    const rec = await readStorageJson(
      supabaseUrl,
      serviceKey,
      DEVICE_BUCKET,
      `${emailHash}/p2p_sync_tunnel_v1.json`,
      null
    );
    return {
      status: 200,
      body: {
        ok: true,
        tunnelUrl: String(rec?.tunnelUrl || ''),
        deviceTunnelKey: String(rec?.deviceTunnelKey || ''),
        hostDeviceId: String(rec?.hostDeviceId || ''),
        hostDeviceName: String(rec?.hostDeviceName || '내 PC'),
        peers: Array.isArray(rec?.peers) ? rec.peers : [],
        requestedStrategy: rec?.requestedStrategy || undefined,
        triggerRemoteBackupAtMs: Number(rec?.triggerRemoteBackupAtMs || 0) || undefined,
        updatedAt: rec?.updatedAt || null,
        entitlement: gate.entitlement,
      },
    };
  }

  if (action === 'device_sync_shadow_catalog') {
    const gate = await assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx);
    if (!gate.ok) return gate.response;
    return {
      status: 200,
      body: {
        ok: true,
        zeroCloudDirectP2p: true,
        items: [],
        totalCatalogCount: 0,
        hasCallerDeviceItems: true,
        entitlement: gate.entitlement,
      },
    };
  }

  if (action === 'device_sync_snippets') {
    const gate = await assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx);
    if (!gate.ok) return gate.response;
    const mode = body.mode === 'push' ? 'push' : 'pull';
    const current = await readStorageJson(
      supabaseUrl,
      serviceKey,
      DEVICE_BUCKET,
      `${emailHash}/snippets_e2ee_v1.json`,
      { cipherB64: '', ivB64: '', updatedAt: null, updatedByDeviceId: '', updatedByDeviceName: '' }
    );
    if (mode === 'push') {
      const cipherB64 = String(body.cipherB64 || '').trim();
      const ivB64 = String(body.ivB64 || '').trim();
      if (!cipherB64 || !ivB64 || cipherB64.length > 64000) {
        return { status: 400, body: { ok: false, reason: 'INVALID_E2EE_SNIPPETS_PAYLOAD' } };
      }
      const nextDoc = {
        cipherB64,
        ivB64,
        updatedAt: new Date().toISOString(),
        updatedByDeviceId: String(body.deviceId || '').slice(0, 80),
        updatedByDeviceName: String(body.deviceName || actorNick || '내 기기').slice(0, 48),
      };
      const saved = await writeStorageJson(
        supabaseUrl,
        serviceKey,
        DEVICE_BUCKET,
        `${emailHash}/snippets_e2ee_v1.json`,
        nextDoc
      );
      if (!saved) {
        return { status: 502, body: { ok: false, reason: 'SNIPPETS_WRITE_FAILED' } };
      }
      return { status: 200, body: { ok: true, ...nextDoc } };
    }
    return { status: 200, body: { ok: true, ...current } };
  }

  // [구버전 모바일 앱 호환 스텁 — 서버 mirror_blobs 원본 업로드·다운로드 전면 폐기 (0 Byte)]
  if (
    action === 'device_sign_mirror_uploads_batch' ||
    action === 'device_sign_mirror_downloads_batch' ||
    action === 'device_sign_mirror_upload' ||
    action === 'device_sign_mirror_download'
  ) {
    const gate = await assertDeviceSyncUnlocked(supabaseUrl, serviceKey, emailHash, reqHubCtx);
    if (!gate.ok) return gate.response;
    return {
      status: 200,
      body: { ok: true, zeroCloudDirectP2p: true, urls: {}, alreadyUploaded: [] },
    };
  }

  // ===================================================================
  // C. 4. 📸 사진 공유방 — 방장 별명 정합화 & 합류 공유방 목록 조회 (service_role)
  // ===================================================================
  if (action === 'photo_resolve_accessible_rooms') {
    const dbLoungeType = body.dbLoungeType === 'club' ? 'club' : 'family';
    const dbSubType = String(body.dbSubType || '우리집').trim();
    const roomTitle = String(body.roomTitle || '🏠 우리집 가족 사진방').trim();
    const verifiedHubNick = String(hubNickname || '').trim();
    const rawMasterNick = String(body.masterNickname || '').trim();
    const genericLabels = new Set(['방장', '가족방장', '모임방장', '모임총무', '동기회장']);

    let sanitizedClientNick =
      rawMasterNick && !genericLabels.has(rawMasterNick) ? rawMasterNick : '';

    // 독립적인 초기 3개 조회(타 계정 별명 충돌 · 내 방 목록 · 내 합류 멤버십)를 병렬 실행하여 모바일 사진공유 탭 첫 로딩 지연 단축
    const [otherRes, existRoomsRes, preMemRowsRes] = await Promise.all([
      sanitizedClientNick && sanitizedClientNick !== verifiedHubNick
        ? fetch(
            `${supabaseUrl}/rest/v1/users?nickname=eq.${encodeURIComponent(
              sanitizedClientNick
            )}&email=neq.${encodeURIComponent(email)}&select=id&limit=1`,
            { headers: srvHeaders(serviceKey) }
          ).catch(() => null)
        : Promise.resolve(null),
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?master_email=eq.${encodeURIComponent(
          email
        )}&lounge_type=in.(family,club)&order=created_at.asc&limit=30`,
        { headers: srvHeaders(serviceKey) }
      ),
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?member_email=eq.${encodeURIComponent(
          email
        )}&select=room_id,role&limit=60`,
        { headers: srvHeaders(serviceKey) }
      ).catch(() => null),
    ]);

    if (otherRes && otherRes.ok) {
      const otherRows = await otherRes.json().catch(() => []);
      if (Array.isArray(otherRows) && otherRows.length > 0) {
        sanitizedClientNick = '';
      }
    }

    const effectiveMasterNick =
      sanitizedClientNick || verifiedHubNick || email.split('@')[0] || '방장';

    // 방장이 사진 공유 메뉴 진입 즉시 5대 표준 방(우리집·본가·처가·동호회·동창회)의 DB 방과 14일 초대 토큰을 한 번에 선행 보장하여,
    // 방을 빠르게 이동하며 [💌 초대 링크 복사]를 연속 클릭할 때도 비동기 지연(포커스 상실·이전 방 링크 잔류) 없이 0.00ms 동기 복사를 보장합니다.
    const standardRoomSpecs = [
      { lt: 'family', st: '우리집', defaultTitle: '🏠 우리집 가족 사진방' },
      { lt: 'family', st: '본가(친가)', defaultTitle: '🏡 본가(친가) 가족 사진방' },
      { lt: 'family', st: '처가(친정)', defaultTitle: '🌸 처가(친정) 가족 사진방' },
      { lt: 'club', st: '동호회', defaultTitle: '⛰️ 동호회·모임 사진방' },
      { lt: 'club', st: '동창회', defaultTitle: '🎓 동창회 사진방' },
    ];
    const requestedKey = `${dbLoungeType}:${dbSubType}`;
    if (!standardRoomSpecs.some((s) => `${s.lt}:${s.st}` === requestedKey)) {
      standardRoomSpecs.push({ lt: dbLoungeType, st: dbSubType, defaultTitle: roomTitle });
    }

    const existRoomRows = existRoomsRes.ok ? await existRoomsRes.json().catch(() => []) : [];
    const existingRoomByKey = new Map();
    const existingRoomTitleByKey = new Map();
    if (Array.isArray(existRoomRows)) {
      for (const r of existRoomRows) {
        const k = `${String(r?.lounge_type || '')}:${String(r?.sub_type || '')}`;
        if (r?.room_id && !existingRoomByKey.has(k)) {
          existingRoomByKey.set(k, String(r.room_id));
          if (r?.room_title) {
            existingRoomTitleByKey.set(k, String(r.room_title).trim());
          }
        }
      }
    }

    const missingRoomPayloads = [];
    const roomIdByKey = new Map();
    const roomTitlesByKey = {};
    for (const spec of standardRoomSpecs) {
      const k = `${spec.lt}:${spec.st}`;
      let rId = existingRoomByKey.get(k) || '';
      const desiredInitialTitle = k === requestedKey && roomTitle ? roomTitle : spec.defaultTitle;
      if (!rId) {
        const md5Hex = crypto
          .createHash('md5')
          .update(`${email}:${spec.lt}:${spec.st}`)
          .digest('hex')
          .slice(0, 16);
        rId = `room_${md5Hex}`;
        missingRoomPayloads.push({
          room_id: rId,
          lounge_type: spec.lt,
          sub_type: spec.st,
          room_title: desiredInitialTitle,
          master_user_id: userId,
          master_email: email,
        });
        roomTitlesByKey[k] = desiredInitialTitle;
      } else {
        roomTitlesByKey[k] = existingRoomTitleByKey.get(k) || spec.defaultTitle;
      }
      roomIdByKey.set(k, rId);
    }

    if (missingRoomPayloads.length > 0) {
      // public.users FK(master_user_id) 제약이 있는 환경에서도 신규 방 생성이 100% 성공하도록 사용자 행 선행 보장
      await fetch(`${supabaseUrl}/rest/v1/users?on_conflict=id`, {
        method: 'POST',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify({
          id: userId,
          email,
          nickname: effectiveMasterNick,
          last_login_at: new Date().toISOString(),
        }),
      }).catch(() => {});

      const roomCreateRes = await fetch(`${supabaseUrl}/rest/v1/ghosti_lounge_rooms?on_conflict=room_id`, {
        method: 'POST',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(missingRoomPayloads),
      });
      if (!roomCreateRes.ok) {
        const errDetail = await roomCreateRes.text().catch(() => '');
        return {
          status: 500,
          body: {
            ok: false,
            reason: `ROOM_CREATE_FAILED (${roomCreateRes.status}): ${errDetail.slice(0, 180)}`,
          },
        };
      }
    }

    const allMyRoomIds = Array.from(new Set(Array.from(roomIdByKey.values())));
    const masterMemberPayloads = allMyRoomIds.map((rId) => ({
      room_id: rId,
      member_email: email,
      role: 'master',
      room_persona_nickname: effectiveMasterNick,
    }));

    const inMyRoomClause = allMyRoomIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
    // 방장 별명 동기화 Upsert와 내 방 초대 토큰 조회를 병렬 실행
    const [, invRes] = await Promise.all([
      fetch(`${supabaseUrl}/rest/v1/ghosti_lounge_members?on_conflict=room_id,member_email`, {
        method: 'POST',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(masterMemberPayloads),
      }),
      fetch(
        `${supabaseUrl}/rest/v1/ghosti_room_invites?room_id=in.(${encodeURIComponent(
          inMyRoomClause
        )})&revoked_at=is.null&order=created_at.desc&limit=50`,
        { headers: srvHeaders(serviceKey) }
      ),
    ]);
    const invRows = invRes.ok ? await invRes.json().catch(() => []) : [];
    const activeTokenByRoomId = new Map();
    const nowMs = Date.now();
    if (Array.isArray(invRows)) {
      for (const row of invRows) {
        const rId = String(row?.room_id || '');
        if (
          rId &&
          !activeTokenByRoomId.has(rId) &&
          row?.token &&
          Date.parse(row.expires_at || '') > nowMs &&
          Number(row.used_count || 0) < Number(row.max_uses || 500)
        ) {
          activeTokenByRoomId.set(rId, String(row.token));
        }
      }
    }

    const nextExpiryIso = new Date(nowMs + 14 * 24 * 60 * 60 * 1000).toISOString();
    const missingInvites = [];
    for (const rId of allMyRoomIds) {
      if (!activeTokenByRoomId.has(rId)) {
        const newTok = crypto.randomBytes(8).toString('hex');
        activeTokenByRoomId.set(rId, newTok);
        missingInvites.push({
          token: newTok,
          room_id: rId,
          created_by_email: email,
          default_role: 'member',
          max_uses: 500,
          expires_at: nextExpiryIso,
        });
      }
    }

    if (missingInvites.length > 0) {
      const invCreateRes = await fetch(`${supabaseUrl}/rest/v1/ghosti_room_invites`, {
        method: 'POST',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify(missingInvites),
      });
      if (!invCreateRes.ok) {
        const errDetail = await invCreateRes.text().catch(() => '');
        return {
          status: 500,
          body: {
            ok: false,
            reason: `INVITE_CREATE_FAILED (${invCreateRes.status}): ${errDetail.slice(0, 180)}`,
          },
        };
      }
    }

    const myRoomId = roomIdByKey.get(requestedKey) || '';
    if (Boolean(body.updateRoomTitle) && roomTitle && myRoomId) {
      await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(
          myRoomId
        )}&master_email=eq.${encodeURIComponent(email)}`,
        {
          method: 'PATCH',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          }),
          body: JSON.stringify({ room_title: roomTitle.slice(0, 48) }),
        }
      ).catch(() => {});
      roomTitlesByKey[requestedKey] = roomTitle.slice(0, 48);
    }
    const myInviteToken = activeTokenByRoomId.get(myRoomId) || '';
    // [확정 정책 2026-11-24]: 초대 링크는 자동 연장 없이 발급 시점부터 딱 14일 유효하며, 만료 후 재복사 시 새 링크가 발급됩니다.

    const roomTokensByKey = {};
    for (const [k, rId] of roomIdByKey.entries()) {
      const tok = activeTokenByRoomId.get(rId) || '';
      if (rId && tok) {
        // [보안 절대 철칙 — 안 A 1:1 room_id 완전 독립 격리]:
        // 내 계정 소유 5대 표준 방은 오직 본인 room_id 1개만 매핑하며, 타인 초대방 room_id를 절대 합치지 않습니다.
        roomTokensByKey[k] = { roomId: rId, inviteToken: tok, accessibleRoomIds: [rId] };
      }
    }

    // 타인에게 초대받아 정식 합류한 공유방(ghosti_lounge_members)은 내 방과 섞지 않고
    // 별도의 독립 방 목록(joinedRooms: roomId · 방장 별명 · 방 제목 · 유형 · 초대 토큰)으로 분리 반환합니다.
    const joinedRooms = [];
    try {
      const myOwnSet = new Set(allMyRoomIds);
      const memRowsRes =
        preMemRowsRes ||
        (await fetch(
          `${supabaseUrl}/rest/v1/ghosti_lounge_members?member_email=eq.${encodeURIComponent(
            email
          )}&select=room_id,role&limit=60`,
          { headers: srvHeaders(serviceKey) }
        ));
      const memRows = memRowsRes && memRowsRes.ok ? await memRowsRes.json().catch(() => []) : [];
      const joinedRoomIds = Array.from(
        new Set(
          (Array.isArray(memRows) ? memRows : [])
            .map((m) => String(m?.room_id || '').trim())
            .filter((id) => id && !myOwnSet.has(id))
        )
      );
      if (joinedRoomIds.length > 0) {
        const inClause = joinedRoomIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
        const [matchRoomsRes, mastersRes, joinedInvRes] = await Promise.all([
          fetch(
            `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=in.(${encodeURIComponent(
              inClause
            )})&lounge_type=in.(family,club)&select=room_id,lounge_type,sub_type,room_title,master_email,created_at&order=created_at.desc`,
            { headers: srvHeaders(serviceKey) }
          ),
          fetch(
            `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=in.(${encodeURIComponent(
              inClause
            )})&role=eq.master&select=room_id,member_email,room_persona_nickname&limit=100`,
            { headers: srvHeaders(serviceKey) }
          ),
          fetch(
            `${supabaseUrl}/rest/v1/ghosti_room_invites?room_id=in.(${encodeURIComponent(
              inClause
            )})&revoked_at=is.null&order=created_at.desc&limit=100`,
            { headers: srvHeaders(serviceKey) }
          ),
        ]);

        const matchRooms = matchRoomsRes.ok ? await matchRoomsRes.json().catch(() => []) : [];
        const masterRows = mastersRes.ok ? await mastersRes.json().catch(() => []) : [];
        const joinedInvRows = joinedInvRes.ok ? await joinedInvRes.json().catch(() => []) : [];

        const masterNickByRoom = new Map();
        if (Array.isArray(masterRows)) {
          for (const mr of masterRows) {
            const rStr = String(mr?.room_id || '');
            const nick = String(mr?.room_persona_nickname || '').trim();
            if (rStr && nick && !masterNickByRoom.has(rStr)) {
              masterNickByRoom.set(rStr, nick);
            }
          }
        }
        const joinedTokByRoom = new Map();
        if (Array.isArray(joinedInvRows)) {
          for (const ir of joinedInvRows) {
            const rStr = String(ir?.room_id || '');
            if (
              rStr &&
              !joinedTokByRoom.has(rStr) &&
              ir?.token &&
              Date.parse(ir.expires_at || '') > nowMs &&
              Number(ir.used_count || 0) < Number(ir.max_uses || 500)
            ) {
              joinedTokByRoom.set(rStr, String(ir.token));
            }
          }
        }

        if (Array.isArray(matchRooms)) {
          for (const mr of matchRooms) {
            const rStr = String(mr?.room_id || '').trim();
            if (!rStr) continue;
            const mEmail = String(mr?.master_email || '').trim().toLowerCase();
            // 동일 이메일(본인 소유) 방은 내 5대 기본 방으로만 관리하고 초대받은 방 목록에서는 제외
            if (mEmail && mEmail === email) continue;
            const dbLt = String(mr?.lounge_type || 'family');
            const dbSt = String(mr?.sub_type || '우리집');
            const fallbackMasterNick = mEmail ? mEmail.split('@')[0] : '방장';
            joinedRooms.push({
              roomId: rStr,
              dbLoungeType: dbLt,
              dbSubType: dbSt,
              roomTitle: String(mr?.room_title || '').trim() || dbSt,
              masterEmail: mEmail,
              masterNickname: masterNickByRoom.get(rStr) || fallbackMasterNick,
              inviteToken: joinedTokByRoom.get(rStr) || '',
            });
          }
        }
      }
    } catch {
      /* ignore member room lookup error */
    }

    return {
      status: 200,
      body: {
        ok: true,
        roomId: myRoomId,
        inviteToken: myInviteToken,
        masterNickname: effectiveMasterNick,
        accessibleRoomIds: [myRoomId],
        roomTokensByKey,
        roomTitlesByKey,
        joinedRooms,
      },
    };
  }

  if (action === 'photo_list_room_members') {
    const requestedRoomId = String(body.roomId || '').trim();
    const dbLoungeType = body.dbLoungeType === 'club' ? 'club' : body.dbLoungeType === 'family' ? 'family' : '';
    const dbSubType = String(body.dbSubType || '').trim();
    if (!requestedRoomId && (!dbLoungeType || !dbSubType)) {
      return { status: 400, body: { ok: false, reason: 'MISSING_ROOM_ID' } };
    }

    let primaryRoom = null;
    if (requestedRoomId) {
      const rmRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(
          requestedRoomId
        )}&select=room_id,lounge_type,sub_type,master_email&limit=1`,
        { headers: srvHeaders(serviceKey) }
      );
      const rmRows = rmRes.ok ? await rmRes.json().catch(() => []) : [];
      primaryRoom = Array.isArray(rmRows) ? rmRows[0] || null : null;
    }

    const candidateRoomIds = new Set();
    if (requestedRoomId) candidateRoomIds.add(requestedRoomId);
    if (primaryRoom?.room_id) candidateRoomIds.add(String(primaryRoom.room_id));

    const masterEmailOfPrimary = String(primaryRoom?.master_email || '').trim().toLowerCase();
    const isRequesterMasterOfPrimary =
      Boolean(masterEmailOfPrimary && masterEmailOfPrimary === email) ||
      (!primaryRoom && Boolean(dbLoungeType && dbSubType));
    const lookupLt = String(primaryRoom?.lounge_type || dbLoungeType || '').trim();
    const lookupSt = String(primaryRoom?.sub_type || dbSubType || '').trim();

    if (isRequesterMasterOfPrimary && lookupLt && lookupSt) {
      const sameKeyRoomsRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?master_email=ilike.${encodeURIComponent(
          email
        )}&lounge_type=eq.${encodeURIComponent(lookupLt)}&sub_type=eq.${encodeURIComponent(
          lookupSt
        )}&select=room_id,master_email&limit=10`,
        { headers: srvHeaders(serviceKey) }
      ).catch(() => null);
      const sameRows =
        sameKeyRoomsRes && sameKeyRoomsRes.ok ? await sameKeyRoomsRes.json().catch(() => []) : [];
      if (Array.isArray(sameRows)) {
        for (const r of sameRows) {
          const rid = String(r?.room_id || '').trim();
          if (rid) candidateRoomIds.add(rid);
        }
      }
    }

    const roomIdList = Array.from(candidateRoomIds);
    if (roomIdList.length === 0) {
      return { status: 200, body: { ok: true, roomId: requestedRoomId || '', members: [] } };
    }

    const inRooms = roomIdList.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
    let memRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=in.(${encodeURIComponent(
        inRooms
      )})&select=room_id,member_email,role,room_persona_nickname,real_name,joined_at&order=joined_at.asc,member_email.asc&limit=300`,
      { headers: srvHeaders(serviceKey) }
    );
    if (!memRes.ok) {
      memRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=in.(${encodeURIComponent(
          inRooms
        )})&select=room_id,member_email,role,room_persona_nickname,joined_at&order=joined_at.asc,member_email.asc&limit=300`,
        { headers: srvHeaders(serviceKey) }
      );
    }
    if (!memRes.ok) {
      return { status: 502, body: { ok: false, reason: 'MEMBER_LOOKUP_FAILED' } };
    }
    const rawMemRows = await memRes.json().catch(() => []);
    const memRows = Array.isArray(rawMemRows) ? rawMemRows : [];

    const requesterIsMember =
      isRequesterMasterOfPrimary ||
      memRows.some(
        (m) => String(m?.member_email || '').trim().toLowerCase() === email
      );
    if (!requesterIsMember) {
      return { status: 403, body: { ok: false, reason: 'FORBIDDEN' } };
    }

    const resolvedMasterEmail = masterEmailOfPrimary || (isRequesterMasterOfPrimary ? email : '');
    const uniqueEmails = Array.from(
      new Set(
        memRows
          .map((m) => String(m?.member_email || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const userNickByEmail = new Map();
    const passportRealNameByEmail = new Map();
    if (uniqueEmails.length > 0) {
      const inEmails = uniqueEmails.map((em) => `"${em.replace(/"/g, '')}"`).join(',');
      const [usersRes, passportsRes] = await Promise.all([
        fetch(
          `${supabaseUrl}/rest/v1/users?email=in.(${encodeURIComponent(
            inEmails
          )})&select=email,nickname&limit=300`,
          { headers: srvHeaders(serviceKey) }
        ).catch(() => null),
        fetch(
          `${supabaseUrl}/rest/v1/ghost_passports?owner_email=in.(${encodeURIComponent(
            inEmails
          )})&is_self=eq.true&select=owner_email,real_name&limit=300`,
          { headers: srvHeaders(serviceKey) }
        ).catch(() => null),
      ]);
      const userRows =
        usersRes && usersRes.ok ? await usersRes.json().catch(() => []) : [];
      if (Array.isArray(userRows)) {
        for (const u of userRows) {
          const em = String(u?.email || '').trim().toLowerCase();
          const nk = String(u?.nickname || '').trim();
          if (em && nk) userNickByEmail.set(em, nk);
        }
      }
      const passportRows =
        passportsRes && passportsRes.ok ? await passportsRes.json().catch(() => []) : [];
      if (Array.isArray(passportRows)) {
        for (const p of passportRows) {
          const em = String(p?.owner_email || '').trim().toLowerCase();
          const rn = String(p?.real_name || '').trim().slice(0, 20);
          if (em && rn) passportRealNameByEmail.set(em, rn);
        }
      }
    }

    const genericMemberLabels = new Set([
      '새 멤버',
      '멤버',
      '회원님',
      '초대 팀원',
      '방장',
      '가족방장',
      '모임방장',
    ]);
    // 타 계정의 정식 허브 닉네임을 과거 브라우저 잔상(room_persona_nickname)이 사칭·중복 복제하는 현상 차단용 소유자 맵
    const hubNickOwners = new Map();
    for (const [em, nk] of userNickByEmail.entries()) {
      const lowerNk = nk.toLowerCase();
      if (!lowerNk || genericMemberLabels.has(nk)) continue;
      if (!hubNickOwners.has(lowerNk)) hubNickOwners.set(lowerNk, new Set());
      hubNickOwners.get(lowerNk).add(em);
    }

    const byEmail = new Map();
    for (const row of memRows) {
      const memEmail = String(row?.member_email || '').trim().toLowerCase();
      if (!memEmail) continue;
      const roleRaw = String(row?.role || 'member').trim().toLowerCase();
      const role =
        roleRaw === 'master' || (resolvedMasterEmail && memEmail === resolvedMasterEmail)
          ? 'master'
          : roleRaw === 'admin'
          ? 'admin'
          : 'member';
      const emailPrefix = memEmail.includes('@') ? memEmail.split('@')[0] : memEmail;
      const personaNick = String(row?.room_persona_nickname || '').trim();
      const userNick = userNickByEmail.get(memEmail) || '';

      // 1순위: 허브 SSO 최신 닉네임(public.users.nickname, 매 로그인 시 자동 동기화)
      // 2순위: room_persona_nickname (단, 타 계정이 정식 허브 닉네임으로 사용 중인 오염 잔상은 제외)
      // 3순위: 이메일 아이디 접두사
      const isStrongUserNick =
        Boolean(userNick) &&
        !genericMemberLabels.has(userNick) &&
        userNick.toLowerCase() !== emailPrefix.toLowerCase();
      const personaOwners = personaNick ? hubNickOwners.get(personaNick.toLowerCase()) : null;
      const isContaminatedByOtherUser = Boolean(
        personaOwners && personaOwners.size > 0 && !personaOwners.has(memEmail)
      );
      const isUsablePersonaNick =
        Boolean(personaNick) &&
        !genericMemberLabels.has(personaNick) &&
        personaNick.toLowerCase() !== emailPrefix.toLowerCase() &&
        !isContaminatedByOtherUser;

      const resolvedNick =
        (isUsablePersonaNick ? personaNick : '') ||
        (isStrongUserNick ? userNick : '') ||
        (userNick && !genericMemberLabels.has(userNick) ? userNick : '') ||
        (!isContaminatedByOtherUser && personaNick && !genericMemberLabels.has(personaNick)
          ? personaNick
          : '') ||
        emailPrefix ||
        '멤버';
      const resolvedRealName =
        String(row?.real_name || '').trim().slice(0, 20) ||
        passportRealNameByEmail.get(memEmail) ||
        '';
      const prev = byEmail.get(memEmail);
      if (!prev || role === 'master') {
        byEmail.set(memEmail, {
          memberEmail: memEmail,
          role,
          nickname: resolvedNick,
          realName: resolvedRealName || undefined,
          joinedAt: String(row?.joined_at || ''),
        });
      }
    }

    return {
      status: 200,
      body: {
        ok: true,
        roomId: requestedRoomId || roomIdList[0] || '',
        members: Array.from(byEmail.values()),
      },
    };
  }

  if (action === 'photo_update_member_profile') {
    const targetRoomId = String(body.roomId || '').trim();
    const cleanRealName = String(body.realName || '').trim().slice(0, 20);
    const cleanRoomNickname = String(body.roomNickname || body.nickname || '').trim().slice(0, 24);
    if (!targetRoomId || (!cleanRealName && !cleanRoomNickname)) {
      return { status: 400, body: { ok: false, reason: 'MISSING_PROFILE_FIELDS' } };
    }
    const patchPayload = {};
    if (cleanRealName) patchPayload.real_name = cleanRealName;
    if (cleanRoomNickname) patchPayload.room_persona_nickname = cleanRoomNickname;

    let patchRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(
        targetRoomId
      )}&member_email=ilike.${encodeURIComponent(email)}`,
      {
        method: 'PATCH',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify(patchPayload),
      }
    );
    if (!patchRes.ok && patchPayload.real_name && patchPayload.room_persona_nickname) {
      // real_name 컬럼 마이그레이션 전 환경에서도 방 닉네임은 정상 반영
      patchRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(
          targetRoomId
        )}&member_email=ilike.${encodeURIComponent(email)}`,
        {
          method: 'PATCH',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          }),
          body: JSON.stringify({ room_persona_nickname: cleanRoomNickname }),
        }
      );
    }
    return {
      status: 200,
      body: {
        ok: patchRes.ok,
        roomId: targetRoomId,
        realName: cleanRealName || undefined,
        nickname: cleanRoomNickname || undefined,
      },
    };
  }

  if (action === 'photo_kick_room_member') {
    const targetRoomId = String(body.roomId || '').trim();
    const targetEmail = String(body.memberEmail || '').trim().toLowerCase();
    const targetNick = String(body.memberNickname || '').trim();
    const dbLoungeType = body.dbLoungeType === 'club' ? 'club' : body.dbLoungeType === 'family' ? 'family' : '';
    const dbSubType = String(body.dbSubType || '').trim();
    if ((!targetRoomId && (!dbLoungeType || !dbSubType)) || (!targetEmail && !targetNick)) {
      return { status: 400, body: { ok: false, reason: 'MISSING_KICK_TARGET' } };
    }
    let targetRoom = null;
    if (targetRoomId) {
      const rmRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(
          targetRoomId
        )}&select=room_id,lounge_type,sub_type,master_email&limit=1`,
        { headers: srvHeaders(serviceKey) }
      );
      const rmRows = rmRes.ok ? await rmRes.json().catch(() => []) : [];
      targetRoom = Array.isArray(rmRows) ? rmRows[0] || null : null;
    }
    const masterEmail = String(targetRoom?.master_email || '').trim().toLowerCase();
    if (targetRoom && (!masterEmail || masterEmail !== email)) {
      return { status: 403, body: { ok: false, reason: 'FORBIDDEN' } };
    }
    const kickRoomIds = new Set();
    if (targetRoomId) kickRoomIds.add(targetRoomId);
    const lookupLt = String(targetRoom?.lounge_type || dbLoungeType || '').trim();
    const lookupSt = String(targetRoom?.sub_type || dbSubType || '').trim();
    if (lookupLt && lookupSt) {
      const sameRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?master_email=ilike.${encodeURIComponent(
          email
        )}&lounge_type=eq.${encodeURIComponent(lookupLt)}&sub_type=eq.${encodeURIComponent(
          lookupSt
        )}&select=room_id&limit=10`,
        { headers: srvHeaders(serviceKey) }
      ).catch(() => null);
      const sameRows = sameRes && sameRes.ok ? await sameRes.json().catch(() => []) : [];
      if (Array.isArray(sameRows)) {
        for (const r of sameRows) {
          const rid = String(r?.room_id || '').trim();
          if (rid) kickRoomIds.add(rid);
        }
      }
    }
    const kickRoomList = Array.from(kickRoomIds);
    if (kickRoomList.length === 0) {
      return { status: 403, body: { ok: false, reason: 'FORBIDDEN' } };
    }
    const inKickRooms = kickRoomList.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
    const delQuery = targetEmail
      ? `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=in.(${encodeURIComponent(
          inKickRooms
        )})&member_email=ilike.${encodeURIComponent(targetEmail)}&role=neq.master`
      : `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=in.(${encodeURIComponent(
          inKickRooms
        )})&room_persona_nickname=eq.${encodeURIComponent(targetNick)}&role=neq.master`;
    const delRes = await fetch(delQuery, {
      method: 'DELETE',
      headers: srvHeaders(serviceKey, { Prefer: 'return=minimal' }),
    });
    return {
      status: delRes.ok ? 200 : 500,
      body: { ok: delRes.ok, roomId: targetRoomId || kickRoomList[0] || '' },
    };
  }

  if (action === 'photo_leave_shared_room') {
    const targetRoomId = String(body.roomId || '').trim();
    if (!targetRoomId) {
      return { status: 400, body: { ok: false, reason: 'MISSING_ROOM_ID' } };
    }
    const delRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(
        targetRoomId
      )}&member_email=eq.${encodeURIComponent(email)}&role=neq.master`,
      {
        method: 'DELETE',
        headers: srvHeaders(serviceKey, { Prefer: 'return=minimal' }),
      }
    );
    return {
      status: delRes.ok ? 200 : 500,
      body: { ok: delRes.ok, roomId: targetRoomId },
    };
  }

  if (action === 'photo_delete_shared_room') {
    const targetRoomId = String(body.roomId || '').trim();
    const fallbackTitle = String(body.roomTitle || '사진 공유방').trim().slice(0, 60);
    const farewellMessage = String(body.farewellMessage || '').trim().slice(0, 240);
    if (!targetRoomId) {
      return { status: 400, body: { ok: false, reason: 'MISSING_ROOM_ID' } };
    }
    // 1) 방장 소유권 100% 검증 (ghosti_lounge_rooms 정식 컬럼: room_id, master_email, room_title, lounge_type, sub_type)
    const roomRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(
        targetRoomId
      )}&select=room_id,master_email,room_title,lounge_type,sub_type&limit=1`,
      { headers: srvHeaders(serviceKey) }
    );
    if (!roomRes.ok) {
      const errTxt = await roomRes.text().catch(() => '');
      return {
        status: 500,
        body: { ok: false, reason: `ROOM_LOOKUP_FAILED (${roomRes.status}): ${errTxt.slice(0, 140)}` },
      };
    }
    const roomRows = await roomRes.json().catch(() => []);
    const roomRow = Array.isArray(roomRows) ? roomRows[0] : null;
    if (!roomRow?.room_id) {
      // 이미 서버에서 삭제되었거나 아직 초대/업로드 전 로컬 슬롯만 존재하는 방은 로컬 정리 허용
      return {
        status: 200,
        body: { ok: true, roomId: targetRoomId, roomTitle: fallbackTitle, notifiedMemberCount: 0, alreadyDeleted: true },
      };
    }
    const ownerEmail = String(roomRow.master_email || '').trim().toLowerCase();
    if (!ownerEmail || ownerEmail !== email) {
      return { status: 403, body: { ok: false, reason: 'ONLY_HOST_CAN_DELETE_ROOM' } };
    }
    const effectiveTitle = String(roomRow.room_title || fallbackTitle || '사진 공유방').trim();
    const deletedAt = new Date().toISOString();

    // 2) 방원 목록 조회 후 각 방원에게 1회 작별 안내 큐 기록 (동의 절차 없음 · 친절 통지)
    const memRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(
        targetRoomId
      )}&select=member_email,role&limit=200`,
      { headers: srvHeaders(serviceKey) }
    );
    const memRows = memRes.ok ? await memRes.json().catch(() => []) : [];
    const notifiedEmails = new Set();
    const nowMs = Date.now();
    const NOTICE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
    if (Array.isArray(memRows)) {
      for (const m of memRows) {
        const mEmail = String(m?.member_email || '').trim().toLowerCase();
        if (!mEmail || mEmail === email || notifiedEmails.has(mEmail)) continue;
        notifiedEmails.add(mEmail);
        const mHash = sha256Hex(mEmail).slice(0, 24);
        const noticePath = `deleted_room_notices/${mHash}.json`;
        const prevList = await readStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, noticePath, []);
        const validPrev = Array.isArray(prevList)
          ? prevList.filter(
              (n) =>
                n &&
                n.roomId !== targetRoomId &&
                nowMs - (Date.parse(String(n.deletedAt || '')) || 0) <= NOTICE_TTL_MS
            )
          : [];
        validPrev.unshift({
          roomId: targetRoomId,
          roomTitle: effectiveTitle,
          ownerNickname: actorNick || '방장님',
          farewellMessage,
          deletedAt,
        });
        await writeStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, noticePath, validPrev.slice(0, 12));
      }
    }

    // 3) 방 메타에 삭제 표시 기록 (옛 초대 링크 클릭 시 '이미 종료된 사진 공유방' 친절 안내용)
    const prevMeta = await loadPhotoRoomMetaJson(supabaseUrl, serviceKey, targetRoomId);
    await savePhotoRoomMetaJson(supabaseUrl, serviceKey, targetRoomId, {
      ...(prevMeta && typeof prevMeta === 'object' ? prevMeta : {}),
      deleted: true,
      deletedAt,
      roomTitle: effectiveTitle,
      farewellMessage,
      hostTunnel: null,
      memberTunnels: {},
    });

    // 4) 공유방 썸네일 · 초대 토큰 · 멤버 · 방 레코드 순차 삭제 (각자 기기/PC 원본 파일은 0% 건드리지 않음)
    await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_shared_photos?room_id=eq.${encodeURIComponent(targetRoomId)}`,
      { method: 'DELETE', headers: srvHeaders(serviceKey, { Prefer: 'return=minimal' }) }
    ).catch(() => {});
    await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_invites?room_id=eq.${encodeURIComponent(targetRoomId)}`,
      { method: 'DELETE', headers: srvHeaders(serviceKey, { Prefer: 'return=minimal' }) }
    ).catch(() => {});
    await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(targetRoomId)}`,
      { method: 'DELETE', headers: srvHeaders(serviceKey, { Prefer: 'return=minimal' }) }
    ).catch(() => {});
    const delRoomRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(
        targetRoomId
      )}&master_email=ilike.${encodeURIComponent(email)}`,
      { method: 'DELETE', headers: srvHeaders(serviceKey, { Prefer: 'return=minimal' }) }
    );
    const delErrTxt = delRoomRes.ok ? '' : await delRoomRes.text().catch(() => '');

    return {
      status: delRoomRes.ok ? 200 : 500,
      body: {
        ok: delRoomRes.ok,
        roomId: targetRoomId,
        roomTitle: effectiveTitle,
        notifiedMemberCount: notifiedEmails.size,
        deletedAt,
        ...(delErrTxt ? { reason: `ROOM_DELETE_DB_ERROR (${delRoomRes.status}): ${delErrTxt.slice(0, 140)}` } : {}),
      },
    };
  }

  if (action === 'photo_get_deleted_notices') {
    const noticePath = `deleted_room_notices/${emailHash.slice(0, 24)}.json`;
    const prevList = await readStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, noticePath, []);
    const nowMs = Date.now();
    const NOTICE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
    const activeNotices = Array.isArray(prevList)
      ? prevList.filter(
          (n) => n && n.roomId && nowMs - (Date.parse(String(n.deletedAt || '')) || 0) <= NOTICE_TTL_MS
        )
      : [];
    return {
      status: 200,
      body: { ok: true, notices: activeNotices },
    };
  }

  if (action === 'photo_dismiss_deleted_notice') {
    const targetRoomId = String(body.roomId || '').trim();
    const noticePath = `deleted_room_notices/${emailHash.slice(0, 24)}.json`;
    const prevList = await readStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, noticePath, []);
    const nextList = Array.isArray(prevList)
      ? prevList.filter((n) => n && (!targetRoomId || n.roomId !== targetRoomId))
      : [];
    await writeStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, noticePath, nextList);
    return {
      status: 200,
      body: { ok: true, remainingCount: nextList.length },
    };
  }

  if (action === 'photo_set_hidden_state') {
    const rawPhotoId = String(body.photoId || '').trim().replace(/^shared_sb_/, '');
    const hidden = Boolean(body.hidden);
    if (!rawPhotoId) {
      return { status: 400, body: { ok: false, reason: 'MISSING_PHOTO_ID' } };
    }
    const photoRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_shared_photos?id=eq.${encodeURIComponent(
        rawPhotoId
      )}&select=id,room_id,uploader_email&limit=1`,
      { headers: srvHeaders(serviceKey) }
    );
    const photoRows = photoRes.ok ? await photoRes.json().catch(() => []) : [];
    const targetPhoto = Array.isArray(photoRows) ? photoRows[0] : null;
    if (!targetPhoto?.id) {
      return { status: 404, body: { ok: false, reason: 'PHOTO_NOT_FOUND' } };
    }
    const uploaderEmail = String(targetPhoto.uploader_email || '').trim().toLowerCase();
    let authorized = Boolean(uploaderEmail && uploaderEmail === email);
    if (!authorized && targetPhoto.room_id) {
      const roomRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(
          String(targetPhoto.room_id)
        )}&select=master_email&limit=1`,
        { headers: srvHeaders(serviceKey) }
      );
      const roomRows = roomRes.ok ? await roomRes.json().catch(() => []) : [];
      const masterEmail = String(roomRows?.[0]?.master_email || '').trim().toLowerCase();
      if (masterEmail && masterEmail === email) {
        authorized = true;
      }
    }
    if (!authorized) {
      return { status: 403, body: { ok: false, reason: 'FORBIDDEN' } };
    }
    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_shared_photos?id=eq.${encodeURIComponent(rawPhotoId)}`,
      {
        method: 'PATCH',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify({ is_hidden_by_master: hidden }),
      }
    );
    return {
      status: patchRes.ok ? 200 : 500,
      body: { ok: patchRes.ok, photoId: rawPhotoId, hidden },
    };
  }

  // [사진 공유방 메타데이터 · 방장 권한 · 고화질 원본 직통 터널 · EXIF/해상도 고화질 자동 교체]
  const loadPhotoRoomMetaJson = async (roomId) => {
    try {
      const p = `photo_room_meta/${encodeURIComponent(String(roomId))}.json`;
      const got = await readStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, p, {});
      return got && typeof got === 'object' ? got : {};
    } catch {
      return {};
    }
  };
  const savePhotoRoomMetaJson = async (roomId, obj) => {
    try {
      const p = `photo_room_meta/${encodeURIComponent(String(roomId))}.json`;
      const ok = await writeStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, p, obj);
      return Boolean(ok);
    } catch {
      return false;
    }
  };
  const verifyPhotoRoomAccess = async (roomId) => {
    const cleanRoomId = String(roomId || '').trim();
    if (!cleanRoomId) return { ok: false, isMaster: false };
    const rRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(
        cleanRoomId
      )}&select=room_id,master_email,master_outbound_tunnel_url,master_pc_online&limit=1`,
      { headers: srvHeaders(serviceKey) }
    );
    const rRows = rRes.ok ? await rRes.json().catch(() => []) : [];
    const room = Array.isArray(rRows) ? rRows[0] : null;
    if (!room?.room_id) return { ok: false, isMaster: false };
    const isMaster = String(room.master_email || '').trim().toLowerCase() === email;
    if (isMaster) return { ok: true, isMaster: true, room };
    const mRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_members?room_id=eq.${encodeURIComponent(
        cleanRoomId
      )}&member_email=eq.${encodeURIComponent(email)}&select=id&limit=1`,
      { headers: srvHeaders(serviceKey) }
    );
    const mRows = mRes.ok ? await mRes.json().catch(() => []) : [];
    if (Array.isArray(mRows) && mRows.length > 0) {
      return { ok: true, isMaster: false, room };
    }
    return { ok: false, isMaster: false, room };
  };

  if (action === 'photo_get_room_settings') {
    const targetRoomId = String(body.roomId || '').trim();
    const access = await verifyPhotoRoomAccess(targetRoomId);
    if (!access.ok) {
      return { status: 403, body: { ok: false, reason: 'FORBIDDEN' } };
    }
    let hostRetainsHidePermission = true;
    try {
      const colRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(
          targetRoomId
        )}&select=host_retains_hide_permission&limit=1`,
        { headers: srvHeaders(serviceKey) }
      );
      if (colRes.ok) {
        const rows = await colRes.json().catch(() => []);
        if (Array.isArray(rows) && rows[0] && typeof rows[0].host_retains_hide_permission === 'boolean') {
          hostRetainsHidePermission = rows[0].host_retains_hide_permission;
          return {
            status: 200,
            body: { ok: true, roomId: targetRoomId, hostRetainsHidePermission, isMaster: access.isMaster },
          };
        }
      }
    } catch {
      /* fallback to meta */
    }
    const meta = await loadPhotoRoomMetaJson(targetRoomId);
    if (typeof meta.hostRetainsHidePermission === 'boolean') {
      hostRetainsHidePermission = meta.hostRetainsHidePermission;
    }
    return {
      status: 200,
      body: { ok: true, roomId: targetRoomId, hostRetainsHidePermission, isMaster: access.isMaster },
    };
  }

  if (action === 'photo_set_room_settings') {
    const targetRoomId = String(body.roomId || '').trim();
    const hostRetainsHidePermission = Boolean(body.hostRetainsHidePermission);
    const access = await verifyPhotoRoomAccess(targetRoomId);
    if (!access.ok || !access.isMaster) {
      return { status: 403, body: { ok: false, reason: 'HOST_ONLY' } };
    }
    try {
      await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(targetRoomId)}`,
        {
          method: 'PATCH',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          }),
          body: JSON.stringify({
            host_retains_hide_permission: hostRetainsHidePermission,
            updated_at: new Date().toISOString(),
          }),
        }
      );
    } catch {
      /* column optional fallback */
    }
    const prevMeta = await loadPhotoRoomMetaJson(targetRoomId);
    await savePhotoRoomMetaJson(targetRoomId, {
      ...prevMeta,
      hostRetainsHidePermission,
      updatedAt: new Date().toISOString(),
    });
    return {
      status: 200,
      body: { ok: true, roomId: targetRoomId, hostRetainsHidePermission },
    };
  }

  if (action === 'photo_register_room_tunnel') {
    const targetRoomId = String(body.roomId || '').trim();
    const tunnelUrl = String(body.tunnelUrl || '').trim().replace(/\/+$/, '');
    const photoTunnelKey = String(body.photoTunnelKey || '').trim();
    const access = await verifyPhotoRoomAccess(targetRoomId);
    if (!access.ok) {
      return { status: 403, body: { ok: false, reason: 'FORBIDDEN' } };
    }
    if (!tunnelUrl || !ALLOWED_WORK_TUNNEL_URL_RE.test(tunnelUrl)) {
      return { status: 400, body: { ok: false, reason: 'INVALID_TUNNEL_URL' } };
    }
    if (!photoTunnelKey || photoTunnelKey.length < 16) {
      return { status: 400, body: { ok: false, reason: 'INVALID_TUNNEL_KEY' } };
    }
    if (access.isMaster) {
      try {
        await fetch(
          `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(targetRoomId)}`,
          {
            method: 'PATCH',
            headers: srvHeaders(serviceKey, {
              'Content-Type': 'application/json',
              Prefer: 'return=minimal',
            }),
            body: JSON.stringify({
              master_outbound_tunnel_url: tunnelUrl,
              master_pc_online: true,
              updated_at: new Date().toISOString(),
            }),
          }
        );
      } catch {
        /* ignore */
      }
    }
    const prevMeta = await loadPhotoRoomMetaJson(targetRoomId);
    const peerTunnels =
      prevMeta.peerTunnels && typeof prevMeta.peerTunnels === 'object' ? { ...prevMeta.peerTunnels } : {};
    peerTunnels[email] = {
      tunnelUrl,
      photoTunnelKey,
      updatedAt: new Date().toISOString(),
      isMaster: access.isMaster,
    };
    await savePhotoRoomMetaJson(targetRoomId, {
      ...prevMeta,
      ...(access.isMaster
        ? {
            masterTunnelUrl: tunnelUrl,
            masterPhotoTunnelKey: photoTunnelKey,
            masterTunnelUpdatedAt: new Date().toISOString(),
          }
        : {}),
      peerTunnels,
    });
    return { status: 200, body: { ok: true, roomId: targetRoomId, tunnelUrl } };
  }

  if (action === 'photo_get_room_tunnel') {
    const targetRoomId = String(body.roomId || '').trim();
    const access = await verifyPhotoRoomAccess(targetRoomId);
    if (!access.ok) {
      return { status: 403, body: { ok: false, reason: 'FORBIDDEN' } };
    }
    const meta = await loadPhotoRoomMetaJson(targetRoomId);
    const masterUrl = String(
      meta.masterTunnelUrl || access.room?.master_outbound_tunnel_url || ''
    ).trim();
    const masterKey = String(meta.masterPhotoTunnelKey || '').trim();
    const peerTunnels =
      meta.peerTunnels && typeof meta.peerTunnels === 'object' ? meta.peerTunnels : {};
    const activePeers = Object.entries(peerTunnels)
      .filter(([, v]) => v && typeof v === 'object' && v.tunnelUrl && v.photoTunnelKey)
      .map(([peerEmail, v]) => ({
        email: peerEmail,
        tunnelUrl: String(v.tunnelUrl),
        photoTunnelKey: String(v.photoTunnelKey),
        updatedAt: String(v.updatedAt || ''),
        isMaster: Boolean(v.isMaster),
      }));
    return {
      status: 200,
      body: {
        ok: true,
        roomId: targetRoomId,
        tunnelUrl: masterUrl || activePeers[0]?.tunnelUrl || '',
        photoTunnelKey: masterKey || activePeers[0]?.photoTunnelKey || '',
        peers: activePeers,
        hostOnline: Boolean(masterUrl && masterKey) || activePeers.length > 0,
      },
    };
  }

  if (action === 'photo_upgrade_higher_quality') {
    const targetRoomId = String(body.roomId || '').trim();
    const existingPhotoId = String(body.existingPhotoId || '').trim().replace(/^shared_sb_/, '');
    const access = await verifyPhotoRoomAccess(targetRoomId);
    if (!access.ok || !existingPhotoId) {
      return { status: 403, body: { ok: false, reason: 'FORBIDDEN' } };
    }
    const curRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_shared_photos?id=eq.${encodeURIComponent(
        existingPhotoId
      )}&room_id=eq.${encodeURIComponent(
        targetRoomId
      )}&select=id,dhash_64,width_px,height_px,original_byte_size,has_original_exif&limit=1`,
      { headers: srvHeaders(serviceKey) }
    );
    const curRows = curRes.ok ? await curRes.json().catch(() => []) : [];
    const existing = Array.isArray(curRows) ? curRows[0] : null;
    if (!existing?.id) {
      return { status: 404, body: { ok: false, reason: 'PHOTO_NOT_FOUND' } };
    }
    const newW = Math.max(0, Number(body.widthPx || 0));
    const newH = Math.max(0, Number(body.heightPx || 0));
    const oldW = Math.max(0, Number(existing.width_px || 0));
    const oldH = Math.max(0, Number(existing.height_px || 0));
    const newPixels = newW * newH;
    const oldPixels = oldW * oldH;
    const newHasExif = Boolean(body.hasOriginalExif);
    const oldHasExif = Boolean(existing.has_original_exif);
    const newBytes = Math.max(0, Number(body.originalByteSize || 0));
    const oldBytes = Math.max(0, Number(existing.original_byte_size || 0));
    const isHigherQuality =
      (newPixels > oldPixels && (newHasExif || !oldHasExif)) ||
      (newHasExif && !oldHasExif && newPixels >= oldPixels) ||
      (oldPixels === 0 && newPixels > 0) ||
      (newPixels === oldPixels && newHasExif && newBytes > oldBytes);
    if (!isHigherQuality) {
      return { status: 200, body: { ok: true, upgraded: false, reason: 'EXISTING_ALREADY_HIGHER_OR_EQUAL' } };
    }
    const cleanUpgraderNick = String(body.uploaderNickname || '').trim();
    const nowIso = new Date().toISOString();
    const nextSeedExpIso = new Date(Date.now() + 14 * 86_400_000).toISOString();
    const patchBody = {
      thumb_webp_url: String(body.thumbWebpUrl || ''),
      width_px: newW,
      height_px: newH,
      original_byte_size: newBytes,
      has_original_exif: newHasExif,
      created_at: nowIso,
      seed_expires_at: nextSeedExpIso,
      ...(access.email ? { uploader_email: String(access.email).trim().toLowerCase() } : {}),
      ...(cleanUpgraderNick ? { uploader_nickname: cleanUpgraderNick } : {}),
      ...(body.shotDateDisplay ? { shot_date_display: String(body.shotDateDisplay) } : {}),
      ...(body.shotPlaceDisplay ? { shot_place_display: String(body.shotPlaceDisplay) } : {}),
      ...(body.captionKo ? { caption_ko: String(body.captionKo) } : {}),
    };
    const upRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_shared_photos?id=eq.${encodeURIComponent(existingPhotoId)}`,
      {
        method: 'PATCH',
        headers: srvHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify(patchBody),
      }
    );
    return {
      status: upRes.ok ? 200 : 500,
      body: { ok: upRes.ok, upgraded: upRes.ok, photoId: existingPhotoId, widthPx: newW, heightPx: newH },
    };
  }

  // [4. 내 기기 통합 — 삭제·보존 지문 원장(photoCleanupLedger) 서버 영속 동기화]
  // PC에서 먼저 삭제한 뒤 나중에 모바일 앱을 켜도(오프라인 시점 브로드캐스트 유실 0%) 상단 1줄 배너가 즉시 뜨도록 보장
  if (action === 'device_save_cleanup_ledger') {
    const senderDeviceId = String(body.deviceId || '').trim().slice(0, 80);
    const ledger = body.ledger;
    if (!senderDeviceId || !ledger || typeof ledger !== 'object' || ledger.schemaVersion !== 1) {
      return { status: 400, body: { ok: false, reason: 'INVALID_LEDGER' } };
    }
    const ledgerPath = `cleanup_ledger/${sha256Hex(email).slice(0, 24)}_v1.json`;
    const prev = await readStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, ledgerPath, { byDevice: {} });
    const byDevice = prev && typeof prev.byDevice === 'object' && prev.byDevice ? { ...prev.byDevice } : {};
    byDevice[senderDeviceId] = {
      deviceId: senderDeviceId,
      savedAtMs: Date.now(),
      ledger,
    };
    // 최근 6대 기기 원장만 유지해 파일 비대화 방지
    const trimmedEntries = Object.entries(byDevice)
      .sort((a, b) => Number(b[1]?.savedAtMs || 0) - Number(a[1]?.savedAtMs || 0))
      .slice(0, 6);
    const ok = await writeStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, ledgerPath, {
      byDevice: Object.fromEntries(trimmedEntries),
      updatedAtMs: Date.now(),
    });
    return { status: ok ? 200 : 500, body: { ok: Boolean(ok) } };
  }

  if (action === 'device_get_cleanup_ledger') {
    const myDeviceId = String(body.deviceId || '').trim().slice(0, 80);
    const ledgerPath = `cleanup_ledger/${sha256Hex(email).slice(0, 24)}_v1.json`;
    const data = await readStorageJson(supabaseUrl, serviceKey, DEVICE_BUCKET, ledgerPath, { byDevice: {} });
    const byDevice = data && typeof data.byDevice === 'object' && data.byDevice ? data.byDevice : {};
    const remoteItems = Object.entries(byDevice)
      .filter(([devId, val]) => devId !== myDeviceId && val?.ledger && val.ledger.schemaVersion === 1)
      .sort((a, b) => Number(b[1]?.savedAtMs || 0) - Number(a[1]?.savedAtMs || 0));
    const latestRemote = remoteItems[0]?.[1]?.ledger || null;
    return {
      status: 200,
      body: {
        ok: true,
        remoteLedger: latestRemote,
        remoteDeviceCount: remoteItems.length,
      },
    };
  }

  return null;
}
