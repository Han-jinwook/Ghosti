// 자체 단축 업무방 초대 링크 리다이렉터 (/w/:code -> /?lounge=work&tab=dashboard&workRoom=...&inviteToken=...)
export const handler = async (event) => {
  const code = String(event.queryStringParameters?.c || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');

  const fallbackHome = 'https://ghosti.sundreamer.app/';
  if (!code || code.length < 8) {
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
    return { statusCode: 302, headers: { Location: fallbackHome }, body: '' };
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };

  try {
    const invRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_room_invites?token=like.${encodeURIComponent(code)}*&revoked_at=is.null&select=token,room_id,expires_at&order=created_at.desc&limit=1`,
      { headers }
    );
    const invRows = invRes.ok ? await invRes.json().catch(() => []) : [];
    const inv = Array.isArray(invRows) ? invRows[0] : null;
    if (!inv?.token || !inv?.room_id) {
      return { statusCode: 302, headers: { Location: fallbackHome }, body: '' };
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
    return { statusCode: 302, headers: { Location: fallbackHome }, body: '' };
  }
};
