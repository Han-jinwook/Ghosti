#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
[4귀신 공용 P2P 엔진] plugin_webrtc_p2p_bridge.py
- 전사 공식 표준 『멀린 3단 직통망』의 2단(외부망 98~99% 주력 표준):
  WebRTC DataChannel 1:1 기기 직통 HTTP 멀티플렉싱 브릿지 (Render Outbound 파일 대역폭 소모 0 Byte 방어).
- 1·2·3단 역할 구분:
  1) 1단: 동일 공유기·사내망 LAN 사설 IP 직통 (허브 경유 0 Byte).
  2) 2단(주력): 아웃바운드 터널/os.sundreamer.app 무저장 RAM 파이프(POST /__webrtc/offer)로는 ~1KB SDP 위치 악수만 1회 중매,
     실제 대용량 본문(최대 50MB)은 21바이트 바이너리 프레임으로 유저 기기 ↔ PC Z-Core(127.0.0.1:5199) 간 1:1 직통 송수신.
  3) 3단(특수 방화벽 UDP 차단 1~2% 예외): 2단 개통 불가 시 동일 터널/무저장 RAM 파이프로 본문까지 무저장 스트림 통과.
"""

from __future__ import annotations

import asyncio
import http.client
import json
import secrets
import struct
import sys
import threading
import time
import types
from typing import Any, Dict, Optional, Tuple


def _install_av_stub_if_needed() -> None:
    """DataChannel 전용 WebRTC는 오디오·비디오(PyAV/FFmpeg DLL)와 SRTP를 전혀 쓰지 않으므로,
    Windows 11 Smart App Control이 미서명 av._core / pylibsrtp DLL을 차단하거나 PyInstaller에서 제외한 환경에서도
    aiortc DataChannel이 100% 무오류 로드되도록 초경량 순수 파이썬 스텁을 제공합니다."""

    class _DummyMeta(type):
        def __getattr__(cls, _name: str) -> int:
            return 0

    class _DummyFrame(metaclass=_DummyMeta):
        def __init__(self, *_a: Any, **_kw: Any) -> None:
            pass

        def __getattr__(self, _name: str) -> int:
            return 0

    class _DummyPacket(metaclass=_DummyMeta):
        def __init__(self, *_a: Any, **_kw: Any) -> None:
            pass

        def __getattr__(self, _name: str) -> int:
            return 0

    if "av" not in sys.modules:
        _av_loaded = False
        try:
            import av  # noqa: F401
            _av_loaded = True
        except Exception:
            _av_loaded = False
        if not _av_loaded:
            av_mod = types.ModuleType("av")
            av_mod.__path__ = []  # type: ignore[attr-defined]
            av_mod.AudioFrame = _DummyFrame  # type: ignore[attr-defined]
            av_mod.VideoFrame = _DummyFrame  # type: ignore[attr-defined]
            av_mod.AudioResampler = _DummyFrame  # type: ignore[attr-defined]
            av_mod.AudioLayout = _DummyFrame  # type: ignore[attr-defined]
            av_mod.CodecContext = _DummyFrame  # type: ignore[attr-defined]
            av_mod.Packet = _DummyPacket  # type: ignore[attr-defined]
            av_mod.__getattr__ = lambda _n: _DummyFrame  # type: ignore[attr-defined]

            for sub in (
                "audio",
                "audio.codeccontext",
                "audio.frame",
                "audio.resampler",
                "audio.layout",
                "codec",
                "codec.context",
                "frame",
                "logging",
                "packet",
                "video",
                "video.codeccontext",
                "video.frame",
            ):
                sm = types.ModuleType(f"av.{sub}")
                sm.__path__ = []  # type: ignore[attr-defined]
                sm.set_level = lambda *_a, **_kw: None  # type: ignore[attr-defined]
                sm.__getattr__ = lambda _n: _DummyFrame  # type: ignore[attr-defined]
                sys.modules[f"av.{sub}"] = sm
            sys.modules["av"] = av_mod

    if "pylibsrtp" not in sys.modules:
        _srtp_loaded = False
        try:
            import pylibsrtp  # noqa: F401
            _srtp_loaded = True
        except Exception:
            _srtp_loaded = False
        if not _srtp_loaded:
            srtp_mod = types.ModuleType("pylibsrtp")

            class _DummySrtp(metaclass=_DummyMeta):
                def __init__(self, *_a: Any, **_kw: Any) -> None:
                    pass

                def __getattr__(self, _name: str) -> int:
                    return 0

            srtp_mod.Policy = _DummySrtp  # type: ignore[attr-defined]
            srtp_mod.Session = _DummySrtp  # type: ignore[attr-defined]
            srtp_mod.Error = RuntimeError  # type: ignore[attr-defined]
            sys.modules["pylibsrtp"] = srtp_mod

_LOOP_LOCK = threading.Lock()
_WEBRTC_LOOP: Optional[asyncio.AbstractEventLoop] = None
_WEBRTC_THREAD: Optional[threading.Thread] = None
_ACTIVE_PCS: Dict[str, Tuple[Any, float]] = {}
_REQ_SEM = threading.Semaphore(12)

_MAX_ACTIVE_PCS = 16
_MAX_PAYLOAD_BYTES = 60 * 1024 * 1024
_DC_CHUNK_BYTES = 48 * 1024  # 48KB: Chrome·Safari·iOS WKWebView·Firefox 전 브라우저 SCTP 64KB 한도 안전 준수

_HOP_BY_HOP_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
}


def _ensure_event_loop() -> asyncio.AbstractEventLoop:
    global _WEBRTC_LOOP, _WEBRTC_THREAD
    with _LOOP_LOCK:
        if _WEBRTC_LOOP is not None and _WEBRTC_THREAD is not None and _WEBRTC_THREAD.is_alive():
            return _WEBRTC_LOOP
        loop = asyncio.new_event_loop()
        ready_ev = threading.Event()

        def _runner() -> None:
            asyncio.set_event_loop(loop)
            ready_ev.set()
            loop.run_forever()

        th = threading.Thread(target=_runner, name="ghosti-webrtc-p2p-loop", daemon=True)
        th.start()
        ready_ev.wait(timeout=3.0)
        _WEBRTC_LOOP = loop
        _WEBRTC_THREAD = th
        return loop


def _pack_pipe_frame(
    frame_type: int,
    req_id_bytes: bytes,
    meta_obj: Optional[Dict[str, Any]],
    chunk_bytes: bytes = b"",
) -> bytes:
    req16 = req_id_bytes[:16].ljust(16, b"0")
    meta_b = json.dumps(meta_obj, ensure_ascii=False).encode("utf-8") if meta_obj is not None else b""
    return struct.pack("!B16sI", frame_type, req16, len(meta_b)) + meta_b + chunk_bytes


def _forward_to_local_zcore(
    req_id_b: bytes,
    meta: Dict[str, Any],
    body_bytes: bytes,
    abort_ev: threading.Event,
    send_frame_coro_fn: Any,
    loop: asyncio.AbstractEventLoop,
) -> None:
    """WebRTC DataChannel로 수신한 HTTP 요청을 127.0.0.1:5199에 전달하고 응답 청크를 DataChannel로 역스트리밍합니다."""
    res_started = False
    conn: Optional[http.client.HTTPConnection] = None

    def _send_sync(frame_bytes: bytes) -> bool:
        if abort_ev.is_set():
            return False
        fut = asyncio.run_coroutine_threadsafe(send_frame_coro_fn(frame_bytes), loop)
        try:
            return bool(fut.result(timeout=20.0))
        except Exception:
            return False

    try:
        with _REQ_SEM:
            if abort_ev.is_set():
                return
            method = str(meta.get("method") or "GET").strip().upper() or "GET"
            raw_path = str(meta.get("path") or "/").strip() or "/"
            if not raw_path.startswith("/"):
                raw_path = "/" + raw_path
            in_headers = meta.get("headers") if isinstance(meta.get("headers"), dict) else {}
            fwd_headers: Dict[str, str] = {}
            for hk, hv in in_headers.items():
                if hv is None:
                    continue
                low_k = str(hk).strip().lower()
                if not low_k or low_k in _HOP_BY_HOP_HEADERS or low_k in ("host", "content-length"):
                    continue
                fwd_headers[str(hk).strip()] = str(hv)
            fwd_headers["Host"] = "os.sundreamer.app"
            fwd_headers["X-Forwarded-For"] = "webrtc-p2p"
            fwd_headers["X-Merlin-P2P-Pipe"] = "1"
            fwd_headers["Connection"] = "close"
            has_body = bool(body_bytes) or method in ("POST", "PUT", "PATCH")
            if has_body:
                fwd_headers["Content-Length"] = str(len(body_bytes))

            conn = http.client.HTTPConnection("127.0.0.1", 5199, timeout=35.0)
            conn.request(method, raw_path, body=body_bytes if has_body else None, headers=fwd_headers)
            resp = conn.getresponse()
            if abort_ev.is_set():
                return
            out_headers: Dict[str, str] = {}
            for rk, rv in resp.getheaders():
                low_rk = str(rk).strip().lower()
                if not low_rk or low_rk in _HOP_BY_HOP_HEADERS:
                    continue
                out_headers[str(rk).strip()] = str(rv)

            if not _send_sync(_pack_pipe_frame(4, req_id_b, {"status": int(resp.status), "headers": out_headers}, b"")):
                return
            res_started = True
            while not abort_ev.is_set():
                chunk = resp.read(_DC_CHUNK_BYTES)
                if not chunk:
                    break
                if not _send_sync(_pack_pipe_frame(5, req_id_b, None, chunk)):
                    return
            if not abort_ev.is_set():
                _send_sync(_pack_pipe_frame(6, req_id_b, None, b""))
    except Exception as exc:
        if not res_started and not abort_ev.is_set():
            try:
                err_raw = json.dumps(
                    {"ok": False, "error": f"LOCAL_WEBRTC_FORWARD_ERROR: {exc}"},
                    ensure_ascii=False,
                ).encode("utf-8")
                _send_sync(
                    _pack_pipe_frame(
                        4,
                        req_id_b,
                        {
                            "status": 502,
                            "headers": {
                                "Content-Type": "application/json; charset=utf-8",
                                "Content-Length": str(len(err_raw)),
                            },
                        },
                        b"",
                    )
                )
                _send_sync(_pack_pipe_frame(5, req_id_b, None, err_raw))
                _send_sync(_pack_pipe_frame(6, req_id_b, None, b""))
            except Exception:
                pass
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


async def _prune_stale_pcs() -> None:
    now_m = time.monotonic()
    to_close = []
    for pid, (pc, last_m) in list(_ACTIVE_PCS.items()):
        st = getattr(pc, "connectionState", "")
        if st in ("failed", "closed") or (now_m - last_m) > 900.0:
            to_close.append((pid, pc))
    while len(_ACTIVE_PCS) - len(to_close) >= _MAX_ACTIVE_PCS and _ACTIVE_PCS:
        oldest_id = min(_ACTIVE_PCS.items(), key=lambda kv: kv[1][1])[0]
        if oldest_id not in {x[0] for x in to_close}:
            to_close.append((oldest_id, _ACTIVE_PCS[oldest_id][0]))
        else:
            break
    for pid, pc in to_close:
        _ACTIVE_PCS.pop(pid, None)
        try:
            await pc.close()
        except Exception:
            pass


async def _create_answer_for_offer(offer_sdp: str, offer_type: str, loop: asyncio.AbstractEventLoop) -> Dict[str, Any]:
    _install_av_stub_if_needed()
    from aiortc import RTCConfiguration, RTCIceServer, RTCPeerConnection, RTCSessionDescription  # type: ignore

    await _prune_stale_pcs()
    config = RTCConfiguration(
        iceServers=[
            RTCIceServer(urls=["stun:stun.cloudflare.com:3478"]),
            RTCIceServer(urls=["stun:stun.l.google.com:19302"]),
        ]
    )
    pc = RTCPeerConnection(configuration=config)
    peer_id = f"wrtc_{secrets.token_hex(6)}"
    _ACTIVE_PCS[peer_id] = (pc, time.monotonic())

    @pc.on("connectionstatechange")
    async def _on_conn_state() -> None:
        st = pc.connectionState
        if st in ("failed", "closed"):
            _ACTIVE_PCS.pop(peer_id, None)
            try:
                await pc.close()
            except Exception:
                pass

    @pc.on("datachannel")
    def _on_datachannel(channel: Any) -> None:
        inflight: Dict[bytes, Dict[str, Any]] = {}
        active_aborts: Dict[bytes, threading.Event] = {}

        async def _send_frame_backpressured(frame_bytes: bytes) -> bool:
            if getattr(channel, "readyState", "") != "open":
                return False
            # SCTP 송신 버퍼 역압 제어 (대용량 50MB 다운로드 시 메모리 급증 방지)
            wait_tries = 0
            while getattr(channel, "bufferedAmount", 0) > 4 * 1024 * 1024 and wait_tries < 500:
                if getattr(channel, "readyState", "") != "open":
                    return False
                await asyncio.sleep(0.01)
                wait_tries += 1
            if getattr(channel, "readyState", "") != "open":
                return False
            channel.send(frame_bytes)
            if peer_id in _ACTIVE_PCS:
                _ACTIVE_PCS[peer_id] = (pc, time.monotonic())
            return True

        @channel.on("close")
        def _on_dc_close() -> None:
            for ent in list(inflight.values()):
                ent["abort"].set()
            inflight.clear()
            for ev in list(active_aborts.values()):
                ev.set()
            active_aborts.clear()

        @channel.on("message")
        def _on_message(message: Any) -> None:
            if peer_id in _ACTIVE_PCS:
                _ACTIVE_PCS[peer_id] = (pc, time.monotonic())
            if not isinstance(message, (bytes, bytearray)) or len(message) < 21:
                return
            raw_m = bytes(message)
            f_type, r_id_b, m_len = struct.unpack_from("!B16sI", raw_m, 0)
            if 21 + m_len > len(raw_m):
                return
            m_raw = raw_m[21 : 21 + m_len]
            c_payload = raw_m[21 + m_len :]

            if f_type == 9:  # HEARTBEAT
                try:
                    channel.send(_pack_pipe_frame(9, b"0000000000000000", None, b""))
                except Exception:
                    pass
                return
            if f_type == 1:  # REQ_START
                try:
                    meta_parsed = json.loads(m_raw.decode("utf-8", errors="replace") or "{}")
                except Exception:
                    meta_parsed = {}
                inflight[r_id_b] = {
                    "meta": meta_parsed if isinstance(meta_parsed, dict) else {},
                    "buf": bytearray(c_payload),
                    "abort": threading.Event(),
                    "t0": time.monotonic(),
                }
            elif f_type == 2:  # REQ_BODY_CHUNK
                ent = inflight.get(r_id_b)
                if ent is not None:
                    if len(ent["buf"]) + len(c_payload) > _MAX_PAYLOAD_BYTES:
                        inflight.pop(r_id_b, None)
                    else:
                        ent["buf"].extend(c_payload)
            elif f_type == 3:  # REQ_END
                ent = inflight.pop(r_id_b, None)
                if ent is not None:
                    if c_payload:
                        ent["buf"].extend(c_payload)
                    ab_ev: threading.Event = ent["abort"]
                    active_aborts[r_id_b] = ab_ev

                    def _worker_wrap(
                        rid: bytes = r_id_b,
                        mt: Dict[str, Any] = ent["meta"],
                        bd: bytes = bytes(ent["buf"]),
                        ev: threading.Event = ab_ev,
                    ) -> None:
                        try:
                            _forward_to_local_zcore(rid, mt, bd, ev, _send_frame_backpressured, loop)
                        finally:
                            active_aborts.pop(rid, None)

                    threading.Thread(target=_worker_wrap, daemon=True).start()
            elif f_type == 8:  # REQ_ABORT
                ent_ab = inflight.pop(r_id_b, None)
                if ent_ab is not None:
                    ent_ab["abort"].set()
                act_ev = active_aborts.pop(r_id_b, None)
                if act_ev is not None:
                    act_ev.set()

    await pc.setRemoteDescription(RTCSessionDescription(sdp=offer_sdp, type=offer_type))
    answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)

    # ICE Gathering 완료 대기 (최대 1.5초 — STUN 공용 후보 수집)
    gather_deadline = time.monotonic() + 1.5
    while pc.iceGatheringState != "complete" and time.monotonic() < gather_deadline:
        await asyncio.sleep(0.04)

    return {
        "ok": True,
        "peerId": peer_id,
        "sdp": pc.localDescription.sdp,
        "type": pc.localDescription.type,
    }


def handle_webrtc_offer(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """POST /__webrtc/offer 핸들러: ~1KB SDP Offer를 받아 STUN 후보가 포함된 SDP Answer를 반환합니다."""
    payload = data or {}
    sdp = str(payload.get("sdp") or "").strip()
    sdp_type = str(payload.get("type") or "offer").strip().lower()
    if not sdp or sdp_type != "offer":
        return {"ok": False, "error": "INVALID_WEBRTC_OFFER"}
    try:
        _install_av_stub_if_needed()
        import aiortc  # noqa: F401
    except Exception:
        return {"ok": False, "error": "WEBRTC_ENGINE_UNAVAILABLE"}
    try:
        loop = _ensure_event_loop()
        fut = asyncio.run_coroutine_threadsafe(_create_answer_for_offer(sdp, sdp_type, loop), loop)
        return fut.result(timeout=8.0)
    except Exception as exc:
        return {"ok": False, "error": f"WEBRTC_OFFER_FAILED: {exc}"}
