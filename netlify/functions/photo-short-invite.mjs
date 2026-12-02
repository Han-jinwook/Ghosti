// 자체 단축 사진 공유방 초대 링크 리다이렉터 (/p/:code -> /?invite=...&inviteToken=...)
function extractShortCode(event) {
  const candidates = [];
  const rawUrl = String(event.rawUrl || '');
  const mRaw = rawUrl.match(/\/p\/([a-zA-Z0-9_-]{8,64})/);
  if (mRaw && mRaw[1]) candidates.push(mRaw[1]);

  const path = String(event.path || '');
  const mPath = path.match(/(?:\/p\/|\/photo-short-invite\/)([a-zA-Z0-9_-]{8,64})/);
  if (mPath && mPath[1]) candidates.push(mPath[1]);

  const q = String(event.queryStringParameters?.c || '').trim();
  if (q && q !== ':splat' && q !== 'splat') candidates.push(q);

  for (const cand of candidates) {
    const clean = cand.replace(/[^a-zA-Z0-9_-]/g, '');
    if (clean.length >= 8 && clean.toLowerCase() !== 'splat') {
      return clean;
    }
  }
  return '';
}

function resolveInviteCode(dbLoungeType, dbSubType) {
  const lt = String(dbLoungeType || '').trim().toLowerCase();
  const st = String(dbSubType || '').trim();
  const stLower = st.toLowerCase();
  if (lt === 'club' || lt === 'student') {
    if (
      lt === 'student' ||
      st.includes('동창') ||
      stLower.includes('alumni') ||
      stLower.includes('student')
    ) {
      return 'student';
    }
    return 'club';
  }
  if (st.includes('본가') || st.includes('친가') || stLower.includes('parent')) {
    return 'family_parents';
  }
  if (st.includes('처가') || st.includes('친정') || stLower.includes('inlaw')) {
    return 'family_inlaws';
  }
  return 'family_home';
}

export const handler = async (event) => {
  const code = extractShortCode(event);
  const wantsJson =
    event.queryStringParameters?.json === '1' ||
    String(event.headers?.accept || event.headers?.Accept || '').includes('application/json');

  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Cache-Control': 'no-store',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders, body: '' };
  }

  const fallbackHome = 'https://ghosti.sundreamer.app/';
  if (!code) {
    if (wantsJson) {
      return {
        statusCode: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: false, reason: 'MISSING_CODE' }),
      };
    }
    return { statusCode: 302, headers: { Location: fallbackHome }, body: '' };
  }

  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !serviceKey) {
    if (wantsJson) {
      return {
        statusCode: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: false, reason: 'SERVER_ENV_MISSING' }),
      };
    }
    return { statusCode: 302, headers: { Location: fallbackHome }, body: '' };
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };

  try {
    const invRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_invites?token=like.${encodeURIComponent(
        code
      )}*&revoked_at=is.null&select=token,room_id,expires_at,used_count,max_uses&order=created_at.desc&limit=5`,
      { headers }
    );
    const invRows = invRes.ok ? await invRes.json().catch(() => []) : [];
    const nowMs = Date.now();
    const inv = Array.isArray(invRows)
      ? invRows.find(
          (r) =>
            r?.token &&
            r?.room_id &&
            Date.parse(r.expires_at || '') > nowMs &&
            Number(r.used_count || 0) < Number(r.max_uses || 500)
        ) || invRows[0]
      : null;

    if (!inv?.token || !inv?.room_id) {
      if (wantsJson) {
        return {
          statusCode: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ok: false, reason: 'INVALID_OR_EXPIRED_INVITE' }),
        };
      }
      return { statusCode: 302, headers: { Location: fallbackHome }, body: '' };
    }

    let dbLoungeType = 'family';
    let dbSubType = '우리집';
    let roomTitle = '';
    try {
      const roomRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(
          String(inv.room_id)
        )}&select=lounge_type,sub_type,room_title&limit=1`,
        { headers }
      );
      const roomRows = roomRes.ok ? await roomRes.json().catch(() => []) : [];
      if (Array.isArray(roomRows) && roomRows[0]) {
        dbLoungeType = String(roomRows[0].lounge_type || 'family');
        dbSubType = String(roomRows[0].sub_type || '우리집');
        roomTitle = String(roomRows[0].room_title || '');
      }
    } catch {
      /* ignore */
    }

    const inviteCode = resolveInviteCode(dbLoungeType, dbSubType);
    if (wantsJson) {
      return {
        statusCode: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ok: true,
          inviteToken: String(inv.token),
          inviteCode,
          roomTitle,
        }),
      };
    }

    const qs = new URLSearchParams();
    if (inviteCode !== 'family_home') {
      qs.set('invite', inviteCode);
    }
    qs.set('inviteToken', String(inv.token));

    return {
      statusCode: 302,
      headers: {
        Location: `https://ghosti.sundreamer.app/?${qs.toString()}`,
        'Cache-Control': 'no-store',
      },
      body: '',
    };
  } catch {
    if (wantsJson) {
      return {
        statusCode: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: false, reason: 'SHORT_INVITE_ERROR' }),
      };
    }
    return { statusCode: 302, headers: { Location: fallbackHome }, body: '' };
  }
};
