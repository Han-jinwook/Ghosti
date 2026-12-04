// 귀신같이(Ghosti) 어드민 전용 — MerlinHub VIP 베타 완주 현황 조회 보안 프록시
// (x-app-secret은 클라이언트 번들에 노출하지 않고 서버 함수에서만 주입합니다.)

const HUB_PARTICIPANTS_URL = 'https://os.sundreamer.app/api/beta/ghosti-participants';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-admin-email',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

function reply(status, body) {
  return { statusCode: status, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return reply(204, {});
  }
  if (event.httpMethod !== 'GET') {
    return reply(405, { ok: false, error: 'Method Not Allowed' });
  }

  const qs = event.queryStringParameters || {};
  const campaign = String(qs.campaign || 'vip_beta_202612').trim();
  const onlyQualified = String(qs.onlyQualified || '').trim();
  const from = String(qs.from || '').trim();
  const to = String(qs.to || '').trim();

  const url = new URL(HUB_PARTICIPANTS_URL);
  url.searchParams.set('campaign', campaign);
  if (onlyQualified === 'true' || onlyQualified === 'false') {
    url.searchParams.set('onlyQualified', onlyQualified);
  }
  if (from) url.searchParams.set('from', from);
  if (to) url.searchParams.set('to', to);

  const appSecret = process.env.MERLIN_APP_SECRET || 'merlin-family-secret-key-2026';

  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'x-app-secret': appSecret,
        'x-client-id': 'ghosti',
      },
    });
    const text = await res.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      return reply(res.status || 502, { ok: false, error: 'Invalid JSON from MerlinHub', raw: text.slice(0, 200) });
    }
    return reply(res.status, data);
  } catch (err) {
    return reply(502, { ok: false, error: err?.message || 'Hub upstream unreachable' });
  }
}
