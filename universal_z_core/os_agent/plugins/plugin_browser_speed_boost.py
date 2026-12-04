"""
Ghosti 통합 속도 높이기 엔진 (크롬 · 엣지 · 네이버 웨일 캐시 청소 + 메모리 절약 모드 + %TEMP% + RAM/CPU Top 5)

핵심 안전 철칙:
1. 브라우저 로그인 · 쿠키 · 북마크 · 확장프로그램 · 방문기록은 단 1바이트도 건드리지 않습니다.
   오직 순수 캐시 찌꺼기 폴더(Cache, Code Cache, GPUCache, DawnWebGPUCache, DawnGraphiteCache,
   Service Worker\\CacheStorage, Service Worker\\ScriptCache, GrShaderCache, ShaderCache)만 정리합니다.
2. 크롬 · 엣지 · 네이버 웨일 3대 크로미움 브라우저를 동일하게 지원하며,
   귀신같이 웹앱이 열려 있는 활성 브라우저(activeBrowserId)를 포함해 실행 중이던 브라우저를
   정상 종료(세션 보존) -> 캐시 삭제 -> 메모리 절약 모드 ON -> 원래 탭 자동 복구(--restore-last-session)로 재실행합니다.
3. %TEMP% 정리 시 PyInstaller 런타임 폴더(_MEI*)와 MerlinZCore 폴더, 사용 중 잠금 파일은 절대 건드리지 않습니다.
"""

from __future__ import annotations

import ctypes
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    import psutil  # type: ignore
except Exception:
    psutil = None  # type: ignore

if sys.platform == "win32":
    try:
        import winreg
    except Exception:
        winreg = None  # type: ignore
else:
    winreg = None  # type: ignore


BROWSER_SPECS: List[Dict[str, Any]] = [
    {
        "id": "chrome",
        "nameKo": "구글 크롬",
        "exe": "chrome.exe",
        "userDataRel": ("Google", "Chrome", "User Data"),
        "defaultExeCandidates": [
            r"%ProgramFiles%\Google\Chrome\Application\chrome.exe",
            r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
            r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe",
        ],
    },
    {
        "id": "edge",
        "nameKo": "마이크로소프트 엣지",
        "exe": "msedge.exe",
        "userDataRel": ("Microsoft", "Edge", "User Data"),
        "defaultExeCandidates": [
            r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe",
            r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
            r"%LOCALAPPDATA%\Microsoft\Edge\Application\msedge.exe",
        ],
    },
    {
        "id": "whale",
        "nameKo": "네이버 웨일",
        "exe": "whale.exe",
        "userDataRel": ("Naver", "Naver Whale", "User Data"),
        "defaultExeCandidates": [
            r"%ProgramFiles%\Naver\Naver Whale\Application\whale.exe",
            r"%ProgramFiles(x86)%\Naver\Naver Whale\Application\whale.exe",
            r"%LOCALAPPDATA%\Naver\Naver Whale\Application\whale.exe",
        ],
    },
]

# 순수 캐시 찌꺼기 폴더만 엄선 (Cookies / Login Data / Bookmarks / History / Local Storage / Extensions 절대 미접근)
PROFILE_SAFE_CACHE_RELPATHS: Tuple[Tuple[str, ...], ...] = (
    ("Cache",),
    ("Code Cache",),
    ("GPUCache",),
    ("DawnWebGPUCache",),
    ("DawnGraphiteCache",),
    ("Service Worker", "CacheStorage"),
    ("Service Worker", "ScriptCache"),
)

ROOT_SAFE_CACHE_NAMES: Tuple[str, ...] = (
    "GrShaderCache",
    "ShaderCache",
    "GraphiteDawnCache",
)

PROTECTED_SYSTEM_PROCESSES = {
    "system",
    "system idle process",
    "registry",
    "memory compression",
    "memcompression",
    "msedgewebview2.exe",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "svchost.exe",
    "fontdrvhost.exe",
    "dwm.exe",
    "explorer.exe",
    "sihost.exe",
    "taskhostw.exe",
    "ctfmon.exe",
    "runtimebroker.exe",
    "searchhost.exe",
    "startmenuexperiencehost.exe",
    "shellexperiencehost.exe",
    "textinputhost.exe",
    "msmpeng.exe",
    "securityhealthservice.exe",
    "securityhealthsystray.exe",
    "nissrv.exe",
    "audiodg.exe",
    "spoolsv.exe",
    "conhost.exe",
    "dllhost.exe",
    "wmiprvse.exe",
    "merlin_z_core.exe",
    "merlin_z_core_daemon.exe",
    "python.exe",
    "pythonw.exe",
    "chrome.exe",
    "msedge.exe",
    "whale.exe",
}

_BOOST_EXEC_LOCK = threading.Lock()
_LAST_RESULT_STATE_DIR = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "MerlinZCore"
_LAST_RESULT_FILE = _LAST_RESULT_STATE_DIR / "last_browser_boost_result.json"


def _no_window_flags() -> int:
    if sys.platform == "win32":
        return int(getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000))
    return 0


def _get_ram_snapshot() -> Dict[str, Any]:
    """Windows GlobalMemoryStatusEx 기반 0.001초 RAM 실측."""
    if sys.platform == "win32":
        try:
            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]

            stat = MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
                total_mb = round(stat.ullTotalPhys / (1024 * 1024))
                avail_mb = round(stat.ullAvailPhys / (1024 * 1024))
                used_mb = max(0, total_mb - avail_mb)
                return {
                    "totalMb": int(total_mb),
                    "usedMb": int(used_mb),
                    "availMb": int(avail_mb),
                    "percent": int(stat.dwMemoryLoad),
                }
        except Exception:
            pass
    if psutil is not None:
        try:
            vm = psutil.virtual_memory()
            return {
                "totalMb": int(round(vm.total / (1024 * 1024))),
                "usedMb": int(round((vm.total - vm.available) / (1024 * 1024))),
                "availMb": int(round(vm.available / (1024 * 1024))),
                "percent": int(round(vm.percent)),
            }
        except Exception:
            pass
    return {"totalMb": 0, "usedMb": 0, "availMb": 0, "percent": 0}


def _fast_dir_size(path: Path, deadline: float, max_entries: int = 12000) -> Tuple[int, int]:
    """타임아웃 보호가 포함된 빠른 폴더 크기/파일수 계산."""
    total_bytes = 0
    total_files = 0
    if not path.exists():
        return 0, 0
    stack = [str(path)]
    while stack:
        if time.monotonic() > deadline or total_files >= max_entries:
            break
        cur = stack.pop()
        try:
            with os.scandir(cur) as it:
                for entry in it:
                    if time.monotonic() > deadline or total_files >= max_entries:
                        break
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            stack.append(entry.path)
                        elif entry.is_file(follow_symlinks=False):
                            total_bytes += entry.stat(follow_symlinks=False).st_size
                            total_files += 1
                    except Exception:
                        continue
        except Exception:
            continue
    return total_bytes, total_files


def _get_browser_user_data_dir(spec: Dict[str, Any]) -> Path:
    local_app = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    return local_app.joinpath(*spec["userDataRel"])


def _list_profile_dirs(user_data_dir: Path) -> List[Path]:
    profiles: List[Path] = []
    if not user_data_dir.exists():
        return profiles
    try:
        for entry in os.scandir(user_data_dir):
            if not entry.is_dir(follow_symlinks=False):
                continue
            name = entry.name
            low = name.lower()
            if low == "default" or low.startswith("profile ") or low in ("guest profile", "system profile"):
                profiles.append(Path(entry.path))
    except Exception:
        pass
    return profiles


def _collect_browser_cache_dirs(user_data_dir: Path) -> List[Path]:
    targets: List[Path] = []
    if not user_data_dir.exists():
        return targets
    for root_name in ROOT_SAFE_CACHE_NAMES:
        p = user_data_dir / root_name
        if p.exists() and p.is_dir():
            targets.append(p)
    for prof in _list_profile_dirs(user_data_dir):
        for rel in PROFILE_SAFE_CACHE_RELPATHS:
            p = prof.joinpath(*rel)
            if p.exists() and p.is_dir():
                targets.append(p)
    return targets


def _find_running_browser_info(exe_name: str) -> Tuple[bool, int, str]:
    """해당 브라우저의 실행 여부, 프로세스 수, 실제 실행 경로를 조회."""
    exe_low = exe_name.lower()
    count = 0
    found_path = ""
    if psutil is not None:
        try:
            for proc in psutil.process_iter(["name", "exe"]):
                try:
                    pname = str(proc.info.get("name") or "").lower()
                    if pname == exe_low:
                        count += 1
                        if not found_path:
                            pexe = str(proc.info.get("exe") or "").strip()
                            if pexe and os.path.exists(pexe):
                                found_path = pexe
                except Exception:
                    continue
            return (count > 0, count, found_path)
        except Exception:
            pass
    if sys.platform == "win32":
        try:
            out = subprocess.check_output(
                ["tasklist", "/FI", f"IMAGENAME eq {exe_name}", "/FO", "CSV", "/NH"],
                stderr=subprocess.DEVNULL,
                creationflags=_no_window_flags(),
                timeout=4,
            ).decode("mbcs", errors="ignore")
            for line in out.splitlines():
                if exe_low in line.lower():
                    count += 1
        except Exception:
            pass
    return (count > 0, count, found_path)


def _resolve_browser_exe_path(spec: Dict[str, Any], running_exe_path: str = "") -> str:
    if running_exe_path and os.path.exists(running_exe_path):
        return running_exe_path
    for raw in spec.get("defaultExeCandidates") or []:
        expanded = os.path.expandvars(str(raw))
        if os.path.exists(expanded):
            return expanded
    if winreg is not None:
        exe = str(spec["exe"])
        for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(
                    root, rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exe}"
                ) as k:
                    val, _ = winreg.QueryValueEx(k, "")
                    val_s = str(val or "").strip().strip('"')
                    if val_s and os.path.exists(val_s):
                        return val_s
            except Exception:
                continue
    return ""


def _read_memory_saver_status(user_data_dir: Path) -> Dict[str, Any]:
    local_state = user_data_dir / "Local State"
    if not local_state.exists():
        return {"supported": False, "enabled": False, "rawState": None}
    try:
        data = json.loads(local_state.read_text(encoding="utf-8"))
        perf = data.get("performance_tuning") if isinstance(data, dict) else None
        if isinstance(perf, dict) and "high_efficiency_mode_state" in perf:
            raw = perf.get("high_efficiency_mode_state")
            enabled = bool(isinstance(raw, int) and raw in (1, 2))
            return {"supported": True, "enabled": enabled, "rawState": raw}
        return {"supported": True, "enabled": False, "rawState": 0}
    except Exception:
        return {"supported": True, "enabled": False, "rawState": None}


def _enable_memory_saver_in_local_state(user_data_dir: Path) -> bool:
    """브라우저 종료 직후 Local State JSON의 메모리 절약 모드를 원자적으로 ON(1) 설정."""
    local_state = user_data_dir / "Local State"
    if not local_state.exists():
        return False
    try:
        raw_txt = local_state.read_text(encoding="utf-8")
        data = json.loads(raw_txt)
        if not isinstance(data, dict):
            return False
        perf = data.get("performance_tuning")
        if not isinstance(perf, dict):
            perf = {}
            data["performance_tuning"] = perf
        # 1 = Enabled (보통 절약), 2 = Enabled on timer (기존 2면 유지, 0/미설정이면 1로 켜기)
        cur_state = perf.get("high_efficiency_mode_state")
        if cur_state not in (1, 2):
            perf["high_efficiency_mode_state"] = 1
        tmp_path = local_state.with_suffix(".ghosti_tmp")
        tmp_path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(str(tmp_path), str(local_state))
        return True
    except Exception:
        return False


def _scan_temp_dir_safe(deadline: float) -> Dict[str, Any]:
    temp_root = Path(os.environ.get("TEMP") or os.environ.get("TMP") or "")
    if not temp_root.exists():
        return {"path": "", "sizeBytes": 0, "sizeMb": 0.0, "fileCount": 0}
    total_b = 0
    total_f = 0
    try:
        with os.scandir(temp_root) as it:
            for entry in it:
                if time.monotonic() > deadline:
                    break
                name_low = entry.name.lower()
                # PyInstaller 런타임(_MEI*) 및 MerlinZCore 자체 파일은 절대 건드리지 않음
                if name_low.startswith("_mei") or "merlin" in name_low or "ghosti" in name_low:
                    continue
                try:
                    if entry.is_file(follow_symlinks=False):
                        total_b += entry.stat(follow_symlinks=False).st_size
                        total_f += 1
                    elif entry.is_dir(follow_symlinks=False):
                        sub_b, sub_f = _fast_dir_size(Path(entry.path), deadline=deadline, max_entries=4000)
                        total_b += sub_b
                        total_f += sub_f
                except Exception:
                    continue
    except Exception:
        pass
    return {
        "path": str(temp_root),
        "sizeBytes": int(total_b),
        "sizeMb": round(total_b / (1024 * 1024), 1),
        "fileCount": int(total_f),
    }


def _clean_temp_dir_safe() -> Dict[str, Any]:
    temp_root = Path(os.environ.get("TEMP") or os.environ.get("TMP") or "")
    freed_bytes = 0
    deleted_items = 0
    skipped_locked = 0
    if not temp_root.exists():
        return {"freedBytes": 0, "freedMb": 0.0, "deletedItems": 0, "skippedLocked": 0}

    deadline = time.monotonic() + 8.0
    try:
        with os.scandir(temp_root) as it:
            entries = list(it)
    except Exception:
        entries = []

    for entry in entries:
        if time.monotonic() > deadline:
            break
        name_low = entry.name.lower()
        if name_low.startswith("_mei") or "merlin" in name_low or "ghosti" in name_low:
            continue
        p = Path(entry.path)
        try:
            if entry.is_file(follow_symlinks=False):
                sz = entry.stat(follow_symlinks=False).st_size
                os.remove(entry.path)
                freed_bytes += sz
                deleted_items += 1
            elif entry.is_dir(follow_symlinks=False):
                sub_b, _ = _fast_dir_size(p, deadline=min(deadline, time.monotonic() + 0.6), max_entries=2000)
                shutil.rmtree(entry.path, ignore_errors=False)
                freed_bytes += sub_b
                deleted_items += 1
        except Exception:
            # 폴더 내 삭제 가능한 파일만 부분 정리
            if entry.is_dir(follow_symlinks=False):
                part_freed = 0
                for root_d, _dirs, files in os.walk(entry.path, topdown=False):
                    if time.monotonic() > deadline:
                        break
                    for fn in files:
                        fp = os.path.join(root_d, fn)
                        try:
                            sz = os.path.getsize(fp)
                            os.remove(fp)
                            part_freed += sz
                            deleted_items += 1
                        except Exception:
                            skipped_locked += 1
                    try:
                        os.rmdir(root_d)
                    except Exception:
                        pass
                freed_bytes += part_freed
            else:
                skipped_locked += 1

    return {
        "freedBytes": int(freed_bytes),
        "freedMb": round(freed_bytes / (1024 * 1024), 1),
        "deletedItems": int(deleted_items),
        "skippedLocked": int(skipped_locked),
    }


def _list_top_ram_processes(limit: int = 5) -> List[Dict[str, Any]]:
    """시스템 필수 프로세스 및 3대 브라우저를 제외한 RAM 점유 Top 5 사용자 앱."""
    items: List[Dict[str, Any]] = []
    if psutil is not None:
        try:
            grouped: Dict[str, Dict[str, Any]] = {}
            for proc in psutil.process_iter(["pid", "name", "memory_info"]):
                try:
                    pname = str(proc.info.get("name") or "").strip()
                    if not pname:
                        continue
                    plow = pname.lower()
                    if plow in PROTECTED_SYSTEM_PROCESSES:
                        continue
                    mem = proc.info.get("memory_info")
                    rss_mb = round((mem.rss if mem else 0) / (1024 * 1024), 1)
                    if rss_mb < 35.0:
                        continue
                    entry = grouped.get(plow)
                    if entry is None:
                        grouped[plow] = {
                            "name": pname,
                            "pid": int(proc.info["pid"]),
                            "pids": [int(proc.info["pid"])],
                            "memoryMb": rss_mb,
                            "processCount": 1,
                        }
                    else:
                        entry["pids"].append(int(proc.info["pid"]))
                        entry["memoryMb"] = round(entry["memoryMb"] + rss_mb, 1)
                        entry["processCount"] += 1
                except Exception:
                    continue
            sorted_items = sorted(grouped.values(), key=lambda x: x["memoryMb"], reverse=True)
            items = sorted_items[:limit]
        except Exception:
            items = []
    return items


def _save_last_result(result: Dict[str, Any]) -> None:
    try:
        _LAST_RESULT_STATE_DIR.mkdir(parents=True, exist_ok=True)
        tmp = _LAST_RESULT_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(str(tmp), str(_LAST_RESULT_FILE))
    except Exception:
        pass


def get_last_browser_boost_result(max_age_sec: int = 300) -> Dict[str, Any]:
    if not _LAST_RESULT_FILE.exists():
        return {"ok": True, "hasResult": False, "result": None}
    try:
        data = json.loads(_LAST_RESULT_FILE.read_text(encoding="utf-8"))
        completed_at = float(data.get("completedAt") or 0.0)
        age_sec = max(0.0, time.time() - completed_at)
        if age_sec > max_age_sec:
            return {"ok": True, "hasResult": False, "result": None, "ageSec": round(age_sec, 1)}
        return {"ok": True, "hasResult": True, "result": data, "ageSec": round(age_sec, 1)}
    except Exception as exc:
        return {"ok": False, "hasResult": False, "error": str(exc)}


def scan_browser_speed_boost(active_browser_id: str = "") -> Dict[str, Any]:
    """크롬 · 엣지 · 네이버 웨일 캐시 + 메모리 절약 모드 + %TEMP% + RAM/CPU Top 5 통합 진단."""
    t0 = time.monotonic()
    deadline = t0 + 6.0
    ram = _get_ram_snapshot()

    browsers: List[Dict[str, Any]] = []
    total_browser_cache_bytes = 0

    for spec in BROWSER_SPECS:
        ud_dir = _get_browser_user_data_dir(spec)
        is_running, proc_cnt, run_exe = _find_running_browser_info(spec["exe"])
        exe_path = _resolve_browser_exe_path(spec, run_exe)
        installed = ud_dir.exists() or bool(exe_path)
        if not installed:
            continue

        cache_dirs = _collect_browser_cache_dirs(ud_dir)
        b_bytes = 0
        b_files = 0
        for cd in cache_dirs:
            sb, sf = _fast_dir_size(cd, deadline=min(deadline, time.monotonic() + 1.5), max_entries=8000)
            b_bytes += sb
            b_files += sf

        mem_saver = _read_memory_saver_status(ud_dir)
        total_browser_cache_bytes += b_bytes
        browsers.append(
            {
                "id": spec["id"],
                "nameKo": spec["nameKo"],
                "exe": spec["exe"],
                "exePath": exe_path,
                "isRunning": is_running,
                "processCount": proc_cnt,
                "isActiveAppBrowser": (spec["id"] == (active_browser_id or "").strip().lower()),
                "profileCount": len(_list_profile_dirs(ud_dir)),
                "cacheBytes": int(b_bytes),
                "cacheMb": round(b_bytes / (1024 * 1024), 1),
                "cacheFileCount": int(b_files),
                "memorySaverEnabled": bool(mem_saver.get("enabled")),
                "memorySaverSupported": bool(mem_saver.get("supported")),
            }
        )

    temp_info = _scan_temp_dir_safe(deadline=min(deadline + 1.5, time.monotonic() + 2.0))
    top_processes = _list_top_ram_processes(limit=5)
    last_res = get_last_browser_boost_result(max_age_sec=180)

    return {
        "ok": True,
        "ram": ram,
        "browsers": browsers,
        "totalBrowserCacheBytes": int(total_browser_cache_bytes),
        "totalBrowserCacheMb": round(total_browser_cache_bytes / (1024 * 1024), 1),
        "temp": temp_info,
        "topProcesses": top_processes,
        "safetyGuaranteeKo": "로그인 · 쿠키 · 북마크 · 확장프로그램은 100% 그대로 안전하게 유지되며, 순수 캐시 찌꺼기만 정리합니다.",
        "lastResult": last_res.get("result") if last_res.get("hasResult") else None,
        "elapsedMs": int((time.monotonic() - t0) * 1000),
    }


def _close_browser_gracefully_then_force(exe_name: str) -> None:
    if sys.platform != "win32":
        return
    try:
        # 1단계: 정상 종료 신호(WM_CLOSE)로 현재 열린 탭 세션 파일 안전 저장 유도
        subprocess.run(
            ["taskkill", "/IM", exe_name],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=_no_window_flags(),
            timeout=4,
        )
    except Exception:
        pass

    # 최대 2.0초 대기하면서 정상 종료 확인
    wait_until = time.monotonic() + 2.0
    while time.monotonic() < wait_until:
        running, _, _ = _find_running_browser_info(exe_name)
        if not running:
            break
        time.sleep(0.2)

    # 2단계: 남아 있는 백그라운드 헬퍼 프로세스만 정리
    running, _, _ = _find_running_browser_info(exe_name)
    if running:
        try:
            subprocess.run(
                ["taskkill", "/F", "/IM", exe_name],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=_no_window_flags(),
                timeout=4,
            )
        except Exception:
            pass
        time.sleep(0.5)


def _relaunch_browser_with_restore(exe_path: str, fallback_url: str = "") -> bool:
    if not exe_path or not os.path.exists(exe_path):
        return False
    args = [exe_path, "--restore-last-session"]
    if fallback_url and fallback_url.startswith(("http://", "https://")):
        # --restore-last-session은 기존 탭 전체를 복원합니다.
        # (추가 URL을 함께 넘기면 중복 탭이 열릴 수 있으므로 기본은 --restore-last-session만 사용)
        pass
    try:
        flags = 0
        if sys.platform == "win32":
            flags = int(getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)) | int(
                getattr(subprocess, "DETACHED_PROCESS", 0x00000008)
            )
        subprocess.Popen(
            args,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            creationflags=flags,
        )
        return True
    except Exception:
        return False


def _stop_selected_user_processes(pids: List[int]) -> List[Dict[str, Any]]:
    stopped: List[Dict[str, Any]] = []
    if not pids or psutil is None:
        return stopped
    for raw_pid in pids[:15]:
        try:
            pid = int(raw_pid)
            if pid <= 4 or pid == os.getpid():
                continue
            proc = psutil.Process(pid)
            pname = str(proc.name() or "").strip()
            if pname.lower() in PROTECTED_SYSTEM_PROCESSES:
                continue
            mem_mb = round(proc.memory_info().rss / (1024 * 1024), 1)
            proc.terminate()
            try:
                proc.wait(timeout=1.5)
            except Exception:
                proc.kill()
            stopped.append({"pid": pid, "name": pname, "memoryMb": mem_mb})
        except Exception:
            continue
    return stopped


def execute_browser_speed_boost(
    clean_temp: bool = True,
    stop_process_pids: Optional[List[int]] = None,
    clean_browsers: bool = False,
    browser_ids: Optional[List[str]] = None,
    enable_memory_saver: bool = True,
    active_browser_id: str = "",
    return_url: str = "",
) -> Dict[str, Any]:
    """
    통합 속도 높이기 실행:
    - clean_browsers=False: %TEMP% + 선택 프로세스만 즉시 동기 정리 후 결과 반환 (브라우저 재시작 없음)
    - clean_browsers=True: Z-Core 백그라운드 스레드에서
      [브라우저 정상 종료 -> 순수 캐시 삭제(로그인·쿠키·북마크 유지) -> 메모리 절약 모드 ON -> 원래 브라우저/탭 자동 복구]
      를 수행하고, 복구된 귀신같이에서 읽을 수 있도록 전/후 실측 결과를 저장합니다.
    """
    if not _BOOST_EXEC_LOCK.acquire(blocking=False):
        return {
            "ok": False,
            "error": "BOOST_ALREADY_RUNNING",
            "message": "이미 속도 높이기 정리가 진행 중입니다. 잠시만 기다려 주세요.",
        }

    before_ram = _get_ram_snapshot()
    selected_browser_set = (
        {str(x).strip().lower() for x in browser_ids if str(x).strip()}
        if isinstance(browser_ids, list) and len(browser_ids) > 0
        else {s["id"] for s in BROWSER_SPECS}
    )

    if not clean_browsers:
        try:
            temp_res = _clean_temp_dir_safe() if clean_temp else {"freedBytes": 0, "freedMb": 0.0, "deletedItems": 0}
            stopped = _stop_selected_user_processes(stop_process_pids or [])
            time.sleep(0.3)
            after_ram = _get_ram_snapshot()
            result = {
                "ok": True,
                "asyncRestart": False,
                "completedAt": time.time(),
                "beforeRam": before_ram,
                "afterRam": after_ram,
                "ramFreedMb": max(0, int(before_ram.get("usedMb", 0)) - int(after_ram.get("usedMb", 0))),
                "tempFreedMb": temp_res.get("freedMb", 0.0),
                "browserFreedMb": 0.0,
                "totalFreedMb": temp_res.get("freedMb", 0.0),
                "cleanedBrowsers": [],
                "memorySaverEnabledBrowsers": [],
                "stoppedProcesses": stopped,
                "safetyGuaranteeKo": "로그인 · 쿠키 · 북마크는 100% 그대로 유지되었습니다.",
            }
            _save_last_result(result)
            return result
        finally:
            _BOOST_EXEC_LOCK.release()

    # clean_browsers=True: 브라우저 종료 전 실행 중인 브라우저 목록과 경로를 먼저 확보
    active_id_norm = (active_browser_id or "").strip().lower()
    target_plans: List[Dict[str, Any]] = []
    for spec in BROWSER_SPECS:
        if spec["id"] not in selected_browser_set:
            continue
        ud_dir = _get_browser_user_data_dir(spec)
        is_running, _, run_exe = _find_running_browser_info(spec["exe"])
        exe_path = _resolve_browser_exe_path(spec, run_exe)
        if not ud_dir.exists() and not exe_path:
            continue
        target_plans.append(
            {
                "spec": spec,
                "userDataDir": ud_dir,
                "wasRunning": is_running or (spec["id"] == active_id_norm),
                "exePath": exe_path,
                "isActive": (spec["id"] == active_id_norm),
            }
        )

    def _background_worker() -> None:
        try:
            # 프론트엔드가 HTTP 응답을 받고 localStorage 플래그를 기록할 수 있도록 0.45초 대기
            time.sleep(0.45)

            temp_res = _clean_temp_dir_safe() if clean_temp else {"freedBytes": 0, "freedMb": 0.0, "deletedItems": 0}
            stopped = _stop_selected_user_processes(stop_process_pids or [])

            cleaned_browsers: List[Dict[str, Any]] = []
            mem_saver_enabled_names: List[str] = []
            total_browser_freed_bytes = 0

            for plan in target_plans:
                spec = plan["spec"]
                ud_dir: Path = plan["userDataDir"]
                if plan["wasRunning"]:
                    _close_browser_gracefully_then_force(spec["exe"])

                cache_dirs = _collect_browser_cache_dirs(ud_dir)
                b_freed = 0
                for cd in cache_dirs:
                    sb, _ = _fast_dir_size(cd, deadline=time.monotonic() + 1.5, max_entries=10000)
                    try:
                        shutil.rmtree(str(cd), ignore_errors=True)
                        b_freed += sb
                    except Exception:
                        pass

                ms_ok = False
                if enable_memory_saver:
                    ms_ok = _enable_memory_saver_in_local_state(ud_dir)
                    if ms_ok:
                        mem_saver_enabled_names.append(spec["nameKo"])

                total_browser_freed_bytes += b_freed
                cleaned_browsers.append(
                    {
                        "id": spec["id"],
                        "nameKo": spec["nameKo"],
                        "freedMb": round(b_freed / (1024 * 1024), 1),
                        "memorySaverEnabled": ms_ok,
                        "restarted": False,
                    }
                )

            # 실행 중이던 브라우저 재실행 (귀신같이가 열려 있던 active 브라우저를 최우선 복구)
            ordered_relaunch = sorted(target_plans, key=lambda p: (0 if p["isActive"] else 1))
            restarted_ids = set()
            for plan in ordered_relaunch:
                if plan["wasRunning"] and plan["exePath"]:
                    ok_launch = _relaunch_browser_with_restore(plan["exePath"], fallback_url=return_url)
                    if ok_launch:
                        restarted_ids.add(plan["spec"]["id"])
                        time.sleep(0.3)

            for cb in cleaned_browsers:
                cb["restarted"] = cb["id"] in restarted_ids

            # 브라우저가 다시 열린 뒤 윈도우 작업 관리자와 일치하는 실시간 RAM 측정
            time.sleep(1.2)
            after_ram = _get_ram_snapshot()

            browser_freed_mb = round(total_browser_freed_bytes / (1024 * 1024), 1)
            temp_freed_mb = float(temp_res.get("freedMb", 0.0))
            result = {
                "ok": True,
                "asyncRestart": True,
                "completedAt": time.time(),
                "beforeRam": before_ram,
                "afterRam": after_ram,
                "ramFreedMb": max(0, int(before_ram.get("usedMb", 0)) - int(after_ram.get("usedMb", 0))),
                "tempFreedMb": temp_freed_mb,
                "browserFreedMb": browser_freed_mb,
                "totalFreedMb": round(browser_freed_mb + temp_freed_mb, 1),
                "cleanedBrowsers": cleaned_browsers,
                "memorySaverEnabledBrowsers": mem_saver_enabled_names,
                "stoppedProcesses": stopped,
                "activeBrowserId": active_id_norm,
                "safetyGuaranteeKo": "로그인 · 쿠키 · 북마크 · 확장프로그램은 100% 그대로 유지되었습니다.",
            }
            _save_last_result(result)
        finally:
            _BOOST_EXEC_LOCK.release()

    t = threading.Thread(target=_background_worker, name="GhostiBrowserSpeedBoost", daemon=True)
    t.start()

    restarting_names = [p["spec"]["nameKo"] for p in target_plans if p["wasRunning"]]
    return {
        "ok": True,
        "asyncRestart": True,
        "restartingBrowsers": restarting_names,
        "message": "2초간 브라우저가 닫혔다가 원래 탭 그대로 자동 복구됩니다. 로그인·쿠키·북마크는 100% 안전하게 유지됩니다.",
    }
