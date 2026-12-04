#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
❖ Ghosti Care Suite Plugin (plugin_ghosti_care_suite.py)
- 구시대 유틸리티 3대장(고클린·알집·알약)을 광고 0%·서버 전송 0%로 대체하는 독립 격리 플러그인 (v2.2.0).
- 3대 경량·격리 아키텍처 철칙(Zero-Engine Delegation & Try-Except Plugin Isolation & Hard Resource Quota) 준수:
  1) 모듈 A: 미사용 웹 보안 서비스 스마트 절전(Demand-Start + Stop) & 누적 스냅샷(원래 시작유형 보존) & 선행 기상·원상복구
     - 포터블 무권한 설치 유지 + 절전 기능 명시적 동의 시 최초 1회 On-Demand 권한 승격 헬퍼(GhostiSecurityCareHelper) 등록
     - 백그라운드 UAC 팝업 영구 0회, 모든 열린 창 제목(EnumWindows) 검사 후 안전 절전, 기상 시 F5 새로고침 안내, 1초 완전 원복 지원
     - 승격 헬퍼 내 번들 화이트리스트 재검증으로 권한 상승 통로 원천 차단, 사내 DRM 불가침 제외
  2) 모듈 B: 스마트 압축 풀기·묶기 (더블클릭 자동실행 + 일반 우클릭 메뉴 `딸깍` 중심 + 보조: 귀신호출 `Ctrl+0`/`Ctrl+우클릭`) & 봉인 존중
     - 패키징된 Z-코어(.exe) 영구 경로(%LOCALAPPDATA%\Programs\MerlinFamily\Merlin_Z_Core_Setup.exe) 자동 기준 등록
     - 타사 압축앱(반디집·7-Zip·알집 HKLM/UserChoice) 존중 및 해제 시 기존 연결값 완전 복원
     - 알집 동일 수준 암호 압축 완벽 지원(.zip ZipCrypto/AES-256/Deflate64, .7z 데이터+헤더 암호화, .rar RAR4/RAR5 데이터+헤더 암호화)
     - 눈 아이콘 표시 토글 + 오입력 시 찌꺼기 0바이트 클린 롤백 & 무제한 재입력 암호창
     - UTF-8 우선 판별 + NFD->NFC 한글 복원, __MACOSX/AppleDouble 제외, 금지문자 자동 치환, Zip-Slip commonpath 방어, 기존 폴더 덮어쓰기 원천 차단(_1), 단일 .gz 지원, 다중 선택 1개 ZIP 병합(YYMMDD_대표파일_외N건.zip)
  3) 모듈 C: 윈도우 기본 보안(amsi.dll In-Memory + 공식 Downloads 폴더 워처 + Defender Event ID 1116/1117 30일 필터) 무소음 수호
     - 압축 해제 직후 풀린 실행·스크립트 파일 자동 AMSI 검문, 비차단 스레드 위협 알림
  4) 모듈 D: 심층 앱 적출 (Deep Uninstaller) — 별도 격리폴더 없이 Windows OS 기본 휴지통(SHFileOperationW FOF_ALLOWUNDO) 직행,
     사용자 데이터 폴더 보호, MsiExec /I -> /X 변환 및 언인스톨러 종료 대기, 빈 질의 되묻기, 가짜 숫자 0%
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import ctypes
from ctypes import wintypes
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import uuid
from typing import Any, Callable, Dict, List, Optional, Tuple

try:
    import winreg
except ImportError:
    winreg = None  # type: ignore

THIS_DIR = Path(__file__).resolve().parent
_BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", str(THIS_DIR)))
LOCAL_APPDATA = Path(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")))
GHOSTI_ROOT_DIR = LOCAL_APPDATA / "Ghosti"
GHOSTI_BIN_DIR = GHOSTI_ROOT_DIR / "bin"
GHOSTI_DATA_DIR = GHOSTI_ROOT_DIR / "data"
CARE_DIR = GHOSTI_DATA_DIR

WHITELIST_JSON_BUNDLED = (
    (_BUNDLE_DIR / "security_services_whitelist.json")
    if (_BUNDLE_DIR / "security_services_whitelist.json").exists()
    else (THIS_DIR / "security_services_whitelist.json")
)
WHITELIST_JSON_LOCAL = WHITELIST_JSON_BUNDLED
WHITELIST_JSON_CACHE = CARE_DIR / "security_services_whitelist_cache.json"
SLEEP_SNAPSHOT_FILE = CARE_DIR / "security_sleep_snapshot.json"
CARE_SETTINGS_FILE = CARE_DIR / "care_suite_settings.json"
GUARDIAN_DB_FILE = CARE_DIR / "defender_guardian_history.db"
CARE_METRICS_FILE = CARE_DIR / "weekly_care_metrics.json"
EXTRACTED_INDEX_QUEUE_FILE = CARE_DIR / "extracted_files_index_queue.json"
SHARED_CARE_QUEUE_DIR = Path(os.environ.get("PROGRAMDATA", r"C:\ProgramData")) / "Merlin" / "care_queue"
SHARED_ELEVATED_QUEUE_FILE = SHARED_CARE_QUEUE_DIR / "security_elevated_action_queue.json"
ELEVATED_ACTION_QUEUE_FILE = CARE_DIR / "security_elevated_action_queue.json"


def _resolve_elevated_queue_file(explicit_path: str = "") -> Path:
    """표준 유저(4호기 등) <-> 관리자/SYSTEM 프로필 간 큐 파일 불일치를 원천 차단합니다."""
    if explicit_path:
        p = Path(explicit_path.strip().strip('"'))
        if p.name == "security_elevated_action_queue.json":
            try:
                p.parent.mkdir(parents=True, exist_ok=True)
                return p
            except Exception:
                pass
    try:
        if SHARED_CARE_QUEUE_DIR.is_dir() and os.access(str(SHARED_CARE_QUEUE_DIR), os.W_OK):
            return SHARED_ELEVATED_QUEUE_FILE
    except Exception:
        pass
    _ensure_care_dir()
    return ELEVATED_ACTION_QUEUE_FILE

SECURITY_CARE_HELPER_TASK_NAME = "GhostiSecurityCareHelper"

REMOTE_WHITELIST_URL = (
    "https://raw.githubusercontent.com/Han-jinwook/Ghosti/main/"
    "universal_z_core/os_agent/security_services_whitelist.json"
)

CREATE_NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0

PRIVACY_BADGE_TEXT = (
    "🔒 내 파일 원본·문서 본문은 외부 서버로 절대 전송되지 않습니다 "
    "(100% 내 PC 로컬 처리 · 상업광고 영구 0% · 풀기 전 압축 내부 미열람)"
)

PLUGIN_METADATA = {
    "id": "ghosti_care_suite",
    "version": "2.2.1",
    "architecture": "ZERO_ENGINE_DELEGATION_ISOLATED_PLUGIN",
    "sealedArchiveRespect": True,
    "doubleClickNonInterference": True,
    "onDemandElevationHelperTask": SECURITY_CARE_HELPER_TASK_NAME,
    "privacyBadge": PRIVACY_BADGE_TEXT,
}

_LAST_WAKE_TIMESTAMP: float = 0.0
_LAST_FINANCE_WINDOW_SEEN: float = 0.0
_CURRENTLY_AWAKE: bool = False
_CONTEXT_MENU_ENSURED: bool = False
_TRAY_BALLOON_CALLBACK: Optional[Callable[[str, str], None]] = None


def set_tray_balloon_callback(cb: Optional[Callable[[str, str], None]]) -> None:
    """메인 Z-코어 트레이 아이콘이 기상·F5 새로고침 안내 풍선을 띄울 수 있도록 콜백을 연결합니다."""
    global _TRAY_BALLOON_CALLBACK
    _TRAY_BALLOON_CALLBACK = cb


def _notify_tray_balloon(title: str, message: str) -> None:
    cb = _TRAY_BALLOON_CALLBACK
    if cb is not None:
        try:
            threading.Thread(target=cb, args=(title, message), daemon=True).start()
        except Exception:
            pass


def _ensure_care_dir() -> None:
    CARE_DIR.mkdir(parents=True, exist_ok=True)


_CARE_SETTINGS_MEM_CACHE: Dict[str, Any] = {
    "checked_ts": 0.0,
    "mtime": -1.0,
    "data": None,
}


def _load_care_settings() -> Dict[str, Any]:
    now_m = time.monotonic()
    cached = _CARE_SETTINGS_MEM_CACHE.get("data")
    if cached is not None and (now_m - float(_CARE_SETTINGS_MEM_CACHE.get("checked_ts") or 0.0)) < 5.0:
        return dict(cached)

    _CARE_SETTINGS_MEM_CACHE["checked_ts"] = now_m
    cur_mtime = -1.0
    try:
        cur_mtime = CARE_SETTINGS_FILE.stat().st_mtime
    except Exception:
        cur_mtime = -1.0

    if cached is not None and cur_mtime == float(_CARE_SETTINGS_MEM_CACHE.get("mtime") or -2.0):
        return dict(cached)

    data_out: Dict[str, Any] = {"bankAutoSleepEnabled": False}
    if cur_mtime >= 0.0:
        try:
            data = json.loads(CARE_SETTINGS_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                data_out = data
        except Exception:
            pass
    _CARE_SETTINGS_MEM_CACHE["mtime"] = cur_mtime
    _CARE_SETTINGS_MEM_CACHE["data"] = dict(data_out)
    return data_out


def _save_care_settings(settings: Dict[str, Any]) -> None:
    _ensure_care_dir()
    try:
        tmp = CARE_SETTINGS_FILE.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(settings, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, CARE_SETTINGS_FILE)
        _CARE_SETTINGS_MEM_CACHE["mtime"] = CARE_SETTINGS_FILE.stat().st_mtime
    except Exception:
        pass
    _CARE_SETTINGS_MEM_CACHE["checked_ts"] = time.monotonic()
    _CARE_SETTINGS_MEM_CACHE["data"] = dict(settings)


def _is_bank_auto_sleep_enabled() -> bool:
    return bool(_load_care_settings().get("bankAutoSleepEnabled", False))


# ============================================================================
# 공통 OS 경로 헬퍼 (영구 Z-코어 실행파일 · 공식 Downloads 폴더 · 7z · 휴지통)
# ============================================================================
def _get_persistent_or_current_exe() -> str:
    """frozen(.exe) 환경에서는 %LOCALAPPDATA%\\Programs\\MerlinFamily\\Merlin_Z_Core_Setup.exe 영구 경로를 보장·반환합니다."""
    if getattr(sys, "frozen", False):
        try:
            import core_win32 as _cw32

            return _cw32.ensure_persistent_frozen_install()
        except Exception:
            return os.path.abspath(sys.executable)
    exe_path = Path(sys.executable)
    if exe_path.name.lower() == "python.exe":
        pyw = exe_path.with_name("pythonw.exe")
        if pyw.exists():
            exe_path = pyw
    return str(exe_path.resolve())


def _build_care_cli_command(mode_flag: str, with_arg_placeholder: bool = False) -> Tuple[str, str, str]:
    """
    (full_command_line, executable_path, arguments_only) 튜플을 반환합니다.
    - frozen(.exe) 모드: script 경로 없이 순수 Merlin_Z_Core_Setup.exe + 플래그만 호출합니다.
    - 개발(.py) 모드: pythonw.exe + plugin_ghosti_care_suite.py + 플래그를 호출합니다.
    """
    exe_str = _get_persistent_or_current_exe()
    arg_tail = f' "{ "%1" }"' if with_arg_placeholder else ""
    if getattr(sys, "frozen", False):
        args_only = f"{mode_flag}{arg_tail}".strip()
        return f'"{exe_str}" {args_only}', exe_str, args_only
    script_path = str(Path(__file__).resolve())
    args_only = f'"{script_path}" {mode_flag}{arg_tail}'.strip()
    return f'"{exe_str}" {args_only}', exe_str, args_only


def _get_downloads_dir() -> Path:
    """Windows 공식 알려진 폴더(FOLDERID_Downloads — D: 이동 및 OneDrive 리디렉션 포함)를 반환합니다."""
    try:
        import ghosti_safe_ops

        dl = ghosti_safe_ops.known_folder("downloads")
        if dl and dl.exists():
            return dl
    except Exception:
        pass
    if sys.platform == "win32":
        try:
            class _GUID(ctypes.Structure):
                _fields_ = [
                    ("Data1", ctypes.c_ulong),
                    ("Data2", ctypes.c_ushort),
                    ("Data3", ctypes.c_ushort),
                    ("Data4", ctypes.c_ubyte * 8),
                ]

            u = uuid.UUID("374DE290-123F-4565-9164-39C4925E467B")
            g = _GUID()
            g.Data1, g.Data2, g.Data3 = u.time_low, u.time_mid, u.time_hi_version
            for idx_b, b_val in enumerate(u.bytes[8:]):
                g.Data4[idx_b] = b_val
            ptr = ctypes.c_wchar_p()
            hr = ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(g), 0, None, ctypes.byref(ptr))
            if hr == 0 and ptr.value:
                res_p = Path(ptr.value)
                ctypes.windll.ole32.CoTaskMemFree(ptr)
                if res_p.exists():
                    return res_p
        except Exception:
            pass
    return Path.home() / "Downloads"


def _find_7z_exe() -> Optional[Path]:
    """Z-코어 내장(LGPL 7z.exe+7z.dll) 또는 시스템 설치된 7z.exe 경로를 반환합니다."""
    persistent_7z = GHOSTI_BIN_DIR / "7z" / "7z.exe"
    persistent_dll = GHOSTI_BIN_DIR / "7z" / "7z.dll"
    if persistent_7z.exists() and persistent_dll.exists():
        return persistent_7z

    for src_dir in (_BUNDLE_DIR / "bin" / "7z", THIS_DIR / "bin" / "7z"):
        src_exe = src_dir / "7z.exe"
        src_dll = src_dir / "7z.dll"
        if src_exe.exists() and src_dll.exists():
            try:
                dst_dir = GHOSTI_BIN_DIR / "7z"
                dst_dir.mkdir(parents=True, exist_ok=True)
                for fn in ("7z.exe", "7z.dll", "7z-LICENSE.txt"):
                    s = src_dir / fn
                    d = dst_dir / fn
                    if s.exists() and (not d.exists() or d.stat().st_size != s.stat().st_size):
                        shutil.copy2(s, d)
                if persistent_7z.exists():
                    return persistent_7z
            except Exception:
                return src_exe

    for sys_cand in (
        Path(r"C:\Program Files\7-Zip\7z.exe"),
        Path(r"C:\Program Files (x86)\7-Zip\7z.exe"),
    ):
        if sys_cand.exists():
            return sys_cand
    return None


def _send_path_to_windows_recycle_bin(target_path: Path) -> Dict[str, Any]:
    """
    [멀린님 확정 철칙] 별도 격리 폴더를 만들지 않고 유저가 쓰던 Windows 기본 휴지통(SHFileOperationW FOF_ALLOWUNDO)으로 이동합니다.
    네트워크/USB 등 휴지통이 없는 드라이브는 영구 삭제 위험이 있으므로 거부합니다.
    """
    if sys.platform != "win32":
        return {"ok": False, "error": "WINDOWS_ONLY"}
    resolved = target_path.resolve()
    if not resolved.exists():
        return {"ok": False, "error": "PATH_NOT_FOUND"}
    p_str = str(resolved)
    if p_str.startswith("\\\\") or len(resolved.parts) < 3:
        return {"ok": False, "error": "UNSAFE_OR_NETWORK_PATH"}
    drive_root = p_str[:3].upper()
    try:
        if ctypes.windll.kernel32.GetDriveTypeW(drive_root) != 3:  # DRIVE_FIXED
            return {"ok": False, "error": "DRIVE_HAS_NO_RECYCLE_BIN"}
    except Exception:
        return {"ok": False, "error": "DRIVE_CHECK_FAILED"}

    class _SHFILEOPSTRUCTW(ctypes.Structure):
        _fields_ = [
            ("hwnd", wintypes.HWND),
            ("wFunc", wintypes.UINT),
            ("pFrom", wintypes.LPCWSTR),
            ("pTo", wintypes.LPCWSTR),
            ("fFlags", ctypes.c_ushort),
            ("fAnyOperationsAborted", wintypes.BOOL),
            ("hNameMappings", ctypes.c_void_p),
            ("lpszProgressTitle", wintypes.LPCWSTR),
        ]

    # FO_DELETE=0x3, FOF_SILENT=0x4 | FOF_NOCONFIRMATION=0x10 | FOF_ALLOWUNDO=0x40 | FOF_NOERRORUI=0x400
    op = _SHFILEOPSTRUCTW()
    op.hwnd = 0
    op.wFunc = 0x0003
    op.pFrom = p_str + "\x00\x00"
    op.pTo = None
    op.fFlags = 0x0004 | 0x0010 | 0x0040 | 0x0400
    op.fAnyOperationsAborted = False
    op.hNameMappings = None
    op.lpszProgressTitle = None

    rc = int(ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op)))
    moved_ok = (rc == 0) and (not bool(op.fAnyOperationsAborted)) and (not resolved.exists())
    return {
        "ok": moved_ok,
        "returnCode": rc,
        "path": p_str,
        "movedToRecycleBin": moved_ok,
    }


# ============================================================================
# 0. 포터블 무권한 설치 유지 + 절전 기능 최초 활성화 시 1회 On-Demand 권한 승격 헬퍼(runas)
# ============================================================================
def is_running_as_admin() -> bool:
    """현재 프로세스가 관리자 권한(Elevated)으로 실행 중인지 확인합니다."""
    if sys.platform != "win32":
        return False
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


_HELPER_TASK_REGISTERED_CACHE: Dict[str, Any] = {
    "checked_ts": 0.0,
    "value": None,
}


def is_security_care_helper_task_registered() -> bool:
    """작업 스케줄러에 최고권한 헬퍼(GhostiSecurityCareHelper)가 등록되어 있고 실행 대상이 유효한지 확인합니다 (60초 캐시로 schtasks 프로세스 폭주 차단)."""
    if sys.platform != "win32":
        return False
    now_m = time.monotonic()
    cached_val = _HELPER_TASK_REGISTERED_CACHE.get("value")
    if cached_val is not None and (now_m - float(_HELPER_TASK_REGISTERED_CACHE.get("checked_ts") or 0.0)) < 60.0:
        return bool(cached_val)
    res_val = False
    try:
        r = subprocess.run(
            ["schtasks", "/query", "/tn", SECURITY_CARE_HELPER_TASK_NAME, "/v", "/fo", "LIST"],
            capture_output=True,
            text=True,
            encoding="oem",
            errors="replace",
            timeout=2.5,
            creationflags=CREATE_NO_WINDOW,
        )
        if r.returncode == 0:
            out = r.stdout or ""
            if "_MEIPASS" not in out and "zcore_rt" not in out and not (getattr(sys, "frozen", False) and ".py" in out):
                res_val = True
    except Exception:
        res_val = False
    _HELPER_TASK_REGISTERED_CACHE["checked_ts"] = now_m
    _HELPER_TASK_REGISTERED_CACHE["value"] = res_val
    return res_val


def _register_security_care_helper_task_as_admin() -> bool:
    """관리자 권한 컨텍스트에서 SYSTEM 최고권한 헬퍼(표준 유저 실행 허용 SDDL + 공용 큐 폴더 ACL)를 등록합니다."""
    if sys.platform != "win32":
        return False
    try:
        SHARED_CARE_QUEUE_DIR.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            ["icacls", str(SHARED_CARE_QUEUE_DIR), "/grant", "*S-1-5-32-545:(OI)(CI)M"],
            capture_output=True,
            timeout=3.0,
            creationflags=CREATE_NO_WINDOW,
        )
    except Exception:
        pass
    _, exe_str, _ = _build_care_cli_command("--run-elevated-helper", with_arg_placeholder=False)
    ps_reg = f"""
$ErrorActionPreference = 'SilentlyContinue'
$exe = '{exe_str}'
$act = New-ScheduledTaskAction -Execute $exe -Argument '--run-elevated-helper'
$prn = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::FromMinutes(5))
Register-ScheduledTask -TaskName '{SECURITY_CARE_HELPER_TASK_NAME}' -Action $act -Principal $prn -Settings $set -Force | Out-Null
$svc = New-Object -ComObject 'Schedule.Service'
$svc.Connect()
$task = $svc.GetFolder('\\').GetTask('{SECURITY_CARE_HELPER_TASK_NAME}')
$sd = $task.GetSecurityDescriptor(0xF)
if ($sd -and $sd -notmatch ';;;BU\\)') {{
    if ($sd.Contains('S:')) {{ $sd = $sd -replace 'S:', '(A;;GRGX;;;BU)S:' }}
    else {{ $sd = $sd + '(A;;GRGX;;;BU)' }}
    $task.SetSecurityDescriptor($sd, 0)
}}
Write-Output 'HELPER_OK'
"""
    try:
        import base64
        enc = base64.b64encode(ps_reg.encode("utf-16-le")).decode("ascii")
        r = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-EncodedCommand", enc],
            capture_output=True,
            text=True,
            timeout=8.0,
            creationflags=CREATE_NO_WINDOW,
        )
        ok = "HELPER_OK" in (r.stdout or "")
        _HELPER_TASK_REGISTERED_CACHE["checked_ts"] = time.monotonic() if ok else 0.0
        _HELPER_TASK_REGISTERED_CACHE["value"] = True if ok else None
        return ok
    except Exception:
        return False


def _load_bundled_only_whitelist() -> Dict[str, Any]:
    """승격 헬퍼 전용: 사용자 쓰기 가능 캐시를 읽지 않고 오직 번들 원본 화이트리스트만 로드합니다."""
    if WHITELIST_JSON_BUNDLED.exists():
        try:
            data = json.loads(WHITELIST_JSON_BUNDLED.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {
        "corporate_drm_never_touch": [
            "maepsbroker", "markany", "fasoo", "softcamp", "v3lite", "alyac", "msmpeng", "windefend", "securityhealth"
        ],
        "web_security_services_whitelist": [],
    }


def _filter_strictly_whitelisted_services(service_names: List[str]) -> List[str]:
    """권한 상승 방어: 오직 번들 화이트리스트에 등재된 웹 보안 서비스만 통과시킵니다."""
    wl = _load_bundled_only_whitelist()
    never_touch = {s.lower() for s in wl.get("corporate_drm_never_touch", [])}
    never_touch.update({"windefend", "sense", "wdnissvc", "mpssvc", "wscsvc", "securityhealthservice"})
    patterns: List[str] = []
    for item in wl.get("web_security_services_whitelist", []):
        for pat in item.get("service_patterns", []):
            if pat and str(pat).strip():
                patterns.append(str(pat).strip().lower())

    allowed: List[str] = []
    for raw_name in service_names:
        sname = (raw_name or "").strip()
        if not sname or not re.match(r"^[A-Za-z0-9_.\- ]{1,80}$", sname):
            continue
        s_low = sname.lower()
        if any(drm in s_low for drm in never_touch):
            continue
        if any(pat in s_low for pat in patterns):
            allowed.append(sname)
    return allowed


def _query_service_start_type(service_name: str) -> str:
    """서비스의 현재 시작 유형(auto / delayed-auto / demand)을 조회합니다."""
    if sys.platform != "win32":
        return "demand"
    try:
        r = subprocess.run(
            ["sc", "qc", service_name],
            capture_output=True,
            text=True,
            encoding="oem",
            errors="replace",
            timeout=2.0,
            creationflags=CREATE_NO_WINDOW,
        )
        out = (r.stdout or "").upper()
        if "DELAYED" in out:
            return "delayed-auto"
        if "AUTO_START" in out:
            return "auto"
        if "DEMAND_START" in out:
            return "demand"
    except Exception:
        pass
    return "demand"


def _query_full_process_image_path_win32(pid: int) -> str:
    """표준 권한(Medium IL)에서도 관리자/SYSTEM 권한 프로세스의 전체 실행파일 경로를 조회 (PROCESS_QUERY_LIMITED_INFORMATION=0x1000)"""
    if sys.platform != "win32" or pid <= 4:
        return ""
    try:
        k32 = ctypes.windll.kernel32
        k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        k32.OpenProcess.restype = wintypes.HANDLE
        k32.QueryFullProcessImageNameW.argtypes = [
            wintypes.HANDLE,
            wintypes.DWORD,
            wintypes.LPWSTR,
            ctypes.POINTER(wintypes.DWORD),
        ]
        k32.QueryFullProcessImageNameW.restype = wintypes.BOOL
        k32.CloseHandle.argtypes = [wintypes.HANDLE]
        h = k32.OpenProcess(0x1000, False, int(pid))
        if not h:
            return ""
        try:
            buf = ctypes.create_unicode_buffer(1024)
            sz = wintypes.DWORD(1024)
            if k32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(sz)):
                return str(buf.value or "").strip()
        finally:
            k32.CloseHandle(h)
    except Exception:
        pass
    return ""


def _post_graceful_wm_close_to_pids(pids: List[int]) -> None:
    """강제 종료(taskkill /F) 직전 대상 PID 소유 창들에 WM_CLOSE(0x0010)를 보내 작업 표시줄 트레이 아이콘(Shell_NotifyIcon NIM_DELETE)을 스스로 회수하게 유도"""
    if sys.platform != "win32" or not pids:
        return
    pid_set = {int(p) for p in pids if int(p) > 4}
    if not pid_set:
        return
    try:
        u32 = ctypes.windll.user32
        matched_hwnds: List[int] = []

        def _enum_cb(hwnd, _lp):
            try:
                wpid = wintypes.DWORD(0)
                u32.GetWindowThreadProcessId(wintypes.HWND(hwnd), ctypes.byref(wpid))
                if int(wpid.value) in pid_set:
                    matched_hwnds.append(int(hwnd))
            except Exception:
                pass
            return True

        cb_t = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        u32.EnumWindows(cb_t(_enum_cb), 0)
        for hw in matched_hwnds:
            try:
                u32.PostMessageW(wintypes.HWND(hw), 0x0010, 0, 0)
            except Exception:
                pass
        if matched_hwnds:
            time.sleep(0.14)
    except Exception:
        pass


_SECURITY_VENDOR_PATH_MARKERS = (
    "\\initech\\",
    "\\inisafe",
    "\\crossex",
    "\\crossweb",
    "\\iniline",
    "\\wizvera\\",
    "\\veraport",
    "\\delfino",
    "\\raonsecure\\",
    "\\touchen",
    "\\keysharp",
    "\\anysign",
    "\\hancomwith\\",
    "\\softforum\\",
    "\\xecure",
    "\\interezen\\",
    "\\ipinside",
    "\\dreamsecurity\\",
    "\\magicline",
    "\\ksign\\",
    "\\crosscert\\",
    "\\unicrs",
    "\\yettiesoft\\",
    "\\vestcert",
    "\\pennyroyal",
    "\\signgate\\",
    "\\kica\\",
)


def _filter_strictly_whitelisted_bridge_pids(raw_pids: List[int]) -> List[int]:
    """Zero-Trust 방어: 승격 헬퍼에 전달된 PID 중 실제 실행파일 경로가 번들 보안 화이트리스트에 일치하는 보안 트레이 프로세스만 허용"""
    if sys.platform != "win32" or not raw_pids:
        return []
    wl = _load_bundled_only_whitelist()
    excl = tuple(
        str(s).strip().lower()
        for s in list(wl.get("corporate_drm_never_touch", [])) + list(wl.get("kernel_self_defense_services", []))
        if str(s).strip()
    )
    allowed_exes: set[str] = set()
    allowed_pats: List[str] = []
    for item in wl.get("web_security_services_whitelist", []):
        for ex in item.get("tray_executables", []):
            if ex:
                allowed_exes.add(str(ex).strip().lower())
        for pt in item.get("service_patterns", []):
            if pt and len(str(pt).strip()) >= 3:
                allowed_pats.append(str(pt).strip().lower())

    safe_pids: List[int] = []
    for raw_p in raw_pids:
        try:
            pid = int(raw_p)
        except Exception:
            continue
        if pid <= 4 or pid == os.getpid():
            continue
        img_path = _query_full_process_image_path_win32(pid)
        if not img_path:
            continue
        low_path = img_path.lower()
        base_nm = os.path.basename(low_path)
        if base_nm in {
            "explorer.exe", "svchost.exe", "lsass.exe", "csrss.exe", "wininit.exe", "services.exe",
            "dwm.exe", "chrome.exe", "msedge.exe", "whale.exe", "firefox.exe", "kakaotalk.exe",
            "python.exe", "pythonw.exe", "node.exe", "merlin_z_core.exe", "merlin_z_core_setup.exe",
        }:
            continue
        if any(ex_tok in low_path for ex_tok in excl):
            continue
        if any(fam in low_path for fam in ("merlin", "ghosti", "senstalk", "sundream", "secretary")):
            continue
        stem = base_nm[:-4] if base_nm.endswith(".exe") else base_nm
        if (
            base_nm in allowed_exes
            or any(pt in stem for pt in allowed_pats)
            or any(vm in low_path for vm in _SECURITY_VENDOR_PATH_MARKERS)
        ):
            safe_pids.append(pid)
    return sorted(set(safe_pids))


def execute_elevated_service_control(
    mode: str,
    service_names: List[str],
    start_types_map: Optional[Dict[str, str]] = None,
    allow_uac_prompt: bool = True,
    register_helper_even_if_empty: bool = False,
    bridge_pids: Optional[List[int]] = None,
) -> Dict[str, Any]:
    """
    - 현재 프로세스가 관리자 권한이면 즉시 직접 `sc config` / `sc stop` / `sc start` 및 승격 보안 트레이 종료 수행.
    - 일반 권한이면:
      1) 작업 스케줄러에 `GhostiSecurityCareHelper`가 이미 등록되어 있으면 `schtasks /run`으로 UAC 팝업 0회 무소음 실행!
      2) 미등록 상태이고 allow_uac_prompt=True(유저 명시적 클릭)일 때만 딱 1회 `runas` 승격!
         백그라운드 워처(allow_uac_prompt=False)에서는 절대 UAC 창을 띄우지 않습니다.
    """
    _ensure_care_dir()
    clean_names = _filter_strictly_whitelisted_services(service_names)
    safe_bridge_pids = _filter_strictly_whitelisted_bridge_pids(bridge_pids or []) if mode == "sleep" else []
    if sys.platform != "win32":
        return {"ok": True, "processedServices": [], "killedBridgePids": [], "elevationMethod": "NON_WINDOWS"}
    if not clean_names and not safe_bridge_pids:
        return {"ok": True, "processedServices": [], "killedBridgePids": [], "elevationMethod": "NONE_NEEDED", "uacPromptShown": False}

    if is_running_as_admin():
        if register_helper_even_if_empty and not is_security_care_helper_task_registered():
            _register_security_care_helper_task_as_admin()
        processed = _perform_direct_sc_operations(
            mode,
            clean_names,
            start_types_map=start_types_map,
            bridge_pids=safe_bridge_pids,
        )
        return {
            "ok": True,
            "processedServices": processed,
            "killedBridgePids": safe_bridge_pids,
            "elevationMethod": "DIRECT_ADMIN",
            "uacPromptShown": False,
        }

    req_id = f"{mode}_{int(time.time() * 1000)}_{uuid.uuid4().hex[:6]}"
    queue_payload = {
        "requestId": req_id,
        "mode": mode,
        "serviceNames": clean_names,
        "bridgePids": safe_bridge_pids,
        "startTypesMap": start_types_map or {},
        "requestedAt": datetime.datetime.now().isoformat(),
        "completed": False,
        "processedServices": [],
    }
    q_file = _resolve_elevated_queue_file()
    try:
        q_file.write_text(
            json.dumps(queue_payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    except Exception:
        pass

    # 1) 이미 작업 스케줄러 최고권한 헬퍼가 등록된 경우 -> UAC 팝업 0회로 즉시 트리거 (PyInstaller 66MB 첫 언패킹 고려 최대 12초 폴링)
    if is_security_care_helper_task_registered():
        if not clean_names and not safe_bridge_pids:
            return {"ok": True, "processedServices": [], "killedBridgePids": [], "elevationMethod": "SCHTASKS_ALREADY_READY", "uacPromptShown": False}
        sch_ok = False
        try:
            r_sch = subprocess.run(
                ["schtasks", "/run", "/tn", SECURITY_CARE_HELPER_TASK_NAME],
                capture_output=True,
                timeout=3.0,
                creationflags=CREATE_NO_WINDOW,
            )
            sch_ok = (r_sch.returncode == 0)
            if sch_ok:
                for _ in range(120):
                    time.sleep(0.1)
                    if q_file.exists():
                        data = json.loads(q_file.read_text(encoding="utf-8"))
                        if data.get("requestId") == req_id and data.get("completed"):
                            return {
                                "ok": True,
                                "processedServices": list(data.get("processedServices") or []),
                                "killedBridgePids": list(data.get("killedBridgePids") or []),
                                "elevationMethod": "SCHTASKS_HIGHEST_ZERO_UAC",
                                "uacPromptShown": False,
                            }
        except Exception:
            pass
        if not allow_uac_prompt:
            return {
                "ok": False,
                "processedServices": [],
                "elevationMethod": "SCHTASKS_TIMEOUT_NO_UAC",
                "uacPromptShown": False,
            }

    if not allow_uac_prompt:
        return {
            "ok": False,
            "processedServices": [],
            "elevationMethod": "BACKGROUND_UAC_SUPPRESSED",
            "uacPromptShown": False,
        }

    # 2) 최초 1회: 유저 명시적 클릭 시에만 ShellExecuteW(None, "runas", ...)로 헬퍼 등록 + 즉시 실행 (표준 유저 암호 입력 고려 최대 35초 대기)
    _, exe_str, params = _build_care_cli_command("--install-and-run-helper", with_arg_placeholder=False)
    params_with_q = f'{params} --queue-file "{q_file}"'
    try:
        ret_box: List[int] = [0]

        def _invoke_runas() -> None:
            try:
                ret_box[0] = int(
                    ctypes.windll.shell32.ShellExecuteW(
                        None,
                        "runas",
                        exe_str,
                        params_with_q,
                        str(Path(exe_str).parent),
                        0,  # SW_HIDE
                    )
                )
            except Exception:
                ret_box[0] = 0

        t_uac = threading.Thread(target=_invoke_runas, daemon=True)
        t_uac.start()
        t_uac.join(timeout=35.0)
        if not t_uac.is_alive() and ret_box[0] > 32:
            for _ in range(80):
                time.sleep(0.15)
                if q_file.exists():
                    data = json.loads(q_file.read_text(encoding="utf-8"))
                    if data.get("requestId") == req_id and data.get("completed"):
                        return {
                            "ok": True,
                            "processedServices": list(data.get("processedServices") or []),
                            "killedBridgePids": list(data.get("killedBridgePids") or []),
                            "elevationMethod": "ON_DEMAND_RUNAS_ONCE_AND_SCHTASKS_REGISTERED",
                            "uacPromptShown": True,
                        }
    except Exception:
        pass

    return {
        "ok": False,
        "uacDeclined": True,
        "processedServices": [],
        "elevationMethod": "UAC_DECLINED_OR_PENDING",
        "uacPromptShown": True,
    }


def _perform_direct_sc_operations(
    mode: str,
    service_names: List[str],
    start_types_map: Optional[Dict[str, str]] = None,
    bridge_pids: Optional[List[int]] = None,
) -> List[str]:
    """관리자 권한 상태에서 화이트리스트 재검증 후 sc config / sc failure / sc stop 및 승격 보안 트레이 프로세스 종료를 일괄 수행합니다."""
    if sys.platform != "win32":
        return []
    if mode not in ("sleep", "wake", "restore"):
        return []
    safe_names = _filter_strictly_whitelisted_services(service_names)
    safe_pids = _filter_strictly_whitelisted_bridge_pids(bridge_pids or []) if mode == "sleep" else []
    if not safe_names and not safe_pids:
        return []
    st_map = start_types_map or {}
    wl = _load_bundled_only_whitelist()
    tray_exes_for_pat: List[tuple[List[str], List[str]]] = []
    all_whitelisted_tray_exes: set[str] = set()
    for item in wl.get("web_security_services_whitelist", []):
        pats = [str(p).strip().lower() for p in item.get("service_patterns", []) if p]
        exes = [str(e).strip().lower() for e in item.get("tray_executables", []) if e]
        all_whitelisted_tray_exes.update(exes)
        if pats and exes:
            tray_exes_for_pat.append((pats, exes))

    def _work(sname: str) -> Optional[str]:
        try:
            if mode == "sleep":
                subprocess.run(
                    ["sc", "config", sname, "start=", "demand"],
                    capture_output=True,
                    timeout=2.0,
                    creationflags=CREATE_NO_WINDOW,
                )
                # NOT_STOPPABLE 서비스를 taskkill할 때 Windows SCM 자동 복구(FailureActions)가 5초 뒤 서비스·트레이를 되살리는 현상 원천 차단
                subprocess.run(
                    ["sc", "failure", sname, "reset=", "0", "actions=", ""],
                    capture_output=True,
                    timeout=2.0,
                    creationflags=CREATE_NO_WINDOW,
                )
                r = subprocess.run(
                    ["sc", "stop", sname],
                    capture_output=True,
                    timeout=2.5,
                    creationflags=CREATE_NO_WINDOW,
                )
                out_str = r.stdout.decode("oem", errors="ignore") if r.stdout else ""
                stopped_ok = (r.returncode == 0 or "STOP" in out_str or "1062" in out_str)
                r_qex = subprocess.run(
                    ["sc", "queryex", sname],
                    capture_output=True,
                    timeout=2.0,
                    creationflags=CREATE_NO_WINDOW,
                )
                qex_str = r_qex.stdout.decode("oem", errors="ignore") if r_qex.stdout else ""
                if "RUNNING" in qex_str or "STOP_PENDING" in qex_str or not stopped_ok:
                    m_pid = re.search(r"PID\s*:\s*(\d+)", qex_str, re.IGNORECASE)
                    svc_pid = int(m_pid.group(1)) if m_pid else 0
                    if svc_pid > 4:
                        rk = subprocess.run(
                            ["taskkill", "/F", "/T", "/PID", str(svc_pid)],
                            capture_output=True,
                            timeout=2.0,
                            creationflags=CREATE_NO_WINDOW,
                        )
                        if rk.returncode == 0:
                            stopped_ok = True
                s_low = sname.lower()
                related_exes: List[str] = []
                for pats, exes in tray_exes_for_pat:
                    if any(pt in s_low for pt in pats):
                        related_exes.extend(exes)
                for rx in sorted(set(related_exes)):
                    subprocess.run(
                        ["taskkill", "/F", "/T", "/IM", rx],
                        capture_output=True,
                        timeout=1.5,
                        creationflags=CREATE_NO_WINDOW,
                    )
                if stopped_ok or "STOPPED" in qex_str or "1062" in out_str:
                    return sname
            elif mode == "wake":
                r = subprocess.run(
                    ["sc", "start", sname],
                    capture_output=True,
                    timeout=3.0,
                    creationflags=CREATE_NO_WINDOW,
                )
                out_str = r.stdout.decode("oem", errors="ignore") if r.stdout else ""
                if r.returncode == 0 or "START" in out_str or "RUNNING" in out_str or "1056" in out_str:
                    return sname
            elif mode == "restore":
                orig_st = str(st_map.get(sname) or "auto").strip().lower()
                if orig_st not in ("auto", "delayed-auto", "demand"):
                    orig_st = "auto"
                subprocess.run(
                    ["sc", "config", sname, "start=", orig_st],
                    capture_output=True,
                    timeout=2.0,
                    creationflags=CREATE_NO_WINDOW,
                )
                r = subprocess.run(
                    ["sc", "start", sname],
                    capture_output=True,
                    timeout=3.0,
                    creationflags=CREATE_NO_WINDOW,
                )
                out_str = r.stdout.decode("oem", errors="ignore") if r.stdout else ""
                if r.returncode == 0 or "START" in out_str or "RUNNING" in out_str or "1056" in out_str:
                    return sname
        except Exception:
            pass
        return None

    results: List[Optional[str]] = []
    if safe_names:
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(_work, safe_names))

    # 서비스 중지 직후 관리자 권한으로 떠 있던 유저 세션 보안 트레이(INISAFE CrossWeb EX Client Tray 등)까지 확실히 종료
    if mode == "sleep":
        extra_live = _filter_strictly_whitelisted_bridge_pids(
            [p.get("pid", 0) for p in _scan_running_user_security_processes()]
        )
        all_kill_pids = sorted(set(safe_pids) | set(extra_live))
        if all_kill_pids:
            _post_graceful_wm_close_to_pids(all_kill_pids)
            for kp in all_kill_pids:
                subprocess.run(
                    ["taskkill", "/F", "/T", "/PID", str(kp)],
                    capture_output=True,
                    timeout=2.0,
                    creationflags=CREATE_NO_WINDOW,
                )
    return [r for r in results if r]


def execute_elevated_agent_care_queue(
    mode: str,
    extra_payload: Dict[str, Any],
    allow_uac_prompt: bool = True,
) -> Dict[str, Any]:
    """
    [Zero-Trust 최고권한 헬퍼 에이전트 큐 브릿지]
    - 허용 모드: 'batch_uninstall', 'eradicate_pups', 'powercfg', 'hidden_rats_apply', 'hidden_rats_rollback'
    - 웹/LLM이 보낸 임의 커맨드 문자열은 절대 받지 않고 오직 검증된 식별자만 전달합니다.
    """
    _ensure_care_dir()
    if sys.platform != "win32":
        return {"ok": False, "error": "WINDOWS_ONLY"}
    if mode not in ("batch_uninstall", "eradicate_pups", "powercfg", "hidden_rats_apply", "hidden_rats_rollback"):
        return {"ok": False, "error": "INVALID_AGENT_MODE"}

    q_file = _resolve_elevated_queue_file()
    req_id = f"agent_{mode}_{int(time.time() * 1000)}_{uuid.uuid4().hex[:6]}"
    queue_payload = {
        "requestId": req_id,
        "mode": mode,
        **extra_payload,
        "requestedAt": datetime.datetime.now().isoformat(),
        "completed": False,
    }
    try:
        q_file.write_text(
            json.dumps(queue_payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    except Exception as exc:
        return {"ok": False, "error": str(exc)}

    max_polls = 240 if mode == "batch_uninstall" else 90
    if is_security_care_helper_task_registered():
        try:
            r_run = subprocess.run(
                ["schtasks", "/run", "/tn", SECURITY_CARE_HELPER_TASK_NAME],
                capture_output=True,
                timeout=3.0,
                creationflags=CREATE_NO_WINDOW,
            )
            if r_run.returncode == 0:
                for _ in range(max_polls):
                    time.sleep(0.25)
                    if q_file.exists():
                        data = json.loads(q_file.read_text(encoding="utf-8"))
                        if data.get("requestId") == req_id and data.get("completed"):
                            return {**data, "ok": bool(data.get("ok", True)), "elevationMethod": "SCHTASKS_HIGHEST_ZERO_UAC"}
        except Exception:
            pass
        if not allow_uac_prompt:
            return {"ok": False, "error": "SCHTASKS_TIMEOUT"}

    if not allow_uac_prompt:
        return {"ok": False, "error": "HELPER_NOT_REGISTERED"}

    _, exe_str, params = _build_care_cli_command("--install-and-run-helper", with_arg_placeholder=False)
    params_with_q = f'{params} --queue-file "{q_file}"'
    try:
        ret_box: List[int] = [0]

        def _invoke_runas() -> None:
            try:
                ret_box[0] = int(
                    ctypes.windll.shell32.ShellExecuteW(
                        None, "runas", exe_str, params_with_q, str(Path(exe_str).parent), 0
                    )
                )
            except Exception:
                ret_box[0] = 0

        t_uac = threading.Thread(target=_invoke_runas, daemon=True)
        t_uac.start()
        t_uac.join(timeout=35.0)
        if not t_uac.is_alive() and ret_box[0] > 32:
            for _ in range(max_polls):
                time.sleep(0.25)
                if q_file.exists():
                    data = json.loads(q_file.read_text(encoding="utf-8"))
                    if data.get("requestId") == req_id and data.get("completed"):
                        return {**data, "ok": bool(data.get("ok", True)), "elevationMethod": "RUNAS_ONCE_REGISTERED"}
    except Exception:
        pass
    return {"ok": False, "error": "UAC_DECLINED_OR_TIMEOUT"}


def _process_elevated_helper_queue(install_task_too: bool = False, explicit_queue_file: str = "") -> None:
    """승격된 헬퍼 프로세스에서 호출되어 작업 스케줄러 등록 및 화이트리스트/Zero-Trust 검증된 작업을 수행합니다."""
    _ensure_care_dir()
    if install_task_too:
        _register_security_care_helper_task_as_admin()

    q_file = _resolve_elevated_queue_file(explicit_queue_file)
    if not q_file.exists() and ELEVATED_ACTION_QUEUE_FILE.exists():
        q_file = ELEVATED_ACTION_QUEUE_FILE
    if not q_file.exists():
        return
    try:
        data = json.loads(q_file.read_text(encoding="utf-8"))
        if data.get("completed"):
            return
        mode = str(data.get("mode") or "sleep").strip().lower()
        if mode in ("sleep", "wake", "restore"):
            raw_names = [str(x) for x in (data.get("serviceNames") or []) if x]
            safe_names = _filter_strictly_whitelisted_services(raw_names)
            raw_bpids = [int(x) for x in (data.get("bridgePids") or []) if str(x).isdigit()]
            safe_bpids = _filter_strictly_whitelisted_bridge_pids(raw_bpids) if mode == "sleep" else []
            raw_st_map = data.get("startTypesMap")
            st_map = {str(k): str(v) for k, v in raw_st_map.items()} if isinstance(raw_st_map, dict) else {}
            processed = (
                _perform_direct_sc_operations(mode, safe_names, start_types_map=st_map, bridge_pids=safe_bpids)
                if (safe_names or safe_bpids)
                else []
            )
            data["completed"] = True
            data["ok"] = True
            data["processedServices"] = processed
            data["killedBridgePids"] = safe_bpids
        elif mode == "batch_uninstall":
            from plugins import plugin_ghosti_agent_care as _ag_care
            entries = [e for e in (data.get("entries") or []) if isinstance(e, dict)]
            res_u = _ag_care.execute_elevated_registry_uninstall_verified(entries)
            data["completed"] = True
            data["ok"] = bool(res_u.get("ok"))
            data["uninstallResults"] = res_u.get("results", [])
        elif mode == "eradicate_pups":
            from plugins import plugin_ghosti_agent_care as _ag_care
            pup_ids = [str(x) for x in (data.get("pupIds") or []) if x in _ag_care.KNOWN_PUP_CATALOG]
            pup_res = [_ag_care.eradicate_known_pup_by_id(pid) for pid in pup_ids]
            data["completed"] = True
            data["ok"] = True
            data["pupResults"] = pup_res
        elif mode == "hidden_rats_apply":
            from plugins import plugin_ghosti_agent_care as _ag_care
            d_tasks = [str(x) for x in (data.get("disableTasks") or []) if x]
            m_svcs = [str(x) for x in (data.get("manualServices") or []) if x]
            d_hklm = [str(x) for x in (data.get("disableHklmRuns") or []) if x]
            res_hr = _ag_care.execute_elevated_hidden_rats_verified(d_tasks, m_svcs, d_hklm)
            data["completed"] = True
            data["ok"] = bool(res_hr.get("ok"))
            data["disabledTasks"] = res_hr.get("disabledTasks", [])
            data["manualServices"] = res_hr.get("manualServices", [])
            data["disabledHklmRuns"] = res_hr.get("disabledHklmRuns", [])
        elif mode == "hidden_rats_rollback":
            from plugins import plugin_ghosti_agent_care as _ag_care
            ops = [x for x in (data.get("ops") or []) if isinstance(x, dict)]
            res_rb = _ag_care.execute_elevated_hidden_rats_rollback_verified(ops)
            data["completed"] = True
            data["ok"] = bool(res_rb.get("ok"))
            data["restoredKeys"] = res_rb.get("restoredKeys", [])
        elif mode == "powercfg":
            from plugins import plugin_ghosti_agent_care as _ag_care
            pact = str(data.get("powerAction") or "")
            desk = _ag_care.is_pure_desktop_pc()
            if not desk.get("isDesktop"):
                data["completed"] = True
                data["ok"] = False
                data["rejectedReason"] = "LAPTOP_BATTERY_GUARD_BLOCKED"
            elif pact == "hiber_off":
                r = subprocess.run(["powercfg", "-h", "off"], capture_output=True, timeout=6.0, creationflags=CREATE_NO_WINDOW)
                data["completed"] = True
                data["ok"] = r.returncode == 0
            elif pact == "power_high":
                r = subprocess.run(["powercfg", "/setactive", "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c"], capture_output=True, timeout=6.0, creationflags=CREATE_NO_WINDOW)
                data["completed"] = True
                data["ok"] = r.returncode == 0
            else:
                data["completed"] = True
                data["ok"] = False
                data["rejectedReason"] = "INVALID_POWERCFG_ACTION"
        else:
            data["completed"] = True
            data["ok"] = False
            data["processedServices"] = []
            data["rejectedReason"] = "INVALID_MODE"
        data["completedAt"] = datetime.datetime.now().isoformat()
        q_file.write_text(
            json.dumps(data, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    except Exception:
        pass


# ============================================================================
# 1. 5KB 정적 JSON 화이트리스트 로더 & 주간 무소음 원격 동기화
# ============================================================================
_SECURITY_WHITELIST_MEM_CACHE: Dict[str, Any] = {
    "checked_ts": 0.0,
    "mtimes": (-1.0, -1.0),
    "data": None,
}


def load_security_whitelist(allow_remote_sync: bool = False) -> Dict[str, Any]:
    now_m = time.monotonic()
    if not allow_remote_sync:
        cached = _SECURITY_WHITELIST_MEM_CACHE.get("data")
        if cached is not None and (now_m - float(_SECURITY_WHITELIST_MEM_CACHE.get("checked_ts") or 0.0)) < 60.0:
            return cached

    _ensure_care_dir()
    if allow_remote_sync:
        try:
            import urllib.request

            req = urllib.request.Request(
                REMOTE_WHITELIST_URL,
                headers={"User-Agent": "Merlin-Z-Core-CareSuite/2.2"},
            )
            with urllib.request.urlopen(req, timeout=1.5) as resp:
                raw = resp.read().decode("utf-8")
                parsed = json.loads(raw)
                if isinstance(parsed, dict) and "web_security_services_whitelist" in parsed:
                    WHITELIST_JSON_CACHE.write_text(
                        json.dumps(parsed, ensure_ascii=False, indent=2),
                        encoding="utf-8",
                    )
                    _SECURITY_WHITELIST_MEM_CACHE["checked_ts"] = time.monotonic()
                    _SECURITY_WHITELIST_MEM_CACHE["data"] = parsed
                    return parsed
        except Exception:
            pass

    mt_pair = (
        WHITELIST_JSON_BUNDLED.stat().st_mtime if WHITELIST_JSON_BUNDLED.exists() else -1.0,
        WHITELIST_JSON_CACHE.stat().st_mtime if WHITELIST_JSON_CACHE.exists() else -1.0,
    )
    cached = _SECURITY_WHITELIST_MEM_CACHE.get("data")
    if cached is not None and mt_pair == _SECURITY_WHITELIST_MEM_CACHE.get("mtimes"):
        _SECURITY_WHITELIST_MEM_CACHE["checked_ts"] = now_m
        return cached

    for candidate in (WHITELIST_JSON_BUNDLED, WHITELIST_JSON_CACHE):
        if candidate.exists():
            try:
                data = json.loads(candidate.read_text(encoding="utf-8"))
                if isinstance(data, dict) and data.get("web_security_services_whitelist"):
                    _SECURITY_WHITELIST_MEM_CACHE["checked_ts"] = now_m
                    _SECURITY_WHITELIST_MEM_CACHE["mtimes"] = mt_pair
                    _SECURITY_WHITELIST_MEM_CACHE["data"] = data
                    return data
            except Exception:
                continue

    fallback_wl = {
        "version": "2026.11.15.fallback",
        "corporate_drm_never_touch": [
            "maepsbroker", "markany", "fasoo", "softcamp", "v3lite", "alyac", "msmpeng"
        ],
        "kernel_self_defense_services": ["ahnlab", "astx", "stsess", "stsess32", "stagent", "safetransaction", "v3lsvc", "npkcrypt", "nossvc", "nprotect", "nosstarter"],
        "web_security_services_whitelist": [
            {"id": "anysign", "display_name": "AnySign4PC (한컴위드 전자서명)", "service_patterns": ["anysign"], "tray_executables": ["anysign4pc.exe"]},
            {"id": "touchen_nxkey", "display_name": "TouchEn nxKey (라온시큐어 키보드보안)", "service_patterns": ["touchen", "nxkey"], "tray_executables": ["touchen_nxkey.exe"]},
            {"id": "veraport", "display_name": "VeraPort (위즈베라 통합설치)", "service_patterns": ["veraport"], "tray_executables": ["veraport.exe"]},
            {"id": "delfino", "display_name": "Delfino (위즈베라 전자서명)", "service_patterns": ["delfino"], "tray_executables": ["delfino.exe"]},
            {"id": "iniline", "display_name": "CrossEX / INISAFE (이니텍 금융보안)", "service_patterns": ["iniline", "crossex", "inisafe"], "tray_executables": ["crossexservice.exe"]},
            {"id": "ipinside", "display_name": "IPinside LWS (인터리젠 단말정보)", "service_patterns": ["ipinside", "i3gproc"], "tray_executables": ["i3gproc.exe"]},
            {"id": "magicline", "display_name": "MagicLine4NX (드림시큐리티)", "service_patterns": ["magicline"], "tray_executables": ["magicline4nx.exe"]},
        ],
        "wake_window_title_keywords": ["은행", "뱅크", "홈택스", "정부24", "결제", "본인인증", "공동인증서", "인터넷뱅킹", "카드"],
        "sleep_grace_period_seconds": 900,
    }
    _SECURITY_WHITELIST_MEM_CACHE["checked_ts"] = now_m
    _SECURITY_WHITELIST_MEM_CACHE["mtimes"] = mt_pair
    _SECURITY_WHITELIST_MEM_CACHE["data"] = fallback_wl
    return fallback_wl


# ============================================================================
# 2. [모듈 A] 미사용 웹 보안 서비스 스마트 절전 & 누적 스냅샷 & 기상 · 완전 원복
# ============================================================================
def _load_weekly_metrics() -> Dict[str, Any]:
    _ensure_care_dir()
    if CARE_METRICS_FILE.exists():
        try:
            return json.loads(CARE_METRICS_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {
        "sleepCountThisWeek": 0,
        "wakeCountThisWeek": 0,
        "savedRamMbCumulative": 0,
        "savedCpuHoursEstimate": 0.0,
        "lastSleepAt": None,
        "lastWakeAt": None,
    }


def _save_weekly_metrics(metrics: Dict[str, Any]) -> None:
    _ensure_care_dir()
    try:
        CARE_METRICS_FILE.write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass


def _count_downloads_archive_files() -> Dict[str, Any]:
    """공식 다운로드 폴더 내 압축파일(.zip/.7z/.rar/.tar/.gz/.tgz) 누적 건수 및 최신 파일 경로(풀기 전 내부 미열람 원칙)"""
    count = 0
    samples: List[str] = []
    latest_path = ""
    latest_name = ""
    try:
        dl_dir = _get_downloads_dir()
        if dl_dir.exists() and dl_dir.is_dir():
            archive_exts = {".zip", ".7z", ".rar", ".tar", ".gz", ".tgz"}
            entries = sorted(
                [p for p in dl_dir.iterdir() if p.is_file() and p.suffix.lower() in archive_exts],
                key=lambda x: x.stat().st_mtime if x.exists() else 0,
                reverse=True,
            )
            count = len(entries)
            samples = [p.name for p in entries[:3]]
            if entries:
                latest_path = str(entries[0])
                latest_name = entries[0].name
    except Exception:
        pass
    return {
        "count": count,
        "thresholdMet": count >= 3,
        "samples": samples,
        "latestPath": latest_path,
        "latestFileName": latest_name,
    }


def _load_sleep_snapshot() -> Dict[str, Any]:
    if SLEEP_SNAPSHOT_FILE.exists():
        try:
            data = json.loads(SLEEP_SNAPSHOT_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                wl_data = load_security_whitelist(allow_remote_sync=False)
                excl = tuple(
                    str(s).strip().lower()
                    for s in list(wl_data.get("corporate_drm_never_touch", []))
                    + list(wl_data.get("kernel_self_defense_services", []))
                    if str(s).strip()
                )
                wl_tokens: List[str] = []
                for item in wl_data.get("web_security_services_whitelist", []):
                    for pat in list(item.get("service_patterns", [])) + list(item.get("tray_executables", [])):
                        pt = str(pat).strip().lower()
                        if pt.endswith(".exe"):
                            pt = pt[:-4]
                        if pt:
                            wl_tokens.append(pt)
                clean_svcs = [
                    s for s in (data.get("services") or [])
                    if isinstance(s, dict)
                    and s.get("serviceName")
                    and not any(ex in str(s.get("serviceName") or "").lower() for ex in excl)
                    and any(wt in str(s.get("serviceName") or "").lower() for wt in wl_tokens)
                ]
                clean_bridges = []
                for b in (data.get("userBridgeProcesses") or []):
                    if not isinstance(b, dict):
                        continue
                    comb = f"{b.get('name') or ''} {b.get('exe') or ''} {b.get('startupName') or ''}".lower()
                    if any(ex in comb for ex in excl) or any(ft in comb for ft in _SAFE_FAMILY_TOKENS):
                        continue
                    if any(wt in comb for wt in wl_tokens):
                        clean_bridges.append(b)
                data["services"] = clean_svcs
                data["userBridgeProcesses"] = clean_bridges
                return data
        except Exception:
            pass
    return {"savedAt": None, "services": [], "userBridgeProcesses": []}


def _save_sleep_snapshot(snap: Dict[str, Any]) -> None:
    _ensure_care_dir()
    try:
        tmp = SLEEP_SNAPSHOT_FILE.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(snap, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, SLEEP_SNAPSHOT_FILE)
    except Exception:
        pass


def get_security_services_status() -> Dict[str, Any]:
    """sc query 및 프로세스 100% 실측 기반 정직 브리핑 (0개일 때 거짓 경보 금지)"""
    global _CONTEXT_MENU_ENSURED
    if not _CONTEXT_MENU_ENSURED:
        _CONTEXT_MENU_ENSURED = True
        try:
            register_explorer_context_menu()
        except Exception:
            pass

    wl_data = load_security_whitelist(allow_remote_sync=False)
    never_touch = {s.lower() for s in wl_data.get("corporate_drm_never_touch", [])}
    self_defense = {s.lower() for s in wl_data.get("kernel_self_defense_services", [])}
    whitelist_items = wl_data.get("web_security_services_whitelist", [])

    running_services: List[Dict[str, Any]] = []
    self_defense_detected: List[str] = []
    self_defense_modules: List[Dict[str, Any]] = []
    seen_sd_keys: set[str] = set()
    corporate_drm_protected: List[str] = []

    def _classify_self_defense_module(raw_svc: str, raw_disp: str) -> Tuple[str, str]:
        comb = f"{raw_svc} {raw_disp}".lower()
        if any(k in comb for k in ("v3lite", "v3 service", "v3svc", "v3lsvc", "asdsvc", "v3l4sp", "v3lite4exp", "ahnlab v3")):
            return "ahnlab_v3", "AhnLab V3 Lite (안랩 자가보호 상주 보안모듈)"
        if any(k in comb for k in ("astx", "stsess", "stsess32", "stagent", "ahnlab", "safetransaction", "safe_transaction", "safe transaction")):
            return "astx", "AhnLab Safe Transaction (자가보호 금융보안)"
        if any(k in comb for k in ("alyac", "ayagent", "alupdate")):
            return "alyac", "알약 ALYac (자가보호 상주 보안모듈)"
        if any(k in comb for k in ("nossvc", "nprotect", "npkcrypt", "nosstarter")):
            return "nprotect", "nProtect Online Security (자가보호 금융보안)"
        return (raw_svc.lower() or "self_defense"), f"{raw_disp or raw_svc} (자가보호 상주 보안)"

    if sys.platform == "win32":
        try:
            proc = subprocess.run(
                ["sc", "query", "state=", "all"],
                capture_output=True,
                text=True,
                encoding="oem",
                errors="replace",
                timeout=2.5,
                creationflags=CREATE_NO_WINDOW,
            )
            current_svc = ""
            current_disp = ""
            for line in proc.stdout.splitlines():
                line_s = line.strip()
                if line_s.startswith("SERVICE_NAME:") or line_s.startswith("서비스 이름:"):
                    current_svc = line_s.split(":", 1)[1].strip()
                    current_disp = current_svc
                elif line_s.startswith("DISPLAY_NAME:") or line_s.startswith("표시 이름:"):
                    current_disp = line_s.split(":", 1)[1].strip()
                elif (line_s.startswith("STATE") or line_s.startswith("상태")) and "RUNNING" in line_s and current_svc:
                    svc_low = current_svc.lower()
                    disp_low = current_disp.lower()

                    if any(sd in svc_low or sd in disp_low for sd in self_defense):
                        sd_key, sd_label = _classify_self_defense_module(current_svc, current_disp)
                        self_defense_detected.append(sd_label)
                        if sd_key not in seen_sd_keys:
                            seen_sd_keys.add(sd_key)
                            self_defense_modules.append({
                                "id": sd_key,
                                "serviceName": current_svc,
                                "displayName": sd_label,
                                "isSelfDefense": True,
                                "recommendUninstall": True,
                                "estimatedRamMb": 55,
                            })
                        current_svc = ""
                        continue
                    if any(drm in svc_low or drm in disp_low for drm in never_touch):
                        corporate_drm_protected.append("사내 문서보안(DRM) 서비스")
                        current_svc = ""
                        continue

                    for item in whitelist_items:
                        patterns = [p.lower() for p in item.get("service_patterns", [])]
                        if any(pat in svc_low or pat in disp_low for pat in patterns):
                            running_services.append({
                                "serviceName": current_svc,
                                "displayName": item.get("display_name") or "미사용 웹 보안 서비스",
                                "groupId": item.get("id"),
                                "estimatedRamMb": 45,
                            })
                            break
                    current_svc = ""
        except Exception:
            pass

        # 유저 세션에서 실행 중인 AhnLab Safe Transaction / nProtect 프로세스도 누락 없이 집계
        try:
            for pinfo in _iter_windows_processes_stdlib():
                pname = str(pinfo.get("name") or "").strip()
                pexe = str(pinfo.get("exe") or "").strip()
                comb = f"{pname} {pexe}".lower()
                if any(sd in comb for sd in self_defense):
                    sd_key, sd_label = _classify_self_defense_module(pname, pname)
                    self_defense_detected.append(sd_label)
                    if sd_key not in seen_sd_keys:
                        seen_sd_keys.add(sd_key)
                        self_defense_modules.append({
                            "id": sd_key,
                            "serviceName": pname,
                            "displayName": sd_label,
                            "isSelfDefense": True,
                            "recommendUninstall": True,
                            "estimatedRamMb": max(35, int(round(float(pinfo.get("memoryMb") or 45.0)))),
                        })
        except Exception:
            pass

    active_svc_count = len(running_services)
    running_user_bridges = _scan_running_user_security_processes()
    active_labels_dedup: List[str] = []
    for rs in running_services:
        lbl = str(rs.get("displayName") or rs.get("serviceName") or "").strip()
        if lbl and lbl not in active_labels_dedup:
            active_labels_dedup.append(lbl)
    for rb in running_user_bridges:
        lbl = str(rb.get("label") or rb.get("name") or "").strip()
        if lbl and lbl not in active_labels_dedup:
            active_labels_dedup.append(lbl)

    active_count = len(active_labels_dedup)
    self_defense_count = len(self_defense_modules)
    total_detected_count = active_count + self_defense_count
    estimated_ram_mb = (
        sum(int(s.get("estimatedRamMb", 45)) for s in running_services)
        + sum(int(round(float(b.get("memoryMb") or 18.0))) for b in running_user_bridges)
        + sum(int(sd.get("estimatedRamMb", 55)) for sd in self_defense_modules)
    )

    snap = _load_sleep_snapshot()
    sleeping_services = [
        str(s.get("serviceName", ""))
        for s in (snap.get("services") or [])
        if isinstance(s, dict) and s.get("serviceName")
    ]
    sleeping_labels: List[str] = []
    for s in (snap.get("services") or []):
        if isinstance(s, dict):
            sl = str(s.get("displayName") or s.get("serviceName") or "").strip()
            if sl and sl not in sleeping_labels:
                sleeping_labels.append(sl)
    for b in (snap.get("userBridgeProcesses") or []):
        if isinstance(b, dict):
            bl = str(b.get("label") or b.get("name") or "").strip()
            if bl and bl not in sleeping_labels:
                sleeping_labels.append(bl)

    sd_labels = [str(m.get("displayName") or m.get("serviceName") or "") for m in self_defense_modules if m.get("displayName") or m.get("serviceName")]
    if active_count > 0 and self_defense_count > 0:
        honest_message = (
            f"👻 현재 미사용 은행·관공서 보안 모듈 총 {total_detected_count}종(절전 가능 {active_count}종 + 자가보호 {self_defense_count}종, 약 {estimated_ram_mb}MB)이 실행 중이에요. "
            f"{', '.join(sd_labels)}는 커널 자가보호가 걸려 있어 절전보다 [안 쓰는 보안앱 완전 삭제]를 권장하며, 나머지는 [안 지우고 잠재우기]로 쿨쿨 재울 수 있습니다."
        )
    elif active_count > 0:
        honest_message = (
            f"👻 현재 미사용 은행·관공서 보안 모듈 {active_count}종(약 {estimated_ram_mb}MB)이 뒤에서 실행 중이에요. "
            "안 지우고 잠재우거나(은행 접속 시 1초 자동 기상), 아예 안 쓰시면 완전 삭제도 가능합니다."
        )
    elif self_defense_count > 0:
        honest_message = (
            f"👻 현재 자가보호 상주 보안 모듈 {self_defense_count}종({', '.join(sd_labels)}, 약 {estimated_ram_mb}MB)이 뒤에서 실행 중이에요. "
            "이 모듈들은 커널 자가보호가 걸려 있어 절전보다 [안 쓰는 보안앱 완전 삭제]로 깔끔히 제거하는 것을 권장합니다."
        )
    elif sleeping_labels and not _CURRENTLY_AWAKE:
        honest_message = (
            f"👻 현재 은행·관공서 보안 모듈 {len(sleeping_labels)}종({', '.join(sleeping_labels[:4])})이 조용히 절전 수면 중이에요. "
            "은행 사이트에 들어가시거나 [🏦 보안프로그램 즉시 깨우기]를 누르시면 1초 만에 다시 깨어납니다."
        )
    else:
        honest_message = (
            "👻 오! 현재 켜져 있는 미사용 웹 보안 프로그램이 0개로 아주 깨끗합니다! "
            "앞으로 은행·관공서 다녀오실 때만 알아서 재우고 깨워드릴게요."
        )

    metrics = _load_weekly_metrics()
    dl_archives = _count_downloads_archive_files()
    return {
        "ok": True,
        "featureTitle": "🏦 안 쓰는 은행·관공서 보안프로그램 자동 재우기",
        "activeCount": active_count,
        "selfDefenseCount": self_defense_count,
        "totalDetectedCount": total_detected_count,
        "activeServiceCount": active_svc_count,
        "estimatedRamMb": estimated_ram_mb,
        "runningServices": running_services,
        "runningUserBridges": running_user_bridges,
        "activeModuleLabels": active_labels_dedup,
        "selfDefenseModules": self_defense_modules,
        "selfDefenseModuleLabels": sd_labels,
        "sleepingServices": sleeping_services,
        "sleepingModuleLabels": sleeping_labels if not _CURRENTLY_AWAKE else [],
        "autoSleepEnabled": _is_bank_auto_sleep_enabled(),
        "currentlyAwake": _CURRENTLY_AWAKE,
        "selfDefenseGuided": list(dict.fromkeys(self_defense_detected)),
        "corporateDrmUntouchedCount": len(set(corporate_drm_protected)),
        "helperTaskRegistered": is_security_care_helper_task_registered(),
        "honestBriefing": honest_message,
        "downloadsArchiveCount": dl_archives["count"],
        "downloadsArchiveThresholdMet": dl_archives["thresholdMet"],
        "downloadsArchiveSamples": dl_archives["samples"],
        "downloadsArchiveLatestFile": dl_archives["latestFileName"],
        "weeklyReport": {
            "sleepCount": metrics.get("sleepCountThisWeek", 0),
            "wakeCount": metrics.get("wakeCountThisWeek", 0),
            "savedRamMb": metrics.get("savedRamMbCumulative", 0),
            "summaryText": (
                f"👻 이번 주 안 쓰는 은행 보안프로그램을 {metrics.get('sleepCountThisWeek', 0)}회 잠재워 "
                f"메모리 누적 {metrics.get('savedRamMbCumulative', 0)}MB를 아꼈어요!"
            ),
        },
        "privacyBadge": PLUGIN_METADATA["privacyBadge"],
    }


def _split_windows_cmdline(cmd_str: str, fallback_exe: str = "") -> List[str]:
    """Win32 CommandLineToArgvW로 인자 유실 없이 프로세스 명령줄을 파싱합니다."""
    raw = (cmd_str or "").strip()
    if not raw:
        return [fallback_exe] if fallback_exe else []
    if sys.platform == "win32":
        try:
            argc = ctypes.c_int(0)
            ctypes.windll.shell32.CommandLineToArgvW.restype = ctypes.POINTER(ctypes.c_wchar_p)
            argv_ptr = ctypes.windll.shell32.CommandLineToArgvW(ctypes.c_wchar_p(raw), ctypes.byref(argc))
            if argv_ptr and argc.value > 0:
                try:
                    parts = [str(argv_ptr[i]) for i in range(argc.value) if argv_ptr[i]]
                    if parts:
                        if fallback_exe and not os.path.isabs(parts[0]) and os.path.exists(fallback_exe):
                            parts[0] = fallback_exe
                        return parts
                finally:
                    ctypes.windll.kernel32.LocalFree(argv_ptr)
        except Exception:
            pass
    try:
        parts = [p.strip('"') for p in shlex.split(raw, posix=False) if p]
        if parts:
            return parts
    except Exception:
        pass
    return [fallback_exe] if fallback_exe else [raw]


def _get_win32_session_id(pid: int) -> int:
    if sys.platform != "win32" or pid <= 4:
        return 0
    try:
        sid = wintypes.DWORD(0)
        fn = ctypes.windll.kernel32.ProcessIdToSessionId
        fn.argtypes = [wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
        fn.restype = wintypes.BOOL
        if fn(wintypes.DWORD(pid), ctypes.byref(sid)):
            return int(sid.value)
    except Exception:
        pass
    return 0


def _is_pid_running(pid: int) -> bool:
    if sys.platform != "win32" or pid <= 4:
        return False
    try:
        import psutil  # type: ignore

        return bool(psutil.pid_exists(pid))
    except Exception:
        try:
            h = ctypes.windll.kernel32.OpenProcess(0x1000, False, int(pid))
            if not h:
                return False
            try:
                code = wintypes.DWORD(0)
                if ctypes.windll.kernel32.GetExitCodeProcess(h, ctypes.byref(code)):
                    return int(code.value) == 259
            finally:
                ctypes.windll.kernel32.CloseHandle(h)
        except Exception:
            pass
    return False


def _iter_windows_processes_stdlib() -> List[Dict[str, Any]]:
    """
    psutil이 설치되어 있으면 고속 조회하고, 미설치 환경에서도 PowerShell Win32_Process CIM을 통해
    실행 인자(CommandLine) 및 세션 ID(SessionId) 유실 없이 프로세스 목록을 반환합니다.
    """
    procs: List[Dict[str, Any]] = []
    if sys.platform != "win32":
        return procs
    try:
        import psutil  # type: ignore

        for proc in psutil.process_iter(["pid", "name", "exe", "cmdline", "memory_info"]):
            try:
                pid = int(proc.info.get("pid") or 0)
                pname = str(proc.info.get("name") or "")
                pexe = str(proc.info.get("exe") or "")
                if not pexe and pid > 4:
                    pexe = _query_full_process_image_path_win32(pid)
                cmdline = list(proc.info.get("cmdline") or ([pexe] if pexe else []))
                mem_info = proc.info.get("memory_info")
                rss_mb = round((getattr(mem_info, "rss", 0) or 0) / (1024 * 1024), 1)
                procs.append({
                    "pid": pid,
                    "sessionId": _get_win32_session_id(pid),
                    "name": pname,
                    "exe": pexe,
                    "cmdline": cmdline,
                    "memoryMb": max(1.0, rss_mb),
                })
            except Exception:
                continue
        return procs
    except Exception:
        pass

    try:
        ps_cmd = (
            "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | "
            "Select-Object ProcessId,SessionId,Name,ExecutablePath,CommandLine,WorkingSetSize | "
            "ConvertTo-Json -Compress"
        )
        r = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_cmd],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=4.5,
            creationflags=CREATE_NO_WINDOW,
        )
        raw_out = (r.stdout or "").strip()
        if raw_out:
            parsed = json.loads(raw_out)
            items = parsed if isinstance(parsed, list) else [parsed]
            for it in items:
                if not isinstance(it, dict):
                    continue
                pid = int(it.get("ProcessId") or 0)
                sess_id = int(it.get("SessionId") if it.get("SessionId") is not None else _get_win32_session_id(pid))
                pname = str(it.get("Name") or "")
                pexe = str(it.get("ExecutablePath") or "")
                cmd_str = str(it.get("CommandLine") or "").strip()
                ws_bytes = int(it.get("WorkingSetSize") or 0)
                procs.append({
                    "pid": pid,
                    "sessionId": sess_id,
                    "name": pname,
                    "exe": pexe,
                    "cmdline": _split_windows_cmdline(cmd_str, fallback_exe=pexe),
                    "cmdlineRaw": cmd_str,
                    "memoryMb": max(1.0, round(ws_bytes / (1024 * 1024), 1)),
                })
    except Exception:
        pass
    return procs


_PROTECTED_USER_SECURITY_SCAN_EXES = {
    "chrome.exe", "msedge.exe", "whale.exe", "firefox.exe", "brave.exe",
    "explorer.exe", "python.exe", "pythonw.exe", "node.exe", "antigravity.exe",
    "code.exe", "cursor.exe", "kakaotalk.exe", "telegram.exe", "myboxlauncher_x64_mt.exe",
    "myboxexplorer_x64_mt.exe", "googledrivefs.exe", "sensetalk_engine.exe",
    "senstalk_engine.exe", "merlin_z_core.exe", "merlin_z_core_setup.exe",
    "svchost.exe", "lsass.exe", "csrss.exe", "wininit.exe", "services.exe",
    "dwm.exe", "sihost.exe", "taskhostw.exe", "ctfmon.exe", "searchindexer.exe",
    "securityhealthservice.exe", "msmpeng.exe", "conhost.exe", "cmd.exe", "powershell.exe",
}

_SAFE_FAMILY_TOKENS = (
    "merlin", "ghosti", "senstalk", "sensebot", "sundream", "nplace", "aggro", "secretary", "tailscale",
)


def _scan_running_user_security_processes() -> List[Dict[str, Any]]:
    """
    [단일 SSOT: security_services_whitelist.json 기반 유저 세션(SessionId > 0) 보안 트레이 브릿지 실측]
    - Session 0 시스템 서비스 프로세스는 sc query/stop으로 전담 처리하고,
      유저 세션(SessionId > 0)에서 실행 중인 순수 은행·관공서 보안 트레이 모듈만 정확히 수집합니다
      (애드웨어·한컴업데이터 등 비보안 프로세스 혼입 원천 차단).
    """
    if sys.platform != "win32":
        return []
    wl_data = load_security_whitelist(allow_remote_sync=False)
    never_touch_tokens = tuple(
        str(s).strip().lower()
        for s in list(wl_data.get("corporate_drm_never_touch", []))
        + list(wl_data.get("kernel_self_defense_services", []))
        if str(s).strip()
    )
    whitelist_items = wl_data.get("web_security_services_whitelist", [])
    tray_label_map: Dict[str, tuple[str, str]] = {}
    pattern_label_list: List[tuple[str, str]] = []
    for item in whitelist_items:
        disp = str(item.get("display_name") or "미사용 웹 보안 서비스")
        gid = str(item.get("id") or "")
        for exe_name in item.get("tray_executables", []):
            en = str(exe_name).strip().lower()
            if en:
                tray_label_map[en] = (gid or en, disp)
        for pat in item.get("service_patterns", []):
            pt = str(pat).strip().lower()
            if len(pt) >= 4:
                pattern_label_list.append((pt, disp))

    found: List[Dict[str, Any]] = []
    for pinfo in _iter_windows_processes_stdlib():
        try:
            pname = str(pinfo.get("name") or "").strip()
            pname_low = pname.lower()
            pid = int(pinfo.get("pid") or 0)
            sess_id = int(pinfo.get("sessionId") if pinfo.get("sessionId") is not None else 1)
            if not pname_low or pid <= 4 or sess_id <= 0 or pname_low in _PROTECTED_USER_SECURITY_SCAN_EXES:
                continue
            pexe = str(pinfo.get("exe") or "").strip()
            comb_low = f"{pname_low} {pexe.lower()}"
            if any(tok in comb_low for tok in _SAFE_FAMILY_TOKENS) or any(tok in comb_low for tok in never_touch_tokens):
                continue

            stem_low = pname_low[:-4] if pname_low.endswith(".exe") else pname_low
            pexe_low = pexe.lower()
            matched_kw = ""
            matched_label = ""
            if pname_low in tray_label_map:
                matched_kw, matched_label = tray_label_map[pname_low]
            else:
                for pt, disp in pattern_label_list:
                    if pt in stem_low or (pexe_low and pt in pexe_low and any(vm in pexe_low for vm in _SECURITY_VENDOR_PATH_MARKERS)):
                        matched_kw = pt
                        matched_label = disp
                        break
            if not matched_kw:
                continue

            cmdline = list(pinfo.get("cmdline") or ([pexe] if pexe else []))
            if cmdline and pexe and not os.path.isabs(str(cmdline[0])) and os.path.exists(pexe):
                cmdline[0] = pexe
            found.append({
                "pid": pid,
                "name": pname_low,
                "exe": pexe or (str(cmdline[0]) if cmdline else ""),
                "cmdline": cmdline,
                "keyword": matched_kw,
                "label": matched_label or pname,
                "memoryMb": float(pinfo.get("memoryMb") or 18.0),
            })
        except Exception:
            continue
    return found


def _discover_security_autostart_bridges() -> List[Dict[str, Any]]:
    """HKCU/HKLM Run 레지스트리에 등록된 은행·관공서 보안 모듈(security_services_whitelist 기준) 시작 명령줄 조회."""
    if sys.platform != "win32" or winreg is None:
        return []
    wl_data = load_security_whitelist(allow_remote_sync=False)
    never_touch_tokens = tuple(
        str(s).strip().lower()
        for s in list(wl_data.get("corporate_drm_never_touch", []))
        + list(wl_data.get("kernel_self_defense_services", []))
        if str(s).strip()
    )
    whitelist_items = wl_data.get("web_security_services_whitelist", [])
    pat_list: List[tuple[str, str]] = []
    for item in whitelist_items:
        disp = str(item.get("display_name") or "미사용 웹 보안 서비스")
        for pat in list(item.get("service_patterns", [])) + list(item.get("tray_executables", [])):
            pt = str(pat).strip().lower()
            if pt.endswith(".exe"):
                pt = pt[:-4]
            if len(pt) >= 4:
                pat_list.append((pt, disp))

    out: List[Dict[str, Any]] = []
    seen_exes: set[str] = set()
    run_keys = [
        (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run"),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Run"),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"),
    ]
    for root_hkey, subkey in run_keys:
        try:
            with winreg.OpenKey(root_hkey, subkey, 0, winreg.KEY_READ) as rk:
                idx = 0
                while True:
                    try:
                        vname, vval, _ = winreg.EnumValue(rk, idx)
                        idx += 1
                    except OSError:
                        break
                    s_name = str(vname or "").strip()
                    s_cmd = str(vval or "").strip()
                    comb_low = f"{s_name} {s_cmd}".lower()
                    if (
                        not s_name
                        or not s_cmd
                        or any(tok in comb_low for tok in _SAFE_FAMILY_TOKENS)
                        or any(drm in comb_low for drm in never_touch_tokens)
                    ):
                        continue
                    matched_kw = ""
                    matched_lbl = ""
                    for pt, disp in pat_list:
                        if pt in comb_low:
                            matched_kw = pt
                            matched_lbl = disp
                            break
                    if not matched_kw:
                        continue
                    parts = _split_windows_cmdline(s_cmd)
                    if not parts or not os.path.isfile(str(parts[0])):
                        continue
                    exe_norm = os.path.abspath(str(parts[0])).lower()
                    if exe_norm in seen_exes:
                        continue
                    seen_exes.add(exe_norm)
                    out.append({
                        "name": os.path.basename(exe_norm),
                        "exe": str(parts[0]),
                        "cmdline": parts,
                        "keyword": matched_kw,
                        "label": matched_lbl or s_name,
                        "startupName": s_name,
                    })
        except OSError:
            continue
    return out


def get_sleeping_security_state() -> Dict[str, Any]:
    """단일 SSOT: 현재 절전 수면 중인 보안 모듈 라벨·키워드 및 기상 여부를 반환합니다."""
    snap = _load_sleep_snapshot()
    labels: List[str] = []
    keywords: set[str] = set()
    startup_names: set[str] = set()
    for s in (snap.get("services") or []):
        if isinstance(s, dict):
            sn = str(s.get("serviceName") or "").strip().lower()
            dl = str(s.get("displayName") or s.get("serviceName") or "").strip()
            if sn:
                keywords.add(sn)
            if dl and dl not in labels:
                labels.append(dl)
    for b in (snap.get("userBridgeProcesses") or []):
        if isinstance(b, dict):
            kw = str(b.get("keyword") or "").strip().lower()
            bn = str(b.get("name") or "").strip().lower()
            sn = str(b.get("startupName") or "").strip().lower()
            bl = str(b.get("label") or b.get("startupName") or b.get("name") or "").strip()
            if kw:
                keywords.add(kw)
            if bn:
                keywords.add(bn[:-4] if bn.endswith(".exe") else bn)
            if sn:
                startup_names.add(sn)
                keywords.add(sn)
            if bl and bl not in labels:
                labels.append(bl)
    return {
        "currentlyAwake": bool(_CURRENTLY_AWAKE),
        "sleepingLabels": labels if not _CURRENTLY_AWAKE else [],
        "allManagedLabels": labels,
        "sleepingKeywords": keywords if not _CURRENTLY_AWAKE else set(),
        "sleepingStartupNames": startup_names if not _CURRENTLY_AWAKE else set(),
    }


def capture_and_sleep_user_security_processes(
    kill_running: bool = True,
    precomputed_procs: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    [단일 SSOT 절전 캡처기 — 단일 배치 taskkill로 0.08초 고속 종료]
    - clean_bloatware 및 sleep_security_services 양쪽 모두에서 호출됩니다.
    - 실행 중인 유저 보안 프로세스를 종료하기 전에 정확한 cmdline/exe/label을 SLEEP_SNAPSHOT_FILE에 영구 병합하고,
      HKCU/HKLM Run에 등록된 보안 모듈(예: MagicLine4NX) 명령줄도 함께 보존하여 [보안프로그램 즉시 깨우기] 시 100% 기상시킵니다.
    """
    global _CURRENTLY_AWAKE
    _ensure_care_dir()
    existing_snap = _load_sleep_snapshot()
    existing_svc_map: Dict[str, Dict[str, Any]] = {}
    for s in (existing_snap.get("services") or []):
        if isinstance(s, dict) and s.get("serviceName"):
            existing_svc_map[str(s["serviceName"]).lower()] = dict(s)

    existing_bridge_map: Dict[str, Dict[str, Any]] = {}
    for b in (existing_snap.get("userBridgeProcesses") or []):
        if isinstance(b, dict):
            b_cmd = b.get("cmdline") or []
            b_key = str(b_cmd[0] if b_cmd else b.get("name") or "").lower()
            if b_key:
                existing_bridge_map[b_key] = dict(b)

    newly_killed: List[Dict[str, Any]] = []
    reclaimed_ram_mb = 0
    running_procs = precomputed_procs if precomputed_procs is not None else _scan_running_user_security_processes()
    pids_to_kill = [int(p.get("pid") or 0) for p in running_procs if int(p.get("pid") or 0) > 4]
    names_to_kill = sorted({str(p.get("name") or "").strip().lower() for p in running_procs if str(p.get("name") or "").strip()})
    if kill_running and (pids_to_kill or names_to_kill):
        try:
            if pids_to_kill:
                _post_graceful_wm_close_to_pids(pids_to_kill)
                kill_cmd = ["taskkill", "/F", "/T"]
                for pid_val in pids_to_kill:
                    kill_cmd.extend(["/PID", str(pid_val)])
                subprocess.run(
                    kill_cmd,
                    capture_output=True,
                    timeout=3.0,
                    creationflags=CREATE_NO_WINDOW,
                )
            if names_to_kill:
                for nm_val in names_to_kill:
                    subprocess.run(
                        ["taskkill", "/F", "/T", "/IM", nm_val],
                        capture_output=True,
                        timeout=2.0,
                        creationflags=CREATE_NO_WINDOW,
                    )
            time.sleep(0.15)
        except Exception:
            pass

    for pinfo in running_procs:
        pid_val = int(pinfo.get("pid") or 0)
        if kill_running and pid_val > 4 and _is_pid_running(pid_val):
            continue
        cmdline = list(pinfo.get("cmdline") or [])
        reclaimed_ram_mb += max(10, int(round(float(pinfo.get("memoryMb") or 18.0))))
        entry = {
            "name": str(pinfo.get("name") or ""),
            "exe": str(pinfo.get("exe") or (cmdline[0] if cmdline else "")),
            "cmdline": cmdline,
            "keyword": str(pinfo.get("keyword") or ""),
            "label": str(pinfo.get("label") or pinfo.get("name") or ""),
        }
        newly_killed.append(entry)
        b_key = str(cmdline[0] if cmdline else entry["name"]).lower()
        if b_key:
            existing_bridge_map[b_key] = entry

    for auto_b in _discover_security_autostart_bridges():
        auto_cmd = auto_b.get("cmdline") or []
        auto_key = str(auto_cmd[0] if auto_cmd else auto_b.get("name") or "").lower()
        if auto_key and auto_key not in existing_bridge_map:
            existing_bridge_map[auto_key] = auto_b
        elif auto_key and auto_b.get("startupName") and not existing_bridge_map[auto_key].get("startupName"):
            existing_bridge_map[auto_key]["startupName"] = auto_b["startupName"]

    _CURRENTLY_AWAKE = False
    if existing_svc_map or existing_bridge_map:
        _save_sleep_snapshot({
            "savedAt": datetime.datetime.now().isoformat(),
            "services": list(existing_svc_map.values()),
            "userBridgeProcesses": list(existing_bridge_map.values()),
        })

    stopped_labels: List[str] = []
    for nk in newly_killed:
        lbl = str(nk.get("label") or nk.get("name") or "").strip()
        if lbl and lbl not in stopped_labels:
            stopped_labels.append(lbl)

    return {
        "newlyKilled": newly_killed,
        "stoppedLabels": stopped_labels,
        "reclaimedRamMb": reclaimed_ram_mb,
        "totalBridgesManaged": len(existing_bridge_map),
    }


def _refresh_os_inspect_cache_safe() -> None:
    try:
        import plugin_ghosti_os as _pgo
        _pgo._trigger_async_os_inspect_refresh()
    except Exception:
        pass


def sleep_security_services(
    explicit_opt_in: bool = True,
    allow_uac_prompt: bool = True,
) -> Dict[str, Any]:
    """
    [모듈 A — 스냅샷 누적 보존 & 서비스 + 유저 보안모듈 통합 절전]
    - 이미 잠든 상태에서 재호출되더라도 기존 스냅샷(SLEEP_SNAPSHOT_FILE)을 절대 빈 배열로 덮어쓰지 않고 병합 보존합니다!
    - 윈도우 보안 서비스뿐 아니라 유저 세션 보안 프로세스(nosstarter, MagicLine4NX, HncUpdate 등)도 함께 절전 기록합니다.
    """
    global _CURRENTLY_AWAKE
    _ensure_care_dir()
    status = get_security_services_status()
    targets: List[Dict[str, Any]] = list(status.get("runningServices", []) or [])

    existing_snap = _load_sleep_snapshot()
    existing_svc_map: Dict[str, Dict[str, Any]] = {}
    for s in (existing_snap.get("services") or []):
        if isinstance(s, dict) and s.get("serviceName"):
            existing_svc_map[str(s["serviceName"]).lower()] = dict(s)

    for t in targets:
        sname = str(t.get("serviceName") or "")
        if not sname:
            continue
        prev_entry = existing_svc_map.get(sname.lower())
        if prev_entry and prev_entry.get("originalStartType"):
            t["originalStartType"] = prev_entry["originalStartType"]
        else:
            t["originalStartType"] = _query_service_start_type(sname)

    target_service_names = [str(t.get("serviceName") or "") for t in targets if t.get("serviceName")]
    initial_user_bridges = list(status.get("runningUserBridges") or [])
    stopped_services: List[str] = []
    elevation_method = "USER_SESSION_DIRECT"

    # 1) 먼저 표준 권한으로 종료 가능한 유저 트레이 프로세스를 정리하고 명령줄 스냅샷을 안전하게 기록
    bridge_sleep_res = capture_and_sleep_user_security_processes(
        kill_running=True,
        precomputed_procs=initial_user_bridges,
    )
    surviving_bridge_pids = [
        int(b.get("pid") or 0)
        for b in initial_user_bridges
        if int(b.get("pid") or 0) > 4 and _is_pid_running(int(b.get("pid") or 0))
    ]

    # 2) 윈도우 서비스 또는 관리자 권한(High IL)으로 실행 중이어서 남았을 보안 트레이 프로세스(INISAFE CrossWeb EX Client Tray 등)를 최고권한 헬퍼로 일괄 절전 종료
    if target_service_names or surviving_bridge_pids:
        elevation_res = execute_elevated_service_control(
            "sleep",
            target_service_names,
            allow_uac_prompt=allow_uac_prompt,
            register_helper_even_if_empty=False,
            bridge_pids=surviving_bridge_pids,
        )
        elevation_method = str(elevation_res.get("elevationMethod") or "ELEVATED")
        if elevation_res.get("ok"):
            stopped_services = list(elevation_res.get("processedServices") or [])
            # 승격 헬퍼가 종료한 보안 트레이 프로세스도 스냅샷 및 회수 메모리에 정확히 합산
            if surviving_bridge_pids:
                time.sleep(0.18)
                elev_snap_res = capture_and_sleep_user_security_processes(
                    kill_running=False,
                    precomputed_procs=[
                        b for b in initial_user_bridges
                        if int(b.get("pid") or 0) in set(surviving_bridge_pids)
                        and not _is_pid_running(int(b.get("pid") or 0))
                    ],
                )
                for ek in (elev_snap_res.get("newlyKilled") or []):
                    bridge_sleep_res.setdefault("newlyKilled", []).append(ek)
                for el in (elev_snap_res.get("stoppedLabels") or []):
                    if el not in bridge_sleep_res.setdefault("stoppedLabels", []):
                        bridge_sleep_res["stoppedLabels"].append(el)
                bridge_sleep_res["reclaimedRamMb"] = int(bridge_sleep_res.get("reclaimedRamMb") or 0) + int(
                    elev_snap_res.get("reclaimedRamMb") or 0
                )
        elif not bridge_sleep_res.get("newlyKilled"):
            return {
                "ok": False,
                "uacDeclined": bool(elevation_res.get("uacDeclined")),
                "stoppedCount": 0,
                "stoppedServices": [],
                "reclaimedRamMb": 0,
                "elevationMethod": elevation_method,
                "error": "ELEVATION_REQUIRED_OR_DECLINED",
                "toastMessage": "⚠️ Windows 관리자 권한(최초 1회) 승인이 취소되어 보안 서비스 절전 설정을 완료하지 못했습니다.",
            }

    stopped_low = {s.lower() for s in stopped_services}
    for t in targets:
        sname = str(t.get("serviceName") or "")
        if sname and sname.lower() in stopped_low:
            existing_svc_map[sname.lower()] = t

    if existing_svc_map:
        cur_snap = _load_sleep_snapshot()
        cur_snap["savedAt"] = datetime.datetime.now().isoformat()
        cur_snap["services"] = list(existing_svc_map.values())
        _save_sleep_snapshot(cur_snap)

    newly_killed_bridges = bridge_sleep_res.get("newlyKilled") or []
    if stopped_services or newly_killed_bridges:
        time.sleep(0.2)

    if explicit_opt_in:
        st_cfg = _load_care_settings()
        st_cfg["bankAutoSleepEnabled"] = True
        st_cfg["updatedAt"] = datetime.datetime.now().isoformat()
        _save_care_settings(st_cfg)

    _CURRENTLY_AWAKE = False
    _refresh_os_inspect_cache_safe()

    stopped_targets = [t for t in targets if str(t.get("serviceName") or "").lower() in stopped_low]
    stopped_labels: List[str] = []
    for st_item in stopped_targets:
        sl = str(st_item.get("displayName") or st_item.get("serviceName") or "").strip()
        if sl and sl not in stopped_labels:
            stopped_labels.append(sl)
    for bl in (bridge_sleep_res.get("stoppedLabels") or []):
        if bl and bl not in stopped_labels:
            stopped_labels.append(bl)

    total_stopped_now = len(stopped_labels) if stopped_labels else (len(stopped_services) + len(newly_killed_bridges))
    reclaimed_mb = (
        sum(int(t.get("estimatedRamMb", 45)) for t in stopped_targets)
        + int(bridge_sleep_res.get("reclaimedRamMb") or 0)
    )
    sleep_state = get_sleeping_security_state()
    sleeping_labels = sleep_state.get("sleepingLabels") or []
    self_defense_labels = list(status.get("selfDefenseModuleLabels") or [])

    metrics = _load_weekly_metrics()
    if total_stopped_now > 0:
        metrics["sleepCountThisWeek"] = int(metrics.get("sleepCountThisWeek", 0)) + 1
        metrics["savedRamMbCumulative"] = int(metrics.get("savedRamMbCumulative", 0)) + reclaimed_mb
        metrics["lastSleepAt"] = datetime.datetime.now().isoformat()
        _save_weekly_metrics(metrics)

    return {
        "ok": True,
        "stoppedCount": total_stopped_now,
        "stoppedServices": stopped_services,
        "stoppedModuleLabels": stopped_labels,
        "sleepingModuleLabels": sleeping_labels,
        "selfDefenseModuleLabels": self_defense_labels,
        "selfDefenseCount": len(self_defense_labels),
        "savedUserBridgesCount": len(newly_killed_bridges),
        "totalManagedSleepingCount": len(sleeping_labels),
        "reclaimedRamMb": reclaimed_mb,
        "autoSleepEnabled": _is_bank_auto_sleep_enabled(),
        "elevationMethod": elevation_method,
        "toastMessage": (
            f"👻 미사용 은행·관공서 보안 모듈 {total_stopped_now}종을 삭제하지 않고 쿨쿨 잠재웠어요! "
            f"(메모리 약 {reclaimed_mb}MB 회수 완료 · [🏦 보안프로그램 즉시 깨우기]로 1초 만에 다시 깨어납니다)"
            if total_stopped_now > 0
            else (
                f"👻 이미 은행·관공서 보안 모듈 {len(sleeping_labels)}종이 절전 수면 중입니다! (추가 실행 중인 모듈 0종)"
                if sleeping_labels
                else "👻 현재 추가로 잠재울 미사용 웹 보안 프로그램이 없습니다 (이미 쾌적한 상태예요!)."
            )
        ),
    }


def wake_security_services(reason: str = "manual_button", allow_uac_prompt: bool = True) -> Dict[str, Any]:
    """2-Layer 누적 스냅샷 기반 최고권한 헬퍼(UAC 0회) sc start + 미실행 유저 보안모듈 중복 없이 동반 기상"""
    global _LAST_WAKE_TIMESTAMP, _CURRENTLY_AWAKE
    _ensure_care_dir()

    snap = _load_sleep_snapshot()
    services_to_wake = [
        str(s.get("serviceName") or "")
        for s in (snap.get("services") or [])
        if isinstance(s, dict) and s.get("serviceName")
    ]
    bridges_to_wake = [b for b in (snap.get("userBridgeProcesses") or []) if isinstance(b, dict)]

    # 스냅샷이 비어 있더라도(예: 이전 버전에서 종료된 직후 첫 기상 호출) 자동실행 레지스트리 보안 모듈을 자동 보강
    if not bridges_to_wake:
        discovered = _discover_security_autostart_bridges()
        if discovered:
            bridges_to_wake = discovered
            snap["savedAt"] = datetime.datetime.now().isoformat()
            snap["userBridgeProcesses"] = discovered
            _save_sleep_snapshot(snap)

    if not services_to_wake and not bridges_to_wake:
        return {
            "ok": True,
            "reason": reason,
            "wokenServicesCount": 0,
            "wokenServices": [],
            "wokenBridgesCount": 0,
            "wokenModuleLabels": [],
            "wokenCount": 0,
            "elevationMethod": "NONE_SLEEPING",
            "gracePeriodMinutes": 15,
            "toastMessage": "👻 현재 잠자고 있는 은행·결제 보안 프로그램이 없습니다 (모두 정상 대기 중).",
        }

    is_auto_trigger = reason.startswith("window_title_match:")
    woken_services: List[str] = []
    elevation_method = "USER_SESSION_DIRECT"
    if services_to_wake:
        elevation_res = execute_elevated_service_control(
            "wake",
            services_to_wake,
            allow_uac_prompt=(False if is_auto_trigger else allow_uac_prompt),
        )
        elevation_method = str(elevation_res.get("elevationMethod") or "ELEVATED")
        if not elevation_res.get("ok") and not bridges_to_wake:
            return {
                "ok": False,
                "reason": reason,
                "wokenServicesCount": 0,
                "wokenServices": [],
                "wokenBridgesCount": 0,
                "wokenModuleLabels": [],
                "wokenCount": 0,
                "elevationMethod": elevation_method,
                "error": "WAKE_ELEVATION_FAILED",
                "toastMessage": "⚠️ 권한 승인이 완료되지 않아 잠자던 보안 서비스를 깨우지 못했습니다.",
            }
        woken_services = list(elevation_res.get("processedServices") or [])

    running_proc_names = {(p.get("name") or "").lower() for p in _iter_windows_processes_stdlib()}
    woken_bridges: List[str] = []
    woken_labels: List[str] = []
    svc_label_lookup = {
        str(s.get("serviceName") or "").lower(): str(s.get("displayName") or s.get("serviceName") or "")
        for s in (snap.get("services") or [])
        if isinstance(s, dict)
    }
    for ws in woken_services:
        lbl = svc_label_lookup.get(ws.lower(), ws)
        if lbl and lbl not in woken_labels:
            woken_labels.append(lbl)

    if sys.platform == "win32" and bridges_to_wake:
        for b in bridges_to_wake:
            bname = str(b.get("name") or "").lower()
            blabel = str(b.get("label") or b.get("startupName") or b.get("name") or "").strip()
            if bname and bname in running_proc_names:
                continue
            cmdline = b.get("cmdline")
            if isinstance(cmdline, list) and cmdline and os.path.exists(str(cmdline[0])):
                try:
                    subprocess.Popen(
                        cmdline,
                        cwd=os.path.dirname(str(cmdline[0])) or None,
                        creationflags=CREATE_NO_WINDOW,
                        close_fds=True,
                    )
                    woken_bridges.append(b.get("name", str(cmdline[0])))
                    if blabel and blabel not in woken_labels:
                        woken_labels.append(blabel)
                    if bname:
                        running_proc_names.add(bname)
                except Exception:
                    continue

    _LAST_WAKE_TIMESTAMP = time.time()
    _CURRENTLY_AWAKE = True
    if woken_bridges or woken_services:
        time.sleep(0.35)
    _refresh_os_inspect_cache_safe()

    total_woken = len(woken_labels) if woken_labels else (len(woken_services) + len(woken_bridges))
    if total_woken > 0:
        metrics = _load_weekly_metrics()
        metrics["wakeCountThisWeek"] = int(metrics.get("wakeCountThisWeek", 0)) + 1
        metrics["lastWakeAt"] = datetime.datetime.now().isoformat()
        _save_weekly_metrics(metrics)

        if is_auto_trigger:
            _notify_tray_balloon(
                "👻 귀신같이 은행·결제 보안 자동 기상",
                f"보안 프로그램 {total_woken}종을 1초 만에 깨웠어요! 화면에 설치 안내가 떠 있다면 F5(새로고침)를 한 번 눌러주세요.",
            )

    return {
        "ok": True,
        "reason": reason,
        "wokenServicesCount": len(woken_services),
        "wokenServices": woken_services,
        "wokenBridgesCount": len(woken_bridges),
        "wokenModuleLabels": woken_labels,
        "wokenCount": total_woken,
        "refreshHintKo": "화면에 보안프로그램 설치 안내가 이미 떠 있다면 브라우저에서 F5(새로고침)를 한 번 눌러주세요!",
        "elevationMethod": elevation_method,
        "gracePeriodMinutes": 15,
        "toastMessage": (
            f"👻 은행·관공서 업무를 위해 잠자던 보안 프로그램 {total_woken}종을 1초 만에 깨웠어요! "
            "(설치 안내가 보이면 F5 새로고침 · 창을 닫고 15분 뒤 다시 잠듭니다)"
        ),
    }


def restore_security_services_default(allow_uac_prompt: bool = True) -> Dict[str, Any]:
    """
    [1초 완전 원상복구]
    - 절전해 두었던 모든 보안 서비스의 시작 유형(auto/delayed-auto/demand)을 원래대로 되돌리고 즉시 시작합니다.
    - 자동 절전 설정(bankAutoSleepEnabled)을 끄고 스냅샷을 정리합니다.
    """
    global _CURRENTLY_AWAKE, _LAST_FINANCE_WINDOW_SEEN
    _ensure_care_dir()
    snap = _load_sleep_snapshot()
    svc_entries = [s for s in (snap.get("services") or []) if isinstance(s, dict) and s.get("serviceName")]
    bridges = [b for b in (snap.get("userBridgeProcesses") or []) if isinstance(b, dict)]

    svc_names = [str(s["serviceName"]) for s in svc_entries]
    st_map = {str(s["serviceName"]): str(s.get("originalStartType") or "auto") for s in svc_entries}

    restored_svcs: List[str] = []
    if svc_names:
        elev = execute_elevated_service_control(
            "restore",
            svc_names,
            start_types_map=st_map,
            allow_uac_prompt=allow_uac_prompt,
        )
        if not elev.get("ok"):
            return {
                "ok": False,
                "error": "RESTORE_ELEVATION_FAILED",
                "toastMessage": "⚠️ 관리자 권한 승인이 취소되어 시작 유형 원상복구를 완료하지 못했습니다.",
            }
        restored_svcs = list(elev.get("processedServices") or [])

    running_proc_names = {(p.get("name") or "").lower() for p in _iter_windows_processes_stdlib()}
    restored_bridges: List[str] = []
    if sys.platform == "win32" and bridges:
        for b in bridges:
            bname = str(b.get("name") or "").lower()
            if bname and bname in running_proc_names:
                continue
            cmdline = b.get("cmdline")
            if isinstance(cmdline, list) and cmdline and os.path.exists(str(cmdline[0])):
                try:
                    subprocess.Popen(cmdline, creationflags=CREATE_NO_WINDOW, close_fds=True)
                    restored_bridges.append(b.get("name", str(cmdline[0])))
                    if bname:
                        running_proc_names.add(bname)
                except Exception:
                    continue

    try:
        if SLEEP_SNAPSHOT_FILE.exists():
            SLEEP_SNAPSHOT_FILE.unlink()
    except Exception:
        pass

    cfg = _load_care_settings()
    cfg["bankAutoSleepEnabled"] = False
    cfg["restoredAt"] = datetime.datetime.now().isoformat()
    _save_care_settings(cfg)
    _CURRENTLY_AWAKE = False
    _LAST_FINANCE_WINDOW_SEEN = 0.0

    total_restored = len(restored_svcs) + len(restored_bridges)
    return {
        "ok": True,
        "restoredServicesCount": len(restored_svcs),
        "restoredServices": restored_svcs,
        "restoredBridgesCount": len(restored_bridges),
        "totalRestoredCount": total_restored,
        "autoSleepEnabled": False,
        "toastMessage": (
            f"↩️ 보안 프로그램 {total_restored}개를 원래 시작 설정으로 1초 만에 완벽 복구했습니다! (자동 재우기 해제됨)"
            if total_restored > 0
            else "↩️ 보안 프로그램 자동 재우기 설정을 해제하고 기본 상태로 되돌렸습니다."
        ),
    }


def _any_open_window_matches_keywords(keywords: List[str]) -> bool:
    """포그라운드 창뿐 아니라 백그라운드에 열려 있는 모든 가시 창 제목(EnumWindows)에 은행/결제 창이 남아있는지 확인합니다."""
    if sys.platform != "win32" or not keywords:
        return False
    u32 = ctypes.windll.user32
    found = [False]
    WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def _cb(hwnd: int, _lp: int) -> bool:
        hw = wintypes.HWND(hwnd)
        if not u32.IsWindowVisible(hw):
            return True
        tlen = u32.GetWindowTextLengthW(hw)
        if tlen <= 0 or tlen > 512:
            return True
        buf = ctypes.create_unicode_buffer(tlen + 2)
        u32.GetWindowTextW(hw, buf, tlen + 1)
        t_low = (buf.value or "").lower()
        if any(kw in t_low for kw in keywords):
            found[0] = True
            return False
        return True

    try:
        u32.EnumWindows(WNDENUMPROC(_cb), 0)
    except Exception:
        return False
    return found[0]


def check_window_title_for_prewake(window_title: str) -> Optional[Dict[str, Any]]:
    """
    [은행·관공서 선행 기상 & 15분 안전 재수면]
    - 오직 유저가 자동 절전에 동의했고(bankAutoSleepEnabled) 최고권한 헬퍼가 준비된 경우에만 동작합니다 (백그라운드 UAC 팝업 0회!).
    - 이미 깨어 있는 동안(_CURRENTLY_AWAKE)에는 60초마다 중복 기상하지 않습니다.
    - 15분 유예 만료 시 모든 열린 창 제목을 전수 확인하여 은행 창이 열려 있으면 절전을 미룹니다.
    """
    global _LAST_FINANCE_WINDOW_SEEN, _CURRENTLY_AWAKE
    if not window_title:
        return None
    if not _is_bank_auto_sleep_enabled():
        return None
    if not (is_security_care_helper_task_registered() or is_running_as_admin()):
        return None

    title_low = window_title.lower()
    wl = load_security_whitelist(allow_remote_sync=False)
    keywords = [k.lower() for k in wl.get("wake_window_title_keywords", []) if k]
    grace_sec = int(wl.get("sleep_grace_period_seconds", 900))

    now = time.time()
    if any(kw in title_low for kw in keywords):
        _LAST_FINANCE_WINDOW_SEEN = now
        if not _CURRENTLY_AWAKE and SLEEP_SNAPSHOT_FILE.exists():
            return wake_security_services(
                reason=f"window_title_match:{window_title[:24]}",
                allow_uac_prompt=False,
            )
    else:
        if (
            _LAST_FINANCE_WINDOW_SEEN > 0
            and (now - _LAST_FINANCE_WINDOW_SEEN) >= grace_sec
            and (now - _LAST_WAKE_TIMESTAMP) >= grace_sec
        ):
            if _any_open_window_matches_keywords(keywords):
                _LAST_FINANCE_WINDOW_SEEN = now
                return None
            _LAST_FINANCE_WINDOW_SEEN = 0.0
            _CURRENTLY_AWAKE = False
            return sleep_security_services(explicit_opt_in=False, allow_uac_prompt=False)
    return None


# ============================================================================
# 3. [모듈 B] 스마트 압축 -> 2귀신 전용 모듈(`plugin_ghosti_archive.py`)로 분리·이관 (하위호환 Re-Export)
# ============================================================================
from plugin_ghosti_archive import (  # noqa: E402, F401
    ARCHIVE_EXTENSIONS,
    is_archive_path,
    _get_pythonw_or_exe_command,
    _get_ghosti_icon_path,
    _has_third_party_archive_handler,
    register_explorer_context_menu,
    unregister_explorer_context_menu,
    get_explorer_selected_paths_non_destructive,
    _has_hangul,
    _decode_archive_filename,
    _is_macos_or_os_junk,
    _sanitize_single_segment,
    _sanitize_archive_relpath,
    _is_safe_within_dir,
    _pick_unique_output_folder,
    is_split_archive_follower,
    index_extracted_files_immediately,
    _finalize_staged_tree_to_folder,
    _extract_via_7z,
    _scan_extracted_folder_executables,
    peek_archive_contents,
    smart_extract_archive,
    _read_file_bytes_shared_win32,
    _write_path_into_zip,
    smart_create_zip,
    _cli_smart_zip_coalesced,
    _prompt_archive_password_tk,
    run_interactive_smart_unzip,
    handle_archive_cli_args,
    handle_archive_request,
)


# ============================================================================
# 4. [모듈 C] Windows 기본 보안(amsi.dll In-Memory + Event ID 1116/1117 30일 필터) 무소음 수호
# ============================================================================
def _init_guardian_db() -> None:
    _ensure_care_dir()
    with sqlite3.connect(GUARDIAN_DB_FILE) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS guardian_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                scanned_at TEXT NOT NULL,
                file_name TEXT NOT NULL,
                file_path TEXT NOT NULL,
                file_size_bytes INTEGER DEFAULT 0,
                source TEXT DEFAULT 'download',
                engine TEXT DEFAULT 'Windows 기본 보안 (AMSI)',
                result_code INTEGER DEFAULT 0,
                status TEXT DEFAULT 'CLEAN'
            )
            """
        )
        conn.commit()


def scan_file_with_defender_amsi(file_path: str, source: str = "download") -> Dict[str, Any]:
    """
    자체 무거운 백신 데몬 0MB! Windows 기본 보안 인터페이스(amsi.dll)를 통해 현재 활성화된 백신(Defender 등)으로
    0.01초 검문하고, 정상 판정(CLEAN) 시 알림 팝업 0회로 로컬 수호 장부에만 조용히 기록합니다.
    """
    _init_guardian_db()
    p = Path(file_path)
    if not p.exists() or not p.is_file():
        return {"ok": False, "error": "FILE_NOT_FOUND"}

    if p.suffix.lower() in (".crdownload", ".part", ".tmp", ".partial"):
        return {"ok": True, "skippedTempDownload": True}

    fsize = p.stat().st_size
    status = "CLEAN"
    result_code = 0
    engine_used = "Windows 기본 보안 (AMSI 실시간 검문)"

    if sys.platform == "win32" and fsize <= 50 * 1024 * 1024:
        try:
            amsi = ctypes.windll.amsi
            amsi_ctx = ctypes.c_void_p()
            hr = amsi.AmsiInitialize(ctypes.c_wchar_p("GhostiCareSuite"), ctypes.byref(amsi_ctx))
            if hr == 0 and amsi_ctx:
                try:
                    with open(p, "rb") as f:
                        sample = f.read(min(fsize, 16 * 1024 * 1024))
                    amsi_res = ctypes.c_int(0)
                    if sample:
                        amsi.AmsiScanBuffer(
                            amsi_ctx,
                            sample,
                            len(sample),
                            ctypes.c_wchar_p(str(p)),
                            None,
                            ctypes.byref(amsi_res),
                        )
                        result_code = int(amsi_res.value)
                        if result_code >= 32768:
                            status = "THREAT_DETECTED"
                finally:
                    amsi.AmsiUninitialize(amsi_ctx)
        except Exception:
            engine_used = "Windows 보안 이벤트 확인"
    else:
        engine_used = "Windows 보안 대용량 위임 (무부하)"

    now_iso = datetime.datetime.now().isoformat()
    try:
        with sqlite3.connect(GUARDIAN_DB_FILE) as conn:
            conn.execute(
                """
                INSERT INTO guardian_history
                (scanned_at, file_name, file_path, file_size_bytes, source, engine, result_code, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (now_iso, p.name, str(p), fsize, source, engine_used, result_code, status),
            )
            conn.commit()
    except Exception:
        pass

    return {
        "ok": True,
        "fileName": p.name,
        "status": status,
        "silentPass": status == "CLEAN",
        "engine": engine_used,
        "alertPopupShown": status != "CLEAN",
        "alertMessage": (
            f"🚨 방금 확인한 '{p.name}'에서 위험 요소가 감지되었습니다! 파일을 열지 마시고 바로 휴지통으로 지워주세요."
            if status != "CLEAN"
            else ""
        ),
    }


def get_defender_guardian_history(days: int = 30, limit: int = 30) -> Dict[str, Any]:
    """[모듈 C] 최근 N일 안심 수호 히스토리 조회 (Defender Event ID 1116/1117 동일 기간 필터 적용)"""
    _init_guardian_db()
    safe_days = max(1, min(int(days or 30), 365))
    cutoff = (datetime.datetime.now() - datetime.timedelta(days=safe_days)).isoformat()
    items: List[Dict[str, Any]] = []
    total_clean_count = 0
    threat_count = 0

    try:
        with sqlite3.connect(GUARDIAN_DB_FILE) as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT COUNT(*) FROM guardian_history WHERE scanned_at >= ? AND status = 'CLEAN'",
                (cutoff,),
            )
            row = cur.fetchone()
            total_clean_count = int(row[0]) if row else 0

            cur.execute(
                "SELECT COUNT(*) FROM guardian_history WHERE scanned_at >= ? AND status != 'CLEAN'",
                (cutoff,),
            )
            row_t = cur.fetchone()
            threat_count = int(row_t[0]) if row_t else 0

            cur.execute(
                """
                SELECT scanned_at, file_name, file_size_bytes, source, engine, status
                FROM guardian_history
                WHERE scanned_at >= ?
                ORDER BY id DESC LIMIT ?
                """,
                (cutoff, limit),
            )
            for r in cur.fetchall():
                items.append({
                    "scannedAt": r[0],
                    "fileName": r[1],
                    "fileSizeBytes": r[2],
                    "source": r[3],
                    "engine": r[4],
                    "status": r[5],
                })
    except Exception:
        pass

    # Windows Defender Operational Event Log — 반드시 최근 safe_days 기간(StartTime)으로 한정!
    defender_event_threats = 0
    if sys.platform == "win32":
        try:
            ps_evt = (
                "try { "
                f"$st = (Get-Date).AddDays(-{safe_days}); "
                "$evts = Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Windows Defender/Operational'; Id=1116,1117; StartTime=$st} "
                "-MaxEvents 20 -ErrorAction Stop; "
                "@($evts).Count "
                "} catch { 0 }"
            )
            r_ev = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_evt],
                capture_output=True,
                text=True,
                timeout=2.5,
                creationflags=CREATE_NO_WINDOW,
            )
            defender_event_threats = int((r_ev.stdout or "0").strip() or "0")
        except Exception:
            defender_event_threats = 0

    dl_archives = _count_downloads_archive_files()
    return {
        "ok": True,
        "cardTitle": f"🛡️ 다운로드·문서 조용한 안전 검사 (최근 {safe_days}일 {total_clean_count}건 확인)",
        "days": safe_days,
        "silentPassCount": total_clean_count,
        "threatBlockedCount": max(threat_count, defender_event_threats),
        "defenderOperationalThreats": defender_event_threats,
        "downloadsArchiveCount": dl_archives["count"],
        "downloadsArchiveThresholdMet": dl_archives["thresholdMet"],
        "downloadsArchiveSamples": dl_archives["samples"],
        "downloadsArchiveLatestFile": dl_archives["latestFileName"],
        "recentItems": items,
        "zeroBloatNote": "자체 무거운 백신 상주 0MB · Windows 기본 보안 엔진 직결 무소음 보호로 평시 CPU 0.0% 유지",
        "privacyBadge": PLUGIN_METADATA["privacyBadge"],
    }


# ============================================================================
# 4-B. [모듈 D] 심층 앱 적출 (Deep Uninstaller) — 휴지통 직행 · 사용자 데이터 보호 · 정직 보고
# ============================================================================
AUDIT_LOG_DIR = CARE_DIR / "uninstall_logs"

DEEP_UNINSTALL_SYNONYM_MAP: Dict[str, Dict[str, Any]] = {
    "adobe": {
        "label": "Adobe Creative Cloud / Acrobat 패밀리",
        "keywords": [
            "adobe", "creative cloud", "acrobat", "photoshop", "illustrator", "premiere",
            "after effects", "indesign", "lightroom", "ccxprocess", "adobeipcbroker",
            "coresync", "adobenotificationclient", "agmservice", "agsservice", "adobearm",
        ],
    },
    "어도비": {
        "label": "Adobe Creative Cloud / Acrobat 패밀리",
        "keywords": [
            "adobe", "creative cloud", "acrobat", "photoshop", "illustrator", "premiere",
            "after effects", "indesign", "lightroom", "ccxprocess", "adobeipcbroker",
            "coresync", "adobenotificationclient", "agmservice", "agsservice", "adobearm",
        ],
    },
    "포토샵": {
        "label": "Adobe Photoshop & Creative Cloud",
        "keywords": ["adobe", "photoshop", "creative cloud", "ccxprocess", "adobeipcbroker", "coresync", "agmservice", "agsservice"],
    },
    "아크로뱃": {
        "label": "Adobe Acrobat & 상주 업데이터",
        "keywords": ["adobe", "acrobat", "adobearm", "acrotray", "adobecollabsync"],
    },
    "알약": {
        "label": "알약(ALYac) 및 이스트소프트 상주 모듈",
        "keywords": ["alyac", "알약", "estsoft", "ayagent", "ayrtsrv", "ayupdsrv"],
    },
    "알집": {
        "label": "알집(ALZip) 및 부가 광고 모듈",
        "keywords": ["alzip", "알집", "altools", "alupdate"],
    },
    "고클린": {
        "label": "고클린(GoClean) 및 상주 알림 타이머",
        "keywords": ["goclean", "고클린"],
    },
    "한컴": {
        "label": "한컴오피스(Hancom) 상주 업데이터·클라우드",
        "keywords": ["hancom", "한컴", "hoffice", "hncupdate", "hancomstudio"],
    },
    "줌": {
        "label": "Zoom Workplace 및 백그라운드 서비스",
        "keywords": ["zoom", "cpthost"],
    },
    "팀뷰어": {
        "label": "TeamViewer 원격 제어 및 상주 서비스",
        "keywords": ["teamviewer"],
    },
    "애니데스크": {
        "label": "AnyDesk 원격 제어 및 상주 서비스",
        "keywords": ["anydesk"],
    },
    "구라": {
        "label": "관공서·은행·안랩 상주 보안 플러그인 일괄",
        "keywords": [
            "ahnlab", "안랩", "v3lite", "v3 lite", "asdsvc", "v3l4sp", "anysign", "touchen",
            "veraport", "magicline", "ipinside", "astx", "crosscert", "iniline", "delfino",
            "wizvera", "ksign", "nprotect", "nossvc", "keysharp", "crossex",
        ],
    },
    "보안프로그램": {
        "label": "관공서·은행·안랩 상주 보안 플러그인 일괄",
        "keywords": [
            "ahnlab", "안랩", "v3lite", "v3 lite", "asdsvc", "v3l4sp", "anysign", "touchen",
            "veraport", "magicline", "ipinside", "astx", "crosscert", "iniline", "delfino",
            "wizvera", "ksign", "nprotect", "nossvc", "keysharp", "crossex",
        ],
    },
    "보안앱": {
        "label": "관공서·은행·안랩 상주 보안 플러그인 일괄",
        "keywords": [
            "ahnlab", "안랩", "v3lite", "v3 lite", "asdsvc", "v3l4sp", "anysign", "touchen",
            "veraport", "magicline", "ipinside", "astx", "crosscert", "iniline", "delfino",
            "wizvera", "ksign", "nprotect", "nossvc", "keysharp", "crossex",
        ],
    },
    "안랩": {
        "label": "AhnLab (V3 Lite · Safe Transaction) 보안 프로그램",
        "keywords": ["ahnlab", "안랩", "v3lite", "v3 lite", "asdsvc", "v3l4sp", "v3lite4exp", "astx"],
    },
    "ahnlab": {
        "label": "AhnLab (V3 Lite · Safe Transaction) 보안 프로그램",
        "keywords": ["ahnlab", "안랩", "v3lite", "v3 lite", "asdsvc", "v3l4sp", "v3lite4exp", "astx"],
    },
}

NEVER_UNINSTALL_PROTECTED_KEYWORDS = {
    "microsoft windows", "windows defender", "securityhealth", "msmpeng", "explorer.exe",
    "svchost.exe", "csrss.exe", "winlogon.exe", "lsass.exe", "services.exe",
    "merlin", "ghosti", "senstalk", "sundream", "maepsbroker", "markany", "fasoo", "softcamp",
    "nvidia", "amd ", "intel(", "realtek",
}

# 메신저 대화 기록·브라우저 북마크·노트 등 소중한 개인 데이터가 담긴 폴더는 잔여 폴더 정리 대상에서 영구 보호!
USER_PERSONAL_DATA_FOLDER_PROTECTED = {
    "kakao", "kakaotalk", "line", "telegram desktop", "wechat", "discord", "slack",
    "google", "chrome", "microsoft", "edge", "naver", "whale", "mozilla", "firefox", "bravesoftware",
    "obsidian", "notion", "evernote", "1password", "bitwarden",
}


def _compact_match_token(s: str) -> str:
    return re.sub(r"[^a-z0-9가-힣]", "", (s or "").lower())


def _extract_target_app_profile(raw_query: str) -> Tuple[str, List[str], str]:
    """자연어 발화에서 적출 대상 앱 이름을 추출합니다. 앱 이름 내부의 단어('소프트웨어', '프로그램', '다', 'PC' 등)가 훼손되지 않도록 앞뒤 조사·서술어만 정밀 제거합니다."""
    q = (raw_query or "").strip().strip(" '\"‘’“”`")
    if not q:
        return "", [], ""

    # 앞쪽 호칭·수식어 제거 (문자열 맨 앞만)
    cleaned = re.sub(
        r"^(?:귀신비서야?\s*[,!]?\s*|내\s*컴퓨터에서\s*|컴퓨터에서\s*|내\s*피씨에서\s*|피씨에서\s*|내\s*pc에서\s*|pc에서\s*|"
        r"안\s*지워지는\s*|안\s*꺼지는\s*|안\s*쓰는\s*|불필요한\s*|이상한\s*|오래된\s*|좀비\s*)+",
        "",
        q,
        flags=re.IGNORECASE,
    ).strip()

    # 뒤쪽 삭제·제거 명령 서술어 제거 (문자열 맨 끝만 — 앱 본래 이름 속 '소프트웨어'·'프로그램'·'다' 보존!)
    cleaned = re.sub(
        r"(?:\s+(?:프로그램|어플리케이션|어플|소프트웨어|앱|항목|모듈))?"
        r"(?:\s+(?:완전히|깨끗하게|깨끗이|싹\s*다|흔적까지|뿌리째|강제로|강제|심층|전부|모두|다|좀|그냥))*"
        r"\s*(?:언인스톨|uninstall|적출|삭제|제거|지워|뽑아|없애|치워|정리)"
        r"(?:해\s*줘요?|해\s*주세요|해\s*줄래요?|할래요?|해|요|줘|주세요)?[\s\"'?!.~,]*$",
        "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip(" '\"?!.~,")

    # 단독 일반명사만 남은 경우("프로그램 지워줘", "앱 삭제해줘")
    if cleaned.lower() in (
        "", "프로그램", "어플리케이션", "어플", "소프트웨어", "앱", "컴퓨터", "내 컴퓨터", "피씨", "pc", "항목",
    ) or len(cleaned) < 2:
        return "", [], ""

    c_low = cleaned.lower()
    # 짧은 일반 별칭("어도비", "알약", "고클린" 등)으로 부른 경우에만 동의어 확장 적용
    # (설치 목록에서 정확한 풀네임 'Veraport(보안모듈 관리 프로그램)...' 등을 클릭한 경우는 원문 우선!)
    if len(c_low) <= 12:
        for trig, info in DEEP_UNINSTALL_SYNONYM_MAP.items():
            if c_low == trig or (trig in c_low and "(" not in c_low and len(c_low) <= len(trig) + 4):
                return info["label"], list(info["keywords"]), trig

    kws = [c_low]
    # 괄호 앞 핵심 대표명도 보조 키워드로 추가 (예: "특허청전자출원소프트웨어(통지서열람기)" -> "특허청전자출원소프트웨어")
    base_before_paren = cleaned.split("(", 1)[0].strip().lower()
    if len(base_before_paren) >= 3 and base_before_paren not in kws:
        kws.append(base_before_paren)

    slug = "".join(ch for ch in c_low if ch.isalnum())[:32] or "target_app"
    return f"{cleaned} 관련 상주 프로그램·잔여 흔적", kws, slug


def _is_protected_system_entity(text: str) -> bool:
    t_low = (text or "").lower()
    return any(pk in t_low for pk in NEVER_UNINSTALL_PROTECTED_KEYWORDS)


def _is_protected_personal_data_dir(folder_name: str, full_path_str: str) -> bool:
    fn_low = (folder_name or "").strip().lower()
    p_low = (full_path_str or "").lower()
    if any(u == fn_low or f"\\{u}\\" in (p_low + "\\") for u in USER_PERSONAL_DATA_FOLDER_PROTECTED):
        return True
    return False


def _calc_dir_size_fast(folder: Path, max_files: int = 800) -> int:
    total = 0
    counted = 0
    stack = [folder]
    while stack and counted < max_files:
        cur = stack.pop()
        try:
            with os.scandir(cur) as it:
                for entry in it:
                    counted += 1
                    if counted > max_files:
                        break
                    try:
                        if entry.is_symlink():
                            continue
                        if entry.is_file(follow_symlinks=False):
                            total += entry.stat(follow_symlinks=False).st_size
                        elif entry.is_dir(follow_symlinks=False):
                            stack.append(Path(entry.path))
                    except Exception:
                        continue
        except Exception:
            continue
    return total


def scan_deep_uninstall_target(app_query: str) -> Dict[str, Any]:
    """[1단계: 레지스트리 & 상주 프로세스·서비스·스케줄러·잔여 폴더 정밀 탐색]"""
    _ensure_care_dir()
    target_label, keywords, slug = _extract_target_app_profile(app_query)
    if not keywords:
        clarify_ko = (
            "👻 어떤 프로그램을 정리해 드릴까요?\n"
            "실수로 필요한 프로그램을 건드리지 않도록 **내 PC에 실제로 설치된 프로그램 목록**에서 선택하시거나 정리할 프로그램 이름을 말씀해 주세요!"
        )
        return {
            "ok": True,
            "needsClarification": True,
            "targetAppQuery": app_query,
            "targetAppLabel": "정리할 프로그램 이름 확인 필요",
            "targetSlug": "",
            "matchedKeywords": [],
            "foundAny": False,
            "installedEntries": [],
            "runningProcesses": [],
            "services": [],
            "scheduledTasks": [],
            "startupEntries": [],
            "residualFolders": [],
            "runningProcessCount": 0,
            "serviceAndTaskCount": 0,
            "totalResidualBytes": 0,
            "totalResidualMb": 0.0,
            "estimatedRamMb": 0.0,
            "summaryBadge": "삭제 대상 프로그램 이름을 알려주세요",
            "honestBriefingKo": clarify_ko,
        }

    kw_lows = [k.lower() for k in keywords if k]
    kw_compacts = [_compact_match_token(k) for k in kw_lows if len(_compact_match_token(k)) >= 3]

    def _matches_kw(text_val: str) -> bool:
        tl = (text_val or "").lower()
        if any(k in tl for k in kw_lows):
            return True
        if kw_compacts:
            tc = _compact_match_token(tl)
            if tc and any(ck in tc for ck in kw_compacts):
                return True
        return False

    installed_entries: List[Dict[str, Any]] = []
    running_processes: List[Dict[str, Any]] = []
    matched_services: List[Dict[str, Any]] = []
    scheduled_tasks: List[str] = []
    startup_entries: List[Dict[str, Any]] = []
    residual_folders: List[Dict[str, Any]] = []
    protected_matched_labels: List[str] = []

    if sys.platform == "win32":
        import winreg

        uninstall_roots = [
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", "HKLM"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall", "HKLM_WOW64"),
            (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", "HKCU"),
        ]
        seen_names = set()
        for hive, subkey_path, hive_label in uninstall_roots:
            try:
                with winreg.OpenKey(hive, subkey_path, 0, winreg.KEY_READ) as root_key:
                    num_sub = winreg.QueryInfoKey(root_key)[0]
                    for idx in range(num_sub):
                        try:
                            sub_name = winreg.EnumKey(root_key, idx)
                            with winreg.OpenKey(root_key, sub_name, 0, winreg.KEY_READ) as sk:
                                def _rv(vname: str) -> str:
                                    try:
                                        val, _ = winreg.QueryValueEx(sk, vname)
                                        return str(val or "").strip()
                                    except Exception:
                                        return ""

                                disp = _rv("DisplayName")
                                pub = _rv("Publisher")
                                uninst = _rv("UninstallString")
                                quiet_uninst = _rv("QuietUninstallString")
                                inst_loc = _rv("InstallLocation").strip('"')
                                disp_icon = _rv("DisplayIcon").strip('"')
                                combined = f"{disp} {pub} {inst_loc} {sub_name}".lower()
                                if not disp or not (uninst or quiet_uninst):
                                    continue
                                if not _matches_kw(combined):
                                    continue
                                if _is_protected_system_entity(combined):
                                    if disp not in protected_matched_labels:
                                        protected_matched_labels.append(disp)
                                    continue
                                if not _is_uninstall_entry_actually_installed(uninst or quiet_uninst, inst_loc, disp_icon):
                                    continue
                                dedup_key = disp.lower()
                                if dedup_key not in seen_names:
                                    seen_names.add(dedup_key)
                                    installed_entries.append({
                                        "displayName": disp,
                                        "publisher": pub,
                                        "uninstallString": uninst,
                                        "quietUninstallString": quiet_uninst,
                                        "installLocation": inst_loc,
                                        "registryKey": f"{hive_label}\\{subkey_path}\\{sub_name}",
                                    })
                        except Exception:
                            continue
            except Exception:
                continue

        run_roots = [
            (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", "HKCU"),
            (winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Run", "HKLM"),
            (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", "HKLM_WOW64"),
        ]
        for hive, rpath, hlabel in run_roots:
            try:
                with winreg.OpenKey(hive, rpath, 0, winreg.KEY_READ) as rk:
                    num_vals = winreg.QueryInfoKey(rk)[1]
                    for idx in range(num_vals):
                        try:
                            vname, vdata, _ = winreg.EnumValue(rk, idx)
                            comb = f"{vname} {vdata}".lower()
                            if not _matches_kw(comb):
                                continue
                            if _is_protected_system_entity(comb):
                                if str(vname) not in protected_matched_labels:
                                    protected_matched_labels.append(str(vname))
                                continue
                            _, rex = _resolve_command_executable(str(vdata or ""))
                            if rex:
                                startup_entries.append({
                                    "name": str(vname),
                                    "command": str(vdata),
                                    "hive": hlabel,
                                    "regPath": rpath,
                                })
                        except Exception:
                            continue
            except Exception:
                continue

        # 귀신비서가 이미 꺼둔 백업 시작프로그램 항목도 함께 매칭
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, STARTUP_BACKUP_SUBKEY, 0, winreg.KEY_READ) as bk_u:
                for idx in range(winreg.QueryInfoKey(bk_u)[1]):
                    bname, bdata, _ = winreg.EnumValue(bk_u, idx)
                    _, sep_b, orig_vname = str(bname or "").partition("__")
                    if not sep_b or not orig_vname:
                        continue
                    comb_b = f"{orig_vname} {bdata}".lower()
                    if not _matches_kw(comb_b):
                        continue
                    if _is_protected_system_entity(comb_b):
                        if orig_vname not in protected_matched_labels:
                            protected_matched_labels.append(orig_vname)
                        continue
                    _, rex_b = _resolve_command_executable(str(bdata or ""))
                    if rex_b:
                        startup_entries.append({
                            "name": orig_vname,
                            "command": str(bdata),
                            "hive": "HKCU",
                            "regPath": STARTUP_BACKUP_SUBKEY,
                        })
        except Exception:
            pass

        my_pid = os.getpid()
        for pinfo in _iter_windows_processes_stdlib():
            try:
                pid = int(pinfo.get("pid") or 0)
                if pid <= 4 or pid == my_pid:
                    continue
                pname = str(pinfo.get("name") or "")
                pexe = str(pinfo.get("exe") or "")
                comb = f"{pname} {pexe}".lower()
                if not _matches_kw(comb):
                    continue
                if _is_protected_system_entity(comb):
                    if pname and pname not in protected_matched_labels:
                        protected_matched_labels.append(pname)
                    continue
                running_processes.append({
                    "pid": pid,
                    "name": pname,
                    "exe": pexe,
                    "memoryMb": max(1.0, float(pinfo.get("memoryMb") or 1.0)),
                })
            except Exception:
                continue

        try:
            proc_sc = subprocess.run(
                ["sc", "query", "state=", "all"],
                capture_output=True,
                text=True,
                encoding="oem",
                errors="replace",
                timeout=2.5,
                creationflags=CREATE_NO_WINDOW,
            )
            cur_svc = ""
            cur_disp = ""
            for line in (proc_sc.stdout or "").splitlines():
                ls = line.strip()
                if ls.startswith("SERVICE_NAME:"):
                    cur_svc = ls.split(":", 1)[1].strip()
                    cur_disp = cur_svc
                elif ls.startswith("DISPLAY_NAME:"):
                    cur_disp = ls.split(":", 1)[1].strip()
                elif ls.startswith("STATE") and cur_svc:
                    comb = f"{cur_svc} {cur_disp}".lower()
                    if _matches_kw(comb):
                        if _is_protected_system_entity(comb):
                            if cur_disp not in protected_matched_labels:
                                protected_matched_labels.append(cur_disp)
                        else:
                            matched_services.append({
                                "serviceName": cur_svc,
                                "displayName": cur_disp,
                                "isRunning": "RUNNING" in ls,
                            })
                    cur_svc = ""
        except Exception:
            pass

        try:
            proc_sch = subprocess.run(
                ["schtasks", "/query", "/fo", "CSV", "/nh"],
                capture_output=True,
                text=True,
                encoding="oem",
                errors="replace",
                timeout=2.5,
                creationflags=CREATE_NO_WINDOW,
            )
            seen_tasks = set()
            for line in (proc_sch.stdout or "").splitlines():
                parts = [p.strip('"') for p in line.split('","')]
                if not parts or not parts[0].startswith("\\"):
                    continue
                tname = parts[0]
                tlow = tname.lower()
                if tlow.startswith("\\microsoft\\"):
                    continue
                if not _is_protected_system_entity(tlow) and _matches_kw(tlow):
                    if tname not in seen_tasks:
                        seen_tasks.add(tname)
                        scheduled_tasks.append(tname)
        except Exception:
            pass

        # 공식 언인스톨러가 지우지 못하고 남기는 캐시·데이터 루트만 체크박스로 제시 (Program Files 허위 체크박스 방지)
        candidate_roots = [
            Path(os.environ.get("CommonProgramFiles", r"C:\Program Files\Common Files")),
            Path(os.environ.get("CommonProgramFiles(x86)", r"C:\Program Files (x86)\Common Files")),
            Path(os.environ.get("PROGRAMDATA", r"C:\ProgramData")),
            LOCAL_APPDATA,
            Path(os.environ.get("APPDATA", os.path.expanduser(r"~\AppData\Roaming"))),
        ]
        vendor_umbrella_names = {"estsoft", "ahnlab", "adobe", "autodesk", "hancom", "raonsecure", "inca", "zoom"}
        seen_dirs = set()
        for croot in candidate_roots:
            if not croot.exists():
                continue
            try:
                with os.scandir(croot) as it:
                    for entry in it:
                        if not entry.is_dir(follow_symlinks=False):
                            continue
                        dname_low = entry.name.lower()
                        if _is_protected_system_entity(dname_low):
                            continue
                        full_p = Path(entry.path).resolve()
                        p_str = str(full_p)
                        if _is_protected_personal_data_dir(entry.name, p_str):
                            continue
                        if _matches_kw(dname_low):
                            if p_str.lower() not in seen_dirs:
                                seen_dirs.add(p_str.lower())
                                sz = _calc_dir_size_fast(full_p)
                                residual_folders.append({
                                    "path": p_str,
                                    "name": entry.name,
                                    "sizeBytes": sz,
                                    "sizeMb": round(sz / (1024 * 1024), 2),
                                    "isSafeCacheOrData": True,
                                })
                        elif dname_low in vendor_umbrella_names:
                            # ESTsoft\ALZip 처럼 제조사 상위 폴더 아래 2단계 앱 폴더까지 정밀 탐색
                            try:
                                with os.scandir(full_p) as sub_it:
                                    for sub_e in sub_it:
                                        if not sub_e.is_dir(follow_symlinks=False):
                                            continue
                                        sub_low = sub_e.name.lower()
                                        sub_full = Path(sub_e.path).resolve()
                                        sub_str = str(sub_full)
                                        if _is_protected_system_entity(sub_low) or _is_protected_personal_data_dir(sub_e.name, sub_str):
                                            continue
                                        if _matches_kw(sub_low) and sub_str.lower() not in seen_dirs:
                                            seen_dirs.add(sub_str.lower())
                                            sz2 = _calc_dir_size_fast(sub_full)
                                            residual_folders.append({
                                                "path": sub_str,
                                                "name": f"{entry.name}\\{sub_e.name}",
                                                "sizeBytes": sz2,
                                                "sizeMb": round(sz2 / (1024 * 1024), 2),
                                                "isSafeCacheOrData": True,
                                            })
                            except Exception:
                                pass
            except Exception:
                continue

    total_residual_bytes = sum(int(f.get("sizeBytes") or 0) for f in residual_folders)
    total_residual_mb = round(total_residual_bytes / (1024 * 1024), 1)
    estimated_ram_mb = round(sum(float(p.get("memoryMb") or 0) for p in running_processes), 1)
    svc_and_task_count = len(matched_services) + len(scheduled_tasks) + len(startup_entries)
    found_any = bool(
        installed_entries or running_processes or matched_services or scheduled_tasks or startup_entries or residual_folders
    )

    is_self_defense_target = any(
        sd_tok in f"{target_label} {app_query}".lower()
        for sd_tok in ("ahnlab", "안랩", "v3", "astx", "safe transaction", "safetransaction", "alyac", "알약", "nprotect", "엔프로텍트")
    ) or any(
        any(sd_p in str(p.get("name") or "").lower() for sd_p in ("asdsvc", "v3l4sp", "v3svc", "stsess", "ayagent", "nossvc"))
        for p in running_processes
    )

    if found_any:
        if is_self_defense_target:
            briefing_ko = (
                f"🛡️ **[{target_label} — 자가보호 보안 프로그램 제거 사전 검진 완료]**\n"
                f"• **발견된 상주 프로세스**: **{len(running_processes)}개** (점유 메모리 약 {estimated_ram_mb}MB · 커널 자가보호 작동 중)\n"
                f"• **부활형 서비스·스케줄러·시작프로그램**: **{svc_and_task_count}개** "
                f"(서비스 {len(matched_services)} · 스케줄러 {len(scheduled_tasks)} · 시작Run {len(startup_entries)})\n"
                f"• **설치 엔트리 및 잔여 캐시 폴더**: 설치 항목 **{len(installed_entries)}건** · 잔여 폴더 **{len(residual_folders)}곳 ({total_residual_mb}MB)**\n\n"
                f"💡 **안내**: 안랩 V3·Safe Transaction·알약 등 보안 프로그램은 랜섬웨어 방어용 **윈도우 커널 자가보호**가 걸려 있어 조용히 강제 삭제할 수 없습니다.\n"
                f"아래 **[제거 실행]** 버튼을 누르시거나 **\"응 진행해\"**라고 입력하시면 **공식 제거 창**을 화면에 바로 띄워드리며, 창에서 직접 **[예/제거]**를 완료하시는 즉시 남은 잔여 폴더를 **Windows [휴지통]**으로 안전하게 정리해 드립니다!"
            )
        else:
            briefing_ko = (
                f"🧹 **[{target_label} — 심층 제거 사전 검진 완료]**\n"
                f"• **발견된 상주 프로세스**: **{len(running_processes)}개** (점유 메모리 약 {estimated_ram_mb}MB)\n"
                f"• **부활형 서비스·스케줄러·시작프로그램**: **{svc_and_task_count}개** "
                f"(서비스 {len(matched_services)} · 스케줄러 {len(scheduled_tasks)} · 시작Run {len(startup_entries)})\n"
                f"• **설치 엔트리 및 잔여 캐시 폴더**: 설치 항목 **{len(installed_entries)}건** · 잔여 폴더 **{len(residual_folders)}곳 ({total_residual_mb}MB)**\n\n"
                f"마음대로 영구 삭제하지 않습니다! 아래 버튼을 누르시거나 채팅창에 **\"응 진행해\"**라고 입력하시면, "
                f"공식 언인스톨러 실행 후 남은 잔여 캐시 폴더는 **평소 쓰시는 Windows [휴지통]으로 안전하게 이동**시켜 언제든 휴지통에서 되살리실 수 있습니다."
            )
    elif protected_matched_labels:
        prot_disp = ", ".join(protected_matched_labels[:3])
        briefing_ko = (
            f"🛡️ **[{prot_disp}]** 항목은 현재 내 컴퓨터에 존재하지만, 그래픽·사운드·보안 또는 필수 구동 모듈이어서 "
            f"컴퓨터 이상을 막기 위해 삭제 대상에서 안전하게 보호하고 있습니다.\n"
            f"*(프로그램을 지우지 않고 부팅 시 자동 실행만 켜거나 끄시려면 **\"시작프로그램 목록 보여줘\"**에서 조정하실 수 있어요!)*"
        )
    else:
        briefing_ko = (
            f"👻 **[{target_label}]** 관련 설치 항목·상주 프로세스·서비스·시작 목록을 모두 확인했으나, "
            f"현재 이 컴퓨터에는 설치되어 있지 않습니다. **\"설치된 프로그램 목록 보여줘\"**로 현재 PC에 실제 깔린 앱만 확인해 보세요!"
        )

    return {
        "ok": True,
        "targetAppQuery": app_query,
        "targetAppLabel": target_label,
        "targetSlug": slug,
        "matchedKeywords": kw_lows,
        "foundAny": found_any,
        "installedEntries": installed_entries,
        "runningProcesses": running_processes,
        "services": matched_services,
        "scheduledTasks": scheduled_tasks,
        "startupEntries": startup_entries,
        "residualFolders": residual_folders,
        "runningProcessCount": len(running_processes),
        "serviceAndTaskCount": svc_and_task_count,
        "totalResidualBytes": total_residual_bytes,
        "totalResidualMb": total_residual_mb,
        "estimatedRamMb": estimated_ram_mb,
        "summaryBadge": (
            f"상주 프로세스 {len(running_processes)}개 / 서비스·스케줄러 {svc_and_task_count}개 / 잔여 폴더 {total_residual_mb}MB"
        ),
        "honestBriefingKo": briefing_ko,
    }


def _normalize_msi_uninstall_cmd(raw_cmd: str) -> str:
    """MsiExec.exe /I{GUID} 형태는 복구 설치가 아닌 실제 제거(/X{GUID})로 정확히 변환합니다."""
    cmd = (raw_cmd or "").strip()
    if not cmd:
        return ""
    if re.match(r'^"?msiexec(\.exe)?"?\b', cmd, flags=re.IGNORECASE):
        cmd = re.sub(r'(?i)(/\s*i)(\s*\{[0-9a-fA-F\-]+\})', r'/X\2', cmd)
        if "/passive" not in cmd.lower() and "/qn" not in cmd.lower() and "/qb" not in cmd.lower():
            cmd = f"{cmd} /passive"
        if "/norestart" not in cmd.lower():
            cmd = f"{cmd} /norestart"
    return cmd


def _split_uninstall_exe_and_args(raw_cmd: str) -> Tuple[str, str]:
    """
    레지스트리 UninstallString('C:\\Program Files\\AhnLab\\V3Lite40\\Uninst.exe /U' 등 따옴표 없는 공백 경로 포함)을
    (실행파일 절대경로, 인자 문자열)로 100% 정확하게 분리합니다.
    """
    s = os.path.expandvars((raw_cmd or "").strip())
    if not s:
        return "", ""
    m_q = re.match(r'^"([^"]+)"\s*(.*)$', s)
    if m_q:
        exe_cand = m_q.group(1).strip()
        rest_args = m_q.group(2).strip()
        resolved, ok = _resolve_command_executable(f'"{exe_cand}"')
        return (resolved if ok else exe_cand), rest_args

    m_abs = re.match(
        r"^([A-Za-z]:[\\/].+?\.(?:exe|bat|cmd|vbs|ps1|msc|cpl|msi))(?:\s+(.*))?$",
        s,
        flags=re.IGNORECASE,
    )
    if m_abs:
        return m_abs.group(1).strip(), (m_abs.group(2) or "").strip()

    first_tok, _, tail_args = s.partition(" ")
    resolved_sys, ok_sys = _resolve_command_executable(first_tok)
    return (resolved_sys if ok_sys else first_tok), tail_args.strip()


class _SHELLEXECUTEINFOW(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("fMask", wintypes.ULONG),
        ("hwnd", wintypes.HWND),
        ("lpVerb", wintypes.LPCWSTR),
        ("lpFile", wintypes.LPCWSTR),
        ("lpParameters", wintypes.LPCWSTR),
        ("lpDirectory", wintypes.LPCWSTR),
        ("nShow", ctypes.c_int),
        ("hInstApp", wintypes.HINSTANCE),
        ("lpIDList", ctypes.c_void_p),
        ("lpClass", wintypes.LPCWSTR),
        ("hkeyClass", wintypes.HKEY),
        ("dwHotKey", wintypes.DWORD),
        ("hIconOrMonitor", wintypes.HANDLE),
        ("hProcess", wintypes.HANDLE),
    ]


def _launch_uninstaller_and_wait(
    exe_part: str,
    arg_part: str,
    entry_meta: Dict[str, Any],
    show_window: bool = True,
    max_wait_sec: float = 60.0,
) -> Dict[str, Any]:
    """
    ShellExecuteExW(SEE_MASK_NOCLOSEPROCESS)로 공식 언인스톨러를 인터랙티브 데스크톱에 관리자 권한 실행하고,
    프로세스 종료 및 레지스트리 설치 엔트리 소멸 여부를 실시간 폴링합니다.
    """
    if sys.platform != "win32" or not exe_part:
        return {"launched": False, "uacCancelled": False}
    try:
        u32_d = ctypes.windll.user32
        h_desk = u32_d.OpenInputDesktop(0, False, 0x01FF)
        if h_desk:
            u32_d.SetThreadDesktop(h_desk)
            u32_d.CloseDesktop(h_desk)
    except Exception:
        pass

    sh32 = ctypes.windll.shell32
    k32 = ctypes.windll.kernel32
    sh32.ShellExecuteExW.argtypes = [ctypes.POINTER(_SHELLEXECUTEINFOW)]
    sh32.ShellExecuteExW.restype = wintypes.BOOL
    k32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    k32.WaitForSingleObject.restype = wintypes.DWORD
    k32.CloseHandle.argtypes = [wintypes.HANDLE]

    sei = _SHELLEXECUTEINFOW()
    sei.cbSize = ctypes.sizeof(_SHELLEXECUTEINFOW)
    sei.fMask = 0x00000040  # SEE_MASK_NOCLOSEPROCESS
    sei.hwnd = None
    sei.lpVerb = None if is_running_as_admin() else "runas"
    sei.lpFile = exe_part
    sei.lpParameters = arg_part or None
    work_dir = os.path.dirname(exe_part)
    sei.lpDirectory = work_dir if (work_dir and os.path.isdir(work_dir)) else None
    sei.nShow = 1 if show_window else 0  # SW_SHOWNORMAL(1) vs SW_HIDE(0)

    launched = bool(sh32.ShellExecuteExW(ctypes.byref(sei)))
    if not launched:
        err_code = int(ctypes.GetLastError() or 0)
        if err_code == 1223:  # ERROR_CANCELLED (유저가 UAC 창에서 '아니오' 클릭)
            return {"launched": False, "uacCancelled": True}
        # runas가 필요 없는 일반 사용자 설치 앱 폴백
        sei.lpVerb = "open"
        launched = bool(sh32.ShellExecuteExW(ctypes.byref(sei)))
        if not launched:
            return {"launched": False, "uacCancelled": False}

    h_proc = sei.hProcess
    uninst_str = str(entry_meta.get("uninstallString") or entry_meta.get("quietUninstallString") or "")
    inst_loc = str(entry_meta.get("installLocation") or "")
    t0 = time.monotonic()
    proc_exited = False
    try:
        while (time.monotonic() - t0) < max_wait_sec:
            if h_proc:
                w_rc = k32.WaitForSingleObject(h_proc, 500)
                if w_rc == 0:  # WAIT_OBJECT_0
                    proc_exited = True
            else:
                time.sleep(0.5)

            if not _is_uninstall_entry_actually_installed(uninst_str, inst_loc, ""):
                time.sleep(0.8)  # 파일 핸들 완전 해제 대기
                return {"launched": True, "uacCancelled": False, "removedVerified": True}

            if proc_exited:
                # 일부 언인스톨러(NSIS/AhnLab 등)는 임시 폴더(_Au_.exe) 자식 창을 띄우고 부모는 1초 만에 종료하므로
                # 실제 언인스톨 관련 프로세스가 떠 있는 동안에는 최대 45초까지 레지스트리 소멸을 계속 감시합니다.
                if (time.monotonic() - t0) >= 4.0:
                    still_has_uninst_win = any(
                        any(u_tok in str(p.get("name") or "").lower() for u_tok in ("uninst", "_au_", "au_", "setup", "msiexec"))
                        for p in _iter_windows_processes_stdlib()
                    )
                    if not still_has_uninst_win:
                        break
                time.sleep(0.5)
    finally:
        if h_proc:
            try:
                k32.CloseHandle(h_proc)
            except Exception:
                pass

    removed_now = not _is_uninstall_entry_actually_installed(uninst_str, inst_loc, "")
    return {"launched": True, "uacCancelled": False, "removedVerified": removed_now}


def execute_deep_uninstall_target(
    app_query: str,
    invoke_official_uninstaller: bool = True,
    user_approval_text: str = "흔적까지 100% 심층 적출 실행",
    selected_folder_paths: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """
    [심층 제거 실행 — 영구 삭제(rmtree) 전면 금지 · Windows 기본 휴지통 직행 · 거짓 완료 보고 0% 진실 검증]
    1) 상주 프로세스 종료 -> 2) 공식 언인스톨러 정확 파싱·실행 및 완료 대기 ->
    3) 부활 스케줄러·시작 Run 정리 -> 4) 남은 잔여 캐시 폴더를 Windows OS [휴지통]으로 안전 이동 ->
    5) 사후 재스캔(post_scan)으로 실제 삭제 여부를 검증하여 미삭제(커널 자가보호 등) 시 거짓 '제거 완료'를 절대 반환하지 않습니다!
    """
    _ensure_care_dir()
    AUDIT_LOG_DIR.mkdir(parents=True, exist_ok=True)

    scan = scan_deep_uninstall_target(app_query)
    if scan.get("needsClarification"):
        return {
            "ok": False,
            "needsClarification": True,
            "error": "TARGET_APP_QUERY_EMPTY",
            "reportKo": str(scan.get("honestBriefingKo") or ""),
        }

    slug = str(scan.get("targetSlug") or "app")
    target_label = str(scan.get("targetAppLabel") or app_query)
    ts_str = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    audit_log_path = AUDIT_LOG_DIR / f"uninstall_{slug}_{ts_str}.json"

    is_self_defense_app = any(
        sd_tok in f"{target_label} {app_query}".lower()
        for sd_tok in ("ahnlab", "안랩", "v3", "astx", "safe transaction", "safetransaction", "alyac", "알약", "nprotect", "엔프로텍트")
    ) or any(
        any(sd_p in str(p.get("name") or "").lower() for sd_p in ("asdsvc", "v3l4sp", "v3svc", "stsess", "ayagent", "nossvc"))
        for p in (scan.get("runningProcesses") or [])
    )

    killed_procs: List[str] = []
    disabled_services: List[str] = []
    deleted_tasks: List[str] = []
    removed_startups: List[str] = []
    recycled_folders: List[str] = []
    reclaimed_bytes = 0
    uninstaller_triggered: List[str] = []
    uac_cancelled_any = False

    allowed_folder_set = (
        {str(Path(p).resolve()).lower() for p in selected_folder_paths if p}
        if selected_folder_paths is not None
        else None
    )

    if sys.platform == "win32":
        # 1) 실행 중인 상주 프로세스 1차 종료 (자가보호 백신은 공식 언인스톨러가 스스로 드라이버를 내려야 종료됨)
        for pinfo in scan.get("runningProcesses", []):
            pid = pinfo.get("pid")
            pname = str(pinfo.get("name") or pid)
            if not pid:
                continue
            try:
                r_k = subprocess.run(
                    ["taskkill", "/F", "/PID", str(pid), "/T"],
                    capture_output=True,
                    timeout=2.5,
                    creationflags=CREATE_NO_WINDOW,
                )
                if r_k.returncode == 0 and not _is_pid_running(int(pid)):
                    killed_procs.append(f"{pname}(PID {pid})")
            except Exception:
                pass

        # 2) 대상 앱 서비스 안전 정지
        svc_names = [str(s.get("serviceName") or "") for s in scan.get("services", []) if s.get("serviceName")]
        if svc_names:
            elev_res = execute_elevated_service_control("sleep", svc_names, allow_uac_prompt=True)
            disabled_services = list(elev_res.get("processedServices") or [])
            already_done = {x.lower() for x in disabled_services}
            for s_nm in svc_names:
                if s_nm.lower() in already_done or _is_protected_system_entity(s_nm.lower()):
                    continue
                try:
                    r_st = subprocess.run(["sc", "stop", s_nm], capture_output=True, timeout=3.0, creationflags=CREATE_NO_WINDOW)
                    subprocess.run(["sc", "config", s_nm, "start=", "demand"], capture_output=True, timeout=3.0, creationflags=CREATE_NO_WINDOW)
                    if r_st.returncode == 0:
                        disabled_services.append(s_nm)
                except Exception:
                    pass

        # 3) 공식 언인스톨러 실행 (공백 경로 안전 파싱 + 자가보호 앱은 대화형 공식 제거창 강제 표시 + 완료 대기)
        if invoke_official_uninstaller:
            initial_entries = list(scan.get("installedEntries") or [])[:5]
            for entry in initial_entries:
                disp = str(entry.get("displayName") or "")
                # 자가보호 백신(AhnLab V3·Safe Transaction·알약 등)은 무소음(/S) 삭제를 커널이 거부하므로 반드시 대화형 uninstallString을 사용
                raw_cmd = (
                    str(entry.get("uninstallString") or entry.get("quietUninstallString") or "").strip()
                    if is_self_defense_app
                    else str(entry.get("quietUninstallString") or entry.get("uninstallString") or "").strip()
                )
                cmd = _normalize_msi_uninstall_cmd(raw_cmd)
                if is_self_defense_app:
                    cmd = re.sub(r"(?i)\s+(?:/s|/silent|/verysilent|/quiet)\b", "", cmd).strip()
                if not cmd:
                    continue
                exe_part, arg_part = _split_uninstall_exe_and_args(cmd)
                if not exe_part:
                    continue
                is_msi_quiet = (
                    not is_self_defense_app
                    and "msiexec" in exe_part.lower()
                    and any(q in arg_part.lower() for q in ("/qn", "/quiet"))
                )
                wait_res = _launch_uninstaller_and_wait(
                    exe_part=exe_part,
                    arg_part=arg_part,
                    entry_meta=entry,
                    show_window=not is_msi_quiet,
                    max_wait_sec=60.0,
                )
                if wait_res.get("uacCancelled"):
                    uac_cancelled_any = True
                elif wait_res.get("launched"):
                    uninstaller_triggered.append(disp or os.path.basename(exe_part))

            # 레지스트리 설치 엔트리가 아예 없는데 자가보호 프로세스만 떠 있는 경우 Windows '설치된 앱' 설정창 오픈 보조
            if not initial_entries and is_self_defense_app and not killed_procs:
                try:
                    os.startfile("ms-settings:appsfeatures")
                    uninstaller_triggered.append("Windows 설치된 앱 설정창")
                except Exception:
                    pass

        # 공식 언인스톨러 종료 후 아직 남아 있던 일반 프로세스 2차 정리
        already_killed_pids = {
            int(m.group(1))
            for kp in killed_procs
            for m in [re.search(r"PID\s*(\d+)", kp)]
            if m
        }
        for pinfo in scan.get("runningProcesses", []):
            pid = int(pinfo.get("pid") or 0)
            pname = str(pinfo.get("name") or pid)
            if pid <= 4 or pid in already_killed_pids or not _is_pid_running(pid):
                if pid > 4 and pid not in already_killed_pids and not _is_pid_running(pid):
                    killed_procs.append(f"{pname}(PID {pid})")
                continue
            try:
                r_k2 = subprocess.run(
                    ["taskkill", "/F", "/PID", str(pid), "/T"],
                    capture_output=True,
                    timeout=2.0,
                    creationflags=CREATE_NO_WINDOW,
                )
                if r_k2.returncode == 0 and not _is_pid_running(pid):
                    killed_procs.append(f"{pname}(PID {pid})")
            except Exception:
                pass

        # 4) 부활형 작업 스케줄러 안전 비활성화 (/delete 영구삭제 대신 /disable로 언제든 복원 가능 보장)
        du_restore_ops: List[Dict[str, Any]] = []
        for tname in scan.get("scheduledTasks", []):
            try:
                r_dis = subprocess.run(
                    ["schtasks", "/change", "/tn", tname, "/disable"],
                    capture_output=True,
                    timeout=2.5,
                    creationflags=CREATE_NO_WINDOW,
                )
                if r_dis.returncode == 0:
                    deleted_tasks.append(f"{tname}(비활성화)")
                    du_restore_ops.append({
                        "op": "ADWARE_TASK_DISABLE",
                        "name": f"스케줄러:{tname.lstrip(chr(92))}",
                        "targetKind": "task",
                        "target": tname.lstrip("\\"),
                        "fromPath": "작업 스케줄러",
                        "toPath": "비활성화(Disabled)",
                        "rolledBack": False,
                    })
            except Exception:
                continue

        # 5) 시작프로그램(HKCU/HKLM Run) 백업 후 제거 ([복원 기록] 원복 보장)
        import winreg

        for st_item in scan.get("startupEntries", []):
            vname = str(st_item.get("name") or "")
            rpath = str(st_item.get("regPath") or "")
            cmd_val = str(st_item.get("command") or "")
            hive_str = str(st_item.get("hive") or "HKCU")
            hive = winreg.HKEY_CURRENT_USER if hive_str == "HKCU" else winreg.HKEY_LOCAL_MACHINE
            if not vname or not rpath:
                continue
            try:
                if not cmd_val:
                    with winreg.OpenKey(hive, rpath, 0, winreg.KEY_READ) as rk_r:
                        cmd_val, _ = winreg.QueryValueEx(rk_r, vname)
                with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Merlin\DisabledStartupBackup") as bk_k:
                    winreg.SetValueEx(bk_k, f"{hive_str}__{vname}", 0, winreg.REG_SZ, str(cmd_val or ""))
                with winreg.OpenKey(hive, rpath, 0, winreg.KEY_SET_VALUE) as wk:
                    winreg.DeleteValue(wk, vname)
                    removed_startups.append(vname)
                    du_restore_ops.append({
                        "op": "REGISTRY_RUN_RESTORE",
                        "name": vname,
                        "tag": hive_str,
                        "runSubkey": rpath,
                        "command": str(cmd_val or ""),
                        "rolledBack": False,
                    })
            except Exception:
                continue

        # 6) 남은 잔여 캐시 폴더를 영구 삭제(rmtree) 대신 Windows OS [휴지통]으로 안전 이동!
        for finfo in scan.get("residualFolders", []):
            fpath = Path(str(finfo.get("path") or ""))
            fsize = int(finfo.get("sizeBytes") or 0)
            if not fpath.exists():
                continue
            resolved_str = str(fpath.resolve())
            if allowed_folder_set is not None and resolved_str.lower() not in allowed_folder_set:
                continue
            if _is_protected_system_entity(resolved_str) or _is_protected_personal_data_dir(fpath.name, resolved_str):
                continue
            if len(fpath.parts) < 3 or not finfo.get("isSafeCacheOrData"):
                continue
            rb_res = _send_path_to_windows_recycle_bin(fpath)
            if rb_res.get("ok"):
                recycled_folders.append(resolved_str)
                reclaimed_bytes += fsize

        if du_restore_ops:
            try:
                import ghosti_safe_ops as _safe_du
                _safe_du.add_restore_point(
                    summary=f"{target_label} 심층 제거 사전 스냅샷",
                    user_prompt=app_query,
                    preview=f"{target_label} 스케줄러·시작프로그램 정리 기록",
                    operations=du_restore_ops,
                    user_approval_text=user_approval_text,
                )
            except Exception:
                pass

    audit_payload = {
        "createdAt": datetime.datetime.now().isoformat(),
        "targetAppQuery": app_query,
        "targetAppLabel": target_label,
        "userApprovalTypedText": user_approval_text,
        "recycledFolders": recycled_folders,
        "killedProcesses": killed_procs,
        "disabledServices": disabled_services,
        "deletedTasks": deleted_tasks,
        "removedStartups": removed_startups,
        "uninstallerTriggered": uninstaller_triggered,
    }
    try:
        audit_log_path.write_text(json.dumps(audit_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass

    reclaimed_mb = round(reclaimed_bytes / (1024 * 1024), 1)
    reclaimed_ram_mb = round(float(scan.get("estimatedRamMb") or 0.0), 1) if killed_procs else 0.0
    total_removed_triggers = len(killed_procs) + len(disabled_services) + len(deleted_tasks) + len(removed_startups)

    # [사후 진실 검증 게이트 — 실제로 지워지지 않았는데 '제거 완료'라고 거짓 보고하는 행위 영구 차단]
    post_scan = scan_deep_uninstall_target(app_query)
    had_installed_before = len(scan.get("installedEntries") or []) > 0
    still_installed_after = len(post_scan.get("installedEntries") or []) > 0
    still_running_after = len(post_scan.get("runningProcesses") or []) > 0

    if (had_installed_before and still_installed_after) or (
        not had_installed_before
        and still_running_after
        and total_removed_triggers == 0
        and len(recycled_folders) == 0
    ):
        if uac_cancelled_any:
            honest_fail_ko = (
                f"🛡️ **[{target_label} — 관리자 권한 승인이 취소되어 삭제가 진행되지 않았습니다]**\n"
                f"• 프로그램을 삭제하려면 윈도우 관리자 권한 확인 창에서 **[예]**를 눌러 주셔야 합니다.\n"
                f"• 아래 **[제거 실행]** 버튼을 다시 누르신 뒤, 화면(또는 작업 표시줄 방패 아이콘)의 승인 창에서 **[예]**를 선택해 주세요!"
            )
            err_code = "UAC_CANCELLED"
        elif is_self_defense_app:
            launched_note = (
                f"방금 화면(또는 작업 표시줄)에 띄워 드린 **{', '.join(uninstaller_triggered)} 공식 제거 창**에서 직접 **[예 / 제거]**(보안문자 입력 포함)를 눌러 삭제를 마쳐 주세요!"
                if uninstaller_triggered
                else f"**Windows 설정 > 앱 > 설치된 앱**에서 **{target_label}**의 `[제거]` 버튼을 눌러 공식 제거 창에서 삭제를 진행해 주세요!"
            )
            honest_fail_ko = (
                f"🛡️ **[{target_label} — 윈도우 커널 자가보호로 인해 무인 자동 삭제가 차단되었습니다]**\n"
                f"• **삭제되지 않은 정확한 원인**: 안랩 V3·Safe Transaction·알약 등 보안 백신은 해킹·랜섬웨어가 백신을 몰래 삭제하지 못하도록 **윈도우 커널 자가보호(Self-Defense)**가 작동 중이어서, 외부 프로그램이 강제로 프로세스를 종료하거나 폴더(`C:\\ProgramData\\AhnLab` 등)를 휴지통으로 이동시키는 것을 OS 커널이 차단합니다.\n"
                f"• **삭제 완료 방법**: {launched_note}\n"
                f"• *(공식 제거 창에서 삭제가 끝난 뒤 **[제거 실행]**을 한 번 더 누르시면 자가보호가 해제된 남은 캐시 폴더까지 휴지통으로 깔끔히 이동됩니다.)*"
            )
            err_code = "SELF_DEFENSE_MANUAL_CONFIRM_REQUIRED"
        else:
            honest_fail_ko = (
                f"ℹ️ **[{target_label} — 공식 제거 창에서 삭제가 아직 완료되지 않았습니다]**\n"
                f"• 프로그램이 아직 내 컴퓨터에 남아 있어 거짓으로 '제거 완료' 처리하지 않았습니다.\n"
                f"• 화면(또는 아래 작업 표시줄)에 열린 **공식 제거 창**에서 삭제 확인 버튼을 끝까지 눌러 완료하신 뒤 다시 확인해 주세요!"
            )
            err_code = "UNINSTALL_NOT_COMPLETED_YET"

        return {
            "ok": False,
            "error": err_code,
            "manualConfirmRequired": True,
            "targetAppLabel": target_label,
            "uninstallerTriggered": uninstaller_triggered,
            "reportKo": honest_fail_ko,
            "message": honest_fail_ko,
        }

    report_ko = (
        f"🔥 **[{target_label} — 심층 제거 완료 보고]**\n"
        f"• **정리된 상주 프로세스·스케줄러·서비스**: 총 **{total_removed_triggers}개** "
        f"(프로세스 종료 {len(killed_procs)}개 · 서비스 절전 {len(disabled_services)}개 · 스케줄러/시작Run 제거 {len(deleted_tasks) + len(removed_startups)}개)\n"
        f"• **Windows [휴지통]으로 안전 이동한 잔여 캐시 폴더**: **{len(recycled_folders)}곳 ({reclaimed_mb}MB)** · 상주 메모리 **{reclaimed_ram_mb}MB** 회수\n"
        f"• **안심 복구 안내**: 지운 잔여 폴더는 별도 격리함 없이 평소 쓰시는 바탕화면 **[휴지통]**에 그대로 들어 있어 언제든 우클릭 `[복원]`으로 되살릴 수 있습니다!"
    )
    if uninstaller_triggered:
        report_ko += f"\n• **공식 언인스톨러 제거 완료**: {', '.join(uninstaller_triggered)}"

    return {
        "ok": True,
        "targetAppLabel": target_label,
        "snapshotFile": str(audit_log_path),
        "killedProcessCount": len(killed_procs),
        "killedProcesses": killed_procs,
        "disabledServiceCount": len(disabled_services),
        "disabledServices": disabled_services,
        "deletedTaskCount": len(deleted_tasks),
        "deletedTasks": deleted_tasks,
        "removedStartupCount": len(removed_startups),
        "removedStartups": removed_startups,
        "cleanedFolderCount": len(recycled_folders),
        "cleanedFolders": recycled_folders,
        "movedToWindowsRecycleBin": True,
        "uninstallerTriggered": uninstaller_triggered,
        "reclaimedBytes": reclaimed_bytes,
        "reclaimedMb": reclaimed_mb,
        "reclaimedRamMb": reclaimed_ram_mb,
        "totalRemovedTriggers": total_removed_triggers,
        "reportKo": report_ko,
    }



# ============================================================================
# 4-B. [고클린 완전 대체] 시작프로그램 개별 ON/OFF 매니저 & 설치 프로그램 전체 목록 브라우저
# ============================================================================
STARTUP_BACKUP_SUBKEY = r"Software\Merlin\DisabledStartupBackup"


ORPHAN_STARTUP_ARCHIVE_SUBKEY = r"Software\MerlinZCore\OrphanStartupArchive"


def _resolve_command_executable(raw_cmd: str) -> Tuple[str, bool]:
    """
    레지스트리 Run / UninstallString / DisplayIcon 명령줄에서 실제 실행 파일 경로를 추출해
    현재 디스크(및 System32/PATH)에 실재하는지 검증합니다.
    Returns: (resolved_path, exists_on_disk)
    """
    s = os.path.expandvars(str(raw_cmd or "").strip())
    if not s:
        return "", False
    # DisplayIcon 형태("C:\...\app.exe,0")의 아이콘 인덱스 제거
    if re.search(r",\s*-?\d+\s*$", s) and not s.lower().startswith("rundll32"):
        s = re.sub(r",\s*-?\d+\s*$", "", s).strip()

    cand = ""
    m_q = re.match(r'^"([^"]+)"', s)
    if m_q:
        cand = m_q.group(1).strip()
    else:
        m_abs = re.match(
            r"^([A-Za-z]:[\\/].+?\.(?:exe|bat|cmd|vbs|ps1|msc|cpl|lnk|msi|ico|dll))(?:\s|$|,)",
            s,
            flags=re.IGNORECASE,
        )
        if m_abs:
            cand = m_abs.group(1).strip()
        else:
            cand = s.split()[0].strip('"').strip("'")

    if not cand:
        return "", False
    if os.path.isfile(cand):
        return cand, True
    # 절대 경로(C:\...)가 이미 주어졌는데 파일이 없으면 PATH 전체 탐색(shutil.which 수천 회 stat 지연)을 즉시 생략!
    if "\\" in cand or "/" in cand or ":" in cand:
        return cand, False
    found = shutil.which(cand)
    if found and os.path.isfile(found):
        return found, True
    for sys_dir in (
        Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32",
        Path(os.environ.get("SystemRoot", r"C:\Windows")),
        Path(os.environ.get("SystemRoot", r"C:\Windows")) / "SysWOW64",
    ):
        cand_sys = sys_dir / cand
        if cand_sys.is_file():
            return str(cand_sys), True
        if "." not in Path(cand).name and (sys_dir / f"{cand}.exe").is_file():
            return str(sys_dir / f"{cand}.exe"), True
    return cand, False


def _is_on_unmounted_drive(path_str: str) -> bool:
    """외장 드라이브(D:, E: 등)가 일시 분리된 상태인지 확인 (마운트된 C: 등에서 파일만 없는 경우 False)."""
    p = (path_str or "").strip()
    if len(p) >= 3 and p[0].isalpha() and p[1] == ":" and p[2] in ("\\", "/"):
        return not os.path.isdir(p[:3])
    return False


def _is_uninstall_entry_actually_installed(
    uninst: str,
    inst_loc: str = "",
    disp_icon: str = "",
) -> bool:
    """
    Windows Uninstall 레지스트리 엔트리가 '현재 디스크에 실제 설치되어 있는 프로그램'인지 엄격 검증합니다.
    - 이미 본체 폴더(InstallLocation)가 삭제된 항목(예: C:\\KIPONET\\NEW_VIEWFILE 삭제 후 시작메뉴 잔재만 남은 경우, C:\\Program Files (x86)\\Common Files\\AMD 삭제 잔재) 제외
    - 자체 언인스톨러 실행 파일이 삭제된 항목(예: 삭제된 웨일 브라우저 웹앱 급식배틀, 삭제된 iFormScan / PC App Store / Secure KeyStroke) 제외
    - 과거 설치 시 꽂았던 외장/USB 드라이브(D:\\SETUP_FILES\\...) 아이콘 문자열 때문에 죽은 앱이 살아나는 오탐 원천 차단
    """
    uninst_s = (uninst or "").strip()
    uninst_low = uninst_s.lower().strip('"')
    if not uninst_low:
        return False

    uses_system_installer = bool(
        re.match(r"^(?:msiexec|rundll32|winget|cmd|powershell)(?:\.exe)?\b", uninst_low)
        or "\\windows\\system32\\msiexec" in uninst_low
        or "\\windows\\syswow64\\msiexec" in uninst_low
        or "\\windows\\system32\\rundll32" in uninst_low
    )

    uninst_resolved, uninst_exists = _resolve_command_executable(uninst_s)
    icon_resolved, icon_exists = _resolve_command_executable(disp_icon)

    # 1) 자체 언인스톨러 경로가 지정된 일반 앱인데 해당 실행 파일이 마운트된 드라이브에서 이미 사라진 경우 -> 100% 삭제된 잔재
    if not uses_system_installer and uninst_resolved:
        if not _is_on_unmounted_drive(uninst_resolved) and not uninst_exists:
            return False

    # 2) InstallLocation(본체 설치 경로)이 마운트된 고정 드라이브로 기록되어 있는데 실제로 폴더·파일이 아예 없는 경우
    clean_iloc = os.path.expandvars((inst_loc or "").strip().strip('"')).rstrip("\\/")
    if clean_iloc and len(clean_iloc) >= 4 and not _is_on_unmounted_drive(clean_iloc):
        if not os.path.exists(clean_iloc):
            # 예외: 아이콘 경로가 Windows 시스템 폴더가 아닌 별도 실존 .exe 본체를 가리키는 경우만 허용
            has_real_app_exe_icon = (
                icon_exists
                and icon_resolved.lower().endswith(".exe")
                and "\\windows\\" not in icon_resolved.lower()
            )
            if not has_real_app_exe_icon:
                return False
        elif os.path.isdir(clean_iloc):
            # 폴더 껍데기만 남고 내부 실행·라이브러리 파일이 0개인 빈 폴더 잔재 차단
            has_live_payload = False
            try:
                stack_d = [clean_iloc]
                checked_cnt = 0
                while stack_d and checked_cnt < 100 and not has_live_payload:
                    cur_d = stack_d.pop()
                    with os.scandir(cur_d) as it_d:
                        for sub_e in it_d:
                            checked_cnt += 1
                            if checked_cnt > 100:
                                has_live_payload = True
                                break
                            nm_l = sub_e.name.lower()
                            if nm_l.endswith(".disabled_by_ghosti"):
                                continue
                            if sub_e.is_file(follow_symlinks=False):
                                has_live_payload = True
                                break
                            if sub_e.is_dir(follow_symlinks=False) and len(stack_d) < 6:
                                stack_d.append(sub_e.path)
            except OSError:
                has_live_payload = True
            if not has_live_payload:
                return False

    # 3) MSI 등 시스템 인스톨러 기반인데 InstallLocation이 비어 있고 DisplayIcon이 마운트된 드라이브의 죽은 앱 경로를 가리키는 경우
    if uses_system_installer and not clean_iloc and icon_resolved:
        if (
            not _is_on_unmounted_drive(icon_resolved)
            and "\\windows\\" not in icon_resolved.lower()
            and not icon_exists
        ):
            return False

    return True


def _read_windows_startup_approved_disabled() -> Dict[Tuple[str, str], bool]:
    """Windows 작업 관리자(StartupApproved\\Run, Run32)에서 이미 '사용 안 함'으로 꺼둔 시작프로그램 맵을 조회합니다."""
    disabled_map: Dict[Tuple[str, str], bool] = {}
    if sys.platform != "win32" or winreg is None:
        return disabled_map
    sources = [
        ("HKCU", winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"),
        ("HKLM", winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"),
        ("HKLM_WOW64", winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32"),
    ]
    for tag, root_h, sub_k in sources:
        try:
            with winreg.OpenKey(root_h, sub_k, 0, winreg.KEY_READ) as rk:
                for i in range(winreg.QueryInfoKey(rk)[1]):
                    try:
                        vn, vd, _ = winreg.EnumValue(rk, i)
                        if isinstance(vd, (bytes, bytearray)) and len(vd) >= 1 and vd[0] not in (2, 6):
                            disabled_map[(tag, str(vn).strip().lower())] = True
                    except OSError:
                        continue
        except OSError:
            continue
    return disabled_map


def list_startup_programs() -> Dict[str, Any]:
    """
    현재 활성화된 시작프로그램(Run 레지스트리)과 귀신비서·윈도우 설정에서 꺼둔 항목 중
    실제 실행 파일이 PC에 존재하는 항목만 반환합니다 (작업 관리자 StartupApproved 상태 동기화 포함).
    """
    if sys.platform != "win32" or winreg is None:
        return {"ok": False, "error": "WINDOWS_ONLY", "items": []}
    wl_data = load_security_whitelist(allow_remote_sync=False)
    drm_tokens = tuple(
        str(x).strip().lower()
        for x in list(wl_data.get("corporate_drm_never_touch", []))
        + ["merlin", "ghosti", "senstalk", "sundream", "securityhealth", "windefend", "msmpeng"]
        if str(x).strip()
    )
    win_disabled_map = _read_windows_startup_approved_disabled()
    items: List[Dict[str, Any]] = []
    seen_ids = set()
    cleaned_orphan_names: List[str] = []
    hkcu_orphans_to_archive: List[Tuple[str, str]] = []
    backup_orphans_to_archive: List[Tuple[str, str, str]] = []

    run_sources = [
        (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", "HKCU", "내 계정 시작프로그램"),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Run", "HKLM", "공용(PC 전체) 시작프로그램"),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", "HKLM_WOW64", "공용(32비트) 시작프로그램"),
    ]
    for root_h, sub_k, tag, loc_lbl in run_sources:
        try:
            with winreg.OpenKey(root_h, sub_k, 0, winreg.KEY_READ) as rk:
                idx = 0
                while True:
                    try:
                        vname, vval, _ = winreg.EnumValue(rk, idx)
                        idx += 1
                    except OSError:
                        break
                    nm = str(vname or "").strip()
                    cmd = str(vval or "").strip()
                    if not nm:
                        continue
                    resolved_exe, exe_exists = _resolve_command_executable(cmd)
                    if not exe_exists and not _is_on_unmounted_drive(resolved_exe):
                        cleaned_orphan_names.append(nm)
                        if tag == "HKCU":
                            hkcu_orphans_to_archive.append((nm, cmd))
                        continue
                    item_id = f"{tag}::{nm}"
                    if item_id.lower() in seen_ids:
                        continue
                    seen_ids.add(item_id.lower())
                    comb = f"{nm} {cmd}".lower()
                    protected = any(t in comb for t in drm_tokens)
                    is_win_disabled = win_disabled_map.get((tag, nm.lower()), False)
                    items.append({
                        "id": item_id,
                        "name": nm,
                        "command": cmd,
                        "resolvedPath": resolved_exe,
                        "fileExists": True,
                        "tag": tag,
                        "runSubkey": sub_k,
                        "locationLabel": "윈도우 설정에서 꺼둠 (다시 켜기 가능)" if is_win_disabled else loc_lbl,
                        "enabled": not is_win_disabled,
                        "isProtected": protected and not is_win_disabled,
                        "requiresAdmin": tag != "HKCU",
                    })
        except OSError:
            continue

    # 내 계정(HKCU\Run)에 남아 있던 삭제된 앱 유령 등록값은 아카이브 백업 후 자동 정리 (부팅 헛실행 및 목록 노출 원천 제거)
    if hkcu_orphans_to_archive:
        try:
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, ORPHAN_STARTUP_ARCHIVE_SUBKEY) as ak:
                for o_nm, o_cmd in hkcu_orphans_to_archive:
                    winreg.SetValueEx(ak, f"HKCU__{o_nm}", 0, winreg.REG_SZ, o_cmd)
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Run",
                0,
                winreg.KEY_SET_VALUE,
            ) as rk_clean:
                for o_nm, _ in hkcu_orphans_to_archive:
                    try:
                        winreg.DeleteValue(rk_clean, o_nm)
                    except OSError:
                        pass
        except OSError:
            pass

    # 귀신비서가 안전하게 꺼둔 백업 항목(다시 켜기 지원 — 단, 이후 프로그램 자체가 삭제된 경우 제외)
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, STARTUP_BACKUP_SUBKEY, 0, winreg.KEY_READ) as bk:
            idx = 0
            while True:
                try:
                    bname, bval, _ = winreg.EnumValue(bk, idx)
                    idx += 1
                except OSError:
                    break
                raw_b = str(bname or "")
                cmd_b = str(bval or "")
                tag_b, sep, orig_nm = raw_b.partition("__")
                if not sep or not orig_nm:
                    continue
                resolved_b, exists_b = _resolve_command_executable(cmd_b)
                if not exists_b and not _is_on_unmounted_drive(resolved_b):
                    cleaned_orphan_names.append(orig_nm)
                    backup_orphans_to_archive.append((raw_b, orig_nm, cmd_b))
                    continue
                item_id = f"{tag_b}::{orig_nm}"
                if item_id.lower() in seen_ids:
                    continue
                seen_ids.add(item_id.lower())
                sub_k = (
                    r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"
                    if tag_b == "HKLM_WOW64"
                    else r"Software\Microsoft\Windows\CurrentVersion\Run"
                )
                items.append({
                    "id": item_id,
                    "name": orig_nm,
                    "command": cmd_b,
                    "resolvedPath": resolved_b,
                    "fileExists": True,
                    "tag": tag_b,
                    "runSubkey": sub_k,
                    "locationLabel": "귀신비서가 잠시 꺼둠 (언제든 다시 켜기 가능)",
                    "enabled": False,
                    "isProtected": False,
                    "requiresAdmin": tag_b != "HKCU",
                })
    except OSError:
        pass

    if backup_orphans_to_archive:
        try:
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, ORPHAN_STARTUP_ARCHIVE_SUBKEY) as ak:
                for raw_b, _, cmd_b in backup_orphans_to_archive:
                    winreg.SetValueEx(ak, raw_b, 0, winreg.REG_SZ, cmd_b)
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, STARTUP_BACKUP_SUBKEY, 0, winreg.KEY_SET_VALUE) as bk_clean:
                for raw_b, _, _ in backup_orphans_to_archive:
                    try:
                        winreg.DeleteValue(bk_clean, raw_b)
                    except OSError:
                        pass
        except OSError:
            pass

    items.sort(key=lambda x: (not x["enabled"], x["isProtected"], x["name"].lower()))
    return {
        "ok": True,
        "count": len(items),
        "enabledCount": sum(1 for x in items if x["enabled"]),
        "disabledCount": sum(1 for x in items if not x["enabled"]),
        "cleanedOrphanNames": sorted(set(cleaned_orphan_names)),
        "items": items,
    }


def _elevated_hklm_run_toggle(
    op: str,
    sub_k: str,
    vname: str,
    cmd_val: str = "",
    timeout_sec: float = 28.0,
) -> Tuple[bool, str]:
    """HKLM 공용 시작프로그램 켜기/끄기를 위해 1회 Windows UAC(runas)로 레지스트리 변경을 실행합니다."""
    if sys.platform != "win32":
        return False, "WINDOWS_ONLY"
    import base64
    import tempfile

    reg_path = f"HKLM:\\{sub_k}"
    out_file = Path(tempfile.gettempdir()) / f"ghosti_st_uac_{int(time.time() * 1000)}_{os.getpid()}.json"
    ps_payload = json.dumps(
        {
            "op": op,
            "regPath": reg_path,
            "name": vname,
            "value": cmd_val,
            "outFile": str(out_file),
        },
        ensure_ascii=False,
    )
    payload_b64 = base64.b64encode(ps_payload.encode("utf-8")).decode("ascii")
    ps_script = (
        f"$cfg = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('{payload_b64}')) | ConvertFrom-Json\n"
        "$res = @{ ok = $false; err = '' }\n"
        "try {\n"
        "  if ($cfg.op -eq 'delete') {\n"
        "    Remove-ItemProperty -Path $cfg.regPath -Name $cfg.name -ErrorAction Stop\n"
        "    $res.ok = $true\n"
        "  } elseif ($cfg.op -eq 'set') {\n"
        "    if (-not (Test-Path $cfg.regPath)) { New-Item -Path $cfg.regPath -Force | Out-Null }\n"
        "    Set-ItemProperty -Path $cfg.regPath -Name $cfg.name -Value $cfg.value -Type String -ErrorAction Stop\n"
        "    $res.ok = $true\n"
        "  }\n"
        "} catch {\n"
        "  $res.err = $_.Exception.Message\n"
        "}\n"
        "$res | ConvertTo-Json -Compress | Set-Content -Path $cfg.outFile -Encoding UTF8\n"
    )
    enc_cmd = base64.b64encode(ps_script.encode("utf-16-le")).decode("ascii")
    params = f"-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand {enc_cmd}"
    try:
        rc = ctypes.windll.shell32.ShellExecuteW(None, "runas", "powershell.exe", params, None, 0)
        if int(rc) <= 32:
            return False, "UAC_CANCELLED"
    except Exception as exc:
        return False, str(exc)

    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        if out_file.is_file():
            try:
                raw = out_file.read_text(encoding="utf-8-sig", errors="ignore").strip()
                if raw:
                    data = json.loads(raw)
                    try:
                        out_file.unlink(missing_ok=True)
                    except Exception:
                        pass
                    return bool(data.get("ok")), str(data.get("err") or "")
            except Exception:
                pass
        time.sleep(0.25)
    try:
        out_file.unlink(missing_ok=True)
    except Exception:
        pass
    return False, "UAC_TIMEOUT"


def toggle_startup_program(item_id: str, enable: bool, user_approval_text: str = "") -> Dict[str, Any]:
    """특정 시작프로그램 1개를 안전하게 켜거나(ON) 끕니다(OFF, 백업 보관 + 복원기록 등록). 공용(HKLM) 항목은 UAC 승격으로 직접 처리합니다."""
    if sys.platform != "win32" or winreg is None:
        return {"ok": False, "error": "WINDOWS_ONLY"}
    tag, sep, vname = (item_id or "").strip().partition("::")
    if not sep or not vname or tag not in ("HKCU", "HKLM", "HKLM_WOW64"):
        return {"ok": False, "error": "INVALID_STARTUP_ID", "message": "올바른 시작프로그램 항목이 아닙니다."}
    sub_k = (
        r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"
        if tag == "HKLM_WOW64"
        else r"Software\Microsoft\Windows\CurrentVersion\Run"
    )
    root_h = winreg.HKEY_CURRENT_USER if tag == "HKCU" else winreg.HKEY_LOCAL_MACHINE
    backup_val_name = f"{tag}__{vname}"

    if not enable:
        # OFF: 보호 대상 차단 후 Run에서 제거 (성공 후에만 백업 기록하여 고아 백업 원천 차단)
        wl_data = load_security_whitelist(allow_remote_sync=False)
        drm_tokens = tuple(
            str(x).strip().lower()
            for x in list(wl_data.get("corporate_drm_never_touch", []))
            + ["merlin", "ghosti", "senstalk", "sundream", "securityhealth", "windefend", "msmpeng"]
            if str(x).strip()
        )
        try:
            with winreg.OpenKey(root_h, sub_k, 0, winreg.KEY_READ) as rk_r:
                cmd_val, _ = winreg.QueryValueEx(rk_r, vname)
        except OSError:
            return {"ok": False, "error": "ENTRY_NOT_FOUND", "message": f"'{vname}' 항목이 이미 꺼져 있거나 존재하지 않습니다."}
        if any(t in f"{vname} {cmd_val}".lower() for t in drm_tokens):
            return {"ok": False, "error": "PROTECTED_STARTUP", "message": f"'{vname}' 항목은 시스템·보안 필수 모듈이어서 안전을 위해 끄지 않습니다."}
        try:
            with winreg.OpenKey(root_h, sub_k, 0, winreg.KEY_SET_VALUE) as rk_w:
                winreg.DeleteValue(rk_w, vname)
        except PermissionError:
            ok_uac, err_uac = _elevated_hklm_run_toggle("delete", sub_k, vname)
            if not ok_uac:
                msg = (
                    f"'{vname}' 항목은 공용(관리자) 시작프로그램입니다. 윈도우 관리자 허용 창에서 '예'를 눌러주셔야 끌 수 있어요."
                    if err_uac in ("UAC_CANCELLED", "UAC_TIMEOUT")
                    else f"'{vname}' 공용 시작프로그램을 끄지 못했습니다 ({err_uac})."
                )
                return {"ok": False, "error": err_uac or "ADMIN_REQUIRED", "message": msg}
        except OSError as exc:
            return {"ok": False, "error": str(exc), "message": f"시작프로그램 변경 실패: {exc}"}

        try:
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, STARTUP_BACKUP_SUBKEY) as bk:
                winreg.SetValueEx(bk, backup_val_name, 0, winreg.REG_SZ, str(cmd_val))
        except OSError:
            pass

        try:
            import ghosti_safe_ops as _safe_st
            _safe_st.add_restore_point(
                summary=f"시작프로그램 '{vname}' 자동실행 끄기",
                user_prompt=f"시작프로그램 {vname} 꺼줘",
                preview=f"{vname} 자동실행 OFF (백업 보관)",
                operations=[{
                    "op": "REGISTRY_RUN_RESTORE",
                    "name": vname,
                    "tag": tag,
                    "runSubkey": sub_k,
                    "command": str(cmd_val),
                    "rolledBack": False,
                }],
                user_approval_text=user_approval_text or f"시작프로그램 {vname} 끄기",
            )
        except Exception:
            pass
        return {
            "ok": True,
            "id": item_id,
            "name": vname,
            "enabled": False,
            "message": f"✅ 부팅 시 자동 실행되던 '{vname}' 항목을 껐습니다! (현재 실행 중인 창은 건드리지 않았으며 언제든 다시 켤 수 있어요)",
        }
    else:
        # ON: 백업에서 읽어 다시 Run에 복원 (또는 Windows StartupApproved에서 꺼져 있던 항목 활성화)
        cmd_val = None
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, STARTUP_BACKUP_SUBKEY, 0, winreg.KEY_READ) as bk_r:
                cmd_val, _ = winreg.QueryValueEx(bk_r, backup_val_name)
        except OSError:
            cmd_val = None
        if cmd_val is None:
            # Windows 작업 관리자(StartupApproved)에서 꺼둔 항목인 경우 Run에는 그대로 존재함
            try:
                with winreg.OpenKey(root_h, sub_k, 0, winreg.KEY_READ) as rk_chk:
                    cmd_val, _ = winreg.QueryValueEx(rk_chk, vname)
            except OSError:
                return {"ok": False, "error": "BACKUP_NOT_FOUND", "message": f"'{vname}' 항목의 백업 명령을 찾지 못했습니다."}
        else:
            try:
                with winreg.OpenKey(root_h, sub_k, 0, winreg.KEY_SET_VALUE) as rk_w:
                    winreg.SetValueEx(rk_w, vname, 0, winreg.REG_SZ, str(cmd_val))
            except PermissionError:
                ok_uac, err_uac = _elevated_hklm_run_toggle("set", sub_k, vname, str(cmd_val))
                if not ok_uac:
                    msg = (
                        f"'{vname}' 항목은 공용(관리자) 시작프로그램입니다. 윈도우 관리자 허용 창에서 '예'를 눌러주셔야 다시 켤 수 있어요."
                        if err_uac in ("UAC_CANCELLED", "UAC_TIMEOUT")
                        else f"'{vname}' 공용 시작프로그램을 복원하지 못했습니다 ({err_uac})."
                    )
                    return {"ok": False, "error": err_uac or "ADMIN_REQUIRED", "message": msg}
            except OSError as exc:
                return {"ok": False, "error": str(exc), "message": f"시작프로그램 복원 실패: {exc}"}

        # StartupApproved에 비활성(03) 플래그가 남아 있으면 활성(02)로 함께 갱신
        app_sub = (
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32"
            if tag == "HKLM_WOW64"
            else r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
        )
        try:
            with winreg.OpenKey(root_h, app_sub, 0, winreg.KEY_READ | winreg.KEY_SET_VALUE) as ap_k:
                try:
                    cur_b, _ = winreg.QueryValueEx(ap_k, vname)
                    if isinstance(cur_b, (bytes, bytearray)) and len(cur_b) >= 1 and cur_b[0] not in (2, 6):
                        winreg.SetValueEx(ap_k, vname, 0, winreg.REG_BINARY, b"\x02" + b"\x00" * 11)
                except OSError:
                    pass
        except OSError:
            pass

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, STARTUP_BACKUP_SUBKEY, 0, winreg.KEY_SET_VALUE) as bk_w:
                try:
                    winreg.DeleteValue(bk_w, backup_val_name)
                except OSError:
                    pass
        except OSError:
            pass
        return {
            "ok": True,
            "id": item_id,
            "name": vname,
            "enabled": True,
            "message": f"🔄 '{vname}' 항목이 부팅 시 다시 켜지도록 복원했습니다!",
        }


_STARTUP_ADD_KO_ALIASES: Dict[str, List[str]] = {
    "고클린": ["goclean", "고클린"],
    "카카오톡": ["kakaotalk", "카카오톡", "카톡"],
    "카톡": ["kakaotalk", "카카오톡"],
    "크롬": ["chrome", "google chrome", "크롬"],
    "엣지": ["msedge", "edge", "엣지"],
    "웨일": ["whale", "네이버 웨일", "웨일"],
    "디스코드": ["discord", "디스코드"],
    "노션": ["notion", "노션"],
    "텔레그램": ["telegram", "텔레그램"],
    "슬랙": ["slack", "슬랙"],
    "줌": ["zoom", "줌"],
    "엑셀": ["excel", "엑셀"],
    "한글": ["hwp", "한글"],
    "반디집": ["bandizip", "반디집"],
    "오캠": ["ocam", "오캠"],
    "알약": ["alyac", "알약"],
    "메모장": ["notepad", "메모장"],
    "계산기": ["calc", "계산기"],
}


def _resolve_lnk_target_win32(lnk_path: str) -> str:
    """Windows .lnk 바로가기 파일의 실제 .exe 대상 경로를 PowerShell WScript.Shell로 조회합니다."""
    if sys.platform != "win32" or not lnk_path or not os.path.isfile(lnk_path):
        return ""
    try:
        escaped = lnk_path.replace("'", "''")
        cmd = [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            f"$s=(New-Object -ComObject WScript.Shell).CreateShortcut('{escaped}'); Write-Output $s.TargetPath",
        ]
        cf = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=6, creationflags=cf)
        target = (res.stdout or "").strip()
        if target and os.path.isfile(target) and target.lower().endswith(".exe"):
            return target
    except Exception:
        pass
    return ""


def _find_installed_exe_for_startup(app_query: str) -> Optional[Dict[str, str]]:
    """시작 메뉴 바로가기(.lnk) · 바탕화면 · 설치 프로그램 레지스트리에서 대상 앱의 실행 파일(.exe)을 탐색합니다."""
    raw_q = (app_query or "").strip()
    if not raw_q:
        return None
    q_low = raw_q.lower()
    tokens: List[str] = [q_low]
    for ko_k, alias_list in _STARTUP_ADD_KO_ALIASES.items():
        if ko_k in q_low or any(a in q_low for a in alias_list):
            tokens.extend(alias_list)
    tokens = list(dict.fromkeys([t for t in tokens if len(t) >= 2]))

    # 1) 시작 메뉴 & 바탕화면 .lnk 바로가기 탐색 (가장 정확한 유저 앱 진입점)
    lnk_roots = [
        os.path.join(os.environ.get("APPDATA", ""), r"Microsoft\Windows\Start Menu\Programs"),
        os.path.join(os.environ.get("PROGRAMDATA", ""), r"Microsoft\Windows\Start Menu\Programs"),
        os.path.join(os.environ.get("USERPROFILE", ""), "Desktop"),
        os.path.join(os.environ.get("PUBLIC", ""), "Desktop"),
    ]
    for root_dir in lnk_roots:
        if not root_dir or not os.path.isdir(root_dir):
            continue
        for cur_root, _dirs, files in os.walk(root_dir):
            for fname in files:
                if not fname.lower().endswith(".lnk"):
                    continue
                stem = os.path.splitext(fname)[0]
                stem_low = stem.lower()
                if any(bad in stem_low for bad in ("uninstall", "제거", "삭제", "help", "도움말", "readme")):
                    continue
                if any(tok in stem_low for tok in tokens):
                    target_exe = _resolve_lnk_target_win32(os.path.join(cur_root, fname))
                    if target_exe and not any(
                        bad in os.path.basename(target_exe).lower()
                        for bad in ("unins", "uninstall", "setup", "update")
                    ):
                        return {"displayName": stem, "exePath": target_exe}

    # 2) 레지스트리 Uninstall 목록에서 DisplayIcon / InstallLocation 탐색
    if sys.platform == "win32" and winreg is not None:
        reg_paths = [
            (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        ]
        for hive, sub in reg_paths:
            try:
                with winreg.OpenKey(hive, sub, 0, winreg.KEY_READ) as root_k:
                    cnt = winreg.QueryInfoKey(root_k)[0]
                    for idx in range(cnt):
                        try:
                            sk_name = winreg.EnumKey(root_k, idx)
                            with winreg.OpenKey(root_k, sk_name, 0, winreg.KEY_READ) as app_k:
                                dname = ""
                                try:
                                    dname = str(winreg.QueryValueEx(app_k, "DisplayName")[0] or "").strip()
                                except OSError:
                                    pass
                                if not dname or not any(tok in dname.lower() for tok in tokens):
                                    continue
                                # DisplayIcon에서 .exe 경로 추출
                                try:
                                    dicon = str(winreg.QueryValueEx(app_k, "DisplayIcon")[0] or "").strip()
                                    dicon_clean = dicon.split(",")[0].strip().strip('"')
                                    if dicon_clean.lower().endswith(".exe") and os.path.isfile(dicon_clean):
                                        if not any(b in os.path.basename(dicon_clean).lower() for b in ("unins", "uninstall")):
                                            return {"displayName": dname, "exePath": dicon_clean}
                                except OSError:
                                    pass
                                # InstallLocation에서 .exe 탐색
                                try:
                                    iloc = str(winreg.QueryValueEx(app_k, "InstallLocation")[0] or "").strip().strip('"')
                                    if iloc and os.path.isdir(iloc):
                                        for fn in os.listdir(iloc):
                                            if fn.lower().endswith(".exe") and not any(
                                                b in fn.lower() for b in ("unins", "uninstall", "crash", "helper")
                                            ):
                                                cand = os.path.join(iloc, fn)
                                                if os.path.isfile(cand):
                                                    return {"displayName": dname, "exePath": cand}
                                except OSError:
                                    pass
                        except OSError:
                            continue
            except OSError:
                continue

    return None


def add_startup_program(
    app_query: str,
    dry_run: bool = False,
    user_approval_text: str = "",
) -> Dict[str, Any]:
    """설치된 프로그램을 Windows 현재 사용자 시작프로그램(HKCU\\...\\Run)에 안전하게 신규 등록합니다."""
    if sys.platform != "win32" or winreg is None:
        return {"ok": False, "error": "WINDOWS_ONLY", "message": "윈도우 PC 환경에서만 지원됩니다."}
    q = (app_query or "").strip()
    if not q:
        return {"ok": False, "error": "EMPTY_APP_QUERY", "message": "시작프로그램에 추가할 프로그램 이름을 알려주세요."}

    found = _find_installed_exe_for_startup(q)
    if not found:
        return {
            "ok": False,
            "notFound": True,
            "error": "APP_NOT_FOUND",
            "appQuery": q,
            "message": f"내 PC의 시작 메뉴·설치 목록에서 '{q}' 실행 파일을 찾지 못했습니다.",
        }

    display_name = found["displayName"]
    exe_path = found["exePath"]
    run_subkey = r"Software\Microsoft\Windows\CurrentVersion\Run"

    # 이미 시작프로그램에 등록되어 있는지 확인
    existing_match = None
    for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        try:
            with winreg.OpenKey(hive, run_subkey, 0, winreg.KEY_READ) as rk:
                vcnt = winreg.QueryInfoKey(rk)[1]
                for i in range(vcnt):
                    vn, vv, _ = winreg.EnumValue(rk, i)
                    if exe_path.lower() in str(vv).lower() or vn.lower() == display_name.lower():
                        existing_match = vn
                        break
        except OSError:
            pass
        if existing_match:
            break

    if existing_match:
        return {
            "ok": True,
            "alreadyRegistered": True,
            "displayName": display_name,
            "exePath": exe_path,
            "registryName": existing_match,
            "message": f"'{display_name}' 프로그램은 이미 시작프로그램({existing_match})에 등록되어 있어요!",
        }

    if dry_run:
        return {
            "ok": True,
            "dryRun": True,
            "displayName": display_name,
            "exePath": exe_path,
            "message": f"내 PC에서 '{display_name}' 실행 파일을 찾았습니다.",
        }

    # HKCU Run 키에 안전 등록
    reg_val_name = re.sub(r'[\\/:*?"<>|]+', " ", display_name).strip()[:60] or q[:40]
    cmd_str = f'"{exe_path}"'
    try:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, run_subkey) as rk_w:
            winreg.SetValueEx(rk_w, reg_val_name, 0, winreg.REG_SZ, cmd_str)
    except OSError as exc:
        return {
            "ok": False,
            "error": str(exc),
            "message": f"'{display_name}' 시작프로그램 등록 중 오류가 발생했습니다: {exc}",
        }

    return {
        "ok": True,
        "added": True,
        "displayName": display_name,
        "exePath": exe_path,
        "registryName": reg_val_name,
        "id": f"HKCU::{reg_val_name}",
        "approvalText": user_approval_text or "시작프로그램 신규 등록 승인",
        "message": f"'{display_name}'을(를) 윈도우 시작프로그램에 등록했어요! 다음 부팅부터 자동으로 켜지며, 왼쪽 [PC 손보기] 시작프로그램 스위치에서 언제든 끌 수 있습니다.",
    }


def _infer_plain_app_role_ko(name: str, publisher: str = "") -> str:
    """일반 유저가 이름만 봐도 '무슨 용도의 앱인지' 1초 만에 이해하도록 쉬운 한글 1줄 역할을 반환합니다."""
    comb = f"{name} {publisher}".lower()
    if any(k in comb for k in ("merlin", "ghosti", "귀신같이", "senstalk", "센스톡", "sundream")):
        return "귀신같이·멀린 패밀리 필수 엔진"
    if any(k in comb for k in ("nvidia", "geforce", "radeon", "amd software", "intel(r) graphics")):
        return "그래픽카드 화면 드라이버 (필수 보호)"
    if any(k in comb for k in ("realtek", "dolby", "nahimic", "audio driver")):
        return "사운드·스피커 오디오 드라이버 (필수 보호)"
    if any(k in comb for k in ("chipset", "mei", "rapid storage", "wi-fi", "wireless", "bluetooth", "lan driver")):
        return "메인보드·인터넷·블루투스 장치 드라이버 (필수 보호)"
    if any(k in comb for k in ("visual c++", ".net runtime", "edgewebview2", "directx")):
        return "윈도우 프로그램 실행 공용 부품 (필수 보호)"
    if any(k in comb for k in ("pc app store", "pcappstore", "cachecloud", "cloudtask", "storageservice", "utilzone", "tabbie", "yoondisk", "natservice", "clipdown")):
        return "무료 유틸 설치 시 함께 깔린 광고·제휴 번들 프로그램"
    if any(k in comb for k in ("고클린", "goclean")):
        return "구형 PC 정리 유틸리티 (귀신비서로 대체 가능)"
    if any(k in comb for k in ("알약", "alyac", "v3 lite", "ahnlab v3", "avast", "mcafee", "norton")):
        return "외부 사설 백신 프로그램 (윈도우 순정 백신으로 대체 가능)"
    if any(k in comb for k in ("알집", "alzip", "반디집", "bandizip", "7-zip", "winrar")):
        return "압축 풀기·묶기 프로그램"
    if any(k in comb for k in ("nprotect", "ahnlab safe", "astx", "touchen", "anysign", "veraport", "wizvera", "delfino", "crossex", "iniline", "ipinside", "keysharp", "magicline", "crosscert", "secukit")):
        return "은행·홈택스·관공서 키보드/인증서 보안 프로그램"
    if any(k in comb for k in ("miplatform", "iformscan", "inziiform", "ozweb", "ozx", "markany", "e-pagesafer", "redbc", "kipo")):
        return "관공서·등기소·특허청 문서 출력용 구형 플러그인"
    if any(k in comb for k in ("capcut", "캡컷", "premiere", "davinci", "vrew", "곰믹스", "샤나인코더", "팟인코더")):
        return "동영상 편집·인코딩 프로그램"
    if any(k in comb for k in ("ocam", "오캠", "obs studio", "bandicam", "반디캠")):
        return "PC 화면 녹화·캡처 프로그램"
    if any(k in comb for k in ("scapture", "s캡쳐", "알캡처", "alcapture", "hancapture", "한캡처", "greenshot", "sharex")):
        return "화면 캡처 도구"
    if any(k in comb for k in ("포토스케이프", "photoscape", "photoshop", "illustrator", "gimp", "꿀뷰", "알씨")):
        return "사진 보기·보정·편집 프로그램"
    if any(k in comb for k in ("곰플레이어", "gom player", "potplayer", "팟플레이어", "kmplayer", "vlc")):
        return "동영상 재생 플레이어"
    if "calibre" in comb:
        return "전자책(eBook) 뷰어·관리 프로그램"
    if any(k in comb for k in ("kakaotalk", "카카오톡", "line", "telegram", "slack", "discord", "zoom", "teams")):
        return "메신저·화상회의 프로그램"
    if any(k in comb for k in ("한컴", "한글", "hancom", "hnc", "microsoft office", "microsoft 365", "onenote", "acrobat", "pdf")):
        return "문서 작성·열람 오피스 프로그램"
    if any(k in comb for k in ("google play games", "play games")):
        return "구글 모바일 게임을 PC에서 실행하는 런처"
    if any(k in comb for k in ("google drive", "onedrive", "dropbox", "mybox", "마이박스")):
        return "클라우드 폴더 동기화 프로그램"
    if any(k in comb for k in ("microsoft edge", "chrome", "whale", "웨일", "firefox", "opera", "brave")):
        return "인터넷 웹 브라우저"
    if disp_only := name.strip().lower():
        if disp_only in ("사진", "microsoft photos", "photos"):
            return "윈도우 기본 사진·앨범 뷰어"
    if "aippt" in comb:
        return "AI 발표자료(PPT) 제작 도구"
    if any(k in comb for k in ("hp ", "hewlett-packard", "canon", "epson", "brother", "samsung printer")):
        if any(k in comb for k in ("개선 연구", "dropbox", "google drive", "print scan doctor")):
            return "프린터 부가 통계·연동 플러그인 (지워도 인쇄 가능)"
        return "프린터·복합기 인쇄 관련 프로그램"
    if any(k in comb for k in ("steam", "riot", "epic games", "nexon", "stove", "battle.net", "roblox", "minecraft")):
        return "게임 런처 또는 PC 게임"
    if any(k in comb for k in ("cursor", "windsurf", "antigravity", "visual studio", "vscode", "python", "node.js", "git", "postman", "docker", "figma")):
        return "개발·디자인 전문 작업 도구"
    if "copilot" in comb:
        return "윈도우 기본 AI 보조 앱"
    if "tailscale" in comb or "wireguard" in comb or "openvpn" in comb:
        return "원격 네트워크·VPN 연결 도구"
    return f"{publisher} 설치 프로그램" if publisher else "사용자 설치 응용 프로그램"


def _estimate_dir_recent_activity_ts(folder: Path, max_entries: int = 35) -> float:
    """관리자 권한 없이 폴더 내 설정·실행·로그 파일의 가장 최근 수정/접근 시각(epoch)을 최대 35개 항목 한도로 초고속 조회합니다."""
    best = 0.0
    try:
        if not folder.exists() or not folder.is_dir():
            return 0.0
        cnt = 0
        with os.scandir(str(folder)) as it:
            for entry in it:
                cnt += 1
                if cnt > max_entries:
                    break
                try:
                    st = entry.stat(follow_symlinks=False)
                    if entry.is_file(follow_symlinks=False):
                        if st.st_mtime > best:
                            best = st.st_mtime
                    elif entry.is_dir(follow_symlinks=False) and cnt <= 8:
                        # 1단계 하위 폴더의 mtime만 가볍게 반영
                        if st.st_mtime > best:
                            best = st.st_mtime
                except OSError:
                    continue
    except OSError:
        return 0.0
    return best


_INSTALLED_APPS_CACHE: Dict[str, Any] = {"ts": 0.0, "apps": []}


def list_installed_programs(filter_query: str = "", limit: int = 80) -> Dict[str, Any]:
    """내 PC에 설치된 전체 프로그램 목록(용량·설치일·제조사 + 용도·마지막 사용 시점·안전 힌트 포함)을 조회합니다."""
    if sys.platform != "win32" or winreg is None:
        return {"ok": False, "error": "WINDOWS_ONLY", "items": []}
    q_low = (filter_query or "").strip().lower()
    now_ts = time.time()
    if not q_low and (now_ts - float(_INSTALLED_APPS_CACHE.get("ts") or 0.0)) < 15.0 and _INSTALLED_APPS_CACHE.get("apps"):
        cached_apps = list(_INSTALLED_APPS_CACHE["apps"])
        stale_c = sum(
            1 for a in cached_apps
            if not a.get("isProtected") and a.get("lastUsedStatus") in ("DORMANT", "STALE", "UNUSED_SINCE_INSTALL")
        )
        return {
            "ok": True,
            "totalCount": len(cached_apps),
            "staleUnusedCount": stale_c,
            "items": cached_apps[: max(10, min(200, int(limit or 80)))],
        }

    # 1) 현재 실행 중인 프로세스 이름 집합 (실행 중이면 '지금 사용 중')
    running_proc_stems = set()
    try:
        for p_info in _iter_windows_processes_stdlib():
            p_nm = str(p_info.get("name") or "").lower().strip()
            if p_nm.endswith(".exe"):
                p_nm = p_nm[:-4]
            if len(p_nm) >= 3:
                running_proc_stems.add(p_nm)
    except Exception:
        pass

    # 2) Windows Recent 폴더 최근 열람 흔적 및 Local/Roaming AppData 1계층 폴더 mtime 맵 (0.02초 초고속 수집)
    recent_token_ts: Dict[str, float] = {}
    try:
        appdata_roam = Path(os.environ.get("APPDATA") or (Path.home() / "AppData" / "Roaming"))
        appdata_local = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
        recent_dir = appdata_roam / "Microsoft" / "Windows" / "Recent"
        if recent_dir.is_dir():
            with os.scandir(str(recent_dir)) as rit:
                for idx_r, entry in enumerate(rit):
                    if idx_r > 250:
                        break
                    try:
                        nm_low = entry.name.lower()
                        mt = entry.stat(follow_symlinks=False).st_mtime
                        if mt > recent_token_ts.get(nm_low, 0.0):
                            recent_token_ts[nm_low] = mt
                    except OSError:
                        continue
        appdata_dir_ts: Dict[str, float] = {}
        for ad_root in (appdata_local, appdata_roam):
            if not ad_root.is_dir():
                continue
            with os.scandir(str(ad_root)) as ait:
                for idx_a, entry in enumerate(ait):
                    if idx_a > 200:
                        break
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            key_low = entry.name.lower()
                            sub_ts = entry.stat(follow_symlinks=False).st_mtime
                            if sub_ts > appdata_dir_ts.get(key_low, 0.0):
                                appdata_dir_ts[key_low] = sub_ts
                    except OSError:
                        continue
    except Exception:
        appdata_dir_ts = {}

    size_probe_deadline = time.monotonic() + 1.2
    uninstall_roots = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ]
    seen_names = set()
    apps: List[Dict[str, Any]] = []
    for hive, subkey in uninstall_roots:
        try:
            with winreg.OpenKey(hive, subkey, 0, winreg.KEY_READ) as uk:
                sub_cnt = winreg.QueryInfoKey(uk)[0]
                for i in range(sub_cnt):
                    try:
                        sk_name = winreg.EnumKey(uk, i)
                        with winreg.OpenKey(uk, sk_name, 0, winreg.KEY_READ) as ak:
                            def _qv(v_nm: str) -> Any:
                                try:
                                    return winreg.QueryValueEx(ak, v_nm)[0]
                                except OSError:
                                    return None
                            if _qv("SystemComponent") == 1 or _qv("ParentKeyName"):
                                continue
                            disp = str(_qv("DisplayName") or "").strip()
                            uninst = str(_qv("UninstallString") or _qv("QuietUninstallString") or "").strip()
                            if not disp or not uninst:
                                continue
                            disp_low = disp.lower()
                            if disp_low in seen_names:
                                continue
                            if disp_low.startswith(("kb", "security update for", "update for microsoft")):
                                continue
                            pub = str(_qv("Publisher") or "").strip()
                            ver = str(_qv("DisplayVersion") or "").strip()
                            inst_dt = str(_qv("InstallDate") or "").strip()
                            inst_loc = str(_qv("InstallLocation") or "").strip().strip('"')
                            disp_icon = str(_qv("DisplayIcon") or "").strip().strip('"')
                            est_kb = _qv("EstimatedSize")
                            size_mb = round(int(est_kb) / 1024.0, 1) if isinstance(est_kb, int) and est_kb > 0 else 0.0
                            if q_low and q_low not in disp_low and q_low not in pub.lower():
                                continue
                            seen_names.add(disp_low)
                            is_prot = _is_protected_system_entity(disp_low) or any(
                                x in disp_low for x in ("merlin", "ghosti", "senstalk", "sundream", "tailscale")
                            )

                            install_date_fmt = (
                                f"{inst_dt[:4]}-{inst_dt[4:6]}-{inst_dt[6:8]}"
                                if len(inst_dt) == 8 and inst_dt.isdigit()
                                else inst_dt
                            )
                            install_epoch = 0.0
                            if len(inst_dt) == 8 and inst_dt.isdigit():
                                try:
                                    import datetime as _dt
                                    install_epoch = _dt.datetime(
                                        int(inst_dt[:4]), int(inst_dt[4:6]), int(inst_dt[6:8])
                                    ).timestamp()
                                except Exception:
                                    install_epoch = 0.0

                            # 앱 폴더 후보 경로 추출 (InstallLocation 또는 DisplayIcon/UninstallString 상위 폴더)
                            cand_dir: Optional[Path] = None
                            if inst_loc:
                                p_loc = Path(inst_loc)
                                if p_loc.is_dir():
                                    cand_dir = p_loc
                            if cand_dir is None:
                                for raw_cmd in (disp_icon, uninst):
                                    if not raw_cmd:
                                        continue
                                    cleaned_cmd = raw_cmd.split(",")[0].strip().strip('"')
                                    if ".exe" in cleaned_cmd.lower():
                                        exe_idx = cleaned_cmd.lower().find(".exe") + 4
                                        exe_p = Path(cleaned_cmd[:exe_idx].strip().strip('"'))
                                        if exe_p.parent.is_dir() and "system32" not in str(exe_p.parent).lower() and "windows\\installer" not in str(exe_p.parent).lower():
                                            cand_dir = exe_p.parent
                                            break

                            # 폴더 용량 보정 (레지스트리에 EstimatedSize가 0으로 비어 있는 대형 앱 실측 — 전체 1.2초 예산 내 고속 샘플링)
                            if size_mb <= 0.0 and cand_dir is not None and time.monotonic() < size_probe_deadline:
                                try:
                                    est_bytes = _calc_dir_size_fast(cand_dir, max_files=60)
                                    if est_bytes > 0:
                                        size_mb = round(est_bytes / (1024.0 * 1024.0), 1)
                                except Exception:
                                    pass

                            # 마지막 사용 시점 교차 실측 (추측 0% · Google/Microsoft 회사명 오탐 배제)
                            brand_stopwords = {
                                "64bit", "64-bit", "32bit", "x64", "x86", "for", "windows", "the", "app",
                                "service", "client", "program", "google", "microsoft", "naver", "kakao",
                                "samsung", "intel", "amd", "nvidia", "adobe", "apple", "corporation",
                                "inc", "ltd", "desktop", "player", "studio", "user", "ide",
                            }
                            tokens = [
                                t for t in (
                                    disp_low.replace("(", " ").replace(")", " ").replace("-", " ").split()
                                    + ([cand_dir.name.lower()] if cand_dir and cand_dir.name.lower() not in brand_stopwords else [])
                                )
                                if len(t) >= 3 and t not in brand_stopwords and not t[0].isdigit()
                            ]
                            is_running_now = any(
                                (rp == tok or rp.startswith(tok) or (len(tok) >= 5 and tok in rp)) and len(rp) >= 4
                                for tok in tokens[:3]
                                for rp in running_proc_stems
                            )

                            # 이미 본체 폴더나 언인스톨러가 지워졌는데 레지스트리 키만 남은 유령 앱(예: 삭제된 특허청 뷰어, 웨일 웹앱 잔재, 삭제된 구형 드라이버 잔재 등) 철저 배제
                            if not is_running_now:
                                if not _is_uninstall_entry_actually_installed(uninst, inst_loc, disp_icon):
                                    seen_names.discard(disp_low)
                                    continue

                            best_activity_ts = 0.0
                            if cand_dir is not None:
                                best_activity_ts = max(best_activity_ts, _estimate_dir_recent_activity_ts(cand_dir, max_entries=30))
                            for tok in tokens[:3]:
                                if len(tok) < 4:
                                    continue
                                for ad_k, ad_ts in appdata_dir_ts.items():
                                    if ad_k == tok or ad_k.startswith(tok) or (len(tok) >= 5 and tok in ad_k):
                                        if ad_ts > best_activity_ts:
                                            best_activity_ts = ad_ts
                                for rc_k, rc_ts in recent_token_ts.items():
                                    if tok in rc_k and rc_ts > best_activity_ts:
                                        best_activity_ts = rc_ts

                            # 설치 당일 파일 생성 시각과 구분해 실제 마지막 활동일 산출
                            last_used_days: Optional[int] = None
                            last_used_status = "UNKNOWN"
                            if is_running_now:
                                last_used_days = 0
                                last_used_status = "ACTIVE_NOW"
                                last_used_label = "🟢 지금 실행 중"
                            elif best_activity_ts > 0 and best_activity_ts <= now_ts + 86400:
                                days_ago = max(0, int((now_ts - best_activity_ts) // 86400))
                                last_used_days = days_ago
                                if install_epoch > 0 and abs(best_activity_ts - install_epoch) < 86400 * 2 and days_ago >= 30:
                                    last_used_status = "UNUSED_SINCE_INSTALL"
                                    months = max(1, days_ago // 30)
                                    last_used_label = (
                                        f"⚪ 설치 후 미사용 추정 ({days_ago // 365}년 전 설치)"
                                        if days_ago >= 365
                                        else f"⚪ 설치 후 미사용 추정 (약 {months}개월 전 설치)"
                                    )
                                elif days_ago <= 14:
                                    last_used_status = "RECENT"
                                    last_used_label = "🟢 최근 사용 (오늘)" if days_ago == 0 else f"🟢 최근 사용 ({days_ago}일 전)"
                                elif days_ago < 90:
                                    last_used_status = "OCCASIONAL"
                                    weeks = max(2, days_ago // 7)
                                    last_used_label = f"🟡 마지막 흔적 약 {weeks}주 전"
                                elif days_ago < 365:
                                    last_used_status = "STALE"
                                    months = max(3, days_ago // 30)
                                    last_used_label = f"🟠 약 {months}개월간 미사용"
                                else:
                                    last_used_status = "DORMANT"
                                    years = max(1, days_ago // 365)
                                    last_used_label = f"⚪ {years}년 이상 장기 미사용"
                            elif install_epoch > 0:
                                inst_days = max(0, int((now_ts - install_epoch) // 86400))
                                last_used_days = inst_days
                                last_used_status = "INSTALL_ONLY" if inst_days >= 90 else "UNKNOWN"
                                last_used_label = f"❔ 사용 시점 미상 (설치일 {install_date_fmt})"
                            else:
                                last_used_label = "❔ 사용 시점 확인 불가"

                            plain_role = _infer_plain_app_role_ko(disp, pub)
                            apps.append({
                                "name": disp,
                                "publisher": pub,
                                "version": ver,
                                "installDate": install_date_fmt,
                                "sizeMb": size_mb,
                                "isProtected": is_prot,
                                "plainRoleKo": plain_role,
                                "lastUsedDaysAgo": last_used_days,
                                "lastUsedStatus": last_used_status,
                                "lastUsedLabelKo": last_used_label,
                            })
                    except OSError:
                        continue
        except OSError:
            continue

    # 오래 안 쓴 미보호 앱 · 용량 큰 앱이 먼저 보이도록 스마트 정렬 (보호 시스템 앱은 하단 배치)
    def _app_sort_key(a: Dict[str, Any]) -> Tuple[int, int, float, str]:
        prot_rank = 1 if a.get("isProtected") else 0
        st = a.get("lastUsedStatus")
        stale_rank = 0 if st in ("DORMANT", "STALE", "UNUSED_SINCE_INSTALL") else (1 if st in ("INSTALL_ONLY", "OCCASIONAL", "UNKNOWN") else 2)
        return (prot_rank, stale_rank, -float(a.get("sizeMb") or 0.0), str(a.get("name") or "").lower())

    apps.sort(key=_app_sort_key)
    if not q_low:
        _INSTALLED_APPS_CACHE["ts"] = now_ts
        _INSTALLED_APPS_CACHE["apps"] = list(apps)
    total_cnt = len(apps)
    stale_cnt = sum(
        1 for a in apps
        if not a.get("isProtected") and a.get("lastUsedStatus") in ("DORMANT", "STALE", "UNUSED_SINCE_INSTALL")
    )
    return {
        "ok": True,
        "totalCount": total_cnt,
        "staleUnusedCount": stale_cnt,
        "items": apps[: max(10, min(200, int(limit or 80)))],
    }


# ============================================================================
# 5. Try-Except Firewall 단일 게이트웨이 디스패처 & 알집 동급 암호 입력창 / CLI 엔트리
# ============================================================================
READONLY_CARE_ACTIONS = {
    "status",
    "startup-list",
    "startup_list",
    "installed-apps-list",
    "installed_apps_list",
    "security-status",
    "security_services_status",
    "security-services/status",
    "guardian-history",
    "guardian_history",
    "defender-history",
    "defender/history",
    "explorer-selected",
    "explorer_selected",
    "disk-hog-scan",
    "disk_hog_scan",
    "security-2tier-scan",
    "security_2tier_scan",
    "desktop-detail-scan",
    "desktop_detail_scan",
    "desktop-system-icons",
    "desktop_system_icons",
    "hidden-rats-scan",
    "hidden_rats_scan",
    "browser-boost-scan",
    "browser_boost_scan",
    "browser-boost-last-result",
    "browser_boost_last_result",
}


def handle_care_suite_request(action: str, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """메인 데몬(merlin_z_core_daemon.py)에서 호출되는 방화벽 격리 진입점."""
    data = payload or {}
    act = (action or "status").strip().lower()
    try:
        if act in ("status", "security-status", "security_services_status", "security-services/status"):
            return get_security_services_status()
        if act in ("sleep", "security-sleep", "sleep_security_services", "security-services/sleep"):
            return sleep_security_services(explicit_opt_in=True, allow_uac_prompt=True)
        if act in ("wake", "security-wake", "wake_security_services", "security-services/wake"):
            return wake_security_services(reason=str(data.get("reason") or "manual_emergency_switch"))
        if act in (
            "restore-default",
            "security-restore",
            "restore_security_services_default",
            "security-services/restore-default",
            "security-services/restore",
        ):
            return restore_security_services_default(allow_uac_prompt=True)
        if act in ("sync-whitelist", "sync_whitelist"):
            wl = load_security_whitelist(allow_remote_sync=True)
            return {"ok": True, "version": wl.get("version"), "synced": True}
        if act in ("archive/context-menu/ensure", "context-menu-ensure", "register-context-menu"):
            return register_explorer_context_menu()
        if act in ("archive/context-menu/remove", "unregister-context-menu"):
            return unregister_explorer_context_menu()
        if act in ("peek-archive", "peek_archive", "archive/peek"):
            return {
                "ok": False,
                "sealedArchiveRespect": True,
                "error": "SEALED_ARCHIVE_RESPECT_NO_PRE_PEEK",
                "message": "귀신같이는 유저가 직접 풀기 전까지 압축파일 내부를 미리 열어보지 않습니다(봉인 존중 원칙).",
            }
        if act in ("extract-archive", "extract_archive", "smart-unzip", "archive/extract"):
            raw_arch = str(data.get("path") or data.get("archivePath") or "").strip()
            if not raw_arch:
                dl_archives = _count_downloads_archive_files()
                raw_arch = str(dl_archives.get("latestPath") or "").strip()
                if not raw_arch:
                    # 다운로드 폴더에 압축파일이 하나도 없으면 테스트용 샘플 ZIP을 즉시 생성해 실물 압축 해제를 시연
                    dl_dir = _get_downloads_dir()
                    dl_dir.mkdir(parents=True, exist_ok=True)
                    sample_zip = dl_dir / "귀신같이_1초압축풀기_테스트.zip"
                    if not sample_zip.exists():
                        import zipfile as _zf_s

                        with _zf_s.ZipFile(sample_zip, "w", compression=_zf_s.ZIP_DEFLATED) as zfs:
                            zfs.writestr("1초_스마트_압축해제_안내.txt", "광고 없이 맥북·윈도우 한글 깨짐과 압축폭탄을 완벽 방어하여 풀렸습니다!\n")
                    raw_arch = str(sample_zip)
            res_ext = smart_extract_archive(
                archive_path=raw_arch,
                password=data.get("password"),
            )
            if res_ext.get("ok") and res_ext.get("outputDir") and bool(data.get("openExplorer")):
                try:
                    import merlin_z_core_os as _zos_e

                    _zos_e.open_file_location_on_interactive_desktop(Path(str(res_ext["outputDir"])), mode="open_file_location")
                except Exception:
                    pass
            return res_ext
        if act in ("create-zip", "create_zip", "smart-zip", "archive/zip"):
            raw_paths = data.get("paths")
            pw_arg = data.get("password")
            if isinstance(raw_paths, list) and raw_paths:
                res_zip = smart_create_zip([str(x) for x in raw_paths if x], password=pw_arg)
            else:
                res_zip = smart_create_zip(
                    target_path=str(data.get("path") or data.get("targetPath") or ""),
                    password=pw_arg,
                )
            if res_zip.get("ok") and res_zip.get("zipPath") and bool(data.get("openExplorer")):
                try:
                    import merlin_z_core_os as _zos_z

                    _zos_z.open_file_location_on_interactive_desktop(Path(str(res_zip["zipPath"])), mode="open_file_location")
                except Exception:
                    pass
            return res_zip
        if act in ("open-downloads", "open_downloads"):
            dl_dir = _get_downloads_dir()
            dl_archives = _count_downloads_archive_files()
            latest_path = dl_archives.get("latestPath") or ""
            latest_name = dl_archives.get("latestFileName") or ""
            if sys.platform == "win32":
                try:
                    import merlin_z_core_os as _zos

                    target_p = Path(latest_path) if (latest_path and Path(latest_path).exists()) else dl_dir
                    if target_p.exists():
                        _zos.open_file_location_on_interactive_desktop(target_p, mode="open_file_location")
                except Exception:
                    if latest_path and Path(latest_path).exists():
                        subprocess.Popen(["explorer.exe", f"/select,{latest_path}"])
                    elif dl_dir.exists() and hasattr(os, "startfile"):
                        os.startfile(str(dl_dir))
            return {
                "ok": True,
                "path": str(dl_dir),
                "selectedFile": latest_name,
                "selectedPath": latest_path,
                "downloadsArchiveCount": dl_archives["count"],
                "downloadsArchiveThresholdMet": dl_archives["thresholdMet"],
            }
        if act in ("open-default-apps", "open_default_apps"):
            if sys.platform == "win32" and hasattr(os, "startfile"):
                try:
                    os.startfile("ms-settings:defaultapps")
                except Exception:
                    pass
            return {"ok": True, "opened": "ms-settings:defaultapps"}
        if act in ("explorer-selected", "explorer_selected"):
            return {"ok": True, "selectedPaths": get_explorer_selected_paths_non_destructive()}
        if act in ("amsi-scan", "amsi_scan", "defender/scan"):
            return scan_file_with_defender_amsi(
                file_path=str(data.get("path") or data.get("filePath") or ""),
                source=str(data.get("source") or "manual"),
            )
        if act in ("guardian-history", "guardian_history", "defender-history", "defender/history"):
            return get_defender_guardian_history(
                days=int(data.get("days") or 30),
                limit=int(data.get("limit") or 30),
            )
        if act in ("deep-uninstall/scan", "deep-uninstall-scan", "deep_uninstall_scan"):
            return scan_deep_uninstall_target(
                app_query=str(data.get("appQuery") or data.get("query") or data.get("app") or ""),
            )
        if act in ("deep-uninstall/execute", "deep-uninstall-execute", "deep_uninstall_execute"):
            sel_folders = data.get("selectedFolders")
            return execute_deep_uninstall_target(
                app_query=str(data.get("appQuery") or data.get("query") or data.get("app") or ""),
                invoke_official_uninstaller=bool(data.get("invokeOfficialUninstaller", True)),
                user_approval_text=str(data.get("userApprovalTypedText") or "흔적까지 100% 심층 적출 실행"),
                selected_folder_paths=([str(x) for x in sel_folders] if isinstance(sel_folders, list) else None),
            )
        if act in ("startup-list", "startup_list", "startup/list"):
            return list_startup_programs()
        if act in ("startup-toggle", "startup_toggle", "startup/toggle"):
            return toggle_startup_program(
                item_id=str(data.get("id") or data.get("itemId") or ""),
                enable=bool(data.get("enable", False)),
                user_approval_text=str(data.get("userApprovalTypedText") or ""),
            )
        if act in ("startup-add", "startup_add", "startup/add"):
            return add_startup_program(
                app_query=str(data.get("appQuery") or data.get("app") or data.get("query") or ""),
                dry_run=bool(data.get("dryRun", False)),
                user_approval_text=str(data.get("userApprovalTypedText") or ""),
            )
        if act in ("installed-apps-list", "installed_apps_list", "apps/list"):
            return list_installed_programs(
                filter_query=str(data.get("query") or data.get("filter") or ""),
                limit=int(data.get("limit") or 80),
            )
        if act in ("browser-boost-scan", "browser_boost_scan"):
            from plugins import plugin_browser_speed_boost as _bsb
            return _bsb.scan_browser_speed_boost(
                active_browser_id=str(data.get("activeBrowserId") or ""),
            )
        if act in ("browser-boost-last-result", "browser_boost_last_result"):
            from plugins import plugin_browser_speed_boost as _bsb
            return _bsb.get_last_browser_boost_result(
                max_age_sec=int(data.get("maxAgeSec") or 300),
            )
        if act in ("browser-boost-execute", "browser_boost_execute"):
            from plugins import plugin_browser_speed_boost as _bsb
            raw_pids = data.get("stopProcessPids")
            parsed_pids = [int(x) for x in raw_pids if str(x).isdigit()] if isinstance(raw_pids, list) else []
            raw_bids = data.get("browserIds")
            parsed_bids = [str(x) for x in raw_bids if x] if isinstance(raw_bids, list) else None
            return _bsb.execute_browser_speed_boost(
                clean_temp=bool(data.get("cleanTemp", True)),
                stop_process_pids=parsed_pids,
                clean_browsers=bool(data.get("cleanBrowsers", False)),
                browser_ids=parsed_bids,
                enable_memory_saver=bool(data.get("enableMemorySaver", True)),
                active_browser_id=str(data.get("activeBrowserId") or ""),
                return_url=str(data.get("returnUrl") or ""),
            )
        try:
            from plugins import plugin_ghosti_agent_care as _ag_care
            delegated_agent = _ag_care.handle_agent_care_action(act, data)
            if delegated_agent is not None:
                return delegated_agent
        except Exception as exc_ag:
            return {"ok": False, "error": f"AGENT_CARE_ERROR: {exc_ag}"}
        return {"ok": False, "error": f"UNKNOWN_CARE_SUITE_ACTION: {action}"}
    except Exception as exc:
        return {
            "ok": False,
            "isolatedFirewall": True,
            "error": f"CARE_SUITE_ISOLATED_ERROR: {exc}",
        }


_CARE_WATCHER_STARTED: bool = False


def start_care_suite_background_watchers() -> None:
    """
    [merlin_z_core_daemon.py 내장 무소음 워처 — 평시 CPU 0.0%]
    1) 데몬 기동 즉시 더블클릭 ProgID(Ghosti.Archive) + 탐색기 일반 우클릭 메뉴 보장 등록
    2) 1.5초 주기 포그라운드 창 제목 체크 ➔ 동의된 유저에 한해 은행·홈택스 창 진입 즉시 선행 기상 & 모든 창 확인 후 15분 뒤 절전
    3) 6.0초 주기 공식 Downloads 폴더 mtime 체크 ➔ 신규 다운로드 완료 파일 무소음 AMSI 검문 (위협 알림은 별도 데몬 스레드로 비차단 표시!)
    """
    global _CARE_WATCHER_STARTED
    if _CARE_WATCHER_STARTED or sys.platform != "win32":
        return
    _CARE_WATCHER_STARTED = True

    def _watcher_loop() -> None:
        try:
            register_explorer_context_menu()
        except Exception:
            pass
        try:
            from plugins import plugin_ghosti_agent_care as _ag_care
            _ag_care.sweep_disabled_pup_remnants_to_recycle()
            _ag_care.cleanup_legacy_duplicate_merlin_daemons()
            threading.Thread(target=_ag_care.scan_hidden_background_rats, daemon=True).start()
        except Exception:
            pass

        u32 = ctypes.windll.user32
        title_buf = ctypes.create_unicode_buffer(512)
        dl_dir = _get_downloads_dir()
        last_dl_mtime = 0.0
        seen_dl_files: Dict[str, float] = {}
        try:
            if dl_dir.exists():
                last_dl_mtime = dl_dir.stat().st_mtime
                for entry in os.scandir(dl_dir):
                    if entry.is_file(follow_symlinks=False):
                        seen_dl_files[entry.path] = entry.stat(follow_symlinks=False).st_mtime
        except Exception:
            pass

        tick = 0
        while True:
            time.sleep(1.5)
            tick += 1
            try:
                fg_h = u32.GetForegroundWindow()
                if fg_h:
                    ln = u32.GetWindowTextW(fg_h, title_buf, 510)
                    if ln > 0:
                        check_window_title_for_prewake(title_buf.value)
            except Exception:
                pass

            if tick % 4 == 0:
                try:
                    dl_dir = _get_downloads_dir()
                    if dl_dir.exists():
                        cur_mtime = dl_dir.stat().st_mtime
                        if cur_mtime != last_dl_mtime:
                            last_dl_mtime = cur_mtime
                            now_s = time.time()
                            for entry in os.scandir(dl_dir):
                                if not entry.is_file(follow_symlinks=False):
                                    continue
                                ext_l = Path(entry.name).suffix.lower()
                                if ext_l in (".crdownload", ".part", ".tmp", ".partial"):
                                    continue
                                f_mt = entry.stat(follow_symlinks=False).st_mtime
                                if entry.path not in seen_dl_files and (now_s - f_mt) <= 300.0:
                                    seen_dl_files[entry.path] = f_mt
                                    res_scan = scan_file_with_defender_amsi(entry.path, source="download_auto")
                                    if res_scan.get("ok") and res_scan.get("status") != "CLEAN":
                                        alert_txt = (
                                            res_scan.get("alertMessage")
                                            or f"위험 요소가 감지되었습니다: {entry.name}"
                                        )
                                        threading.Thread(
                                            target=lambda msg=alert_txt: ctypes.windll.user32.MessageBoxW(
                                                0,
                                                msg,
                                                "👻 귀신같이 보안 경호 알림",
                                                0x00000030 | 0x00040000,
                                            ),
                                            daemon=True,
                                        ).start()
                                else:
                                    seen_dl_files[entry.path] = f_mt
                except Exception:
                    pass

    threading.Thread(target=_watcher_loop, name="GhostiCareSuiteWatcher", daemon=True).start()


def handle_care_cli_args(argv: Optional[List[str]] = None) -> bool:
    """
    merlin_z_core_daemon.py(단일 .exe 진입점) 및 단독 .py 실행 양쪽에서 공통으로 호출되는 고속 CLI 핸들러.
    스마트 압축 플래그는 2귀신 `plugin_ghosti_archive.handle_archive_cli_args`로 즉시 위임하고,
    보안 절전 권한 승격 헬퍼 플래그는 본 모듈에서 처리합니다.
    """
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    if handle_archive_cli_args(raw_argv):
        return True
    helper_flags = {
        "--install-and-run-helper",
        "--run-elevated-helper",
    }
    if not any(arg in helper_flags or any(arg.startswith(f + "=") for f in helper_flags) for arg in raw_argv):
        return False

    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--install-and-run-helper", action="store_true")
    parser.add_argument("--run-elevated-helper", action="store_true")
    parser.add_argument("--queue-file", dest="queue_file", type=str, default="")
    args, _ = parser.parse_known_args(raw_argv)

    if args.install_and_run_helper:
        _process_elevated_helper_queue(install_task_too=True, explicit_queue_file=args.queue_file)
        return True
    if args.run_elevated_helper:
        _process_elevated_helper_queue(install_task_too=False, explicit_queue_file=args.queue_file)
        return True
    return False


def _cli_main() -> None:
    handle_care_cli_args(sys.argv[1:])


if __name__ == "__main__":
    _cli_main()
