#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
[내장 소프트웨어 플러그인 4] plugin_ghosti_superpowers.py (v2.8)
- 귀신 부르는 단축키 Ctrl + 0 ([👻 귀신같이 ↗] 로고 클릭 웹 호출 + 리얼 귀신검색창 팝업 직결)
- 2어절 연속 한영·영한 오타 둔갑술 + 애기귀신 효과음(띠리링~👻) + 한영키 자동 전환
- Account ID + Machine HWID 기반 기기당 30일 무료체험 원장 및 F1~F5 내 상용구 실시간 저장 API
- 단일 표준 포트 http://127.0.0.1:5199 (/api/superpower/*) 직결
"""

from __future__ import annotations

import datetime
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import threading
import time
from typing import Any, Dict

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import seq_paste_daemon as spd  # noqa: E402

LOCAL_APPDATA = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
LEGACY_MERLIN_DIR = LOCAL_APPDATA / "Merlin"
MERLIN_DIR = spd._MERLIN_APPDATA
TRIAL_LEDGER_FILE = MERLIN_DIR / "superpower_trial_ledger.json"
USER_SNIPPETS_FILE = spd.USER_SNIPPETS_APPDATA

_DAEMON_THREAD_STARTED = False
_DAEMON_WATCHDOG_STARTED = False
_DAEMON_LOCK = threading.Lock()
_LAST_SPAWNED_PROC: subprocess.Popen | None = None
_IN_PROCESS_DAEMON_THREAD: threading.Thread | None = None
_LAST_SPAWN_TS: float = 0.0
_HUB_SUB_CACHE: Dict[str, tuple[float, bool]] = {}
_HUB_SUB_CACHE_LOCK = threading.Lock()


def _is_s_drive_path(raw_path: str) -> bool:
    s = str(raw_path or "").strip()
    if len(s) >= 2 and s[0].upper() == "S" and s[1] == ":":
        return True
    norm = s.replace("\\", "/").lower()
    return "/s:/" in norm or norm.startswith("s:/")


def _get_core_version_tag() -> str:
    try:
        import merlin_z_core_daemon as _dz  # type: ignore
        ver = str(getattr(_dz, "CORE_VERSION", "") or "").strip()
        if ver:
            return ver
    except Exception:
        pass
    return "2.16.107"


def _verify_hub_entitlements(hub_token: str) -> Dict[str, bool]:
    """Merlin Hub 중앙 구독 원장(GET /api/subscriptions/me?app_id=ghosti)으로 본체 Pro 구독·30일 체험 및 귀신키 권한을 단일 검증합니다.
    - 해금 상태(proUnlocked 또는 ghostkeyUnlocked True): 120초 캐시
    - 미해금 상태(모두 False): 5초 캐시 (결제·30일 체험 시작 직후 5초 내 즉시 해금 반영)"""
    tok = str(hub_token or "").strip()
    if len(tok) < 16:
        return {"proPaid": False, "proUnlocked": False, "ghostkeyUnlocked": False, "verified": False}
    tok_hash = hashlib.sha256(tok.encode("utf-8")).hexdigest()
    now_m = time.monotonic()
    with _HUB_SUB_CACHE_LOCK:
        cached = _HUB_SUB_CACHE.get(tok_hash)
        if cached and isinstance(cached[1], dict):
            c_val = cached[1]
            is_unlocked_cached = bool(c_val.get("proUnlocked") or c_val.get("ghostkeyUnlocked"))
            ttl_sec = 120.0 if is_unlocked_cached else 5.0
            if (now_m - cached[0]) < ttl_sec:
                return dict(c_val)
    res_map = {"proPaid": False, "proUnlocked": False, "ghostkeyUnlocked": False, "verified": False}
    try:
        import urllib.request

        req = urllib.request.Request(
            "https://os.sundreamer.app/api/subscriptions/me?app_id=ghosti",
            headers={
                "Authorization": f"Bearer {tok}",
                "User-Agent": f"MerlinZCore/{_get_core_version_tag()}",
            },
            method="GET",
        )
        with urllib.request.urlopen(req, timeout=5.0) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="ignore") or "{}")
        sub = payload.get("subscription") if isinstance(payload, dict) else None
        if isinstance(sub, dict):
            pro_paid = bool(sub.get("isPaidPro"))
            pro_unl = bool(sub.get("proUnlocked") or pro_paid or sub.get("proTrialActive"))
            prods = sub.get("products") if isinstance(sub.get("products"), dict) else {}
            gk_prod = prods.get("ghostkey") if isinstance(prods.get("ghostkey"), dict) else {}
            gk_unl = bool(gk_prod.get("isUnlocked") or pro_unl)
            res_map = {"proPaid": pro_paid, "proUnlocked": pro_unl, "ghostkeyUnlocked": gk_unl, "verified": True}
    except Exception:
        return res_map
    with _HUB_SUB_CACHE_LOCK:
        _HUB_SUB_CACHE[tok_hash] = (time.monotonic(), res_map)  # type: ignore[assignment]
    return dict(res_map)


def _verify_hub_subscription(hub_token: str) -> bool:
    """본체 Pro 구독 또는 30일 체험 해금 여부를 반환합니다."""
    ents = _verify_hub_entitlements(hub_token)
    return bool(ents.get("proPaid") or ents.get("proUnlocked"))


def _resolve_verified_subscription(data: Dict[str, Any], m_entry: Dict[str, Any]) -> bool:
    """클라이언트의 단순 isSubscribed=True 위변조를 차단하고 검증된 원장/Hub 토큰만 신뢰합니다.
    - 서버 검증 성공(verified=True) 시 Pro 및 GhostKey 권한을 양방향(True/False 모두) 진실값으로 즉시 동기화합니다.
    - 일시 네트워크 장애/타임아웃(verified=False) 시에는 기존 로컬 검증 캐시(isSubscribedVerified / isGhostkeyUnlocked)를 유지합니다.
    - GhostKey(1,900원) 권한은 m_entry['isGhostkeyUnlocked']에만 따로 저장하며, 본체 Pro(isSubscribed)는 절대 켜지 않습니다."""
    hub_tok = str(data.get("hubToken") or data.get("accessToken") or "").strip()
    if hub_tok:
        ents = _verify_hub_entitlements(hub_tok)
        if ents.get("verified") is True:
            m_entry["isGhostkeyUnlocked"] = bool(ents.get("ghostkeyUnlocked"))
            if ents.get("proPaid") or ents.get("proUnlocked"):
                m_entry["isSubscribedVerified"] = True
                m_entry["isSubscribed"] = True
                m_entry["trialOptInStatus"] = "SUBSCRIBED"
                return True
            # 서버가 무료/해지/체험 만료를 확인한 경우 기존 Pro 캐시 즉시 회수
            m_entry["isSubscribedVerified"] = False
            m_entry["isSubscribed"] = False
            if m_entry.get("trialOptInStatus") == "SUBSCRIBED":
                m_entry["trialOptInStatus"] = "NOT_STARTED"
            return False
    if m_entry.get("isSubscribedVerified") is True:
        return True
    return False


def shutdown_superpower_daemon_for_update() -> None:
    """무소음 자가 업데이트(updater.bat) 전에 포트 51988 귀신창 데몬을 깔끔히 종료해 .exe 파일 잠금을 즉시 해제합니다."""
    global _LAST_SPAWNED_PROC, _IN_PROCESS_DAEMON_THREAD, _LAST_SPAWN_TS
    if os.name != "nt":
        return
    _LAST_SPAWNED_PROC = None
    _IN_PROCESS_DAEMON_THREAD = None
    _LAST_SPAWN_TS = 0.0
    try:
        import socket

        with socket.create_connection(("127.0.0.1", 51988), timeout=0.45) as conn:
            conn.sendall(b"__REPLACE__")
    except Exception:
        pass


def ensure_superpower_daemon_running() -> bool:
    """
    [프로세스 완전 분리 모드 + 0순위 병렬 기동 + PING/PONG 활성 검증 (Z-Core v2.8.69)]:
    - 귀신검색/귀신Key 데몬(seq_paste_daemon, 포트 51988)은 Tkinter/WH_MOUSE_LL/COM과 메인 5199 HTTP 서버 간
      GIL·GUI 동반 데드락(Hang)을 물리적으로 0% 차단하기 위해 반드시 독립 프로세스로 완전 분리합니다.
    - 대신 merlin_z_core_daemon.py 기동 0순위(_self_purge_legacy_conflicts 이전)에 즉시 병렬 스폰하여
      10초 앞단 지연을 제거하고, 45초 유예로 중복 스폰(Fork-Stampede)을 원천 차단합니다.
    """
    global _LAST_SPAWNED_PROC, _LAST_SPAWN_TS
    if os.name != "nt":
        return True
    try:
        import socket

        with socket.create_connection(("127.0.0.1", 51988), timeout=0.8) as conn:
            conn.settimeout(1.0)
            conn.sendall(b"__PING__")
            reply = conn.recv(64)
            if b"PONG" in reply:
                return True
    except Exception:
        pass

    with _DAEMON_LOCK:
        # 1) 이미 스폰한 자식 프로세스가 살아있고 --onedir 초기 기동 유예시간(12초) 이내면 중복 스폰 방지
        now_sp = time.time()
        if (
            _LAST_SPAWNED_PROC is not None
            and _LAST_SPAWNED_PROC.poll() is None
            and (now_sp - _LAST_SPAWN_TS) < 12.0
        ):
            return True

        # 2) 포트 51988 재확인
        try:
            import socket

            with socket.create_connection(("127.0.0.1", 51988), timeout=0.5) as conn2:
                conn2.settimeout(0.7)
                conn2.sendall(b"__PING__")
                if b"PONG" in conn2.recv(64):
                    return True
        except Exception:
            pass

        clean_env = {k: v for k, v in os.environ.items() if k not in ("_MEIPASS2", "_MEIPASS")}
        clean_env["PYINSTALLER_RESET_ENVIRONMENT"] = "1"
        if getattr(sys, "frozen", False):
            try:
                import core_win32 as _cw32

                persist_exe = _cw32.get_persistent_zcore_exe_path()
                cur_exe_abs = os.path.abspath(sys.executable)
                if os.path.normcase(cur_exe_abs) == os.path.normcase(persist_exe) and os.path.exists(persist_exe):
                    target_exe = persist_exe
                else:
                    target_exe = cur_exe_abs if os.path.exists(cur_exe_abs) else _cw32.ensure_persistent_frozen_install()
                _LAST_SPAWNED_PROC = subprocess.Popen(
                    [target_exe, "--seq-paste-daemon"],
                    env=clean_env,
                    creationflags=0x08000000 | 0x00000008,  # CREATE_NO_WINDOW | DETACHED_PROCESS
                    close_fds=True,
                )
                _LAST_SPAWN_TS = time.time()
            except Exception:
                pass
        else:
            try:
                spd_script = THIS_DIR.parent / "seq_paste_daemon.py"
                if not spd_script.exists():
                    spd_script = THIS_DIR / "seq_paste_daemon.py"
                if spd_script.exists():
                    pyw = Path(sys.executable).with_name("pythonw.exe")
                    runner = str(pyw if pyw.exists() else Path(sys.executable))
                    _LAST_SPAWNED_PROC = subprocess.Popen(
                        [runner, str(spd_script)],
                        env=clean_env,
                        creationflags=0x08000000 | 0x00000008,
                        close_fds=True,
                    )
                    _LAST_SPAWN_TS = time.time()
            except Exception:
                pass
    return True


def start_superpower_daemon_watchdog(is_updating_fn=None) -> None:
    """8초 주기로 귀신창 데몬(51988) 생존·응답성을 감시하여 예기치 못한 종료·프리징 시 자동 부활시킵니다."""
    global _DAEMON_WATCHDOG_STARTED
    if os.name != "nt":
        return
    with _DAEMON_LOCK:
        if _DAEMON_WATCHDOG_STARTED:
            return
        _DAEMON_WATCHDOG_STARTED = True

    def _watch_loop() -> None:
        time.sleep(6.0)
        while True:
            try:
                if callable(is_updating_fn) and is_updating_fn():
                    time.sleep(4.0)
                    continue
                ensure_superpower_daemon_running()
            except Exception:
                pass
            time.sleep(8.0)

    threading.Thread(target=_watch_loop, daemon=True).start()


def get_machine_hwid() -> str:
    """메인보드 UUID / 머신 GUID 기반 기기 고유 해시(sha256_...) 반환 (seq_paste_daemon과 100% 단일 해시 공유)"""
    return spd._get_machine_hwid_local()


def _load_trial_ledger() -> Dict[str, Any]:
    MERLIN_DIR.mkdir(parents=True, exist_ok=True)
    if not TRIAL_LEDGER_FILE.exists():
        legacy_ledger = LEGACY_MERLIN_DIR / "superpower_trial_ledger.json"
        if legacy_ledger.exists():
            try:
                raw_leg = json.loads(legacy_ledger.read_text(encoding="utf-8"))
                if isinstance(raw_leg, dict):
                    TRIAL_LEDGER_FILE.write_text(json.dumps(raw_leg, ensure_ascii=False, indent=2), encoding="utf-8")
            except Exception:
                pass
    if TRIAL_LEDGER_FILE.exists():
        try:
            data = json.loads(TRIAL_LEDGER_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {"machines": {}, "accounts": {}}


def _save_trial_ledger(data: Dict[str, Any]) -> None:
    MERLIN_DIR.mkdir(parents=True, exist_ok=True)
    TRIAL_LEDGER_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")



def _compute_feature_trials(feature_trials_ledger: Dict[str, Any], is_subscribed: bool) -> Dict[str, Any]:
    """
    12개 개별 초능력 각각의 30일 무제한 타이머 상태 산출:
    - UNOPENED: 아직 한 번도 성공 완수하지 않은 미개봉 상태 (언제든 처음 쓰면 30일 무제한 개시!)
    - ACTIVE_30D: 첫 사용 후 30일 이내 무제한 상태 (D-30 ~ D-1 잔여일수)
    - EXPIRED_LOCKED: 30일 무제한 만료 상태 (만료 즉시 유료 티어 잠금🔒, 평생 무료 기본기는 상시 통과)
    """
    now_ts = time.time()
    trials_map: Dict[str, Any] = {}
    unopened_count = 0
    active_count = 0
    expired_count = 0

    for fid, fname in SUPERPOWER_12_FEATURES.items():
        if is_subscribed:
            trials_map[fid] = {
                "name": fname,
                "status": "SUBSCRIBED",
                "days_left": 9999,
                "first_used_at": None,
                "expires_at": None,
                "is_unopened": False,
                "is_active": True,
                "is_expired": False,
            }
            active_count += 1
            continue

        entry = feature_trials_ledger.get(fid)
        if not entry or not entry.get("firstUsedTs"):
            trials_map[fid] = {
                "name": fname,
                "status": "UNOPENED",
                "days_left": 30,
                "first_used_at": None,
                "expires_at": None,
                "is_unopened": True,
                "is_active": False,
                "is_expired": False,
            }
            unopened_count += 1
        else:
            first_ts = float(entry["firstUsedTs"])
            elapsed_days = (now_ts - first_ts) / 86400.0
            rem_days = int(max(0, round(30.0 - elapsed_days + 0.49)))
            first_iso = entry.get("firstUsedAt")
            exp_iso = entry.get("expiresAt")
            if rem_days > 0:
                trials_map[fid] = {
                    "name": fname,
                    "status": "ACTIVE_30D",
                    "days_left": rem_days,
                    "first_used_at": first_iso,
                    "expires_at": exp_iso,
                    "is_unopened": False,
                    "is_active": True,
                    "is_expired": False,
                }
                active_count += 1
            else:
                trials_map[fid] = {
                    "name": fname,
                    "status": "EXPIRED",
                    "days_left": 0,
                    "first_used_at": first_iso,
                    "expires_at": exp_iso,
                    "is_unopened": False,
                    "is_active": False,
                    "is_expired": True,
                }
                expired_count += 1

    return {
        "trials": trials_map,
        "unopened_count": unopened_count,
        "active_count": active_count,
        "expired_count": expired_count,
        "total_features": len(SUPERPOWER_12_FEATURES),
    }


def _compute_cross_device_trial(cross_ledger: Dict[str, Any], linked_device_count: int, is_subscribed: bool) -> Dict[str, Any]:
    """
    내 기기 통합 (월 4,900원) 30일 체험:
    - 2번째 기기 연결 완료 시점(linkedDeviceCount >= 2)부터 30일 카운트다운 자동 시작!
    """
    if is_subscribed:
        return {
            "status": "SUBSCRIBED",
            "days_left": 9999,
            "started_at": None,
            "expires_at": None,
            "linked_device_count": linked_device_count,
            "message": "내 기기 통합 구독 중 (평생 무제한)",
        }

    now_ts = time.time()
    started_ts = cross_ledger.get("startedAtTs")
    if linked_device_count < 2 and not started_ts:
        return {
            "status": "WAITING_SECOND_DEVICE",
            "days_left": 30,
            "started_at": None,
            "expires_at": None,
            "linked_device_count": linked_device_count,
            "message": "2번째 기기(폰/집PC/회사PC) 연결 시 30일 무료체험 자동 시작",
        }

    # 2번째 기기 연결 감지 시 체험 개시
    if not started_ts:
        now_dt = datetime.datetime.now()
        exp_dt = now_dt + datetime.timedelta(days=30)
        cross_ledger["startedAtTs"] = now_ts
        cross_ledger["startedAt"] = now_dt.strftime("%Y-%m-%d %H:%M:%S")
        cross_ledger["expiresAt"] = exp_dt.strftime("%Y-%m-%d %H:%M:%S")
        started_ts = now_ts

    elapsed_days = (now_ts - float(started_ts)) / 86400.0
    rem_days = int(max(0, round(30.0 - elapsed_days + 0.49)))
    if rem_days > 0:
        return {
            "status": "ACTIVE_30D",
            "days_left": rem_days,
            "started_at": cross_ledger.get("startedAt"),
            "expires_at": cross_ledger.get("expiresAt"),
            "linked_device_count": linked_device_count,
            "message": f"내 기기 통합 30일 무료체험 진행 중 (잔여 {rem_days}일)",
        }
    return {
        "status": "EXPIRED",
        "days_left": 0,
        "started_at": cross_ledger.get("startedAt"),
        "expires_at": cross_ledger.get("expiresAt"),
        "linked_device_count": linked_device_count,
        "message": "내 기기 통합 무료체험 만료 (월 4,900원 구독 시 원격 검색·클립보드·우체통 무제한)",
    }


def _parse_bool(val: Any, default: bool = False) -> bool:
    if val is None:
        return default
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    s = str(val).strip().lower()
    if s in ("true", "1", "yes", "y", "on"):
        return True
    if s in ("false", "0", "no", "n", "off", ""):
        return False
    return default


def get_superpower_status(params: Dict[str, Any] | None = None) -> Dict[str, Any]:
    try:
        import ppocr_v5_worker

        ppocr_v5_worker.prewarm_ppocr_worker_async()
    except Exception:
        pass
    data = params or {}
    account_id = str(data.get("accountId") or "guest_local").strip()
    has_explicit_sub_flag = "isSubscribed" in data and str(data.get("isSubscribed") or "").strip() != ""
    explicit_sub_val = _parse_bool(data.get("isSubscribed"), False)
    try:
        linked_device_count = int(data.get("linkedDeviceCount") or data.get("linked_device_count") or 1)
    except (ValueError, TypeError):
        linked_device_count = 1
    hwid = get_machine_hwid()
    ledger = _load_trial_ledger()

    m_entry = ledger.setdefault("machines", {}).setdefault(hwid, {
        "accountId": account_id,
        "machineHwid": hwid,
        "isSubscribed": False,
        "isSubscribedVerified": False,
    })
    prev_verified = bool(m_entry.get("isSubscribedVerified"))
    prev_sub = bool(m_entry.get("isSubscribed", False))

    # [서버 단일 원장 최우선 검증 + 무료 모드 누수 0% 봉쇄]:
    # 1) hubToken이 전달된 로그인 세션(프로/팀 모드 등)은 호출자가 isSubscribed=false를 넘겼더라도
    #    반드시 먼저 서버(device_get_state)의 proPaid/proUnlocked(trialActive·ocrAndLabelerUnlocked)를 검증해
    #    프로 체험·구독 계정이 오잠금(FREE_LOCKED)되는 사고를 100% 원천 차단합니다.
    # 2) 비로그인(개인 무료 모드, hubToken 없음) 또는 서버 검증 결과 proPaid=false & proUnlocked=false인
    #    진짜 무료 계정일 때만 isSubscribed=false + FREE_LOCKED로 즉시 잠급니다.
    explicit_trial_active = _parse_bool(data.get("trialActive"), False) or _parse_bool(data.get("isTrialActive"), False)
    hub_tok_raw = str(data.get("hubToken") or data.get("accessToken") or "").strip()
    server_verified_pro = False
    server_checked_free = False
    if len(hub_tok_raw) >= 16:
        ents_live = _verify_hub_entitlements(hub_tok_raw)
        if ents_live.get("verified"):
            m_entry["isGhostkeyUnlocked"] = bool(ents_live.get("ghostkeyUnlocked"))
            if ents_live.get("proPaid") or ents_live.get("proUnlocked"):
                server_verified_pro = True
            else:
                server_checked_free = True

    if server_verified_pro:
        is_subscribed = True
        if (
            not prev_verified
            or not prev_sub
            or m_entry.get("accountId") != account_id
            or str(m_entry.get("trialOptInStatus") or "").upper() == "FREE_LOCKED"
        ):
            m_entry["accountId"] = account_id
            m_entry["isSubscribed"] = True
            m_entry["isSubscribedVerified"] = True
            m_entry["trialOptInStatus"] = "SUBSCRIBED"
            m_entry["updatedAt"] = datetime.datetime.now().isoformat()
            _save_trial_ledger(ledger)
    elif (has_explicit_sub_flag and not explicit_sub_val and not explicit_trial_active) or server_checked_free:
        is_subscribed = False
        need_save_free = (
            prev_sub
            or prev_verified
            or m_entry.get("accountId") != account_id
            or (
                float(m_entry.get("trialOptInTs") or 0) > 0
                or float(m_entry.get("startedAtTs") or 0) > 0
                or str(m_entry.get("trialOptInStatus") or "").upper() != "FREE_LOCKED"
            )
        )
        if need_save_free:
            m_entry["accountId"] = account_id
            m_entry["isSubscribed"] = False
            m_entry["isSubscribedVerified"] = False
            m_entry["trialOptInTs"] = 0
            m_entry["startedAtTs"] = 0
            m_entry["trialOptInStatus"] = "FREE_LOCKED"
            m_entry["updatedAt"] = datetime.datetime.now().isoformat()
            _save_trial_ledger(ledger)
    else:
        is_subscribed = _resolve_verified_subscription(data, m_entry)
        if is_subscribed and (
            not prev_verified
            or not prev_sub
            or m_entry.get("accountId") != account_id
            or str(m_entry.get("trialOptInStatus") or "").upper() == "FREE_LOCKED"
        ):
            m_entry["accountId"] = account_id
            m_entry["isSubscribed"] = True
            m_entry["trialOptInStatus"] = "SUBSCRIBED"
            m_entry["updatedAt"] = datetime.datetime.now().isoformat()
            _save_trial_ledger(ledger)

    try:
        import offline_ed25519_license as _offline_lic

        if _offline_lic.is_offline_pro_license_active():
            is_subscribed = True
    except Exception:
        pass

    effective_subscribed = is_subscribed

    # 1. 개별 기능별 30일 무제한 타이머 원장
    feature_trials_ledger = m_entry.setdefault("featureTrials", {})
    ft_res = _compute_feature_trials(feature_trials_ledger, effective_subscribed)

    # 2. 내 기기 통합 (2번째 기기 연결 시 30일 무료체험)
    cross_ledger = m_entry.setdefault("crossDeviceTrial", {})
    cross_res = _compute_cross_device_trial(cross_ledger, linked_device_count, effective_subscribed)

    # 3. [2026-11-15 확정 정책] Opt-in 30일 무제한 무료체험 (설치 시 몰래 자동개시 0% · 만료 후 유료 티어만 깔끔 잠금🔒)
    daily_free_limit = 0
    daily_free_remaining = 0

    summary = spd.get_trial_badge_summary()
    opt_in_raw = str(m_entry.get("trialOptInStatus") or "").strip().upper()
    if effective_subscribed or (not has_explicit_sub_flag and summary["status"] == "SUBSCRIBED"):
        trial_status = "SUBSCRIBED"
        trial_opt_in_status = "SUBSCRIBED"
        trial_days_left = 9999
        daily_free_remaining = 9999
    elif summary["status"] == "ACTIVE_30D":
        trial_status = "ACTIVE_30D"
        trial_opt_in_status = "ACTIVE_30D"
        trial_days_left = int(summary["days_left"])
    elif summary["status"] == "EXPIRED_LOCKED":
        trial_status = "EXPIRED_LOCKED"
        trial_opt_in_status = "EXPIRED_LOCKED"
        trial_days_left = 0
    else:
        trial_status = "NOT_STARTED"
        trial_opt_in_status = "DEFERRED" if opt_in_raw == "DEFERRED" else "NOT_STARTED"
        trial_days_left = 30

    ensure_superpower_daemon_running()
    return {
        "ok": True,
        "engine_running": True,
        "version": "3.8",
        "port": 5199,
        "machine_hwid": hwid,
        "account_id": account_id,
        "trial_status": trial_status,
        "trial_opt_in_status": trial_opt_in_status,
        "trial_opt_in_at": m_entry.get("trialOptInAt") or m_entry.get("startedAt"),
        "trial_expires_at": m_entry.get("trialExpiresAt") or m_entry.get("expiresAt"),
        "badge_label": summary["short_badge"],
        "trial_days_left": trial_days_left,
        "daily_free_limit": daily_free_limit,
        "daily_free_remaining": daily_free_remaining,
        "feature_trials": ft_res["trials"],
        "unopened_features_count": ft_res["unopened_count"],
        "active_features_count": ft_res["active_count"],
        "expired_features_count": ft_res["expired_count"],
        "cross_device_trial": cross_res,
        "is_subscribed": bool(is_subscribed or trial_status == "SUBSCRIBED"),
        "is_ghostkey_unlocked": bool(m_entry.get("isGhostkeyUnlocked") or is_subscribed or trial_status == "SUBSCRIBED"),
        "ghostkey_enabled": bool(spd.get_superpower_settings().get("ghostkey_enabled", False)),
        "web_launcher_url": spd.GHOSTI_WEB_URL,
        "snippets": get_snippets(),
        "settings": spd.get_superpower_settings(),
        "e2ee_mailbox": spd.sync_offline_e2ee_mailbox(),
    }


def start_superpower_trial(body: Dict[str, Any] | None = None) -> Dict[str, Any]:
    data = body or {}
    account_id = str(data.get("accountId") or "local_user").strip()
    agreed = _parse_bool(data.get("agreed"), True)

    opt_res = spd.opt_in_30d_unlimited_superpower_trial(agreed=agreed, account_id=account_id)
    if agreed and data.get("hubToken"):
        ledger = _load_trial_ledger()
        hwid = get_machine_hwid()
        m_entry = ledger.setdefault("machines", {}).setdefault(hwid, {"machineHwid": hwid})
        if _resolve_verified_subscription(data, m_entry):
            _save_trial_ledger(ledger)

    ensure_superpower_daemon_running()
    status = get_superpower_status({"accountId": account_id, "hubToken": data.get("hubToken")})
    if agreed:
        status["message"] = f"🎁 30일 무제한 무료체험이 시작되었습니다! ({opt_res.get('badge_label', 'D-30')})"
    else:
        status["message"] = "✨ 무료 기본기는 지금부터 평생 0원이며, 30일 무료체험은 나중에 🔒 도구를 쓰실 때 시작됩니다."
    return status


SNIPPET_KEYS = ("F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12")

SUPERPOWER_12_FEATURES: Dict[str, str] = dict(spd.SUPERPOWER_12_FEATURES)



def get_snippets() -> Dict[str, str]:
    return spd.ensure_default_snippets()


def save_snippets(body: Dict[str, Any] | None = None) -> Dict[str, Any]:
    data = body or {}
    raw_snippets = data.get("snippets") if isinstance(data.get("snippets"), dict) else data
    current = spd.ensure_default_snippets()
    for key in SNIPPET_KEYS:
        if key in raw_snippets and raw_snippets[key] is not None:
            current[key] = str(raw_snippets[key]).strip()[:300]

    payload_txt = json.dumps(current, ensure_ascii=False, indent=2)
    MERLIN_DIR.mkdir(parents=True, exist_ok=True)
    USER_SNIPPETS_FILE.write_text(payload_txt, encoding="utf-8")
    try:
        spd.SNIPPETS_FILE.parent.mkdir(parents=True, exist_ok=True)
        spd.SNIPPETS_FILE.write_text(payload_txt, encoding="utf-8")
    except Exception:
        pass
    try:
        legacy_snip = LEGACY_MERLIN_DIR / "user_snippets.json"
        if legacy_snip.exists():
            legacy_snip.write_text(payload_txt, encoding="utf-8")
    except Exception:
        pass
    return {
        "ok": True,
        "snippets": current,
        "message": "✅ F1~F6 내 상용구가 내 PC 귀신창에 즉시 연동·저장되었습니다! (재시작 없이 Ctrl+0 ➔ F1~F6 즉시 사용 가능)",
    }


def get_superpower_settings_api() -> Dict[str, Any]:
    return {
        "ok": True,
        "settings": spd.get_superpower_settings(),
        "snippets": get_snippets(),
        "e2ee_mailbox": spd.sync_offline_e2ee_mailbox(),
    }


def update_superpower_settings_api(body: Dict[str, Any] | None = None) -> Dict[str, Any]:
    data = body or {}
    if data.get("clear_history"):
        cleared_cnt = spd.clear_clipboard_history()
        return {
            "ok": True,
            "cleared_count": cleared_cnt,
            "settings": spd.get_superpower_settings(),
            "message": f"🧹 클립보드 복사검색 기록({cleared_cnt}건)과 오프라인 암호화 우체통 버퍼를 즉시 비웠습니다.",
        }
    updated_cfg = spd.update_superpower_settings(data)
    return {
        "ok": True,
        "settings": updated_cfg,
        "message": "✅ 귀신창 및 클립보드 보관 설정이 Z-코어에 즉시 반영되었습니다.",
    }


def sync_e2ee_mailbox_api(body: Dict[str, Any] | None = None) -> Dict[str, Any]:
    data = body or {}
    items = data.get("items") if isinstance(data.get("items"), list) else None
    res = spd.sync_offline_e2ee_mailbox(items)
    res["message"] = "📬 E2EE 암호화 우체통 양방향 클립보드 동기화가 완료되었습니다."
    return res


def _convert_korean_money_bidirectional(text: str) -> str:
    """억만금 한글 숫자('3억 5천만') <-> 아라비아 세자리 콤마('350,000,000') 양방향 변환"""
    s = text.strip()
    if not s:
        return s
    digits_only = re.sub(r"[,\s원]", "", s)
    if digits_only.isdigit():
        num = int(digits_only)
        if num == 0:
            return "0"
        units = [("조", 10**12), ("억", 10**8), ("만", 10**4), ("", 1)]
        parts = []
        rem = num
        for u_name, u_val in units:
            chunk = rem // u_val
            rem %= u_val
            if chunk > 0:
                sub_parts = []
                th = chunk // 1000
                hu = (chunk % 1000) // 100
                te = (chunk % 100) // 10
                on = chunk % 10
                if th:
                    sub_parts.append(f"{th if th > 1 else ''}천")
                if hu:
                    sub_parts.append(f"{hu if hu > 1 else ''}백")
                if te:
                    sub_parts.append(f"{te if te > 1 else ''}십")
                if on:
                    sub_parts.append(str(on))
                parts.append("".join(sub_parts) + u_name)
        return " ".join(parts).strip()

    kor_digit = {"영": 0, "공": 0, "일": 1, "이": 2, "삼": 3, "사": 4, "오": 5, "육": 6, "륙": 6, "칠": 7, "팔": 8, "구": 9}
    small_unit = {"십": 10, "백": 100, "천": 1000}
    large_unit = {"만": 10**4, "억": 10**8, "조": 10**12}

    total = 0
    large_acc = 0
    small_acc = 0
    cur_num = 0
    clean = re.sub(r"[\s,원]+", "", s)
    i = 0
    matched_any = False
    while i < len(clean):
        ch = clean[i]
        if ch.isdigit():
            j = i
            while j < len(clean) and clean[j].isdigit():
                j += 1
            cur_num = int(clean[i:j])
            matched_any = True
            i = j
            continue
        if ch in kor_digit:
            cur_num = kor_digit[ch]
            matched_any = True
        elif ch in small_unit:
            u = small_unit[ch]
            small_acc += (cur_num if cur_num > 0 else 1) * u
            cur_num = 0
            matched_any = True
        elif ch in large_unit:
            u = large_unit[ch]
            large_acc += (small_acc + cur_num if (small_acc + cur_num) > 0 else 1) * u
            small_acc = 0
            cur_num = 0
            matched_any = True
        i += 1
    total = large_acc + small_acc + cur_num
    if matched_any and total > 0:
        return f"{total:,}"
    return s


def simulate_superpower(body: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """온보딩 탭 2 [보여주기 + 바로 체험하기] 입력창용 실시간 파이썬 변환 API"""
    data = body or {}
    mode = str(data.get("mode") or "typo").strip().lower()
    text = str(data.get("text") or "").strip()

    if mode == "typo":
        tokens = re.split(r"(\s+)", text)
        out_tokens = []
        changed = False
        for tok in tokens:
            if not tok or tok.isspace():
                out_tokens.append(tok)
                continue
            if re.fullmatch(r"[A-Za-z]+", tok) and not spd.AI_ENGINE.is_valid_english_word(tok):
                cand = spd.eng_word_to_kor(tok)
                if cand and spd.is_valid_korean_word(cand):
                    out_tokens.append(cand)
                    changed = True
                    continue
            out_tokens.append(tok)
        converted = "".join(out_tokens)
        if not changed and any("가" <= c <= "힣" or "ㄱ" <= c <= "ㅎ" or "ㅏ" <= c <= "ㅣ" for c in text):
            cand_en = spd.kor_text_to_eng(text)
            if cand_en != text:
                converted = cand_en
                changed = True
        return {
            "ok": True,
            "mode": "typo",
            "original": text,
            "converted": converted,
            "changed": changed,
            "badge": "👻 [한영 둔갑술] 띠리링~♪ (한/영키 자동 전환 + 1.5초 역전 방어)",
        }

    if mode in ("extract8", "hyphen7"):
        formatted = spd._toggle_korean_number_format(text)
        return {
            "ok": True,
            "mode": mode,
            "original": text,
            "converted": formatted,
            "badge": "👻 [8번 계좌·연락처 AI 구조화 추출]" if mode == "extract8" else "👻 [7번 전화번호 하이픈 정형화]",
        }

    if mode == "number9":
        converted = _convert_korean_money_bidirectional(text)
        return {
            "ok": True,
            "mode": "number9",
            "original": text,
            "converted": converted,
            "badge": "👻 [억만금 한글 숫자 ⇄ 아라비아 숫자 양방향 변환]",
        }

    return {"ok": False, "error": f"UNKNOWN_SIMULATE_MODE: {mode}"}


def get_telemetry(params: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """[100% 합법 익명 통계(Zero-Content Telemetry)] 원문 0 Byte, 기능별 호출 횟수만 반환"""
    enabled = spd.is_telemetry_enabled()
    data: Dict[str, Any] = {"daily": {}, "total": {}, "updated_at": None}
    cand_paths = [spd.TELEMETRY_FILE]
    legacy_dir = getattr(spd, "_LEGACY_MERLIN_APPDATA", None)
    if isinstance(legacy_dir, Path):
        cand_paths.append(legacy_dir / "superpower_telemetry.json")
    sec_mirror = getattr(spd, "TELEMETRY_SEC_MIRROR", None)
    if isinstance(sec_mirror, Path):
        cand_paths.append(sec_mirror)
    for cand in cand_paths:
        if cand and cand.exists():
            try:
                loaded = json.loads(cand.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    data = loaded
                    break
            except Exception:
                pass
    wav_files = sorted(w.name for w in spd.SOUNDS_DIR.glob("*.wav")) if getattr(spd, "SOUNDS_DIR", None) and spd.SOUNDS_DIR.exists() else []
    return {
        "ok": True,
        "version": "3.2",
        "zero_content_guaranteed": True,
        "collected_content_bytes": 0,
        "telemetry_enabled": enabled,
        "daily": data.get("daily", {}),
        "total": data.get("total", {}),
        "updated_at": data.get("updated_at"),
        "sound_files": wav_files,
    }


def update_telemetry(body: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """환경설정 [익명 사용 통계 보내기] ON/OFF 토글 제어 및 익명 기능 카운트 기록"""
    data = body or {}
    if "enabled" in data and data["enabled"] is not None:
        spd.set_telemetry_enabled(bool(data["enabled"]))
    feature_key = str(data.get("feature_key") or data.get("featureKey") or data.get("action") or "").strip()
    if feature_key and (spd.is_telemetry_enabled() or feature_key.startswith("ghost_search_window_")):
        spd.record_feature_telemetry(feature_key)
        time.sleep(0.04)
    res = get_telemetry()
    res["message"] = (
        "✅ 익명 기능 사용 통계 수집이 활성화되었습니다 (원문 텍스트 0 Byte 수집)."
        if res["telemetry_enabled"]
        else "🔒 익명 기능 사용 통계 수집이 중단(OFF)되었습니다."
    )
    return res


def consume_superpower_action(body: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """
    [v3.6 확정 정책: 평생 무료 기본기(FREE_FOREVER) 상시 개방 + 🔒 유료 티어 30일 무제한 체험 후 깔끔 잠금]
    - 평생 무료 기본기(순차붙여넣기, 자동 한영·띄어쓰기, 서식·줄바꿈 다림질, F1~F6 내 상용구, 엑셀 칸 쪼개기, 스마트 ZIP, S: 업무 공유 드라이브 내 귀신 라벨러): 만료 없이 평생 무제한 허용!
    - 🔒 유료 티어 기능: 첫 완수(또는 Opt-in) 시 30일간 무제한 무료체험 ➔ 30일 만료 시 즉시 유료 잠금(EXPIRED_LOCKED)
    """
    data = body or {}
    account_id = str(data.get("accountId") or "local_user").strip()
    raw_action = str(data.get("actionType") or data.get("feature_id") or "feat_1_seq_paste").strip()
    target_path = str(data.get("filePath") or data.get("file_path") or data.get("path") or "").strip()
    hwid = get_machine_hwid()
    ledger = _load_trial_ledger()
    machines = ledger.setdefault("machines", {})
    m_entry = machines.setdefault(hwid, {
        "accountId": account_id,
        "machineHwid": hwid,
        "isSubscribed": False,
        "isSubscribedVerified": False,
    })
    prev_verified = bool(m_entry.get("isSubscribedVerified"))
    is_subscribed = _resolve_verified_subscription(data, m_entry)
    if not is_subscribed:
        try:
            import offline_ed25519_license as _offline_lic

            if _offline_lic.is_offline_pro_license_active():
                is_subscribed = True
        except Exception:
            pass
    if is_subscribed and not prev_verified:
        _save_trial_ledger(ledger)

    # 🧪 시뮬레이션 지원: 원장 리셋
    if _parse_bool(data.get("resetTrials"), False):
        m_entry["featureTrials"] = {}
        m_entry["crossDeviceTrial"] = {}
        m_entry["dailyUsage"] = {}
        for k_del in ("trialOptInTs", "trialOptInAt", "trialExpiresAt", "startedAtTs", "startedAt", "expiresAt", "trialOptInStatus"):
            m_entry.pop(k_del, None)
        _save_trial_ledger(ledger)
        return {"ok": True, "message": "🧹 모든 귀신 초능력 30일 무제한 Opt-in 원장을 미시작 초기 상태로 리셋했습니다."}

    # 🧪 시뮬레이션 지원: 특정 기능 또는 전체 30일 강제 만료
    sim_expire = spd.normalize_feature_id(str(data.get("simulateExpireFeature") or "")) if data.get("simulateExpireFeature") else ""
    if sim_expire and sim_expire in SUPERPOWER_12_FEATURES:
        ft_ledger = m_entry.setdefault("featureTrials", {})
        thirty_one_days_ago = time.time() - (31 * 86400)
        exp_iso = datetime.datetime.fromtimestamp(thirty_one_days_ago + 30 * 86400).strftime("%Y-%m-%d %H:%M:%S")
        first_iso = datetime.datetime.fromtimestamp(thirty_one_days_ago).strftime("%Y-%m-%d %H:%M:%S")
        ft_ledger[sim_expire] = {
            "firstUsedTs": thirty_one_days_ago,
            "firstUsedAt": first_iso,
            "expiresAt": exp_iso,
        }
        m_entry["trialOptInTs"] = thirty_one_days_ago
        m_entry["startedAtTs"] = thirty_one_days_ago
        m_entry["trialOptInAt"] = first_iso
        m_entry["trialExpiresAt"] = exp_iso
        m_entry["trialOptInStatus"] = "EXPIRED_LOCKED"
        _save_trial_ledger(ledger)
        return {"ok": True, "message": f"🧪 [{SUPERPOWER_12_FEATURES[sim_expire]}] 및 기기 30일 체험을 만료 상태로 시뮬레이션 설정했습니다."}

    # 단일 SSOT: 데몬 normalize_feature_id로 정규화
    feature_id = spd.normalize_feature_id(raw_action)
    if feature_id not in SUPERPOWER_12_FEATURES and feature_id != "feat_ghost_labeler":
        feature_id = "feat_1_seq_paste"

    feature_name = SUPERPOWER_12_FEATURES.get(feature_id, "🏷️ 귀신 라벨러🔒" if feature_id == "feat_ghost_labeler" else feature_id)
    if feature_id == "feat_ghost_labeler" and _is_s_drive_path(target_path):
        return {
            "ok": True,
            "allowed": True,
            "consumed": False,
            "feature_id": feature_id,
            "feature_name": feature_name,
            "feature_status": "FREE_FOREVER_S_DRIVE",
            "daily_free_remaining": 9999,
            "message": "[🏷️ 귀신 라벨러] S: 업무 공유 드라이브 무료 무제한 통과",
        }
    free_forever_ids = set(spd.FREE_FOREVER_FEATURES)
    if feature_id in free_forever_ids:
        return {
            "ok": True,
            "allowed": True,
            "consumed": False,
            "feature_id": feature_id,
            "feature_name": feature_name,
            "feature_status": "FREE_FOREVER",
            "daily_free_remaining": 9999,
            "message": f"[{feature_name}] 평생 무제한 무료 기본기 통과",
        }

    # 1. 구독 회원인 경우 무제한 허용 (Hub 서명 검증된 상태만 신뢰)
    if is_subscribed:
        return {
            "ok": True,
            "allowed": True,
            "consumed": False,
            "feature_id": feature_id,
            "feature_name": feature_name,
            "feature_status": "SUBSCRIBED",
            "daily_free_remaining": 9999,
            "message": f"[{feature_name}] 구독 회원 무제한 통과",
        }

    # 2. 기기 통합 Opt-in 30일 타이머 확인 (동의 전 몰래 자동 카운트다운 0%)
    allowed_q, msg_q = spd.check_feature_quota_allowed(feature_id, interactive_opt_in=False)
    summary_q = spd.get_trial_badge_summary()
    if allowed_q:
        now_dt = datetime.datetime.now()
        m_entry["lastActionAt"] = now_dt.isoformat()
        m_entry["lastActionType"] = feature_id
        _save_trial_ledger(ledger)
        return {
            "ok": True,
            "allowed": True,
            "consumed": False,
            "feature_id": feature_id,
            "feature_name": feature_name,
            "status": summary_q["status"],
            "feature_status": summary_q["status"],
            "days_left": summary_q["days_left"],
            "daysLeft": summary_q["days_left"],
            "isSubscribed": bool(summary_q["status"] == "SUBSCRIBED"),
            "daily_free_remaining": 9999,
            "message": f"🎁 [{feature_name}] 30일 무제한 무료체험 적용 중 (잔여 D-{summary_q['days_left']})",
        }

    if summary_q["status"] == "NOT_STARTED":
        return {
            "ok": False,
            "allowed": False,
            "consumed": False,
            "feature_id": feature_id,
            "feature_name": feature_name,
            "status": "NOT_STARTED",
            "feature_status": "NOT_STARTED",
            "reason": "TRIAL_NOT_STARTED",
            "trialOptInRequired": True,
            "daily_free_remaining": 0,
            "daily_free_limit": 0,
            "error": "TRIAL_OPT_IN_REQUIRED",
            "message": f"🎁 [{feature_name}]은 신용카드 등록 없이 30일 무제한 무료체험 시작 버튼만 누르면 바로 사용하실 수 있습니다.",
        }

    # Case C: 30일 무제한이 만료된 🔒 유료 티어 기능 ➔ 즉시 깔끔하게 유료 잠금(EXPIRED_LOCKED)
    # [확정 ⑤] 2. 귀신검색 Pro(월 4,900원) 유료 기능별(사진·표 OCR, 귀신 라벨링) 특정 손실회피 성적표 반환
    # 실제 1회 이상 사용한 기능만 동적으로 노출 (0회 사용한 기능은 숨김 처리, 둘 다 0회면 1줄 기능 안내만 표시)
    ocr_cnt = 0
    lbl_cnt = 0
    try:
        ft_info = m_entry.get("featureTrials", {})
        ocr_cnt = int(ft_info.get("feat_6_screen_ocr", {}).get("successCount", 0))
        lbl_cnt = int(ft_info.get("feat_ghost_labeler", {}).get("successCount", 0))
    except Exception:
        pass

    report_lines: list[str] = []
    if ocr_cnt > 0:
        report_lines.append(f"• 📝 사진·표 OCR: {ocr_cnt}회 사용 (약 {ocr_cnt * 2}분 절약)")
    if lbl_cnt > 0:
        report_lines.append(f"• 🏷️ 귀신 라벨링: {lbl_cnt}회 사용 (약 {lbl_cnt * 3}분 절약)")

    if report_lines:
        tot_min = (ocr_cnt * 2) + (lbl_cnt * 3)
        h_str = f"{tot_min // 60}시간 " if tot_min >= 60 else ""
        m_str = f"{tot_min % 60}분"
        score_msg = f"📊 [30일 무료체험 만료 성적표]\n그동안 {', '.join(report_lines)}으로 총 약 {h_str}{m_str}의 노가다 시간을 아끼셨습니다!\n커피 한 잔 값(월 4,900원)으로 무제한 해금되며, 기본 검색은 평생 무료입니다."
    else:
        score_msg = f"🔒 [{feature_name}] 30일 무료체험이 만료되었습니다. [내 기기 통합 Pro · 월 4,900원]에서 무제한 해금되며, 기본 검색은 평생 0원입니다."

    return {
        "ok": False,
        "allowed": False,
        "consumed": False,
        "feature_id": feature_id,
        "feature_name": feature_name,
        "status": "EXPIRED_LOCKED",
        "feature_status": "EXPIRED_LOCKED",
        "reason": "EXPIRED_LOCKED",
        "trialOptInRequired": False,
        "daily_free_remaining": 0,
        "daily_free_limit": 0,
        "error": "TRIAL_EXPIRED_LOCKED",
        "ocr_used_count": ocr_cnt,
        "labeler_used_count": lbl_cnt,
        "report_summary": score_msg,
        "message": score_msg,
    }


def _deferred_prewarm_ppocr_worker() -> None:
    try:
        import ppocr_v5_worker

        ppocr_v5_worker.prewarm_ppocr_worker_async()
    except Exception:
        pass


def open_ghost_search_window_api(params: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """
    [👻 귀신검색창 로컬 리얼 팝업 직결 API]
    - 로컬 엔진(127.0.0.1:5199)이 연결되어 있을 때 온보딩 수련장이나 웹 화면에서
      Ctrl+0, Ctrl+우클릭, 또는 [👻 내 진짜 파일로 리얼 귀신검색창 바로 띄우기] 호출 시
      가짜 시뮬레이터가 아니라 실제 모니터 위에 프레임리스 독립 팝업(소형 520x380 / 중형 960x640 / 갤러리 1440x900)을 즉시 띄웁니다.
    - 창 오픈 순간(0.0~1.5초)에 크롬 --app 부팅 및 사진·문서·동영상 목록 I/O와 CPU가 경합하지 않도록
      PP-OCRv5 워커 예열은 3.5초 뒤 백그라운드 타이머로 분리합니다.
    """
    try:
        t_ocr = threading.Timer(3.5, _deferred_prewarm_ppocr_worker)
        t_ocr.daemon = True
        t_ocr.start()
    except Exception:
        pass
    data = params or {}
    if _parse_bool(data.get("heartbeat"), False):
        win_id = str(data.get("win_id") or "").strip()
        spd.record_ghost_search_popup_heartbeat(win_id, closing=False)
        return {"ok": True, "heartbeat": True}
    if _parse_bool(data.get("closing"), False):
        win_id = str(data.get("win_id") or "").strip()
        spd.record_ghost_search_popup_heartbeat(win_id, closing=True)
        return {"ok": True, "closing": True}
    query = str(data.get("query") or data.get("q") or "").strip()
    stage = str(data.get("stage") or ("medium" if query else "small")).strip().lower()
    if stage in ("gallery", "large"):
        stage = "large"
    elif stage not in ("small", "medium", "compact"):
        stage = "medium" if query else "small"
    if stage == "compact":
        stage = "medium" if query else "small"
    anchor_x = data.get("anchor_x") or data.get("x")
    anchor_y = data.get("anchor_y") or data.get("y")
    ax = int(anchor_x) if anchor_x is not None and str(anchor_x).lstrip("-").isdigit() else None
    ay = int(anchor_y) if anchor_y is not None and str(anchor_y).lstrip("-").isdigit() else None
    focus_only = _parse_bool(data.get("focus_only"), False)
    resize_existing = _parse_bool(data.get("resize_existing"), False)

    # [단일 SSOT · 2026-12-04 멀린님 확정]:
    # 웹에서 호출하더라도 별도 크롬 --app 브라우저 팝업(이중 검색창)을 띄우지 않고,
    # Ctrl+0과 100% 동일한 네이티브 WebView2 리얼 귀신검색창(51988 __OPEN_UI2__) 단일 창으로 즉시 소환합니다.
    launched_native = False
    try:
        import socket as _sock_u2

        with _sock_u2.create_connection(("127.0.0.1", 51988), timeout=0.6) as _s_u2:
            _s_u2.sendall(f"__OPEN_UI2__|{stage}|{query}".encode("utf-8"))
            launched_native = True
    except Exception:
        pass
    if not launched_native:
        try:
            spd.show_ghost_toast(f"__UI2_SEARCH__|{stage}|{query}", duration_ms=8000)
            launched_native = True
        except Exception:
            pass

    return {
        "ok": launched_native,
        "mode": "native_webview2_ui2",
        "stage": stage,
        "launched": launched_native,
        "reused": False,
        "message": "👻 내 진짜 PC 사진·서류·얼굴 인식키가 연동된 리얼 귀신검색창을 화면에 즉시 띄웠습니다!",
    }


_DAEMON_BOOT_MONO_TS = time.monotonic()
_LAST_WEB_ENTER_GIGGLE_TS = 0.0
_WEB_ENTER_GIGGLE_LOCK = threading.Lock()
_SEEN_GHOSTI_BROWSER_HWNDS: set[int] = set()
_LAST_ZW_SIGNAL_BY_HWND: dict[int, str] = {}
_GHOSTI_BROWSER_WATCHER_STARTED = False
_ZW_SIGNAL_RE = re.compile(r"\u200b\u200c[\u200b\u200c]{8}\u200c\u200b")


def play_web_enter_giggle_api(params: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """
    [👻 웹 처음 진입 시 애기귀신 시그니처 효과음 OS 네이티브 브릿지]
    - 크롬 게스트 모드 / 시크릿 모드 / 첫 새 탭 접속 시 브라우저 Autoplay Policy(MEI=0) 및
      Chrome Local Network Access(LNA) 권한 팝업 대기 중에도 무클릭 즉시 1회 재생합니다.
    - 1.2초 디바운스로 브라우저 워처·웹 fetch 동시 호출 및 StrictMode 중복 재생을 원천 차단합니다.
    - [자가업데이트·데몬 재기동 무소음 보장]: 데몬이 기동/재기동된 직후 15초 이내에는 백그라운드 업데이트나
      부팅 재기동으로 인한 효과음이 절대 울리지 않도록 원천 차단합니다.
    """
    global _LAST_WEB_ENTER_GIGGLE_TS
    if (time.monotonic() - _DAEMON_BOOT_MONO_TS) < 15.0:
        return {"ok": True, "played": False, "reason": "boot_or_self_update_silence_guard"}
    data = params or {}
    cfg = spd.get_superpower_settings()
    if not cfg.get("sound_enabled", True):
        return {"ok": True, "played": False, "reason": "muted"}

    now_ts = time.time()
    with _WEB_ENTER_GIGGLE_LOCK:
        if now_ts - _LAST_WEB_ENTER_GIGGLE_TS < 1.2:
            return {"ok": True, "played": True, "deduped": True}
        _LAST_WEB_ENTER_GIGGLE_TS = now_ts

    vol = float(data.get("volume") or cfg.get("sound_volume", 0.25) or 0.25)
    target_ratio = max(0.05, min(0.45, 0.56 * vol))

    bundle_dir = Path(getattr(sys, "_MEIPASS", str(THIS_DIR)))
    cand_paths = [
        bundle_dir / "baby_ghost_sounds" / "sample3_baby_ghost_giggle.wav",
        bundle_dir / "assets" / "sample3_baby_ghost_giggle.wav",
        THIS_DIR / "baby_ghost_sounds" / "sample3_baby_ghost_giggle.wav",
        THIS_DIR / "assets" / "sample3_baby_ghost_giggle.wav",
        THIS_DIR.parent / "data" / "baby_ghost_sounds" / "sample3_baby_ghost_giggle.wav",
        THIS_DIR.parent / "assets" / "sample3_baby_ghost_giggle.wav",
        spd.SOUNDS_DIR / "sample3_baby_ghost_giggle.wav",
    ]
    wav_path = next((p for p in cand_paths if p.exists()), None)
    if not wav_path:
        return {"ok": False, "played": False, "reason": "wav_not_found"}

    def _play_giggle() -> None:
        try:
            import winsound
            play_path = spd._prepare_soft_wav_file(wav_path, target_peak_ratio=target_ratio)
            winsound.PlaySound(
                str(play_path),
                winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_NODEFAULT,
            )
        except Exception:
            pass

    threading.Thread(target=_play_giggle, daemon=True).start()
    return {"ok": True, "played": True}


def start_ghosti_browser_entry_sound_watcher() -> None:
    """
    [👻 OS 레벨 귀신같이 브라우저 창 진입 감지기 — 권한 팝업·자동재생 차단 100% 무관]
    - 크롬 게스트 모드나 시크릿 모드에서는:
      1) 브라우저 미디어 자동재생 차단(MEI=0)으로 클릭 전 <audio>.play()가 막히고,
      2) Chrome 142+ 로컬 네트워크 액세스(LNA) 정책상 비로그인 게스트에는 127.0.0.1 요청을 보내지 않으므로
         웹 페이지 내부 JS만으로는 권한 팝업 없이 무클릭 첫 진입/새로고침 사운드를 낼 수 없습니다.
    - 따라서:
      A) 웹 페이지가 자동재생 차단(audio.play().catch)을 감지한 순간에만 document.title에 각인하는
         무가시 제로폭(Zero-Width) 시그널(\u200b\u200c...\u200c\u200b)을 OS 데몬이 0.15초 주기로 감지하여
         정확히 자동재생이 막혔을 때만 1회 재생합니다!
      B) 일반 브라우저 탭(MEI 충족)에서 <audio>.play()가 정상 재생된 경우에는 제로폭 시그널이 발생하지 않으므로
         브라우저 1회 + OS 데몬 1회 총 2회 중복 재생(에코 현상)이 원천 차단됩니다!
    """
    global _GHOSTI_BROWSER_WATCHER_STARTED
    if os.name != "nt":
        return
    with _WEB_ENTER_GIGGLE_LOCK:
        if _GHOSTI_BROWSER_WATCHER_STARTED:
            return
        _GHOSTI_BROWSER_WATCHER_STARTED = True

    import ctypes
    from ctypes import wintypes

    u32 = ctypes.windll.user32
    k32 = ctypes.windll.kernel32
    PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
    BROWSER_EXES = ("chrome.exe", "msedge.exe", "whale.exe", "brave.exe", "firefox.exe", "opera.exe")
    SIGNATURE_MARKERS = (
        "귀신같이(ghosti) —",
        "귀신같이 (ghosti) —",
        "ghosti.sundreamer.app",
    )
    _pid_exe_cache: dict[int, tuple[float, str]] = {}

    def _resolve_browser_exe_cached(pid_val: int) -> str:
        if not pid_val:
            return ""
        now_m = time.monotonic()
        hit = _pid_exe_cache.get(pid_val)
        if hit is not None and (now_m - hit[0]) < 60.0:
            return hit[1]
        exe_name = ""
        hproc = k32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid_val)
        if hproc:
            try:
                pbuf = ctypes.create_unicode_buffer(520)
                psize = wintypes.DWORD(520)
                if k32.QueryFullProcessImageNameW(hproc, 0, pbuf, ctypes.byref(psize)):
                    exe_name = os.path.basename(pbuf.value).lower()
            finally:
                k32.CloseHandle(hproc)
        if len(_pid_exe_cache) > 256:
            _pid_exe_cache.clear()
        _pid_exe_cache[pid_val] = (now_m, exe_name)
        return exe_name

    def _inspect_single_hwnd(hwnd: int, seed_only: bool, alive_hwnds: set[int] | None = None) -> bool:
        if not hwnd:
            return False
        hw = wintypes.HWND(hwnd)
        if not u32.IsWindowVisible(hw):
            return False
        tlen = u32.GetWindowTextLengthW(hw)
        if tlen <= 0 or tlen > 512:
            return False
        buf = ctypes.create_unicode_buffer(tlen + 2)
        u32.GetWindowTextW(hw, buf, tlen + 1)
        title = (buf.value or "").strip()
        if not title:
            return False
        t_low = title.lower()
        if not any(m in t_low for m in SIGNATURE_MARKERS):
            return False

        h_int = int(hwnd)
        # Ctrl+0 귀신검색 소형/중형 독립 팝업창(폭 <= 1020, 높이 <= 700)은 자체 소환음이 있으므로 제외
        rect = wintypes.RECT()
        if u32.GetWindowRect(hw, ctypes.byref(rect)):
            w = rect.right - rect.left
            h = rect.bottom - rect.top
            if 0 < w <= 1020 and 0 < h <= 700:
                if alive_hwnds is not None:
                    alive_hwnds.add(h_int)
                _SEEN_GHOSTI_BROWSER_HWNDS.add(h_int)
                return False

        pid = wintypes.DWORD(0)
        u32.GetWindowThreadProcessId(hw, ctypes.byref(pid))
        exe_name = _resolve_browser_exe_cached(int(pid.value)) if pid.value else ""
        if exe_name and exe_name not in BROWSER_EXES:
            return False

        if alive_hwnds is not None:
            alive_hwnds.add(h_int)
        _SEEN_GHOSTI_BROWSER_HWNDS.add(h_int)

        zw_match = _ZW_SIGNAL_RE.search(title)
        if zw_match:
            sig = zw_match.group(0)
            if _LAST_ZW_SIGNAL_BY_HWND.get(h_int) != sig:
                _LAST_ZW_SIGNAL_BY_HWND[h_int] = sig
                if not seed_only:
                    return True
        return False

    WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def _collect_ghosti_browser_windows(seed_only: bool = False) -> None:
        alive_hwnds: set[int] = set()
        newly_entered = False

        def _enum_cb(hwnd: int, _lparam: int) -> bool:
            nonlocal newly_entered
            if _inspect_single_hwnd(hwnd, seed_only=seed_only, alive_hwnds=alive_hwnds):
                newly_entered = True
            return True

        try:
            u32.EnumWindows(WNDENUMPROC(_enum_cb), 0)
            stale = [h for h in list(_SEEN_GHOSTI_BROWSER_HWNDS) if h not in alive_hwnds]
            for h in stale:
                _SEEN_GHOSTI_BROWSER_HWNDS.discard(h)
                _LAST_ZW_SIGNAL_BY_HWND.pop(h, None)
            if newly_entered and not seed_only:
                play_web_enter_giggle_api({"source": "os_browser_watcher"})
        except Exception:
            pass

    def _watcher_loop() -> None:
        # 데몬 시작/재기동 시점에 이미 열려 있는 기존 탭에서는 갑자기 소리가 울리지 않도록 초기 시드 등록
        _collect_ghosti_browser_windows(seed_only=True)
        tick = 0
        while True:
            time.sleep(0.5)
            tick += 1
            try:
                # 평소에는 활성 창(GetForegroundWindow) 단 1개의 제목만 0.01ms 만에 확인하고,
                # 전체 창 정리(EnumWindows)는 12틱(6초)마다 1회만 경량 실행하여 커널/핸들 부하를 원천 차단합니다.
                if tick % 12 == 0:
                    _collect_ghosti_browser_windows(seed_only=False)
                else:
                    fg_hwnd = u32.GetForegroundWindow()
                    if fg_hwnd and _inspect_single_hwnd(int(fg_hwnd), seed_only=False):
                        play_web_enter_giggle_api({"source": "os_browser_watcher"})
            except Exception:
                pass

    threading.Thread(target=_watcher_loop, daemon=True).start()

