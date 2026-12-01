/**
 * [멀린 3단 직통망 — 2단 주력 표준: WebRTC DataChannel 1:1 기기 직통 HTTP 멀티플렉싱 전송기]
 * - 1단: 동일 공유기·사내망 LAN 직통 (허브 경유 0 Byte)
 * - 2단(외부망 98~99% 주력): 아웃바운드 터널/os.sundreamer.app 무저장 RAM 파이프(POST /__webrtc/offer)로는
 *   ~1KB 위치표(SDP 악수·중매)만 1회 교환하고, 실제 대용량 바이트(사진·문서 업로드/다운로드)는
 *   Render 서버를 거치지 않고 브라우저/모바일 ↔ PC Z-Core 간 WebRTC DataChannel(SCTP/DTLS/UDP, 48KB 청크)로
 *   1:1 직통 송수신 (Render 파일 대역폭 0 Byte).
 * - 3단(특수 방화벽 UDP 차단 1~2% 예외 안전망): 3.5초 내 2단 개통 실패 시 이미 열려 있는 바로 그 통로
 *   (cloudflared / os.sundreamer.app 무저장 RAM 파이프)로 파일 본문까지 무저장 스트림 통과 폴백.
 */

const WEBRTC_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];
const WEBRTC_GATHER_TIMEOUT_MS = 1200;
const WEBRTC_OPEN_TIMEOUT_MS = 3500;
const WEBRTC_COOLDOWN_MS = 45000;
const WEBRTC_CHUNK_BYTES = 48 * 1024;
const WEBRTC_HIGH_WATER_MARK = 4 * 1024 * 1024;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

interface PendingWebRtcReq {
  status: number;
  headers: Record<string, string>;
  chunks: Uint8Array[];
  timer: ReturnType<typeof setTimeout>;
  resolve: (res: Response) => void;
  reject: (err: Error) => void;
}

interface WebRtcPeerSession {
  tunnelBaseUrl: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel;
  pending: Map<string, PendingWebRtcReq>;
  closed: boolean;
}

const activeSessions = new Map<string, WebRtcPeerSession>();
const connectingPromises = new Map<string, Promise<WebRtcPeerSession | null>>();
const cooldownUntilByUrl = new Map<string, number>();

function randomReqId16(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function packPipeFrame(
  frameType: number,
  reqId16: string,
  metaObj: Record<string, unknown> | null,
  chunk?: Uint8Array
): ArrayBuffer {
  const reqBytes = textEncoder.encode(reqId16.padEnd(16, '0').slice(0, 16));
  const metaBytes = metaObj ? textEncoder.encode(JSON.stringify(metaObj)) : new Uint8Array(0);
  const chunkBytes = chunk || new Uint8Array(0);
  const buf = new ArrayBuffer(21 + metaBytes.length + chunkBytes.length);
  const out = new Uint8Array(buf);
  const view = new DataView(buf);
  out[0] = frameType & 0xff;
  out.set(reqBytes, 1);
  view.setUint32(17, metaBytes.length, false);
  if (metaBytes.length > 0) out.set(metaBytes, 21);
  if (chunkBytes.length > 0) out.set(chunkBytes, 21 + metaBytes.length);
  return buf;
}

function teardownSession(sess: WebRtcPeerSession, reason: string): void {
  if (sess.closed) return;
  sess.closed = true;
  if (activeSessions.get(sess.tunnelBaseUrl) === sess) {
    activeSessions.delete(sess.tunnelBaseUrl);
  }
  for (const [, p] of sess.pending) {
    clearTimeout(p.timer);
    p.reject(new Error(reason));
  }
  sess.pending.clear();
  try {
    sess.dc.close();
  } catch {
    /* ignore */
  }
  try {
    sess.pc.close();
  } catch {
    /* ignore */
  }
}

async function createWebRtcSession(
  tunnelBaseUrl: string,
  authHeaders: Record<string, string>
): Promise<WebRtcPeerSession | null> {
  if (typeof RTCPeerConnection === 'undefined') return null;
  const pc = new RTCPeerConnection({ iceServers: WEBRTC_ICE_SERVERS });
  const dc = pc.createDataChannel('ghosti-p2p-http', { ordered: true });
  dc.binaryType = 'arraybuffer';

  const sess: WebRtcPeerSession = {
    tunnelBaseUrl,
    pc,
    dc,
    pending: new Map(),
    closed: false,
  };

  dc.onmessage = (ev: MessageEvent) => {
    if (!(ev.data instanceof ArrayBuffer) || ev.data.byteLength < 21) return;
    const raw = new Uint8Array(ev.data);
    const view = new DataView(ev.data);
    const frameType = raw[0];
    const reqId = textDecoder.decode(raw.subarray(1, 17));
    const metaLen = view.getUint32(17, false);
    if (21 + metaLen > raw.byteLength) return;
    if (frameType === 9) return; // HEARTBEAT

    const pending = sess.pending.get(reqId);
    if (!pending) return;

    if (frameType === 4) {
      // RES_START
      try {
        const meta = JSON.parse(textDecoder.decode(raw.subarray(21, 21 + metaLen))) as {
          status?: number;
          headers?: Record<string, string>;
        };
        pending.status = Number(meta.status || 200);
        pending.headers = meta.headers && typeof meta.headers === 'object' ? meta.headers : {};
      } catch {
        pending.status = 200;
      }
    } else if (frameType === 5) {
      // RES_BODY_CHUNK
      const chunk = raw.slice(21 + metaLen);
      if (chunk.byteLength > 0) pending.chunks.push(chunk);
    } else if (frameType === 6) {
      // RES_END
      clearTimeout(pending.timer);
      sess.pending.delete(reqId);
      const blobParts = pending.chunks.map((c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer);
      const blob = new Blob(blobParts, {
        type: pending.headers['Content-Type'] || pending.headers['content-type'] || 'application/octet-stream',
      });
      const respHeaders = new Headers();
      for (const [k, v] of Object.entries(pending.headers)) {
        try {
          respHeaders.set(k, v);
        } catch {
          /* ignore restricted header */
        }
      }
      pending.resolve(new Response(blob, { status: pending.status, headers: respHeaders }));
    }
  };

  dc.onclose = () => teardownSession(sess, 'WEBRTC_DC_CLOSED');
  dc.onerror = () => teardownSession(sess, 'WEBRTC_DC_ERROR');
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
      teardownSession(sess, `WEBRTC_PC_${pc.connectionState.toUpperCase()}`);
    }
  };

  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    // ICE 후보 수집 (최대 1.2초)
    if (pc.iceGatheringState !== 'complete') {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, WEBRTC_GATHER_TIMEOUT_MS);
        const onState = () => {
          if (pc.iceGatheringState === 'complete') {
            clearTimeout(t);
            pc.removeEventListener('icegatheringstatechange', onState);
            resolve();
          }
        };
        pc.addEventListener('icegatheringstatechange', onState);
      });
    }

    const offerSdp = pc.localDescription?.sdp || offer.sdp || '';
    const ctrl = new AbortController();
    const sigTimer = setTimeout(() => ctrl.abort(), 5000);
    let ansRes: Response;
    try {
      ansRes = await fetch(`${tunnelBaseUrl}/__webrtc/offer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({ sdp: offerSdp, type: 'offer' }),
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(sigTimer);
    }
    if (!ansRes.ok) {
      teardownSession(sess, `WEBRTC_SIGNAL_HTTP_${ansRes.status}`);
      return null;
    }
    const ansJson = (await ansRes.json()) as { ok?: boolean; sdp?: string; type?: RTCSdpType };
    if (!ansJson?.ok || !ansJson.sdp) {
      teardownSession(sess, 'WEBRTC_SIGNAL_INVALID_ANSWER');
      return null;
    }
    await pc.setRemoteDescription({ type: ansJson.type || 'answer', sdp: ansJson.sdp });

    // DataChannel 오픈 대기 (최대 3.5초)
    if (dc.readyState !== 'open') {
      const opened = await new Promise<boolean>((resolve) => {
        const t = setTimeout(() => resolve(false), WEBRTC_OPEN_TIMEOUT_MS);
        dc.onopen = () => {
          clearTimeout(t);
          resolve(true);
        };
      });
      if (!opened || (dc.readyState as string) !== 'open') {
        teardownSession(sess, 'WEBRTC_OPEN_TIMEOUT');
        return null;
      }
    }

    activeSessions.set(tunnelBaseUrl, sess);
    return sess;
  } catch {
    teardownSession(sess, 'WEBRTC_HANDSHAKE_FAILED');
    return null;
  }
}

async function getOrEstablishWebRtcSession(
  tunnelBaseUrl: string,
  authHeaders: Record<string, string>
): Promise<WebRtcPeerSession | null> {
  const cleanBase = tunnelBaseUrl.replace(/\/+$/, '');
  const existing = activeSessions.get(cleanBase);
  if (existing && !existing.closed && existing.dc.readyState === 'open') {
    return existing;
  }
  const cdUntil = cooldownUntilByUrl.get(cleanBase) || 0;
  if (Date.now() < cdUntil) return null;

  const inflight = connectingPromises.get(cleanBase);
  if (inflight) return inflight;

  const p = createWebRtcSession(cleanBase, authHeaders).then((sess) => {
    connectingPromises.delete(cleanBase);
    if (!sess) {
      cooldownUntilByUrl.set(cleanBase, Date.now() + WEBRTC_COOLDOWN_MS);
    }
    return sess;
  });
  connectingPromises.set(cleanBase, p);
  return p;
}

async function sendRequestOverWebRtc(
  sess: WebRtcPeerSession,
  pathWithQuery: string,
  method: string,
  headers: Record<string, string>,
  bodyBytes: Uint8Array,
  timeoutMs: number
): Promise<Response> {
  const reqId = randomReqId16();
  return new Promise<Response>((resolve, reject) => {
    const timer = setTimeout(() => {
      sess.pending.delete(reqId);
      try {
        if (sess.dc.readyState === 'open') {
          sess.dc.send(packPipeFrame(8, reqId, null));
        }
      } catch {
        /* ignore */
      }
      reject(new Error('WEBRTC_REQ_TIMEOUT'));
    }, timeoutMs);

    sess.pending.set(reqId, {
      status: 200,
      headers: {},
      chunks: [],
      timer,
      resolve,
      reject,
    });

    const pump = async () => {
      try {
        if (sess.dc.readyState !== 'open') throw new Error('WEBRTC_DC_NOT_OPEN');
        sess.dc.send(
          packPipeFrame(1, reqId, {
            method,
            path: pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`,
            headers,
          })
        );
        for (let off = 0; off < bodyBytes.byteLength; off += WEBRTC_CHUNK_BYTES) {
          let waited = 0;
          while (sess.dc.bufferedAmount > WEBRTC_HIGH_WATER_MARK && waited < 400) {
            if (sess.dc.readyState !== 'open') throw new Error('WEBRTC_DC_CLOSED_MID_SEND');
            await new Promise((r) => setTimeout(r, 10));
            waited += 1;
          }
          const slice = bodyBytes.subarray(off, Math.min(bodyBytes.byteLength, off + WEBRTC_CHUNK_BYTES));
          sess.dc.send(packPipeFrame(2, reqId, null, slice));
        }
        sess.dc.send(packPipeFrame(3, reqId, null));
      } catch (err) {
        clearTimeout(timer);
        sess.pending.delete(reqId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    void pump();
  });
}

/**
 * 2단 WebRTC DataChannel 1:1 직통을 최우선 시도하고,
 * 엄격한 방화벽·UDP 차단 등으로 연결 불가 시 3단 표준 HTTPS(cloudflared / os.sundreamer.app RAM 파이프)로 즉시 폴백합니다.
 */
export async function fetchViaWebRtcOrHttpFallback(
  tunnelBaseUrl: string,
  pathWithQuery: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Uint8Array | ArrayBuffer;
  } = {},
  timeoutMs = 22000
): Promise<Response> {
  const cleanBase = tunnelBaseUrl.replace(/\/+$/, '');
  const cleanPath = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;
  const method = (init.method || 'GET').toUpperCase();
  const headers = init.headers || {};

  // 인증 키 헤더 추출 (WebRTC 1KB 악수 시 동일 256-bit 키 검증)
  const authHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const low = k.toLowerCase();
    if (
      low === 'x-ghosti-work-key' ||
      low === 'x-ghosti-device-key' ||
      low === 'x-ghosti-photo-key'
    ) {
      authHeaders[k] = v;
    }
  }

  // 2단: WebRTC DataChannel 1:1 직통 시도 (인증 키가 있고 RTCPeerConnection 지원 시)
  if (typeof RTCPeerConnection !== 'undefined' && Object.keys(authHeaders).length > 0) {
    try {
      const sess = await getOrEstablishWebRtcSession(cleanBase, authHeaders);
      if (sess && !sess.closed && sess.dc.readyState === 'open') {
        const bodyBytes =
          typeof init.body === 'string'
            ? textEncoder.encode(init.body)
            : init.body instanceof Uint8Array
            ? init.body
            : init.body instanceof ArrayBuffer
            ? new Uint8Array(init.body)
            : new Uint8Array(0);
        return await sendRequestOverWebRtc(sess, cleanPath, method, headers, bodyBytes, timeoutMs);
      }
    } catch {
      /* 3단 표준 HTTPS로 무중단 폴백 */
    }
  }

  // 3단: 표준 HTTPS 직통 터널 / 무저장 RAM 파이프 폴백
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const bodyInit: BodyInit | undefined =
      init.body instanceof Uint8Array
        ? (init.body.buffer.slice(init.body.byteOffset, init.body.byteOffset + init.body.byteLength) as ArrayBuffer)
        : init.body;
    return await fetch(`${cleanBase}${cleanPath}`, {
      method,
      headers,
      body: bodyInit,
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}
