// 자체 단축 업무방 초대 링크 리다이렉터 (/w/:code -> /?lounge=work&tab=dashboard&workRoom=...&inviteToken=...)
function extractShortCode(event) {
  const candidates = [];
  const rawUrl = String(event.rawUrl || '');
  const mRaw = rawUrl.match(/\/w\/([a-zA-Z0-9]{8,64})(?:[/?#]|$)/);
  if (mRaw && mRaw[1]) candidates.push(mRaw[1]);

  const path = String(event.path || '');
  const mPath = path.match(/(?:\/w\/|\/work-short-invite\/)([a-zA-Z0-9]{8,64})(?:[/?#]|$)/);
  if (mPath && mPath[1]) candidates.push(mPath[1]);

  const q = String(event.queryStringParameters?.c || '').trim();
  if (q && q !== ':splat' && q !== 'splat') candidates.push(q);

  for (const cand of candidates) {
    // SQL LIKE 와일드카드(_, %, *) 및 특수문자 원천 차단: 초대 토큰 포맷인 순수 영숫자만 허용
    if (/^[a-zA-Z0-9]{8,64}$/.test(cand) && cand.toLowerCase() !== 'splat') {
      return cand;
    }
  }
  return '';
}

function renderInvalidInviteHtml(reason) {
  const isExpired = reason === 'expired';
  const title = isExpired
    ? '만료된 업무방 초대 링크입니다'
    : '유효하지 않은 업무방 초대 링크입니다';
  const desc = isExpired
    ? '초대 링크의 유효기간이 지났습니다.<br/>방장님께 새로운 초대 링크를 요청해 주세요.'
    : '링크 주소가 잘못되었거나 이미 취소된 초대장입니다.<br/>방장님께 새로운 초대 링크를 요청해 주세요.';

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} - 귀신같이</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Pretendard", "Malgun Gothic", sans-serif;
      background: #f8fafc;
      color: #0f172a;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 20px;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
      max-width: 420px;
      width: 100%;
      padding: 32px 24px;
      text-align: center;
    }
    .badge {
      display: inline-block;
      background: #fef2f2;
      color: #dc2626;
      font-size: 12px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
      margin-bottom: 14px;
    }
    h1 {
      font-size: 20px;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 12px;
      line-height: 1.4;
    }
    p {
      font-size: 14px;
      color: #475569;
      line-height: 1.65;
      margin-bottom: 24px;
    }
    .btn {
      display: inline-block;
      width: 100%;
      padding: 13px 18px;
      border-radius: 12px;
      background: #0d9488;
      color: #ffffff;
      font-size: 15px;
      font-weight: 700;
      text-decoration: none;
    }
    .btn:hover { background: #0f766e; }
  </style>
</head>
<body>
  <main class="card">
    <div class="badge">${isExpired ? '초대 기간 만료' : '초대 링크 확인 필요'}</div>
    <h1>${title}</h1>
    <p>${desc}</p>
    <a class="btn" href="https://ghosti.sundreamer.app/">귀신같이 홈으로 이동</a>
  </main>
</body>
</html>`;
}

function invalidInviteResponse(reason) {
  return {
    statusCode: reason === 'expired' ? 410 : 404,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: renderInvalidInviteHtml(reason),
  };
}

export const handler = async (event) => {
  const code = extractShortCode(event);

  const fallbackWork = 'https://ghosti.sundreamer.app/?lounge=work&tab=work';
  if (!code) {
    return invalidInviteResponse('invalid');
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
        `${supabaseUrl}/rest/v1/ghosti_room_invites?token=like.${encodeURIComponent(code)}*&revoked_at=is.null&select=token,room_id,expires_at,max_uses,used_count&order=created_at.desc&limit=1`,
        { headers }
      );
      const invRows = invRes.ok ? await invRes.json().catch(() => []) : [];
      inv = Array.isArray(invRows) ? invRows[0] : null;
      if (inv?.token && inv?.room_id) break;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    // 명시적 프리픽스 일치 검증 (SQL LIKE 와일드카드 우회 2중 방어)
    if (!inv?.token || !inv?.room_id || !String(inv.token).startsWith(code)) {
      return invalidInviteResponse('invalid');
    }
    if (inv.expires_at) {
      const expMs = Date.parse(String(inv.expires_at));
      if (Number.isFinite(expMs) && expMs < Date.now()) {
        return invalidInviteResponse('expired');
      }
    }
    if (Number(inv.max_uses) > 0 && Number(inv.used_count || 0) >= Number(inv.max_uses)) {
      return invalidInviteResponse('expired');
    }

    // 업무방(lounge_type=eq.work) 정합성 필수 검증 (타 라운지 초대 토큰 유출 원천 차단)
    let roomTitle = '우리팀 업무 공유방 (S:)';
    const roomRes = await fetch(
      `${supabaseUrl}/rest/v1/ghosti_lounge_rooms?room_id=eq.${encodeURIComponent(String(inv.room_id))}&lounge_type=eq.work&select=room_title,lounge_type&limit=1`,
      { headers }
    );
    const roomRows = roomRes.ok ? await roomRes.json().catch(() => []) : [];
    const matchedRoom = Array.isArray(roomRows) ? roomRows[0] : null;
    if (!matchedRoom || matchedRoom.lounge_type !== 'work') {
      return invalidInviteResponse('invalid');
    }
    if (matchedRoom.room_title) {
      roomTitle = String(matchedRoom.room_title);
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
