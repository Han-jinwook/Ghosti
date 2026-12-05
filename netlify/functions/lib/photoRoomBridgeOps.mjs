/**
 * [4귀신 전담 — 4. 📸 사진 공유방 Server Bridge Ops (`photo_*` 전용 물리 분리 모듈)]
 * - 3귀신(`3. 📱 내 기기 통합` — workAndDeviceBridgeOps.mjs)과 Git 병합 충돌을 0%로 원천 차단하기 위해 분리됨.
 */
import crypto from 'node:crypto';

const SHARED_PHOTO_THUMBS_BUCKET = 'ghosti-shared-photo-thumbs';
const MAX_SHARED_THUMB_BYTES = 96 * 1024;
let sharedThumbsBucketEnsured = false;

async function ensureSharedPhotoThumbsBucket(supabaseUrl, serviceKey) {
  if (sharedThumbsBucketEnsured) return true;
  try {
    const res = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: SHARED_PHOTO_THUMBS_BUCKET,
        name: SHARED_PHOTO_THUMBS_BUCKET,
        public: true,
      }),
    });
    if (res.ok || res.status === 409) {
      sharedThumbsBucketEnsured = true;
      return true;
    }
    const txt = await res.text().catch(() => '');
    if (/already\s*exists|duplicate/i.test(txt)) {
      sharedThumbsBucketEnsured = true;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function extractSharedThumbObjectPath(thumbUrl) {
  const raw = String(thumbUrl || '').trim();
  if (!raw || raw.startsWith('data:')) return '';
  const marker = `/storage/v1/object/public/${SHARED_PHOTO_THUMBS_BUCKET}/`;
  const idx = raw.indexOf(marker);
  if (idx < 0) return '';
  return raw.slice(idx + marker.length).split('?')[0].replace(/^\/+/, '');
}

export async function deleteSharedThumbObjectsFromStorage(supabaseUrl, serviceKey, thumbUrls) {
  const paths = Array.from(
    new Set(
      (Array.isArray(thumbUrls) ? thumbUrls : [])
        .map((u) => extractSharedThumbObjectPath(u))
        .filter(Boolean)
    )
  );
  if (paths.length === 0) return 0;
  let removed = 0;
  for (let i = 0; i < paths.length; i += 50) {
    const chunk = paths.slice(i, i + 50);
    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/${SHARED_PHOTO_THUMBS_BUCKET}`,
      {
        method: 'DELETE',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prefixes: chunk }),
      }
    ).catch(() => null);
    if (res && res.ok) {
      removed += chunk.length;
    }
  }
  return removed;
}

async function uploadSharedThumbDataUrlToStorage(supabaseUrl, serviceKey, roomId, rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, reason: 'EMPTY_THUMB' };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { ok: true, publicUrl: trimmed, objectPath: extractSharedThumbObjectPath(trimmed), byteSize: 0 };
  }
  const match = trimmed.match(/^data:(image\/(?:webp|jpeg|jpg|png));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return { ok: false, reason: 'INVALID_THUMB_DATA_URL' };
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buf.length || buf.length > MAX_SHARED_THUMB_BYTES) {
    return { ok: false, reason: `THUMB_SIZE_OUT_OF_RANGE (${buf.length} bytes)` };
  }
  const bucketReady = await ensureSharedPhotoThumbsBucket(supabaseUrl, serviceKey);
  if (!bucketReady) {
    return { ok: false, reason: 'STORAGE_BUCKET_UNAVAILABLE' };
  }
  const safeRoomId = String(roomId || 'shared')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  const hash16 = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 20);
  const objectPath = `${safeRoomId}/${hash16}.${ext}`;
  const uploadUrl = `${supabaseUrl}/storage/v1/object/${SHARED_PHOTO_THUMBS_BUCKET}/${objectPath}`;
  const upRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': mimeType,
      'x-upsert': 'true',
      'Cache-Control': 'public, max-age=1209600',
    },
    body: buf,
  }).catch(() => null);
  if (!upRes || !upRes.ok) {
    const errTxt = upRes ? await upRes.text().catch(() => '') : 'NETWORK_ERROR';
    return { ok: false, reason: `STORAGE_UPLOAD_FAILED: ${errTxt.slice(0, 140)}` };
  }
  const cleanBase = String(supabaseUrl || '').replace(/\/+$/, '');
  const publicUrl = `${cleanBase}/storage/v1/object/public/${SHARED_PHOTO_THUMBS_BUCKET}/${objectPath}`;
  return { ok: true, publicUrl, objectPath, byteSize: buf.length };
}

export async function handlePhotoRoomBridgeAction({
  action,
  body,
  userId,
  email,
  hubNickname,
  actorNick,
  reqHubCtx,
  supabaseUrl,
  serviceKey,
  srvHeaders,
  sha256Hex,
  readStorageJson,
  writeStorageJson,
  DEVICE_BUCKET,
  ALLOWED_WORK_TUNNEL_URL_RE,
}) {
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

    // 4) 공유방 썸네일(DB + 오브젝트 스토리지) · 초대 토큰 · 멤버 · 방 레코드 순차 삭제 (각자 기기/PC 원본 파일은 0% 건드리지 않음)
    const delPhotosRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_shared_photos?room_id=eq.${encodeURIComponent(targetRoomId)}&select=thumb_webp_url`,
      { method: 'DELETE', headers: srvHeaders(serviceKey, { Prefer: 'return=representation' }) }
    ).catch(() => null);
    if (delPhotosRes && delPhotosRes.ok) {
      const deletedPhotoRows = await delPhotosRes.json().catch(() => []);
      if (Array.isArray(deletedPhotoRows) && deletedPhotoRows.length > 0) {
        await deleteSharedThumbObjectsFromStorage(
          supabaseUrl,
          serviceKey,
          deletedPhotoRows.map((r) => r?.thumb_webp_url)
        ).catch(() => {});
      }
    }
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

  if (action === 'photo_delete_shared_photo') {
    const rawPhotoId = String(body.photoId || '').trim().replace(/^shared_sb_/, '');
    if (!rawPhotoId) {
      return { status: 400, body: { ok: false, reason: 'MISSING_PHOTO_ID' } };
    }
    const photoRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_shared_photos?id=eq.${encodeURIComponent(
        rawPhotoId
      )}&select=id,room_id,uploader_email,thumb_webp_url&limit=1`,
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

    const delRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_shared_photos?id=eq.${encodeURIComponent(rawPhotoId)}`,
      {
        method: 'DELETE',
        headers: srvHeaders(serviceKey, { Prefer: 'return=minimal' }),
      }
    );
    if (!delRes.ok) {
      // DELETE 실패 시 숨김 폴백
      await fetch(
        `${supabaseUrl}/rest/v1/ghosti_room_shared_photos?id=eq.${encodeURIComponent(rawPhotoId)}`,
        {
          method: 'PATCH',
          headers: srvHeaders(serviceKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          }),
          body: JSON.stringify({ is_hidden_by_master: true }),
        }
      ).catch(() => {});
    }

    let purgedStorageObjectCount = 0;
    const thumbUrl = String(targetPhoto.thumb_webp_url || '').trim();
    if (thumbUrl) {
      try {
        purgedStorageObjectCount = await deleteSharedThumbObjectsFromStorage(
          supabaseUrl,
          serviceKey,
          [thumbUrl]
        );
      } catch {
        /* ignore storage delete failure */
      }
    }

    return {
      status: delRes.ok ? 200 : 500,
      body: {
        ok: delRes.ok,
        photoId: rawPhotoId,
        purgedStorageObjectCount,
      },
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

  if (action === 'photo_upload_thumb_object') {
    const targetRoomId = String(body.roomId || '').trim();
    const access = await verifyPhotoRoomAccess(targetRoomId);
    if (!access.ok) {
      return { status: 403, body: { ok: false, reason: 'FORBIDDEN' } };
    }
    const uploaded = await uploadSharedThumbDataUrlToStorage(
      supabaseUrl,
      serviceKey,
      targetRoomId,
      body.thumbDataUrl || body.thumbWebpUrl || ''
    );
    if (!uploaded.ok) {
      return { status: 502, body: { ok: false, reason: uploaded.reason || 'UPLOAD_FAILED' } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        publicUrl: uploaded.publicUrl,
        objectPath: uploaded.objectPath,
        byteSize: uploaded.byteSize,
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
    // [SSOT v5.3] Postgres DB 컬럼에 대용량 Base64 적재 절대 금지 ➔ 반드시 오브젝트 스토리지 URL로 변환 저장
    const storageRes = await uploadSharedThumbDataUrlToStorage(
      supabaseUrl,
      serviceKey,
      targetRoomId,
      body.thumbWebpUrl || ''
    );
    if (!storageRes.ok || !storageRes.publicUrl) {
      return {
        status: 502,
        body: { ok: false, upgraded: false, reason: storageRes.reason || 'STORAGE_UPLOAD_FAILED' },
      };
    }
    const patchBody = {
      thumb_webp_url: storageRes.publicUrl,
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
      body: {
        ok: upRes.ok,
        upgraded: upRes.ok,
        photoId: existingPhotoId,
        widthPx: newW,
        heightPx: newH,
        thumbWebpUrl: storageRes.publicUrl,
      },
    };
  }


  return null;
}
