#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
[5. 📱 내 기기 통합 & ⚡ 귀신창 네이티브 브릿지] plugin_paid_sync_ghostwin.py
- 담당 도메인:
  1) 👑 내 기기 통합 (월 3,900원 / 연간 39,000원 · 2번째 기기 30일 무료체험 D-30):
     - PC Win32 클립보드(CF_UNICODETEXT) 0.22초 상시 감지 · Win32 bcrypt.dll AES-256-GCM 직통 송수신(크롬 백그라운드 절전 0% 영향)
     - 무한 반사(Echo Loop) 원천 차단 해시·시퀀스 가드 및 동시 1계정 단독 점유 정책 준수
     - 스마트폰 ➔ 내 PC 로컬 폴더(Pictures\\Ghosti_Phone_Backup\\<계정폴더>) 100% 원본 미러링 저장
  2) ⚡ 귀신창 초능력 & 귀신검색창 (로컬 127.0.0.1:51988) 생존 상태 점검
- 헌법 가드레일: 본 플러그인 내부에 ONNX/AI 모델(InferenceSession 등) 직접 로드 영구 금지.
"""

from __future__ import annotations

import base64
import ctypes
from datetime import datetime, timezone
import hashlib
import json
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional
import urllib.request

try:
    from plugins.plugin_paid_work_sdrive import (  # type: ignore
        _load_sdrive_config,
        check_pc_account_owner_allowed,
    )
except Exception:
    try:
        from .plugin_paid_work_sdrive import (  # type: ignore
            _load_sdrive_config,
            check_pc_account_owner_allowed,
        )
    except Exception:
        def check_pc_account_owner_allowed(req_email: Optional[str]) -> Optional[Dict[str, Any]]:  # type: ignore
            return None

        def _load_sdrive_config() -> Dict[str, Any]:  # type: ignore
            return {}


def sanitize_account_backup_folder(account_email: Optional[str] = None) -> str:
    """계정 이메일을 안전한 하위 폴더명(예: merlin@gmail.com ➔ merlin_gmail.com)으로 변환합니다."""
    clean = str(account_email or "").strip().lower()
    if not clean:
        try:
            local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
            owner_p = Path(local_app) / "Merlin_Z_Core" / "active_pc_account_owner.json"
            if owner_p.exists():
                st = json.loads(owner_p.read_text(encoding="utf-8", errors="ignore"))
                if isinstance(st, dict):
                    clean = str(st.get("activeEmail") or "").strip().lower()
        except Exception:
            clean = ""
    if not clean:
        return ""
    safe = re.sub(r"[^a-z0-9._-]+", "_", clean.replace("@", "_")).strip("._-")
    return safe[:64]


GHOSTWIN_LOCAL_PORT = 51988
CF_DIB = 8
CF_UNICODETEXT = 13
CF_HDROP = 15
GMEM_MOVEABLE = 0x0002
GMEM_ZEROINIT = 0x0040
DEFAULT_BRIDGE_URL = "https://ghosti.sundreamer.app/.netlify/functions/hub-supabase-bridge"

SYNC_GHOSTWIN_ACTIONS = {
    "paid-sync-status",
    "ghostwin-status",
    "ghostwin-ping",
    "paid-sync-summon-file",
    "paid-sync-get-clipboard",
    "paid-sync-set-clipboard",
    "paid-sync-auth-context",
    "paid-sync-mirror-pull",
    "paid-sync-send-to-phone",
    "paid-sync-direct-photo-drop",
}

_LAST_INJECTED_CLIP_HASH: str = ""
_LAST_INJECTED_CLIP_SEQ: int = -1
_BLOCKED_EXEC_EXTS = {
    ".exe", ".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse",
    ".wsf", ".wsh", ".hta", ".scr", ".msi", ".msp", ".dll", ".com", ".pif", ".reg",
}

# ─── Win32 bcrypt.dll AES-256-GCM (외부 패키지 의존성 0개 · PyInstaller Frozen 100% 호환) ───
class _BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_ulong),
        ("dwInfoVersion", ctypes.c_ulong),
        ("pbNonce", ctypes.c_void_p),
        ("cbNonce", ctypes.c_ulong),
        ("pbAuthData", ctypes.c_void_p),
        ("cbAuthData", ctypes.c_ulong),
        ("pbTag", ctypes.c_void_p),
        ("cbTag", ctypes.c_ulong),
        ("pbMacContext", ctypes.c_void_p),
        ("cbMacContext", ctypes.c_ulong),
        ("cbAAD", ctypes.c_ulong),
        ("cbData", ctypes.c_uint64),
        ("dwFlags", ctypes.c_ulong),
    ]


_E2EE_KEY_LOCK = threading.Lock()
_E2EE_KEY_CACHE: Dict[str, bytes] = {}
_AUTH_CTX_LOCK = threading.Lock()
_AUTH_CTX_MEM: Optional[Dict[str, Any]] = None
_PUSH_HTTP_LOCK = threading.Lock()
_PUSH_QUEUE_LOCK = threading.Lock()
_PUSH_QUEUE_EVENT = threading.Event()
_NATIVE_PUSH_QUEUE: List[Dict[str, str]] = []
_PERSISTENT_BRIDGE_CONN: Dict[str, Any] = {"host": "", "conn": None, "last_used": 0.0}
_NATIVE_DAEMON_STARTED = False
_NATIVE_DAEMON_LOCK = threading.Lock()

_LAST_NATIVE_PUSHED_HASH: str = ""
_LAST_NATIVE_PUSHED_TS: float = 0.0
_RECENT_REMOTE_INJECTED_HASHES: Dict[str, float] = {}
_DELIVERED_NATIVE_ENV_KEYS: set[str] = set()
_DELIVERED_PHOTO_DROP_IDS: set[str] = set()
_LAST_PHOTO_DROP_SINCE_MS: int = 0
_RECENT_NATIVE_PUSHED_CLIPS: List[Dict[str, Any]] = []
_RECENT_NATIVE_PULLED_CLIPS: List[Dict[str, Any]] = []


def _sha256_text(txt: str) -> str:
    return hashlib.sha256(txt.encode("utf-8", errors="ignore")).hexdigest()


def _format_iso_utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _parse_iso_ms(iso_str: str) -> float:
    s = str(iso_str or "").strip()
    if not s:
        return 0.0
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        return datetime.fromisoformat(s).timestamp() * 1000.0
    except Exception:
        return 0.0


def _auth_context_file_path() -> Path:
    local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    base = Path(local_app) / "Merlin_Z_Core"
    base.mkdir(parents=True, exist_ok=True)
    return base / "clipboard_e2ee_auth_v1.json"


def _derive_e2ee_key32(norm_email: str, norm_uid: str) -> bytes:
    tag = f"{norm_email}::{norm_uid}"
    with _E2EE_KEY_LOCK:
        cached = _E2EE_KEY_CACHE.get(tag)
        if cached is not None:
            return cached
    pw = f"ghosti-e2ee-clip-v1::{norm_email}::{norm_uid}".encode("utf-8")
    salt = f"ghosti-salt-v1::{norm_email}".encode("utf-8")
    derived = hashlib.pbkdf2_hmac("sha256", pw, salt, 60000, 32)
    with _E2EE_KEY_LOCK:
        if len(_E2EE_KEY_CACHE) > 12:
            _E2EE_KEY_CACHE.clear()
        _E2EE_KEY_CACHE[tag] = derived
    return derived


def win32_aes256_gcm_encrypt(key32: bytes, iv12: bytes, plaintext: bytes) -> bytes:
    if os.name != "nt":
        raise RuntimeError("WIN32_REQUIRED")
    bc = ctypes.windll.bcrypt
    h_alg = ctypes.c_void_p()
    st = bc.BCryptOpenAlgorithmProvider(ctypes.byref(h_alg), "AES", None, 0)
    if st != 0:
        raise RuntimeError(f"BCryptOpenAlgorithmProvider failed: {st:#x}")
    try:
        mode = "ChainingModeGCM\x00".encode("utf-16-le")
        st = bc.BCryptSetProperty(h_alg, "ChainingMode", mode, len(mode), 0)
        if st != 0:
            raise RuntimeError(f"BCryptSetProperty failed: {st:#x}")
        h_key = ctypes.c_void_p()
        st = bc.BCryptGenerateSymmetricKey(h_alg, ctypes.byref(h_key), None, 0, key32, len(key32), 0)
        if st != 0:
            raise RuntimeError(f"BCryptGenerateSymmetricKey failed: {st:#x}")
        try:
            nonce_buf = ctypes.create_string_buffer(iv12, len(iv12))
            tag_buf = ctypes.create_string_buffer(16)
            info = _BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO()
            info.cbSize = ctypes.sizeof(_BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO)
            info.dwInfoVersion = 1
            info.pbNonce = ctypes.cast(nonce_buf, ctypes.c_void_p)
            info.cbNonce = len(iv12)
            info.pbTag = ctypes.cast(tag_buf, ctypes.c_void_p)
            info.cbTag = 16

            in_buf = ctypes.create_string_buffer(plaintext, len(plaintext)) if plaintext else ctypes.create_string_buffer(1)
            out_buf = ctypes.create_string_buffer(max(1, len(plaintext)))
            cb_res = ctypes.c_ulong(0)
            st = bc.BCryptEncrypt(
                h_key,
                in_buf if plaintext else None,
                len(plaintext),
                ctypes.byref(info),
                None,
                0,
                out_buf,
                len(plaintext),
                ctypes.byref(cb_res),
                0,
            )
            if st != 0:
                raise RuntimeError(f"BCryptEncrypt failed: {st:#x}")
            return out_buf.raw[: cb_res.value] + tag_buf.raw[:16]
        finally:
            bc.BCryptDestroyKey(h_key)
    finally:
        bc.BCryptCloseAlgorithmProvider(h_alg, 0)


def win32_aes256_gcm_decrypt(key32: bytes, iv12: bytes, cipher_with_tag: bytes) -> bytes:
    if os.name != "nt":
        raise RuntimeError("WIN32_REQUIRED")
    if len(cipher_with_tag) < 16:
        raise ValueError("Ciphertext too short")
    ct = cipher_with_tag[:-16]
    tag = cipher_with_tag[-16:]
    bc = ctypes.windll.bcrypt
    h_alg = ctypes.c_void_p()
    st = bc.BCryptOpenAlgorithmProvider(ctypes.byref(h_alg), "AES", None, 0)
    if st != 0:
        raise RuntimeError(f"BCryptOpenAlgorithmProvider failed: {st:#x}")
    try:
        mode = "ChainingModeGCM\x00".encode("utf-16-le")
        st = bc.BCryptSetProperty(h_alg, "ChainingMode", mode, len(mode), 0)
        if st != 0:
            raise RuntimeError(f"BCryptSetProperty failed: {st:#x}")
        h_key = ctypes.c_void_p()
        st = bc.BCryptGenerateSymmetricKey(h_alg, ctypes.byref(h_key), None, 0, key32, len(key32), 0)
        if st != 0:
            raise RuntimeError(f"BCryptGenerateSymmetricKey failed: {st:#x}")
        try:
            nonce_buf = ctypes.create_string_buffer(iv12, len(iv12))
            tag_buf = ctypes.create_string_buffer(tag, 16)
            info = _BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO()
            info.cbSize = ctypes.sizeof(_BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO)
            info.dwInfoVersion = 1
            info.pbNonce = ctypes.cast(nonce_buf, ctypes.c_void_p)
            info.cbNonce = len(iv12)
            info.pbTag = ctypes.cast(tag_buf, ctypes.c_void_p)
            info.cbTag = 16

            in_buf = ctypes.create_string_buffer(ct, len(ct)) if ct else ctypes.create_string_buffer(1)
            out_buf = ctypes.create_string_buffer(max(1, len(ct)))
            cb_res = ctypes.c_ulong(0)
            st = bc.BCryptDecrypt(
                h_key,
                in_buf if ct else None,
                len(ct),
                ctypes.byref(info),
                None,
                0,
                out_buf,
                len(ct),
                ctypes.byref(cb_res),
                0,
            )
            if st != 0:
                raise RuntimeError(f"BCryptDecrypt failed: {st:#x}")
            return out_buf.raw[: cb_res.value]
        finally:
            bc.BCryptDestroyKey(h_key)
    finally:
        bc.BCryptCloseAlgorithmProvider(h_alg, 0)


def _load_auth_context() -> Dict[str, Any]:
    global _AUTH_CTX_MEM
    with _AUTH_CTX_LOCK:
        if _AUTH_CTX_MEM is not None:
            return dict(_AUTH_CTX_MEM)
        p = _auth_context_file_path()
        if p.exists():
            try:
                loaded = json.loads(p.read_text(encoding="utf-8", errors="ignore"))
                if isinstance(loaded, dict):
                    _AUTH_CTX_MEM = loaded
                    return dict(loaded)
            except Exception:
                pass
        _AUTH_CTX_MEM = {}
        return {}


def _save_auth_context(ctx_obj: Dict[str, Any]) -> None:
    global _AUTH_CTX_MEM
    with _AUTH_CTX_LOCK:
        _AUTH_CTX_MEM = dict(ctx_obj)
        p = _auth_context_file_path()
        try:
            if not ctx_obj:
                if p.exists():
                    p.unlink(missing_ok=True)
            else:
                tmp_p = p.with_name(".clipboard_e2ee_auth_v1.tmp")
                tmp_p.write_text(json.dumps(ctx_obj, ensure_ascii=False), encoding="utf-8")
                os.replace(tmp_p, p)
        except Exception:
            pass


def _is_native_e2ee_ready(expected_email: str = "") -> bool:
    if os.name != "nt":
        return False
    ctx = _load_auth_context()
    email = str(ctx.get("email") or "").strip().lower()
    uid = str(ctx.get("canonicalUserId") or "").strip()
    tok = str(ctx.get("hubToken") or "").strip()
    unlocked = ctx.get("syncUnlocked", True) is not False
    if not email or not uid or not tok or not unlocked:
        return False
    if expected_email and expected_email.strip().lower() != email:
        return False
    if check_pc_account_owner_allowed(email) is not None:
        return False
    return True


def set_clipboard_e2ee_auth_context(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """웹앱에서 로그인·토큰 갱신·로그아웃 시 Z-코어 0.2초 직통 E2EE 클립보드 인증 컨텍스트를 동기화합니다."""
    payload = data or {}
    if payload.get("clear") is True:
        _save_auth_context({})
        _RECENT_NATIVE_PUSHED_CLIPS.clear()
        _RECENT_NATIVE_PULLED_CLIPS.clear()
        _DELIVERED_NATIVE_ENV_KEYS.clear()
        return {"ok": True, "cleared": True, "nativeDirectActive": False}

    norm_email = str(payload.get("email") or payload.get("accountEmail") or "").strip().lower()
    norm_uid = str(payload.get("canonicalUserId") or payload.get("userId") or "").strip()
    hub_tok = str(payload.get("hubToken") or "").strip()
    dev_id = str(payload.get("deviceId") or "").strip()
    dev_name = str(payload.get("deviceName") or "내 Windows PC").strip()[:48]
    raw_url = str(payload.get("bridgeUrl") or "").strip()
    bridge_url = raw_url if raw_url.startswith("https://") else DEFAULT_BRIDGE_URL
    sync_unlocked = payload.get("syncUnlocked", True) is not False

    if not norm_email or not hub_tok:
        _save_auth_context({})
        return {"ok": True, "cleared": True, "nativeDirectActive": False}

    blocked = check_pc_account_owner_allowed(norm_email)
    if blocked is not None:
        return blocked

    prev = _load_auth_context()
    if str(prev.get("email") or "").strip().lower() != norm_email:
        _RECENT_NATIVE_PUSHED_CLIPS.clear()
        _RECENT_NATIVE_PULLED_CLIPS.clear()
        _DELIVERED_NATIVE_ENV_KEYS.clear()

    ctx_obj = {
        "email": norm_email,
        "canonicalUserId": norm_uid or str(prev.get("canonicalUserId") or "").strip(),
        "hubToken": hub_tok,
        "deviceId": dev_id or str(prev.get("deviceId") or "pc-zcore-direct").strip(),
        "deviceName": dev_name,
        "bridgeUrl": bridge_url,
        "syncUnlocked": bool(sync_unlocked),
        "updatedAt": _format_iso_utc_now(),
    }
    _save_auth_context(ctx_obj)

    eff_uid = str(ctx_obj.get("canonicalUserId") or "").strip()
    if eff_uid:
        threading.Thread(
            target=lambda: _derive_e2ee_key32(norm_email, eff_uid),
            daemon=True,
        ).start()
    start_native_clipboard_e2ee_daemon()
    return {
        "ok": True,
        "nativeDirectActive": _is_native_e2ee_ready(norm_email),
        "email": norm_email,
    }


def get_clipboard_e2ee_auth_status(qp: Dict[str, Any] | None = None) -> Dict[str, Any]:
    params = qp or {}
    req_email = str(params.get("email") or "").strip().lower()
    ctx = _load_auth_context()
    cur_email = str(ctx.get("email") or "").strip().lower()
    return {
        "ok": True,
        "nativeDirectActive": _is_native_e2ee_ready(req_email),
        "activeEmail": cur_email,
        "recentNativePushed": list(_RECENT_NATIVE_PUSHED_CLIPS[:12]),
        "recentNativePulled": list(_RECENT_NATIVE_PULLED_CLIPS[:12]),
    }


def _post_bridge_json(bridge_url: str, hub_token: str, body: Dict[str, Any], timeout_sec: float = 6.0) -> Optional[Dict[str, Any]]:
    raw_bytes = json.dumps(body, ensure_ascii=False).encode("utf-8")
    headers = {
        "Content-Type": "application/json; charset=utf-8",
        "Authorization": f"Bearer {hub_token}",
        "Cache-Control": "no-store",
        "Connection": "keep-alive",
    }
    # 1순위: Keep-Alive TLS 세션 재사용으로 2·3회 연속 Ctrl+C 시 SSL 핸드셰이크(~350ms) 지연을 0ms로 단축
    try:
        import http.client
        import urllib.parse

        parsed_u = urllib.parse.urlsplit(bridge_url)
        if parsed_u.scheme == "https" and parsed_u.netloc:
            path_q = parsed_u.path or "/"
            if parsed_u.query:
                path_q = f"{path_q}?{parsed_u.query}"
            with _PUSH_HTTP_LOCK:
                conn = _PERSISTENT_BRIDGE_CONN.get("conn")
                if (
                    conn is None
                    or _PERSISTENT_BRIDGE_CONN.get("host") != parsed_u.netloc
                    or (time.time() - float(_PERSISTENT_BRIDGE_CONN.get("last_used") or 0.0)) > 45.0
                ):
                    try:
                        if conn is not None:
                            conn.close()
                    except Exception:
                        pass
                    conn = http.client.HTTPSConnection(parsed_u.netloc, timeout=timeout_sec)
                    _PERSISTENT_BRIDGE_CONN["host"] = parsed_u.netloc
                    _PERSISTENT_BRIDGE_CONN["conn"] = conn
                try:
                    conn.request("POST", path_q, body=raw_bytes, headers=headers)
                    resp = conn.getresponse()
                    resp_bytes = resp.read()
                    _PERSISTENT_BRIDGE_CONN["last_used"] = time.time()
                    if 200 <= resp.status < 300:
                        resp_txt = resp_bytes.decode("utf-8", errors="ignore")
                        parsed = json.loads(resp_txt) if resp_txt.strip().startswith("{") else None
                        if isinstance(parsed, dict):
                            return parsed
                except Exception:
                    try:
                        conn.close()
                    except Exception:
                        pass
                    _PERSISTENT_BRIDGE_CONN["conn"] = None
    except Exception:
        pass

    try:
        req = urllib.request.Request(
            bridge_url,
            data=raw_bytes,
            method="POST",
            headers=headers,
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            resp_txt = resp.read().decode("utf-8", errors="ignore")
            parsed = json.loads(resp_txt) if resp_txt.strip().startswith("{") else None
            return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def _flush_native_clip_batch(batch: List[Dict[str, str]]) -> None:
    if not batch:
        return
    try:
        ctx = _load_auth_context()
        email = str(ctx.get("email") or "").strip().lower()
        uid = str(ctx.get("canonicalUserId") or "").strip()
        hub_tok = str(ctx.get("hubToken") or "").strip()
        dev_id = str(ctx.get("deviceId") or "pc-zcore-direct").strip()
        dev_name = str(ctx.get("deviceName") or "내 Windows PC").strip()
        bridge_url = str(ctx.get("bridgeUrl") or DEFAULT_BRIDGE_URL).strip()
        if not email or not uid or not hub_tok or ctx.get("syncUnlocked", True) is False:
            return
        if check_pc_account_owner_allowed(email) is not None:
            return

        key32 = _derive_e2ee_key32(email, uid)
        encrypted_items: List[Dict[str, str]] = []
        for entry in batch:
            t_val = str(entry.get("text") or "").strip()
            c_hash = str(entry.get("clipHash") or "").strip()
            c_iso = str(entry.get("createdAt") or _format_iso_utc_now()).strip()
            if not t_val or not c_hash:
                continue
            iv12 = os.urandom(12)
            cipher_bytes = win32_aes256_gcm_encrypt(key32, iv12, t_val.encode("utf-8"))
            encrypted_items.append(
                {
                    "clipHash": c_hash,
                    "cipherB64": base64.b64encode(cipher_bytes).decode("ascii"),
                    "ivB64": base64.b64encode(iv12).decode("ascii"),
                    "senderDeviceId": dev_id,
                    "senderName": dev_name,
                    "createdAt": c_iso,
                }
            )
        if not encrypted_items:
            return

        newest = encrypted_items[-1]
        req_body: Dict[str, Any] = {
            "action": "device_push_e2ee_clip",
            "clipHash": newest["clipHash"],
            "cipherB64": newest["cipherB64"],
            "ivB64": newest["ivB64"],
            "senderDeviceId": newest["senderDeviceId"],
            "senderName": newest["senderName"],
            "createdAt": newest["createdAt"],
            "items": encrypted_items,
        }
        resp = _post_bridge_json(bridge_url, hub_tok, req_body, timeout_sec=6.0)
        if isinstance(resp, dict) and resp.get("ok"):
            srv_uid = str(resp.get("canonicalUserId") or "").strip()
            if srv_uid and srv_uid != uid:
                ctx["canonicalUserId"] = srv_uid
                _save_auth_context(ctx)
    except Exception:
        pass


def _enqueue_native_clip_push(text_val: str, clip_hash: str, created_iso: str) -> None:
    with _PUSH_QUEUE_LOCK:
        _NATIVE_PUSH_QUEUE[:] = [x for x in _NATIVE_PUSH_QUEUE if x.get("clipHash") != clip_hash][-29:]
        _NATIVE_PUSH_QUEUE.append(
            {
                "text": text_val,
                "clipHash": clip_hash,
                "createdAt": created_iso,
            }
        )
    _PUSH_QUEUE_EVENT.set()


def _pull_remote_clips_to_pc_os() -> None:
    global _LAST_NATIVE_PUSHED_TS
    try:
        ctx = _load_auth_context()
        email = str(ctx.get("email") or "").strip().lower()
        uid = str(ctx.get("canonicalUserId") or "").strip()
        hub_tok = str(ctx.get("hubToken") or "").strip()
        pc_dev_id = str(ctx.get("deviceId") or "").strip()
        bridge_url = str(ctx.get("bridgeUrl") or DEFAULT_BRIDGE_URL).strip()
        if not email or not hub_tok or ctx.get("syncUnlocked", True) is False:
            return
        if check_pc_account_owner_allowed(email) is not None:
            return

        resp = _post_bridge_json(bridge_url, hub_tok, {"action": "device_pull_e2ee_clips"}, timeout_sec=6.0)
        if not isinstance(resp, dict) or not resp.get("ok"):
            return

        srv_uid = str(resp.get("canonicalUserId") or "").strip()
        if srv_uid and srv_uid != uid:
            ctx["canonicalUserId"] = srv_uid
            _save_auth_context(ctx)
        eff_uid = srv_uid or uid
        if not eff_uid:
            return

        raw_items = resp.get("items")
        if not isinstance(raw_items, list) or not raw_items:
            return

        primary_key = _derive_e2ee_key32(email, eff_uid)
        fallback_key = _derive_e2ee_key32(email, uid) if (uid and uid != eff_uid) else None

        newest_ext: Optional[Dict[str, Any]] = None
        newest_env_key = ""

        for env in raw_items[:60]:
            if not isinstance(env, dict):
                continue
            sender_dev = str(env.get("senderDeviceId") or "").strip()
            if not sender_dev or (pc_dev_id and sender_dev == pc_dev_id):
                continue
            c_b64 = str(env.get("cipherB64") or "").strip()
            iv_b64 = str(env.get("ivB64") or "").strip()
            if not c_b64 or not iv_b64:
                continue
            c_hash = str(env.get("clipHash") or "").strip()
            created_at = str(env.get("createdAt") or "").strip()
            env_key = f"{sender_dev}:{c_hash}:{created_at}"
            if env_key in _DELIVERED_NATIVE_ENV_KEYS:
                continue
            if newest_ext is None:
                newest_ext = env
                newest_env_key = env_key
            else:
                _DELIVERED_NATIVE_ENV_KEYS.add(env_key)

        if len(_DELIVERED_NATIVE_ENV_KEYS) > 300:
            keep = list(_DELIVERED_NATIVE_ENV_KEYS)[-180:]
            _DELIVERED_NATIVE_ENV_KEYS.clear()
            _DELIVERED_NATIVE_ENV_KEYS.update(keep)

        if newest_ext is None or not newest_env_key:
            return

        created_ms = _parse_iso_ms(str(newest_ext.get("createdAt") or ""))
        now_ms = time.time() * 1000.0
        is_fresh = (created_ms <= 0.0) or ((now_ms - created_ms) <= 10 * 60 * 1000.0)
        is_older_than_local = (
            _LAST_NATIVE_PUSHED_TS > 0.0
            and created_ms > 0.0
            and created_ms < (_LAST_NATIVE_PUSHED_TS * 1000.0 - 1000.0)
        )
        if not is_fresh or is_older_than_local:
            _DELIVERED_NATIVE_ENV_KEYS.add(newest_env_key)
            return

        cipher_raw = base64.b64decode(str(newest_ext["cipherB64"]))
        iv_raw = base64.b64decode(str(newest_ext["ivB64"]))
        plain_txt: Optional[str] = None
        try:
            plain_txt = win32_aes256_gcm_decrypt(primary_key, iv_raw, cipher_raw).decode("utf-8")
        except Exception:
            if fallback_key is not None:
                try:
                    plain_txt = win32_aes256_gcm_decrypt(fallback_key, iv_raw, cipher_raw).decode("utf-8")
                except Exception:
                    plain_txt = None
        if not plain_txt or not plain_txt.strip():
            return

        clean_plain = plain_txt.strip()[:32000]
        resolved_hash = str(newest_ext.get("clipHash") or "").strip() or _sha256_text(clean_plain)
        _RECENT_REMOTE_INJECTED_HASHES[resolved_hash] = time.time()
        if len(_RECENT_REMOTE_INJECTED_HASHES) > 80:
            cutoff_ts = time.time() - 120.0
            for k in [k for k, ts in _RECENT_REMOTE_INJECTED_HASHES.items() if ts < cutoff_ts]:
                _RECENT_REMOTE_INJECTED_HASHES.pop(k, None)

        inj = set_os_clipboard_text({"accountEmail": email, "text": clean_plain})
        if inj.get("ok"):
            _DELIVERED_NATIVE_ENV_KEYS.add(newest_env_key)
            pulled_entry = {
                "clipHash": resolved_hash,
                "text": clean_plain,
                "senderDeviceId": str(newest_ext.get("senderDeviceId") or ""),
                "senderName": str(newest_ext.get("senderName") or "연결된 내 기기"),
                "createdAt": str(newest_ext.get("createdAt") or _format_iso_utc_now()),
            }
            _RECENT_NATIVE_PULLED_CLIPS[:] = [
                pulled_entry,
                *[x for x in _RECENT_NATIVE_PULLED_CLIPS if x.get("clipHash") != resolved_hash],
            ][:20]
    except Exception:
        pass


def start_native_clipboard_e2ee_daemon() -> None:
    """
    크롬 창이 메모장에 가려지거나 최소화·종료되어 백그라운드 탭 절전(10초 지연)이 걸리더라도,
    Win32 커널 시퀀스 번호를 0.22초 주기로 감시하여 복사 즉시 0.2초 내 스마트폰으로 E2EE 직통 발송하고,
    1.5초 주기로 스마트폰 복사본을 수신해 Windows 클립보드에 자동 주입합니다.
    """
    global _NATIVE_DAEMON_STARTED, _LAST_NATIVE_PUSHED_HASH, _LAST_NATIVE_PUSHED_TS
    if os.name != "nt":
        return
    with _NATIVE_DAEMON_LOCK:
        if _NATIVE_DAEMON_STARTED:
            return
        _NATIVE_DAEMON_STARTED = True

    def _push_worker_loop() -> None:
        while True:
            _PUSH_QUEUE_EVENT.wait()
            _PUSH_QUEUE_EVENT.clear()
            while True:
                with _PUSH_QUEUE_LOCK:
                    if not _NATIVE_PUSH_QUEUE:
                        break
                    batch = list(_NATIVE_PUSH_QUEUE)
                    _NATIVE_PUSH_QUEUE.clear()
                _flush_native_clip_batch(batch)

    def _daemon_loop() -> None:
        global _LAST_NATIVE_PUSHED_HASH, _LAST_NATIVE_PUSHED_TS
        u32, _ = _configure_win32_clip_funcs()
        try:
            last_seq = int(u32.GetClipboardSequenceNumber())
        except Exception:
            last_seq = -1
        last_pull_ts = 0.0

        while True:
            time.sleep(0.12)
            try:
                curr_seq = int(u32.GetClipboardSequenceNumber())
            except Exception:
                continue

            if last_seq < 0:
                last_seq = curr_seq
                continue

            if curr_seq != last_seq:
                last_seq = curr_seq
                if _is_native_e2ee_ready():
                    ctx = _load_auth_context()
                    email = str(ctx.get("email") or "").strip().lower()
                    dev_id = str(ctx.get("deviceId") or "pc-zcore-direct").strip()
                    dev_name = str(ctx.get("deviceName") or "내 Windows PC").strip()
                    snap = get_os_clipboard_text({"email": email})
                    txt = str(snap.get("text") or "").strip()
                    c_hash = str(snap.get("clipHash") or "").strip()
                    is_self = bool(snap.get("isSelfInjected"))
                    now_ts = time.time()
                    inj_ts = _RECENT_REMOTE_INJECTED_HASHES.get(c_hash, 0.0)
                    is_recent_remote_echo = bool(inj_ts and (now_ts - inj_ts) < 60.0)
                    is_dup_burst = bool(
                        c_hash
                        and c_hash == _LAST_NATIVE_PUSHED_HASH
                        and (now_ts - _LAST_NATIVE_PUSHED_TS) < 1.2
                    )
                    if txt and c_hash and not is_self and not is_recent_remote_echo and not is_dup_burst:
                        _LAST_NATIVE_PUSHED_HASH = c_hash
                        _LAST_NATIVE_PUSHED_TS = now_ts
                        created_iso = _format_iso_utc_now()
                        pushed_entry = {
                            "clipHash": c_hash,
                            "text": txt,
                            "senderDeviceId": dev_id,
                            "senderName": f"{dev_name} (발신)",
                            "createdAt": created_iso,
                        }
                        _RECENT_NATIVE_PUSHED_CLIPS[:] = [
                            pushed_entry,
                            *[x for x in _RECENT_NATIVE_PUSHED_CLIPS if x.get("clipHash") != c_hash],
                        ][:20]
                        _enqueue_native_clip_push(txt, c_hash, created_iso)
                    continue

            now_pull = time.time()
            if (now_pull - last_pull_ts) >= 1.2:
                last_pull_ts = now_pull
                if _is_native_e2ee_ready():
                    _pull_remote_clips_to_pc_os()
                    _pull_remote_photo_drops_to_pc_os()

    threading.Thread(target=_push_worker_loop, name="zcore-native-clip-push", daemon=True).start()
    threading.Thread(target=_daemon_loop, name="zcore-native-clip-e2ee", daemon=True).start()


def _configure_win32_clip_funcs() -> tuple[Any, Any]:
    u32 = ctypes.windll.user32
    k32 = ctypes.windll.kernel32
    u32.OpenClipboard.argtypes = [ctypes.c_void_p]
    u32.OpenClipboard.restype = ctypes.c_int
    u32.CloseClipboard.argtypes = []
    u32.CloseClipboard.restype = ctypes.c_int
    u32.EmptyClipboard.argtypes = []
    u32.EmptyClipboard.restype = ctypes.c_int
    u32.IsClipboardFormatAvailable.argtypes = [ctypes.c_uint]
    u32.IsClipboardFormatAvailable.restype = ctypes.c_int
    u32.GetClipboardData.argtypes = [ctypes.c_uint]
    u32.GetClipboardData.restype = ctypes.c_void_p
    u32.SetClipboardData.argtypes = [ctypes.c_uint, ctypes.c_void_p]
    u32.SetClipboardData.restype = ctypes.c_void_p
    u32.GetClipboardSequenceNumber.argtypes = []
    u32.GetClipboardSequenceNumber.restype = ctypes.c_uint
    k32.GlobalAlloc.argtypes = [ctypes.c_uint, ctypes.c_size_t]
    k32.GlobalAlloc.restype = ctypes.c_void_p
    k32.GlobalLock.argtypes = [ctypes.c_void_p]
    k32.GlobalLock.restype = ctypes.c_void_p
    k32.GlobalUnlock.argtypes = [ctypes.c_void_p]
    k32.GlobalUnlock.restype = ctypes.c_int
    return u32, k32


def get_os_clipboard_text(qp: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """Windows OS 클립보드의 현재 유니코드 텍스트와 해시를 읽고, 자체 주입(Echo) 및 Z-코어 직결 발송 상태를 반환합니다."""
    params = qp or {}
    req_email = str(params.get("email") or params.get("accountEmail") or "").strip()
    if req_email:
        blocked = check_pc_account_owner_allowed(req_email)
        if blocked is not None:
            return blocked
    if os.name != "nt":
        return {"ok": True, "text": "", "clipHash": "", "isSelfInjected": False, "seqNum": 0}

    u32, k32 = _configure_win32_clip_funcs()
    curr_seq = int(u32.GetClipboardSequenceNumber())

    text_val = ""
    opened = False
    try:
        for attempt in range(6):
            if u32.OpenClipboard(None):
                opened = True
                break
            if attempt < 5:
                time.sleep(0.015)
        if opened and u32.IsClipboardFormatAvailable(CF_UNICODETEXT):
            handle = u32.GetClipboardData(CF_UNICODETEXT)
            if handle:
                ptr = k32.GlobalLock(handle)
                if ptr:
                    try:
                        text_val = ctypes.wstring_at(ptr)
                    finally:
                        k32.GlobalUnlock(handle)
    except Exception:
        text_val = ""
    finally:
        if opened:
            try:
                u32.CloseClipboard()
            except Exception:
                pass

    clean = (text_val or "").strip()
    if len(clean) > 32000:
        clean = clean[:32000]
    h = _sha256_text(clean) if clean else ""
    inj_ts = _RECENT_REMOTE_INJECTED_HASHES.get(h, 0.0) if h else 0.0
    is_self = bool(
        (
            h
            and h == _LAST_INJECTED_CLIP_HASH
            and _LAST_INJECTED_CLIP_SEQ >= 0
            and curr_seq == _LAST_INJECTED_CLIP_SEQ
        )
        or (inj_ts and (time.time() - inj_ts) < 60.0)
    )
    return {
        "ok": True,
        "text": clean,
        "clipHash": h,
        "isSelfInjected": is_self,
        "seqNum": curr_seq,
        "nativeDirectActive": _is_native_e2ee_ready(req_email),
        "lastNativePushedHash": _LAST_NATIVE_PUSHED_HASH,
        "recentNativePushed": list(_RECENT_NATIVE_PUSHED_CLIPS[:10]),
        "recentNativePulled": list(_RECENT_NATIVE_PULLED_CLIPS[:10]),
    }


def set_os_clipboard_text(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """타 기기(스마트폰/서브 PC)에서 수신한 클립보드를 무한 반사 루프 없이 Windows 클립보드에 1회 주입합니다."""
    global _LAST_INJECTED_CLIP_HASH, _LAST_INJECTED_CLIP_SEQ
    payload = data or {}
    req_email = str(payload.get("accountEmail") or payload.get("email") or "").strip()
    if req_email:
        blocked = check_pc_account_owner_allowed(req_email)
        if blocked is not None:
            return blocked
    text_val = str(payload.get("text") or "").strip()
    if not text_val:
        return {"ok": False, "error": "EMPTY_CLIPBOARD_TEXT"}
    if len(text_val) > 32000:
        text_val = text_val[:32000]

    new_hash = _sha256_text(text_val)
    _RECENT_REMOTE_INJECTED_HASHES[new_hash] = time.time()
    if os.name != "nt":
        _LAST_INJECTED_CLIP_HASH = new_hash
        return {"ok": True, "clipHash": new_hash}

    u32, k32 = _configure_win32_clip_funcs()
    curr_seq = int(u32.GetClipboardSequenceNumber())
    if (
        new_hash == _LAST_INJECTED_CLIP_HASH
        and _LAST_INJECTED_CLIP_SEQ >= 0
        and curr_seq == _LAST_INJECTED_CLIP_SEQ
    ):
        return {"ok": True, "alreadyInjected": True, "clipHash": new_hash, "seqNum": curr_seq}

    raw_u16 = text_val.encode("utf-16-le") + b"\x00\x00"
    opened = False
    try:
        for attempt in range(8):
            if u32.OpenClipboard(None):
                opened = True
                break
            if attempt < 7:
                time.sleep(0.015)
        if not opened:
            return {"ok": False, "error": "OPEN_CLIPBOARD_BUSY"}
        u32.EmptyClipboard()
        h_mem = k32.GlobalAlloc(GMEM_MOVEABLE, len(raw_u16))
        if not h_mem:
            return {"ok": False, "error": "GLOBAL_ALLOC_FAILED"}
        ptr = k32.GlobalLock(h_mem)
        if not ptr:
            return {"ok": False, "error": "GLOBAL_LOCK_FAILED"}
        ctypes.memmove(ptr, raw_u16, len(raw_u16))
        k32.GlobalUnlock(h_mem)
        u32.SetClipboardData(CF_UNICODETEXT, h_mem)
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    finally:
        if opened:
            try:
                u32.CloseClipboard()
            except Exception:
                pass

    # 닫힌 직후 Windows 시퀀스 번호를 각인하여 외부 새 Ctrl+C는 즉시 감지하고, 방금 주입한 항목만 Echo 차단
    after_seq = int(u32.GetClipboardSequenceNumber())
    _LAST_INJECTED_CLIP_HASH = new_hash
    _LAST_INJECTED_CLIP_SEQ = after_seq
    return {"ok": True, "clipHash": new_hash, "seqNum": after_seq}


def _custom_backup_dirs_path() -> Path:
    local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    p = Path(local_app) / "Merlin_Z_Core"
    p.mkdir(parents=True, exist_ok=True)
    return p / "phone_backup_custom_dirs.json"


def _load_custom_backup_dirs() -> Dict[str, str]:
    fp = _custom_backup_dirs_path()
    if not fp.exists():
        return {}
    try:
        raw = json.loads(fp.read_text(encoding="utf-8", errors="ignore"))
        if isinstance(raw, dict):
            return {str(k): str(v) for k, v in raw.items() if isinstance(v, str) and v.strip()}
    except Exception:
        pass
    return {}


def _save_custom_backup_dirs(mapping: Dict[str, str]) -> None:
    fp = _custom_backup_dirs_path()
    tmp = fp.with_suffix(".tmp")
    try:
        tmp.write_text(json.dumps(mapping, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, fp)
    except Exception:
        pass


def resolve_phone_backup_dir(account_email: Optional[str] = None) -> Path:
    """계정별 사용자 지정 백업 폴더가 있으면 우선 사용하고, 없으면 Windows [사진]\\Ghosti_Phone_Backup\\<계정폴더>를 반환합니다."""
    sub = sanitize_account_backup_folder(account_email)
    custom_map = _load_custom_backup_dirs()
    lookup_key = sub or "_default"
    custom_raw = custom_map.get(lookup_key) or (custom_map.get("_default") if sub else "")
    if custom_raw:
        try:
            cp = Path(custom_raw).expanduser()
            if cp.is_absolute():
                return cp
        except Exception:
            pass
    base_dir = Path.home() / "Pictures" / "Ghosti_Phone_Backup"
    try:
        import ghosti_safe_ops as _safe_ops  # type: ignore

        pic_dir = _safe_ops.known_folder("pictures")
        if pic_dir:
            base_dir = Path(pic_dir) / "Ghosti_Phone_Backup"
    except Exception:
        pass
    return (base_dir / sub) if sub else base_dir


def pick_phone_backup_dir(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """Win32 네이티브 탐색기 폴더 선택창으로 스마트폰 원본 백업 폴더(사진·문서·영상 하위 자동 분류)를 변경·저장합니다."""
    import subprocess as _sp

    payload = data or {}
    req_email = str(payload.get("accountEmail") or payload.get("email") or "").strip()
    sub = sanitize_account_backup_folder(req_email)
    cur_dir = resolve_phone_backup_dir(req_email)
    init_dir = str(cur_dir) if cur_dir.exists() else str(Path.home())

    selected = ""
    try:
        ps_script = (
            "Add-Type -AssemblyName System.Windows.Forms; "
            "$f = New-Object System.Windows.Forms.FolderBrowserDialog; "
            "$f.Description = '스마트폰 원본 백업(사진·문서·영상)을 저장할 폴더를 선택해 주세요'; "
            f"$f.SelectedPath = '{init_dir.replace(chr(39), chr(39)*2)}'; "
            "$f.ShowNewFolderButton = $true; "
            "$top = New-Object System.Windows.Forms.Form; $top.TopMost = $true; "
            "if ($f.ShowDialog($top) -eq 'OK') { [Console]::Write($f.SelectedPath) }; "
            "$top.Dispose()"
        )
        res = _sp.run(
            ["powershell", "-NoProfile", "-STA", "-Command", ps_script],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="ignore",
            timeout=120,
            creationflags=getattr(_sp, "CREATE_NO_WINDOW", 0x08000000),
        )
        selected = (res.stdout or "").strip()
    except Exception as exc:
        return {"ok": False, "error": f"폴더 선택창을 열지 못했습니다: {exc}"}

    if not selected:
        return {"ok": True, "cancelled": True, "backupDir": str(cur_dir)}

    try:
        sel_path = Path(selected).expanduser()
        sel_path.mkdir(parents=True, exist_ok=True)
        # 기존 폴더의 파일은 절대 삭제하지 않고, 새 경로만 계정별 설정에 영구 저장
        custom_map = _load_custom_backup_dirs()
        custom_map[sub or "_default"] = str(sel_path)
        _save_custom_backup_dirs(custom_map)
        return {
            "ok": True,
            "cancelled": False,
            "selectedDir": str(sel_path),
            "backupDir": str(sel_path),
        }
    except Exception as exc:
        return {"ok": False, "error": f"선택한 폴더에 접근할 수 없습니다: {exc}"}


def send_clip_to_phone_push(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """[PC ➔ 폰 명시적 선택 전송] Ctrl+0 귀신창 또는 PC 웹 [📱 폰으로 보내기] 클릭 시 딱 1회 모바일 푸시 알림 발송."""
    payload = data or {}
    ctx = _load_auth_context()
    email = str(payload.get("email") or payload.get("accountEmail") or ctx.get("email") or "").strip().lower()
    uid = str(payload.get("canonicalUserId") or ctx.get("canonicalUserId") or "").strip()
    hub_tok = str(payload.get("hubToken") or ctx.get("hubToken") or "").strip()
    dev_id = str(ctx.get("deviceId") or "pc-zcore-direct").strip()
    dev_name = str(ctx.get("deviceName") or "내 Windows PC").strip()
    bridge_url = str(ctx.get("bridgeUrl") or DEFAULT_BRIDGE_URL).strip()

    if not email or not uid or not hub_tok:
        return {"ok": False, "error": "AUTH_CONTEXT_MISSING"}
    if ctx.get("syncUnlocked", True) is False:
        return {"ok": False, "error": "SYNC_LOCKED"}
    blocked = check_pc_account_owner_allowed(email)
    if blocked is not None:
        return blocked

    raw_text = str(payload.get("text") or "").strip()
    if not raw_text:
        snap = get_os_clipboard_text({"email": email})
        raw_text = str(snap.get("text") or "").strip()
    if not raw_text:
        return {"ok": False, "error": "EMPTY_CLIPBOARD_TEXT"}
    clean_text = raw_text[:32000]
    clip_hash = str(payload.get("clipHash") or "").strip() or _sha256_text(clean_text)

    try:
        key32 = _derive_e2ee_key32(email, uid)
        iv12 = os.urandom(12)
        cipher_bytes = win32_aes256_gcm_encrypt(key32, iv12, clean_text.encode("utf-8"))
        req_body: Dict[str, Any] = {
            "action": "device_send_clip_to_phone_push",
            "clipHash": clip_hash,
            "cipherB64": base64.b64encode(cipher_bytes).decode("ascii"),
            "ivB64": base64.b64encode(iv12).decode("ascii"),
            "senderDeviceId": dev_id,
            "senderName": dev_name,
            "createdAt": _format_iso_utc_now(),
        }
        resp = _post_bridge_json(bridge_url, hub_tok, req_body, timeout_sec=7.0)
        if isinstance(resp, dict) and resp.get("ok"):
            srv_uid = str(resp.get("canonicalUserId") or "").strip()
            if srv_uid and srv_uid != uid:
                ctx["canonicalUserId"] = srv_uid
                _save_auth_context(ctx)
            return {
                "ok": True,
                "sent": True,
                "pushId": resp.get("pushId"),
                "clipHash": clip_hash,
            }
        return {"ok": False, "error": "BRIDGE_PUSH_FAILED", "detail": resp}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


class _GdiplusStartupInput(ctypes.Structure):
    _fields_ = [
        ("GdiplusVersion", ctypes.c_uint32),
        ("DebugEventCallback", ctypes.c_void_p),
        ("SuppressBackgroundThread", ctypes.c_int),
        ("SuppressExternalCodecs", ctypes.c_int),
    ]


class _GpRect(ctypes.Structure):
    _fields_ = [
        ("X", ctypes.c_int),
        ("Y", ctypes.c_int),
        ("Width", ctypes.c_int),
        ("Height", ctypes.c_int),
    ]


class _BitmapData(ctypes.Structure):
    _fields_ = [
        ("Width", ctypes.c_uint),
        ("Height", ctypes.c_uint),
        ("Stride", ctypes.c_int),
        ("PixelFormat", ctypes.c_int),
        ("Scan0", ctypes.c_void_p),
        ("Reserved", ctypes.c_void_p),
    ]


def _decode_image_file_to_dib_bytes(img_path: str) -> Optional[bytes]:
    """외부 패키지 없이 Windows 내장 gdiplus.dll로 JPG/PNG 파일을 표준 24bpp Bottom-Up CF_DIB 바이트로 변환합니다."""
    if os.name != "nt" or not os.path.isfile(img_path):
        return None
    import struct

    gdip = ctypes.windll.gdiplus
    gdip.GdiplusStartup.argtypes = [
        ctypes.POINTER(ctypes.c_size_t),
        ctypes.POINTER(_GdiplusStartupInput),
        ctypes.c_void_p,
    ]
    gdip.GdiplusStartup.restype = ctypes.c_int
    gdip.GdiplusShutdown.argtypes = [ctypes.c_size_t]
    gdip.GdiplusShutdown.restype = None
    gdip.GdipCreateBitmapFromFile.argtypes = [ctypes.c_wchar_p, ctypes.POINTER(ctypes.c_void_p)]
    gdip.GdipCreateBitmapFromFile.restype = ctypes.c_int
    gdip.GdipDisposeImage.argtypes = [ctypes.c_void_p]
    gdip.GdipDisposeImage.restype = ctypes.c_int
    gdip.GdipGetImageWidth.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint)]
    gdip.GdipGetImageWidth.restype = ctypes.c_int
    gdip.GdipGetImageHeight.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint)]
    gdip.GdipGetImageHeight.restype = ctypes.c_int
    gdip.GdipBitmapLockBits.argtypes = [
        ctypes.c_void_p,
        ctypes.POINTER(_GpRect),
        ctypes.c_uint,
        ctypes.c_int,
        ctypes.POINTER(_BitmapData),
    ]
    gdip.GdipBitmapLockBits.restype = ctypes.c_int
    gdip.GdipBitmapUnlockBits.argtypes = [ctypes.c_void_p, ctypes.POINTER(_BitmapData)]
    gdip.GdipBitmapUnlockBits.restype = ctypes.c_int

    token = ctypes.c_size_t(0)
    si = _GdiplusStartupInput(1, None, 0, 0)
    if gdip.GdiplusStartup(ctypes.byref(token), ctypes.byref(si), None) != 0:
        return None
    p_bmp = ctypes.c_void_p()
    try:
        if gdip.GdipCreateBitmapFromFile(img_path, ctypes.byref(p_bmp)) != 0 or not p_bmp.value:
            return None
        w_u = ctypes.c_uint(0)
        h_u = ctypes.c_uint(0)
        gdip.GdipGetImageWidth(p_bmp, ctypes.byref(w_u))
        gdip.GdipGetImageHeight(p_bmp, ctypes.byref(h_u))
        w = int(w_u.value)
        h = int(h_u.value)
        if w <= 0 or h <= 0 or w > 8192 or h > 8192:
            return None
        rect = _GpRect(0, 0, w, h)
        bd = _BitmapData()
        # PixelFormat24bppRGB = 0x21808, ImageLockModeRead = 1
        if gdip.GdipBitmapLockBits(p_bmp, ctypes.byref(rect), 1, 0x21808, ctypes.byref(bd)) != 0:
            return None
        try:
            dib_stride = (w * 3 + 3) & ~3
            pixel_buf = bytearray(dib_stride * h)
            row_bytes = w * 3
            src_stride = int(bd.Stride)
            base_addr = int(bd.Scan0 or 0)
            if not base_addr:
                return None
            for y in range(h):
                src_ptr = base_addr + (y * src_stride)
                row_raw = ctypes.string_at(src_ptr, row_bytes)
                dst_off = (h - 1 - y) * dib_stride
                pixel_buf[dst_off : dst_off + row_bytes] = row_raw
            bih = struct.pack(
                "<IiiHHIIiiII",
                40,
                w,
                h,
                1,
                24,
                0,
                len(pixel_buf),
                3780,
                3780,
                0,
                0,
            )
            return bih + bytes(pixel_buf)
        finally:
            gdip.GdipBitmapUnlockBits(p_bmp, ctypes.byref(bd))
    except Exception:
        return None
    finally:
        if p_bmp.value:
            try:
                gdip.GdipDisposeImage(p_bmp)
            except Exception:
                pass
        try:
            gdip.GdiplusShutdown(token)
        except Exception:
            pass


def set_os_clipboard_image_and_file(file_path_str: str, account_email: str = "") -> Dict[str, Any]:
    """Windows 클립보드에 CF_DIB(카톡·엑셀·워드·그림판 이미지 붙여넣기)와 CF_HDROP(탐색기 파일 붙여넣기)을 동시에 장전합니다."""
    global _LAST_INJECTED_CLIP_SEQ
    if account_email:
        blocked = check_pc_account_owner_allowed(account_email)
        if blocked is not None:
            return blocked
    abs_path = os.path.abspath(str(file_path_str or "").strip())
    if not os.path.isfile(abs_path):
        return {"ok": False, "error": "IMAGE_FILE_NOT_FOUND"}
    if os.name != "nt":
        return {"ok": True, "savedPath": abs_path}

    import struct

    dib_bytes = _decode_image_file_to_dib_bytes(abs_path)
    drop_hdr = struct.pack("<IiiII", 20, 0, 0, 0, 1)
    drop_bytes = drop_hdr + abs_path.encode("utf-16-le") + b"\x00\x00\x00\x00"

    u32, k32 = _configure_win32_clip_funcs()
    opened = False
    try:
        for attempt in range(8):
            if u32.OpenClipboard(None):
                opened = True
                break
            if attempt < 7:
                time.sleep(0.015)
        if not opened:
            return {"ok": False, "error": "OPEN_CLIPBOARD_BUSY"}
        u32.EmptyClipboard()

        if dib_bytes:
            h_dib = k32.GlobalAlloc(GMEM_MOVEABLE, len(dib_bytes))
            if h_dib:
                p_dib = k32.GlobalLock(h_dib)
                if p_dib:
                    ctypes.memmove(p_dib, dib_bytes, len(dib_bytes))
                    k32.GlobalUnlock(h_dib)
                    u32.SetClipboardData(CF_DIB, h_dib)

        h_drop = k32.GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, len(drop_bytes))
        if h_drop:
            p_drop = k32.GlobalLock(h_drop)
            if p_drop:
                ctypes.memmove(p_drop, drop_bytes, len(drop_bytes))
                k32.GlobalUnlock(h_drop)
                u32.SetClipboardData(CF_HDROP, h_drop)
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    finally:
        if opened:
            try:
                u32.CloseClipboard()
            except Exception:
                pass

    after_seq = int(u32.GetClipboardSequenceNumber())
    _LAST_INJECTED_CLIP_SEQ = after_seq
    return {"ok": True, "savedPath": abs_path, "hasDib": bool(dib_bytes), "seqNum": after_seq}


def receive_direct_photo_drop(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """[폰 ➔ PC 사진·스크린샷 2탭 무화면 직송] 수신 즉시 로컬 저장 + CF_DIB/CF_HDROP 클립보드 장전 + 귀신창(Ctrl+0) 신호 기록."""
    payload = data or {}
    drop_id = str(payload.get("dropId") or "").strip()
    if drop_id and drop_id in _DELIVERED_PHOTO_DROP_IDS:
        return {"ok": True, "alreadyDelivered": True, "dropId": drop_id}

    req_email = str(payload.get("accountEmail") or payload.get("email") or "").strip().lower()
    if not req_email:
        req_email = str(_load_auth_context().get("email") or "").strip().lower()
    if req_email:
        blocked = check_pc_account_owner_allowed(req_email)
        if blocked is not None:
            return blocked

    raw_name = os.path.basename(str(payload.get("fileName") or "phone_photo.jpg").strip())
    if not raw_name or Path(raw_name).suffix.lower() in _BLOCKED_EXEC_EXTS:
        raw_name = f"phone_photo_{int(time.time())}.jpg"
    if Path(raw_name).suffix.lower() not in (".jpg", ".jpeg", ".png"):
        raw_name = f"{raw_name}.jpg"

    signed_url = str(payload.get("signedDownloadUrl") or "").strip()
    b64_raw = str(payload.get("base64Data") or payload.get("imageBase64") or "").strip()

    try:
        if signed_url.startswith("https://"):
            req = urllib.request.Request(signed_url, method="GET")
            with urllib.request.urlopen(req, timeout=25) as resp:
                file_bytes = resp.read()
        elif b64_raw:
            if "," in b64_raw and b64_raw.startswith("data:"):
                b64_raw = b64_raw.split(",", 1)[1]
            file_bytes = base64.b64decode(b64_raw)
        else:
            return {"ok": False, "error": "NO_PHOTO_PAYLOAD"}

        if not file_bytes:
            return {"ok": False, "error": "EMPTY_PHOTO_BYTES"}

        local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        drop_dir = Path(local_app) / "Merlin_Z_Core" / "phone_drops"
        drop_dir.mkdir(parents=True, exist_ok=True)
        stamped_name = f"{int(time.time())}_{raw_name}"
        drop_file = drop_dir / stamped_name
        drop_file.write_bytes(file_bytes)

        # 계정별 사진 백업 폴더에도 함께 보존
        try:
            backup_dir = resolve_phone_backup_dir(req_email)
            backup_dir.mkdir(parents=True, exist_ok=True)
            (backup_dir / stamped_name).write_bytes(file_bytes)
        except Exception:
            pass

        clip_res = set_os_clipboard_image_and_file(str(drop_file), req_email)

        # 내 기기 통합 직송 사진 로컬 메타 기록
        try:
            sender_name = str(payload.get("senderName") or "내 스마트폰").strip()[:48]
            sig_path = Path(local_app) / "Merlin_Z_Core" / "latest_teleport_vanguard.json"
            sig_tmp = sig_path.with_suffix(".tmp")
            sig_tmp.write_text(
                json.dumps(
                    {
                        "packetId": drop_id or f"pdrop_{int(time.time() * 1000)}",
                        "fileName": raw_name,
                        "filePath": str(drop_file),
                        "imgPath": str(drop_file),
                        "sourceDevice": sender_name,
                        "summary": f"[폰 사진 직송] {raw_name}",
                        "fullText": "",
                        "capturedAt": time.time(),
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            os.replace(sig_tmp, sig_path)
        except Exception:
            pass

        if drop_id:
            _DELIVERED_PHOTO_DROP_IDS.add(drop_id)
            if len(_DELIVERED_PHOTO_DROP_IDS) > 80:
                keep_ids = list(_DELIVERED_PHOTO_DROP_IDS)[-40:]
                _DELIVERED_PHOTO_DROP_IDS.clear()
                _DELIVERED_PHOTO_DROP_IDS.update(keep_ids)

        return {
            "ok": bool(clip_res.get("ok")),
            "dropId": drop_id,
            "savedPath": str(drop_file),
            "clipboard": clip_res,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _pull_remote_photo_drops_to_pc_os() -> None:
    """크롬이 닫혀 있어도 스마트폰 [공유 ➔ 귀신같이] 사진 직송 패킷을 수신해 Windows Ctrl+V에 자동 장전합니다."""
    global _LAST_PHOTO_DROP_SINCE_MS
    try:
        ctx = _load_auth_context()
        email = str(ctx.get("email") or "").strip().lower()
        hub_tok = str(ctx.get("hubToken") or "").strip()
        pc_dev_id = str(ctx.get("deviceId") or "").strip()
        bridge_url = str(ctx.get("bridgeUrl") or DEFAULT_BRIDGE_URL).strip()
        if not email or not hub_tok or ctx.get("syncUnlocked", True) is False:
            return
        if check_pc_account_owner_allowed(email) is not None:
            return

        if _LAST_PHOTO_DROP_SINCE_MS <= 0:
            # 부팅 직후에는 최근 45초 이내에 방금 공유된 사진만 수신 (과거 사진 재주입 방지)
            _LAST_PHOTO_DROP_SINCE_MS = int(time.time() * 1000) - 45_000

        resp = _post_bridge_json(
            bridge_url,
            hub_tok,
            {
                "action": "device_pull_photo_to_pc",
                "sinceMs": _LAST_PHOTO_DROP_SINCE_MS,
                "callerDeviceId": pc_dev_id,
            },
            timeout_sec=6.0,
        )
        if not isinstance(resp, dict) or not resp.get("ok"):
            return
        item = resp.get("item")
        if isinstance(item, dict) and item.get("dropId") and item.get("signedDownloadUrl"):
            created_ms = int(item.get("createdAtMs") or 0)
            if created_ms > _LAST_PHOTO_DROP_SINCE_MS:
                _LAST_PHOTO_DROP_SINCE_MS = created_ms
            drop_id = str(item.get("dropId") or "").strip()
            if drop_id and drop_id not in _DELIVERED_PHOTO_DROP_IDS:
                receive_direct_photo_drop({**item, "accountEmail": email})
    except Exception:
        pass


def save_mirrored_device_file(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """폰·서브PC에서 미러링된 원본 사진·문서를 내 PC [사진\\Ghosti_Phone_Backup\\<계정폴더>]에 안전하게 보관합니다."""
    payload = data or {}
    req_email = str(payload.get("accountEmail") or payload.get("email") or "").strip()
    if req_email:
        blocked = check_pc_account_owner_allowed(req_email)
        if blocked is not None:
            return blocked
    raw_name = os.path.basename(str(payload.get("fileName") or "").strip())
    if not raw_name:
        return {"ok": False, "error": "EMPTY_FILE_NAME"}
    if Path(raw_name).suffix.lower() in _BLOCKED_EXEC_EXTS:
        return {"ok": False, "error": "BLOCKED_EXECUTABLE_EXTENSION"}

    backup_dir = resolve_phone_backup_dir(req_email)
    raw_cat = str(payload.get("category") or payload.get("mediaType") or "").strip().lower()
    ext_l = Path(raw_name).suffix.lower()
    if raw_cat in ("doc", "document", "docs") or ext_l in (
        ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".hwp", ".hwpx", ".txt", ".csv", ".md"
    ):
        sub_cat_dir = "문서"
    elif raw_cat in ("video", "videos") or ext_l in (".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v", ".3gp"):
        sub_cat_dir = "영상"
    else:
        sub_cat_dir = "사진"
    dest_dir = backup_dir / sub_cat_dir
    dest_dir.mkdir(parents=True, exist_ok=True)
    target = dest_dir / raw_name

    signed_url = str(payload.get("signedDownloadUrl") or "").strip()
    b64_raw = str(payload.get("base64Data") or "").strip()

    try:
        if signed_url.startswith("https://"):
            req = urllib.request.Request(signed_url, method="GET")
            with urllib.request.urlopen(req, timeout=45) as resp:
                file_bytes = resp.read()
        elif b64_raw:
            if "," in b64_raw and b64_raw.startswith("data:"):
                b64_raw = b64_raw.split(",", 1)[1]
            file_bytes = base64.b64decode(b64_raw)
        else:
            return {"ok": False, "error": "NO_PAYLOAD"}

        tmp_p = target.with_name(f".{target.name}.ghosti_mirror_tmp")
        tmp_p.write_bytes(file_bytes)
        os.replace(tmp_p, target)
        return {
            "ok": True,
            "savedPath": str(target),
            "backupDir": str(backup_dir),
            "size": len(file_bytes),
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def check_ghostwin_daemon_alive(timeout_sec: float = 0.8) -> Dict[str, Any]:
    """로컬 귀신창 데몬(127.0.0.1:51988) 생존 여부를 초경량 TCP PING/PONG(및 HTTP 폴백)으로 확인합니다."""
    import socket

    try:
        with socket.create_connection(("127.0.0.1", GHOSTWIN_LOCAL_PORT), timeout=timeout_sec) as sock:
            sock.settimeout(timeout_sec)
            sock.sendall(b"__PING__")
            reply = sock.recv(64)
            if b"PONG" in reply:
                return {"ok": True, "alive": True, "port": GHOSTWIN_LOCAL_PORT, "detail": {"pong": True}}
    except Exception:
        pass
    for ep in ("/__merlin/ping", "/health"):
        url = f"http://127.0.0.1:{GHOSTWIN_LOCAL_PORT}{ep}"
        try:
            with urllib.request.urlopen(url, timeout=timeout_sec) as resp:
                raw = resp.read().decode("utf-8", errors="ignore")
                data = json.loads(raw) if raw.strip().startswith("{") else {"raw": raw[:200]}
                return {"ok": True, "alive": True, "port": GHOSTWIN_LOCAL_PORT, "detail": data}
        except Exception:
            continue
    return {"ok": True, "alive": False, "port": GHOSTWIN_LOCAL_PORT}


_DEVICE_SYNC_CATALOG_LOCK = threading.Lock()


def _device_sync_state_dir() -> Path:
    local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    d = Path(local_app) / "Merlin_Z_Core"
    d.mkdir(parents=True, exist_ok=True)
    return d


def get_or_create_device_sync_tunnel_key() -> str:
    """내 기기 통합 P2P 직통 터널 전용 256-bit 비밀 접근 키를 생성·영속화합니다."""
    import secrets

    kp = _device_sync_state_dir() / "device_sync_tunnel_key_v1.json"
    try:
        if kp.exists():
            obj = json.loads(kp.read_text(encoding="utf-8", errors="ignore"))
            existing = str(obj.get("deviceTunnelKey") or "").strip()
            if len(existing) >= 32:
                return existing
    except Exception:
        pass
    fresh = secrets.token_urlsafe(32)
    try:
        kp.write_text(json.dumps({"deviceTunnelKey": fresh}, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass
    return fresh


def verify_device_sync_tunnel_key(provided_key: str) -> bool:
    import hmac

    clean = str(provided_key or "").strip()
    if len(clean) < 16:
        return False
    expected = get_or_create_device_sync_tunnel_key()
    return hmac.compare_digest(clean, expected)


def _load_backed_up_shas(backup_dir: Path) -> List[str]:
    idx_file = backup_dir / ".ghosti_backed_up_shas.json"
    shas: set[str] = set()
    try:
        if idx_file.exists():
            arr = json.loads(idx_file.read_text(encoding="utf-8", errors="ignore"))
            if isinstance(arr, list):
                for s in arr:
                    cs = str(s or "").strip()
                    if cs:
                        shas.add(cs)
    except Exception:
        pass
    try:
        if backup_dir.exists():
            for child in backup_dir.iterdir():
                if child.is_file() and not child.name.startswith("."):
                    shas.add(child.name)
    except Exception:
        pass
    return sorted(shas)[:8000]


def _record_backed_up_sha(backup_dir: Path, sha_key: str, file_name: str) -> None:
    idx_file = backup_dir / ".ghosti_backed_up_shas.json"
    cur = set(_load_backed_up_shas(backup_dir))
    if sha_key:
        cur.add(sha_key)
    if file_name:
        cur.add(file_name)
    try:
        idx_file.write_text(json.dumps(sorted(cur)[-8000:], ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass


def ensure_device_sync_outbound_tunnel(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """[Zero-Cloud 내 기기 통합] 계정 전용 백업 폴더를 즉시 확보하고 아웃바운드 HTTPS 직통 터널을 개통합니다."""
    payload = data or {}
    req_email = str(payload.get("accountEmail") or payload.get("email") or "").strip()
    if req_email:
        blocked = check_pc_account_owner_allowed(req_email)
        if blocked is not None:
            return blocked

    backup_dir = resolve_phone_backup_dir(req_email)
    backup_dir.mkdir(parents=True, exist_ok=True)
    dev_key = get_or_create_device_sync_tunnel_key()
    backed_shas = _load_backed_up_shas(backup_dir)

    tunnel_url = ""
    provider = "local_only"
    try:
        from plugins import plugin_paid_work_sdrive as _work_plugin  # type: ignore

        st = _work_plugin.get_outbound_work_tunnel_status()
        tunnel_url = str(st.get("tunnelUrl") or "").strip()
        if not tunnel_url:
            ensured = _work_plugin.ensure_outbound_work_tunnel({"force": False, "allowDeviceSync": True, "waitSeconds": 9.0, "verifyAlive": True})
            tunnel_url = str(ensured.get("tunnelUrl") or "").strip()
            st = ensured
        # 터널 URL 최초 발급 직후 외부 엣지(DNS/TLS)가 실제 200 OK를 통과시킬 때까지 최대 4초 워밍업 확인
        if tunnel_url:
            for _ in range(4):
                try:
                    req_h = urllib.request.Request(f"{tunnel_url}/health", method="GET")
                    with urllib.request.urlopen(req_h, timeout=2.5) as resp_h:
                        if 200 <= resp_h.status < 300:
                            break
                except Exception:
                    time.sleep(0.8)
        provider = str(st.get("provider") or "dual_tunnel")
    except Exception:
        tunnel_url = ""

    return {
        "ok": True,
        "tunnelUrl": tunnel_url,
        "deviceTunnelKey": dev_key,
        "provider": provider,
        "running": bool(tunnel_url),
        "backupDir": str(backup_dir),
        "backedUpShas": backed_shas,
    }


def exchange_device_sync_catalog_p2p(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """[Zero-Cloud 내 기기 통합] 클라우드 스토리지 없이 내 PC 로컬 디스크에서 기기 간 경량 썸네일·문서 카탈로그를 직접 교환합니다."""
    payload = data or {}
    req_email = str(payload.get("accountEmail") or payload.get("email") or "").strip()
    safe_acct = sanitize_account_backup_folder(req_email) or "default"
    backup_dir = resolve_phone_backup_dir(req_email)
    backup_dir.mkdir(parents=True, exist_ok=True)

    incoming = payload.get("items")
    incoming_list = incoming[:300] if isinstance(incoming, list) else []
    return_items = payload.get("returnItems") is not False
    caller_dev_id = str(payload.get("callerDeviceId") or "").strip()
    known_remote = payload.get("knownRemoteIds")
    known_set = {str(x) for x in known_remote[:6000]} if isinstance(known_remote, list) else set()

    cat_path = _device_sync_state_dir() / f"device_sync_p2p_catalog_{safe_acct}.json"
    now_iso = datetime.now(timezone.utc).isoformat()

    with _DEVICE_SYNC_CATALOG_LOCK:
        existing_items: List[Dict[str, Any]] = []
        try:
            if cat_path.exists():
                loaded = json.loads(cat_path.read_text(encoding="utf-8", errors="ignore"))
                if isinstance(loaded, dict) and isinstance(loaded.get("items"), list):
                    existing_items = loaded["items"]
        except Exception:
            existing_items = []

        by_id: Dict[str, Dict[str, Any]] = {}
        for it in existing_items:
            if isinstance(it, dict) and it.get("id"):
                by_id[str(it["id"])] = it

        for raw in incoming_list:
            if not isinstance(raw, dict):
                continue
            item_id = str(raw.get("id") or "").strip()
            if not item_id:
                continue
            prev = by_id.get(item_id) or {}
            thumb = str(raw.get("thumbWebp") or prev.get("thumbWebp") or "")
            if len(thumb) > 45_000:
                thumb = thumb[:45_000]
            by_id[item_id] = {
                "id": item_id,
                "kind": "doc" if raw.get("kind") == "doc" else "photo",
                "title": str(raw.get("title") or prev.get("title") or "항목")[:180],
                "thumbWebp": thumb,
                "keywords": [str(k)[:48] for k in (raw.get("keywords") or [])[:18]] if isinstance(raw.get("keywords"), list) else [],
                "ocrSnippet": str(raw.get("ocrSnippet") or prev.get("ocrSnippet") or "")[:32_000],
                "shotDate": str(raw.get("shotDate") or prev.get("shotDate") or "")[:32],
                "sourceDeviceId": str(raw.get("sourceDeviceId") or caller_dev_id or prev.get("sourceDeviceId") or ""),
                "sourceDeviceName": str(raw.get("sourceDeviceName") or prev.get("sourceDeviceName") or "연결 기기")[:64],
                "byteSize": int(raw.get("byteSize") or prev.get("byteSize") or 0),
                "sha256": str(raw.get("sha256") or prev.get("sha256") or "")[:80],
                "hasMirrorBlob": bool(raw.get("hasMirrorBlob") or prev.get("hasMirrorBlob")),
                "syncedAt": now_iso,
            }

        merged_all = sorted(by_id.values(), key=lambda x: str(x.get("syncedAt") or ""), reverse=True)[:2500]
        if incoming_list:
            try:
                cat_path.write_text(
                    json.dumps({"updatedAt": now_iso, "items": merged_all}, ensure_ascii=False),
                    encoding="utf-8",
                )
            except Exception:
                pass

    has_caller_items = any(it.get("sourceDeviceId") == caller_dev_id for it in merged_all) if caller_dev_id else False
    out_items: List[Dict[str, Any]] = []
    if return_items:
        for it in merged_all:
            if caller_dev_id and it.get("sourceDeviceId") == caller_dev_id:
                continue
            if str(it.get("id") or "") in known_set:
                continue
            out_items.append(it)

    return {
        "ok": True,
        "items": out_items,
        "totalCatalogCount": len(merged_all),
        "hasCallerDeviceItems": has_caller_items,
        "backupDir": str(backup_dir),
        "backedUpShas": _load_backed_up_shas(backup_dir),
    }


def receive_device_sync_original_p2p(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """[Zero-Cloud 내 기기 통합] 스마트폰에서 직송된 원본 사진을 클라우드 경유 없이 Pictures\\Ghosti_Phone_Backup\\<계정폴더>에 직접 저장합니다."""
    payload = data or {}
    req_email = str(payload.get("accountEmail") or payload.get("email") or "").strip()
    raw_name = os.path.basename(str(payload.get("fileName") or "").strip())
    sha_key = re.sub(r"[^a-zA-Z0-9._-]", "", str(payload.get("sha256") or "").strip())[:80]
    if not raw_name:
        raw_name = sha_key if sha_key else f"phone_orig_{int(time.time() * 1000)}.jpg"
    if Path(raw_name).suffix.lower() in _BLOCKED_EXEC_EXTS:
        return {"ok": False, "error": "BLOCKED_EXECUTABLE_EXTENSION"}

    b64_raw = str(payload.get("base64Data") or payload.get("imageBase64") or "").strip()
    if not b64_raw:
        return {"ok": False, "error": "NO_PAYLOAD"}

    backup_dir = resolve_phone_backup_dir(req_email)
    raw_cat = str(payload.get("category") or payload.get("mediaType") or "").strip().lower()
    ext_l = Path(raw_name).suffix.lower()
    if raw_cat in ("doc", "document", "docs") or ext_l in (
        ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".hwp", ".hwpx", ".txt", ".csv", ".md"
    ):
        sub_cat_dir = "문서"
    elif raw_cat in ("video", "videos") or ext_l in (".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v", ".3gp"):
        sub_cat_dir = "영상"
    else:
        sub_cat_dir = "사진"
    dest_dir = backup_dir / sub_cat_dir
    dest_dir.mkdir(parents=True, exist_ok=True)
    target = dest_dir / raw_name

    try:
        if "," in b64_raw and b64_raw.startswith("data:"):
            b64_raw = b64_raw.split(",", 1)[1]
        file_bytes = base64.b64decode(b64_raw)
        if len(file_bytes) < 16 or len(file_bytes) > 45 * 1024 * 1024:
            return {"ok": False, "error": "INVALID_FILE_SIZE"}
        tmp_p = target.with_name(f".{target.name}.ghosti_p2p_tmp")
        tmp_p.write_bytes(file_bytes)
        os.replace(tmp_p, target)
        _record_backed_up_sha(backup_dir, sha_key, raw_name)
        return {
            "ok": True,
            "savedPath": str(target),
            "backupDir": str(backup_dir),
            "size": len(file_bytes),
            "sha256": sha_key,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def handle_action(act: str, data: Dict[str, Any]) -> Dict[str, Any] | None:
    """plugin_ghosti_os 라우터에서 위임받아 내 기기 통합 및 귀신창 액션을 처리합니다."""
    if act not in SYNC_GHOSTWIN_ACTIONS and not act.startswith(("paid-sync-", "ghostwin-")):
        return None

    if act in ("ghostwin-status", "ghostwin-ping", "paid-sync-status"):
        gw = check_ghostwin_daemon_alive()
        return {"ok": True, "track": "paid-sync", "ghostWinDaemon": gw}

    if act == "paid-sync-get-clipboard":
        return get_os_clipboard_text(data)

    if act == "paid-sync-set-clipboard":
        return set_os_clipboard_text(data)

    if act == "paid-sync-auth-context":
        return set_clipboard_e2ee_auth_context(data)

    if act == "paid-sync-mirror-pull":
        return save_mirrored_device_file(data)

    if act == "paid-sync-send-to-phone":
        return send_clip_to_phone_push(data)

    if act == "paid-sync-direct-photo-drop":
        return receive_direct_photo_drop(data)

    if act == "paid-sync-summon-file":
        target_name = os.path.basename(str(data.get("fileName") or data.get("fileId") or "").strip())
        if not target_name:
            return {"ok": False, "track": "paid-sync", "error": "EMPTY_FILE_NAME"}
        req_email = str(data.get("accountEmail") or data.get("email") or "").strip()
        backup_dir = resolve_phone_backup_dir(req_email)
        existing = backup_dir / target_name
        if existing.exists() and existing.is_file():
            return {
                "ok": True,
                "track": "paid-sync",
                "status": "ready_local",
                "savedPath": str(existing),
                "backupDir": str(backup_dir),
                "size": existing.stat().st_size,
            }
        if data.get("signedDownloadUrl") or data.get("base64Data"):
            pulled = save_mirrored_device_file({**data, "fileName": target_name})
            return {"track": "paid-sync", **pulled}
        return {
            "ok": False,
            "track": "paid-sync",
            "status": "not_found_local",
            "error": "FILE_NOT_YET_MIRRORED_LOCALLY",
            "target": target_name,
        }

    return {"ok": False, "track": "paid-sync", "error": f"UNHANDLED_PAID_SYNC_ACTION: {act}"}
