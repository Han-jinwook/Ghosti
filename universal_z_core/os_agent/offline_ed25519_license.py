"""
🔑 오프라인·폐쇄망 업무 PC용 Ed25519 Pro 라이선스 키 무통신 로컬 검증기 (Z-Core v2.17.62+)
- SSOT v5.3 확정 규격:
  * 인터넷 통신 0 bytes (100% 로컬 Ed25519 공개키 서명 검증)
  * 최대 2대 PC 기기 바인딩 (machineIds 목록 검증, maxDevices <= 2)
  * 만료일 + 7일 유예 기간(graceDays = 7) 지원
  * 포맷: GHOSTI-PRO-v1.<base64url_payload_json>.<base64url_ed25519_sig_64bytes>
"""
from __future__ import annotations

import base64
import datetime
import hashlib
import json
import os
import platform
import time
import uuid
from pathlib import Path
from typing import Any, Dict, Optional

LICENSE_PREFIX = "GHOSTI-PRO-v1."
DEFAULT_MAX_DEVICES = 2
DEFAULT_GRACE_DAYS = 7

# 썬드림(주) 귀신같이 공식 오프라인 Ed25519 공개키 (32-byte raw public key, Base64URL 무패딩)
# ※ 대응되는 운영 개인키는 로컬 안전 시크릿(.env.local, Git 미추적) 및 사내 발급 서버에만 보관합니다.
# ※ 사내 전용/교체 배포 시 환경변수 GHOSTI_OFFLINE_ED25519_PUBKEY_B64 로 공개키 오버라이드가 가능합니다.
DEFAULT_ED25519_PUBLIC_KEY_B64 = "UoVqf97DLlxpLpbiDJ_zK7viBwS7-AYQWZkaxz2pW98"

_STATUS_CACHE: Dict[str, Any] = {"at": 0.0, "data": None}
_STATUS_CACHE_TTL_SEC = 5.0


def _b64url_decode(s: str) -> bytes:
    raw = str(s or "").strip()
    pad = "=" * ((4 - len(raw) % 4) % 4)
    return base64.urlsafe_b64decode(raw + pad)


def _get_license_file_path() -> Path:
    base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    d = Path(base) / "Ghosti" / "data"
    d.mkdir(parents=True, exist_ok=True)
    return d / "offline_pro_license.json"


def get_local_machine_id() -> str:
    """외부 통신 없이 현재 PC의 고유 기기 코드(GHPC-XXXX-XXXX-XXXX)를 생성합니다."""
    seed = ""
    if os.name == "nt":
        try:
            import winreg  # type: ignore

            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Microsoft\Cryptography",
                0,
                winreg.KEY_READ | getattr(winreg, "KEY_WOW64_64KEY", 0),
            ) as k:
                val, _ = winreg.QueryValueEx(k, "MachineGuid")
                seed = str(val or "").strip()
        except Exception:
            seed = ""
    if not seed:
        seed = f"{platform.node()}|{uuid.getnode()}|{platform.machine()}"
    digest = hashlib.sha256(f"ghosti-offline-machine-v1::{seed}".encode("utf-8")).hexdigest().upper()
    return f"GHPC-{digest[0:4]}-{digest[4:8]}-{digest[8:12]}"


def _load_ed25519_public_key_bytes() -> bytes:
    b64 = (os.environ.get("GHOSTI_OFFLINE_ED25519_PUBKEY_B64") or DEFAULT_ED25519_PUBLIC_KEY_B64).strip()
    raw = _b64url_decode(b64)
    # SPKI DER (44 bytes: 12-byte Ed25519 header + 32-byte key) 또는 raw 32-byte 둘 다 지원
    if len(raw) == 44 and raw[:12] == bytes.fromhex("302a300506032b6570032100"):
        return raw[12:]
    if len(raw) == 32:
        return raw
    # 안전 폴백: SHA-256으로 32바이트 정규화하지 않고 즉시 형식 오류 처리
    raise ValueError("INVALID_PUBLIC_KEY_LENGTH")


def _verify_ed25519_signature(payload_bytes: bytes, sig_bytes: bytes) -> bool:
    if len(sig_bytes) != 64:
        return False
    try:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

        pub_bytes = _load_ed25519_public_key_bytes()
        pub_key = Ed25519PublicKey.from_public_bytes(pub_bytes)
        pub_key.verify(sig_bytes, payload_bytes)
        return True
    except Exception:
        return False


def _parse_iso_utc(raw: str) -> Optional[datetime.datetime]:
    s = str(raw or "").strip()
    if not s:
        return None
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone(datetime.timedelta(hours=9)))
        return dt.astimezone(datetime.timezone.utc)
    except Exception:
        return None


def verify_license_key_string(
    license_key: str,
    now_utc: Optional[datetime.datetime] = None,
) -> Dict[str, Any]:
    """GHOSTI-PRO-v1.<payload>.<sig> 문자열을 100% 로컬 무통신으로 검증합니다."""
    local_mid = get_local_machine_id()
    raw = str(license_key or "").strip()
    if not raw.startswith(LICENSE_PREFIX):
        return {
            "ok": False,
            "active": False,
            "machineId": local_mid,
            "reason": "INVALID_FORMAT",
            "message": "인증키 형식이 올바르지 않습니다. (GHOSTI-PRO-v1. 으로 시작해야 합니다.)",
        }

    parts = raw[len(LICENSE_PREFIX):].split(".")
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return {
            "ok": False,
            "active": False,
            "machineId": local_mid,
            "reason": "INVALID_SEGMENTS",
            "message": "인증키 페이로드 또는 서명 구간이 손상되었습니다.",
        }

    payload_b64, sig_b64 = parts[0], parts[1]
    try:
        payload_bytes = _b64url_decode(payload_b64)
        sig_bytes = _b64url_decode(sig_b64)
    except Exception:
        return {
            "ok": False,
            "active": False,
            "machineId": local_mid,
            "reason": "INVALID_BASE64",
            "message": "인증키 Base64 디코딩에 실패했습니다.",
        }

    if not _verify_ed25519_signature(payload_bytes, sig_bytes):
        return {
            "ok": False,
            "active": False,
            "machineId": local_mid,
            "reason": "INVALID_SIGNATURE",
            "message": "Ed25519 전자서명 검증에 실패했습니다. 정식 발급된 인증키인지 확인해 주세요.",
        }

    try:
        payload = json.loads(payload_bytes.decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("not dict")
    except Exception:
        return {
            "ok": False,
            "active": False,
            "machineId": local_mid,
            "reason": "INVALID_PAYLOAD_JSON",
            "message": "인증키 내부 데이터가 올바르지 않습니다.",
        }

    max_devices = min(DEFAULT_MAX_DEVICES, max(1, int(payload.get("maxDevices") or DEFAULT_MAX_DEVICES)))
    machine_ids = payload.get("machineIds") or []
    if isinstance(machine_ids, list) and len(machine_ids) > 0:
        norm_ids = [str(x).strip().upper() for x in machine_ids if str(x).strip()][:max_devices]
        if local_mid.upper() not in norm_ids:
            return {
                "ok": False,
                "active": False,
                "machineId": local_mid,
                "maxDevices": max_devices,
                "reason": "MACHINE_MISMATCH",
                "message": f"이 PC({local_mid})는 해당 인증키에 등록된 기기(최대 {max_devices}대)와 일치하지 않습니다.",
            }

    expires_at_raw = str(payload.get("expiresAt") or "").strip()
    exp_dt = _parse_iso_utc(expires_at_raw)
    if exp_dt is None:
        return {
            "ok": False,
            "active": False,
            "machineId": local_mid,
            "reason": "MISSING_EXPIRY",
            "message": "인증키에 만료일 정보가 없습니다.",
        }

    grace_days = min(DEFAULT_GRACE_DAYS, max(0, int(payload.get("graceDays", DEFAULT_GRACE_DAYS))))
    grace_dt = exp_dt + datetime.timedelta(days=grace_days)
    now_dt = now_utc or datetime.datetime.now(datetime.timezone.utc)

    in_grace = exp_dt < now_dt <= grace_dt
    if now_dt > grace_dt:
        return {
            "ok": False,
            "active": False,
            "inGrace": False,
            "machineId": local_mid,
            "licenseId": str(payload.get("licenseId") or ""),
            "holder": str(payload.get("holder") or ""),
            "expiresAt": expires_at_raw,
            "graceUntil": grace_dt.isoformat(),
            "reason": "LICENSE_EXPIRED",
            "message": "오프라인 Pro 인증키 만료일 및 7일 유예 기간이 종료되었습니다. 갱신 키를 등록해 주세요.",
        }

    return {
        "ok": True,
        "active": True,
        "inGrace": in_grace,
        "machineId": local_mid,
        "licenseId": str(payload.get("licenseId") or ""),
        "holder": str(payload.get("holder") or ""),
        "plan": str(payload.get("plan") or "ghosti_pro_offline"),
        "maxDevices": max_devices,
        "expiresAt": expires_at_raw,
        "graceUntil": grace_dt.isoformat(),
        "reason": "GRACE_ACTIVE" if in_grace else "ACTIVE",
        "message": (
            "오프라인 Pro 인증키가 7일 유예 기간으로 활성화되어 있습니다. 기간 내 갱신해 주세요."
            if in_grace
            else "오프라인 Ed25519 Pro 인증키가 정상 활성화되었습니다."
        ),
    }


def _invalidate_cache() -> None:
    _STATUS_CACHE["at"] = 0.0
    _STATUS_CACHE["data"] = None


def get_offline_license_status(force_refresh: bool = False) -> Dict[str, Any]:
    now_mono = time.monotonic()
    if (
        not force_refresh
        and _STATUS_CACHE["data"] is not None
        and (now_mono - float(_STATUS_CACHE["at"])) < _STATUS_CACHE_TTL_SEC
    ):
        return dict(_STATUS_CACHE["data"])

    local_mid = get_local_machine_id()
    fp = _get_license_file_path()
    if not fp.exists():
        res = {
            "ok": True,
            "active": False,
            "inGrace": False,
            "machineId": local_mid,
            "maxDevices": DEFAULT_MAX_DEVICES,
            "reason": "NOT_INSTALLED",
            "message": "등록된 오프라인 Pro 인증키가 없습니다.",
        }
        _STATUS_CACHE["at"] = now_mono
        _STATUS_CACHE["data"] = res
        return dict(res)

    try:
        stored = json.loads(fp.read_text(encoding="utf-8"))
        key_str = str(stored.get("licenseKey") or "").strip()
        verified = verify_license_key_string(key_str)
        res = {**verified, "ok": True}
    except Exception:
        res = {
            "ok": True,
            "active": False,
            "inGrace": False,
            "machineId": local_mid,
            "maxDevices": DEFAULT_MAX_DEVICES,
            "reason": "STORAGE_CORRUPTED",
            "message": "저장된 오프라인 인증키 파일을 읽지 못했습니다.",
        }

    _STATUS_CACHE["at"] = now_mono
    _STATUS_CACHE["data"] = res
    return dict(res)


def activate_offline_license_key(license_key: str) -> Dict[str, Any]:
    verified = verify_license_key_string(license_key)
    if not verified.get("ok") or not verified.get("active"):
        return verified

    fp = _get_license_file_path()
    fp.write_text(
        json.dumps(
            {
                "licenseKey": str(license_key or "").strip(),
                "activatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                "machineId": verified.get("machineId"),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    _invalidate_cache()
    return verified


def deactivate_offline_license() -> Dict[str, Any]:
    fp = _get_license_file_path()
    try:
        if fp.exists():
            fp.unlink()
    except Exception:
        pass
    _invalidate_cache()
    return {
        "ok": True,
        "active": False,
        "machineId": get_local_machine_id(),
        "reason": "DEACTIVATED",
        "message": "오프라인 Pro 인증키를 해제했습니다.",
    }


def is_offline_pro_license_active() -> bool:
    try:
        return bool(get_offline_license_status().get("active"))
    except Exception:
        return False
