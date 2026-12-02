// 자체 단축 업무방 초대 링크 리다이렉터 (/w/:code -> /?lounge=work&tab=dashboard&workRoom=...&inviteToken=...)
function extractShortCode(event) {
  const candidates = [];
  const rawUrl = String(event.rawUrl || '');
  const mRaw = rawUrl.match(/\/w\/([a-zA-Z0-9_-]{8,64})/);
  if (mRaw && mRaw[1]) candidates.push(mRaw[1]);

  const path = String(event.path || '');
  const mPath = path.match(/(?:\/w\/|\/work-short-invite\/)([a-zA-Z0-9_-]{8,64})/);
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

export const handler = async (event) => {
  const code = extractShortCode(event);

  const fallbackWork = 'https://ghosti.sundreamer.app/?lounge=work&tab=work';
  if (!code) {
    return { statusCode: 302, headers: { Location: fallbackWork, 'Cache-Control': 'no-store' }, body: '' };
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
    return { statusCode: 302, headers: { Location: fallbackWork, 'Cache-Control': 'no-store' }, body: '' };
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };

  try {
    let inv = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const invRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_room_invites?token=like.${encodeURIComponent(code)}*&revoked_at=is.null&select=token,room_id,expires_at&order=created_at.desc&limit=1`,
        { headers }
      );
      const invRows = invRes.ok ? await invRes.json().catch(() => []) : [];
      inv = Array.isArray(invRows) ? invRows[0] : null;
      if (inv?.token && inv?.room_id) break;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    if (!inv?.token || !inv?.room_id) {
      return { statusCode: 302, headers: { Location: fallbackWork, 'Cache-Control': 'no-store' }, body: '' };
    }

    let roomTitle = '우리팀 업무 공유방 (S:)';
    try {
      const roomRes = await fetch(
        `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(String(inv.room_id))}&select=room_title&limit=1`,
        { headers }
      );
      const roomRows = roomRes.ok ? await roomRes.json().catch(() => []) : [];
      if (Array.isArray(roomRows) && roomRows[0]?.room_title) {
        roomTitle = String(roomRows[0].room_title);
      }
    } catch {
      /* ignore */
    }

    const qs = new URLSearchParams({
      lounge: 'work',
      tab: 'dashboard',
      workRoom: String(inv.room_id),
      inviteToken: String(inv.token),
      title: roomTitle,
    });

    return {
      statusCode: 302,
      headers: {
        Location: `https://ghosti.sundreamer.app/?${qs.toString()}`,
        'Cache-Control': 'no-store',
      },
      body: '',
    };
  } catch {
    return { statusCode: 302, headers: { Location: fallbackWork, 'Cache-Control': 'no-store' }, body: '' };
  }
};
