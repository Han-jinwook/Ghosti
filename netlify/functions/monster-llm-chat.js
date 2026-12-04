// 귀신같이 (Ghosti) — 클린몬스터 × 설정몬스터 초저원가 LLM AI (Gemini 3.5 Flash Lite) 대화 & JSON 코어 위임 게이트웨이
// 1순위: 중앙 멀린허브 AI 게이트웨이 (https://os.sundreamer.app/api/ai/gemini — Gemini 3.5 자동 대응 · Implicit Caching 90% 할인)
// 2순위: 중앙 멀린허브 OpenAI 게이트웨이 (https://os.sundreamer.app/api/ai/openai)
// 3순위: Netlify 환경변수 폴백 (GEMINI_API_KEY / OPENAI_API_KEY)

const HUB_GEMINI_URL = process.env.HUB_AI_GATEWAY_URL || 'https://os.sundreamer.app/api/ai/gemini';
const HUB_OPENAI_URL = process.env.HUB_OPENAI_GATEWAY_URL || 'https://os.sundreamer.app/api/ai/openai';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-ghosti-device-id, x-ghosti-user-tier',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// 🔴 [레드팀 안전장치 #3] 백엔드 IP + 디바이스/유저 식별자 기준 분당·일일 하드 레이트리밋
// (프론트 F5 새로고침·비로그인 봇 어뷰징 원가 이중 방어)
const RATE_BUCKETS = new Map();
function checkBackendRateLimit(event, body) {
  const rawIp =
    (event.headers && (event.headers['x-nf-client-connection-ip'] || event.headers['x-forwarded-for'] || event.headers['client-ip'])) ||
    'unknown';
  const ip = String(rawIp).split(',')[0].trim().slice(0, 64);
  const devId = String(body.deviceId || (event.headers && event.headers['x-ghosti-device-id']) || '').trim().slice(0, 64);
  const isLoggedIn = Boolean(body.isLoggedIn);
  const key = `${isLoggedIn ? 'u' : 'g'}:${ip}:${devId || 'na'}`;

  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const minWindow = Math.floor(now / 60000);
  const maxPerMin = isLoggedIn ? 8 : 2;
  const maxPerDay = isLoggedIn ? 40 : 5;

  if (RATE_BUCKETS.size > 4000) RATE_BUCKETS.clear();
  const prev = RATE_BUCKETS.get(key) || { today, dayCount: 0, minWindow, minCount: 0 };
  if (prev.today !== today) {
    prev.today = today;
    prev.dayCount = 0;
  }
  if (prev.minWindow !== minWindow) {
    prev.minWindow = minWindow;
    prev.minCount = 0;
  }
  if (prev.minCount >= maxPerMin || prev.dayCount >= maxPerDay) {
    RATE_BUCKETS.set(key, prev);
    return { ok: false, reason: prev.dayCount >= maxPerDay ? 'DAILY_LIMIT' : 'MINUTE_LIMIT', maxPerDay, maxPerMin };
  }
  prev.minCount += 1;
  prev.dayCount += 1;
  RATE_BUCKETS.set(key, prev);
  return { ok: true, remainingDay: maxPerDay - prev.dayCount };
}

function reply(status, body) {
  return { statusCode: status, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return reply(204, {});
  }
  if (event.httpMethod !== 'POST') {
    return reply(405, { ok: false, error: 'Method Not Allowed' });
  }

  let body = {};
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return reply(400, { ok: false, error: 'Invalid JSON body' });
  }

  // [모바일 WebView / 인앱브라우저 / iOS Safari 음성 인식 폴백: 오디오 파형 -> 한국어 텍스트 즉시 전사]
  if (body.action === 'transcribe_audio') {
    const audioBase64 = String(body.audioBase64 || '').trim();
    const mimeType = String(body.mimeType || 'audio/webm').trim() || 'audio/webm';
    if (!audioBase64 || audioBase64.length < 50) {
      return reply(400, { ok: false, error: 'Empty audio payload' });
    }
    const sttPrompt =
      '사용자가 말한 한국어(또는 영어) 음성입니다. 들리는 문장만 정확히 그대로 텍스트로 출력하세요. 부연 설명이나 따옴표 없이 발화 내용만 출력하세요.';

    // 1순위: 중앙 멀린허브 Gemini 게이트웨이 멀티모달 오디오 전사
    try {
      const res = await fetch(HUB_GEMINI_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': 'ghosti',
          'x-ai-account': 'beakes',
        },
        body: JSON.stringify({
          appId: 'ghosti',
          account: 'beakes',
          model: 'gemini-flash-lite-latest',
          prompt: sttPrompt,
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
          ],
          temperature: 0.1,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const transcript = String(data?.text || '')
          .trim()
          .replace(/^["'“”]+|["'“”]+$/g, '')
          .trim();
        if (transcript) {
          return reply(200, { ok: true, transcript, model: 'gemini-flash-lite-hub' });
        }
      }
    } catch {
      // fallback to direct key
    }

    // 2순위: 직접 환경변수 GEMINI_API_KEY 멀티모달 오디오 전사
    const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (geminiKey) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiKey}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: sttPrompt },
                  { inlineData: { mimeType, data: audioBase64 } },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 200,
              thinkingConfig: { thinkingLevel: 'minimal' },
            },
          }),
        });
        if (res.ok) {
          const data = await res.json();
          const parts = data?.candidates?.[0]?.content?.parts || [];
          const answerPart = parts.find((p) => p && !p.thought && typeof p.text === 'string');
          const transcript = String(answerPart?.text || '')
            .trim()
            .replace(/^["'“”]+|["'“”]+$/g, '')
            .trim();
          if (transcript) {
            return reply(200, { ok: true, transcript, model: 'gemini-3.5-flash-lite-direct' });
          }
        }
      } catch {
        // ignore
      }
    }

    return reply(200, { ok: false, transcript: '', error: 'STT transcription empty' });
  }

  const systemInstruction = String(body.systemInstruction || '').trim();
  const prompt = String(body.prompt || '').trim();
  if (!prompt) {
    return reply(400, { ok: false, error: 'Empty prompt' });
  }

  // [안전 전환 스위치]: 서버 환경변수(GHOSTI_AI_ROUTER_MODE=legacy_fallback) 하나로 앱 업데이트 없이 즉시 안전 모드 복귀
  if (process.env.GHOSTI_AI_ROUTER_MODE === 'legacy_fallback') {
    return reply(503, { ok: false, fallbackSwitch: true, error: 'Legacy fallback mode active' });
  }

  // 백엔드 하드 레이트리밋 검증 (비로그인 게스트 일 5회·분당 2회 / 로그인 일 40회·분당 8회)
  const rl = checkBackendRateLimit(event, body);
  if (!rl.ok) {
    return reply(429, {
      ok: false,
      rateLimited: true,
      reason: rl.reason,
      error: 'Rate limit exceeded',
    });
  }

  const baseSchemaFields = {
    ...(body.responseMimeType ? { responseMimeType: String(body.responseMimeType) } : {}),
    ...(body.responseSchema && typeof body.responseSchema === 'object' ? { responseSchema: body.responseSchema } : {}),
  };

  // 1순위: 초저원가·초고속 gemini-3.5-flash-lite
  // - 불변 정적 systemInstruction(4,200+ 토큰) 분리 전달로 보관료 $0 자동 캐싱(Implicit Caching · 입력 90% 할인) 극대화
  // - thinkingConfig.thinkingLevel = 'minimal' (Gemini 3.5 공식 규격 · 레거시 thinkingBudget 제거)
  try {
    const resLite = await fetch(HUB_GEMINI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': 'ghosti',
        'x-ai-account': 'beakes',
      },
      body: JSON.stringify({
        appId: 'ghosti',
        account: 'beakes',
        model: 'gemini-3.5-flash-lite',
        ...(systemInstruction ? { systemInstruction } : {}),
        messages: [{ role: 'user', content: prompt }],
        config: {
          temperature: 0.25,
          maxOutputTokens: 420,
          thinkingConfig: { thinkingLevel: 'minimal' },
          ...baseSchemaFields,
        },
      }),
    });
    if (resLite.ok) {
      const dataLite = await resLite.json();
      const textLite = String(dataLite?.text || '').trim();
      if (textLite) {
        const usage = dataLite?.raw?.usageMetadata || dataLite?.usageMetadata || {};
        const cachedTokens = Number(dataLite?.cached_tokens ?? usage?.cachedContentTokenCount ?? 0) || 0;
        return reply(200, {
          ok: true,
          model: dataLite?.modelVersion || 'gemini-3.5-flash-lite',
          text: textLite,
          cachedTokens,
        });
      }
    }
  } catch {
    // fallback to next
  }

  // 2순위 폴백: 중앙 멀린허브 OpenAI (gpt-4o-mini) 게이트웨이
  try {
    const openaiMessages = systemInstruction
      ? [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: prompt },
        ]
      : [{ role: 'user', content: prompt }];
    const res = await fetch(HUB_OPENAI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': 'ghosti',
        'x-ai-account': 'beakes',
      },
      body: JSON.stringify({
        appId: 'ghosti',
        account: 'beakes',
        model: 'gpt-4o-mini',
        temperature: 0.4,
        messages: openaiMessages,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const text = String(data?.text || '').trim();
      if (text) {
        return reply(200, { ok: true, model: 'gpt-4o-mini', text });
      }
    }
  } catch {
    // fallback to env key
  }

  // 3순위: 직접 환경변수 GEMINI_API_KEY 폴백 (Gemini 3.5 규격 · thought 파트 자동 필터링)
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (geminiKey) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 600,
            thinkingConfig: { thinkingLevel: 'minimal' },
            ...baseSchemaFields,
          },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const answerPart = parts.find((p) => p && !p.thought && typeof p.text === 'string');
        const text = String(answerPart?.text || '').trim();
        if (text) {
          return reply(200, { ok: true, model: 'gemini-3.5-flash-lite-direct', text });
        }
      }
    } catch {
      // ignore
    }
  }

  return reply(502, { ok: false, error: 'LLM gateway unavailable' });
}
