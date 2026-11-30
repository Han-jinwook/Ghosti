// [4귀신 · 디버그 원인 확인 전용] 업무 공유 터널 작업(업로드 등) 실패 지점을 방 번호별로 기록/조회합니다.
// - 화면 표시용이 아닌 원인 추적용. 이메일·접근 키·전체 터널 주소는 저장하지 않습니다(터널은 host만).
// - POST: 실패 진단 1건 기록 (_diag/_latest_v1.json + _diag/<roomId>/work_client_diag_v1.json)
// - GET : X-Ghosti-Diag-Key 검증 통과 시에만 조회 허용
import crypto from 'node:crypto';

const BUCKET = 'ghosti-work-vault';
const MAX_ENTRIES = 60;
const EXPECTED_READ_KEY_SHA256 = '772cfda8e05164e0d17a67f1e1283f4378f7a035e5ff9e9d80063c0b7de9719b';
const ALLOWED_ORIGINS = new Set([
  'https://ghosti.sundreamer.app',
  'https://sundreamer.app',
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost:5173',
]);

function corsHeaders(origin) {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://ghosti.sundreamer.app';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Ghosti-Diag-Key',
    Vary: 'Origin',
  };
}

function cleanRoomId(raw) {
  const v = String(raw || '').trim();
  return /^room_[a-zA-Z0-9_-]{6,64}$/.test(v) ? v : '';
}

function verifyReadAuth(event) {
  const raw = String(
    event.headers?.['x-ghosti-diag-key'] ||
      event.headers?.['X-Ghosti-Diag-Key'] ||
      event.queryStringParameters?.k ||
      ''
  ).trim();
  if (!raw) return false;
  const digest = crypto.createHash('sha256').update(`ghosti_diag:${raw}`).digest('hex');
  return digest === EXPECTED_READ_KEY_SHA256;
}

function sanitizeValue(v, depth = 0) {
  if (v === null || v === undefined) return v ?? null;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    return v
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
      .replace(/[A-Za-z0-9_-]{32,}/g, '[token]')
      .slice(0, 240);
  }
  if (depth > 3) return '[depth]';
  if (Array.isArray(v)) return v.slice(0, 6).map((x) => sanitizeValue(x, depth + 1));
  if (typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v).slice(0, 30)) {
      if (/key|token|secret|password|email/i.test(k)) continue;
      out[String(k).slice(0, 40)] = sanitizeValue(val, depth + 1);
    }
    return out;
  }
  return String(v).slice(0, 120);
}

function srv(serviceKey, extra = {}) {
  return { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, ...extra };
}

export const handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || '';
  const headers = { ...corsHeaders(origin), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' };
  }

  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return { statusCode: 500, headers, body: JSON.stringify({ ok: false, reason: 'SERVER_NOT_CONFIGURED' }) };
  }

  const readJsonEntries = async (relObjectPath) => {
    try {
      const res = await fetch(
        `${supabaseUrl}/storage/v1/object/${BUCKET}/${relObjectPath}?t=${Date.now()}`,
        { headers: srv(serviceKey, { 'Cache-Control': 'no-cache' }) }
      );
      if (!res.ok) return [];
      const j = await res.json().catch(() => ({}));
      return Array.isArray(j?.entries) ? j.entries : [];
    } catch {
      return [];
    }
  };

  const writeJsonEntries = async (relObjectPath, entries) => {
    const put = (method) =>
      fetch(`${supabaseUrl}/storage/v1/object/${BUCKET}/${relObjectPath}`, {
        method,
        headers: srv(serviceKey, { 'Content-Type': 'application/json', 'x-upsert': 'true', 'cache-control': '0' }),
        body: JSON.stringify({ entries }),
      });
    let res = await put('POST');
    if (!res.ok) res = await put('PUT');
    return res.ok;
  };

  if (event.httpMethod === 'GET') {
    if (!verifyReadAuth(event)) {
      return { statusCode: 403, headers, body: JSON.stringify({ ok: false, reason: 'FORBIDDEN' }) };
    }
    const roomId = cleanRoomId(event.queryStringParameters?.roomId);
    const relPath = roomId ? `_diag/${roomId}/work_client_diag_v1.json` : '_diag/_latest_v1.json';
    const entries = await readJsonEntries(relPath);
    return { statusCode: 200, headers, body: JSON.stringify({ ok: true, scope: roomId || 'latest', count: entries.length, entries }) };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ ok: false }) };
  }

  let body = {};
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ ok: false, reason: 'INVALID_JSON' }) };
  }
  if ((event.body || '').length > 16 * 1024) {
    return { statusCode: 413, headers, body: JSON.stringify({ ok: false, reason: 'TOO_LARGE' }) };
  }
  const roomId = cleanRoomId(body.roomId) || 'room_unknown_room';
  const entry = {
    at: new Date().toISOString(),
    roomId,
    origin: String(origin || '').slice(0, 60),
    ua: String(event.headers?.['user-agent'] || '').slice(0, 160),
    diag: sanitizeValue(body.diag || {}),
  };
  console.warn('[work_client_diag]', roomId, JSON.stringify(entry));

  try {
    const [roomPrev, latestPrev] = await Promise.all([
      readJsonEntries(`_diag/${roomId}/work_client_diag_v1.json`),
      readJsonEntries('_diag/_latest_v1.json'),
    ]);
    const [okRoom] = await Promise.all([
      writeJsonEntries(`_diag/${roomId}/work_client_diag_v1.json`, [entry, ...roomPrev].slice(0, MAX_ENTRIES)),
      writeJsonEntries('_diag/_latest_v1.json', [entry, ...latestPrev].slice(0, MAX_ENTRIES)),
    ]);
    return { statusCode: 200, headers, body: JSON.stringify({ ok: okRoom }) };
  } catch {
    return { statusCode: 200, headers, body: JSON.stringify({ ok: false }) };
  }
};
