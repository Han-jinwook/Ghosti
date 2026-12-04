#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
[3귀신 전담 플러그인] plugin_paid_work_sdrive.py
- 담당 도메인:
  1) 💼 업무 공유 (S: 드라이브 · 월 9,900~29,000원 · 30일 무료체험):
     - 정식 배포 웹(ghosti.sundreamer.app) + PC 엔진(Z코어 :5199) 직결 윈도우 S: 드라이브 자동 마운트·해제
     - 실제 파일 읽기/쓰기/업로드/다운로드 및 방장↔팀원(?workRoom=...) 실시간 파일 동기화
     - 엑셀·한셀·워드·파워포인트(~$ 소유자 잠금 파일) + 아래아한글(.lck) + Win32 공유 잠금(ERROR_SHARING_VIOLATION) 실시간 감지
     - PDF·HWP·HWPX·DOCX·XLSX·PPTX·CSV·현장사진 본문/표 미리보기 추출 (인메모리 시그니처 캐싱으로 폴링 CPU 0.0%)
     - 영구 삭제 Tombstone 원장(work_sdrive_config.json) 및 UTC ISO 타임스탬프 일원화로 새로고침/동기화 재부활 0% 차단
- 헌법 가드레일: 본 플러그인 내부에 ONNX/AI 모델(InferenceSession 등) 직접 로드 영구 금지.
"""

from __future__ import annotations

import atexit
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
import csv
import ctypes
from ctypes import wintypes
from datetime import datetime, timezone
import hashlib
import hmac
import http.client
import io
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import ssl
import struct
import subprocess
import sys
import threading
import time
from collections import OrderedDict
from typing import Any, Callable, Dict, List, Optional, Tuple
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

PLUGIN_METADATA = {
    "id": "paid_work_sdrive",
    "name": "Ghosti Work S-Drive Native Bridge",
    "status": "ACTIVE",
    "driveLetter": "S:",
}

WORK_SDRIVE_ACTIONS = {
    "paid-work-status",
    "sdrive-status",
    "sdrive-check-mount",
    "sdrive-mount",
    "sdrive-unmount",
    "sdrive-list-files",
    "sdrive-upload-file",
    "sdrive-pull-sync",
    "sdrive-push-blob",
    "sdrive-pull-blob",
    "sdrive-delete-file",
    "sdrive-toggle-hide",
    "sdrive-sync-entitlement",
    "sdrive-tunnel-status",
    "sdrive-tunnel-start",
    "sdrive-tunnel-stop",
    "sdrive-night-power-save",
    "sdrive-backup-servers",
}

SUBFOLDER_SPECS: Tuple[Tuple[str, str], ...] = (
    ("contracts", "01_계약서_법무문서"),
    ("quotes", "02_견적서_엑셀문서"),
    ("tax", "03_세금계산서_회계증빙"),
    ("site", "04_현장시공_도면_미디어"),
)

_LEGACY_VITE_MOCK_REL_PATHS = {
    "01_계약서_법무문서/2026_성수동_사옥인테리어_표준도급계약서_최종.txt",
    "02_견적서_단가표_엑셀/2026_2분기_성수현장_자재비_비교견적_단가표.csv",
    "03_세금계산서_회계증빙/2026_03월_거래처별_세금계산서_미수금_원장.csv",
    "04_현장시공_도면_미디어/성수사옥_3층_바리스타존_전기배선_감리일지.txt",
}

_BLOCKED_EXEC_EXTS = {
    ".exe", ".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse",
    ".wsf", ".wsh", ".hta", ".scr", ".msi", ".msp", ".dll", ".com", ".pif", ".reg",
}

_LOCK_PROBE_EXTS = {
    ".xlsx", ".xls", ".xlsm", ".docx", ".doc", ".pptx", ".ppt",
    ".hwp", ".hwpx", ".dwg", ".dxf", ".pdf", ".csv",
}

_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}

# [미리보기 캐시] LRU + 잠금 (구: 600건 초과 시 전체 clear → 수백 개 파일 재추출 폭주)
_PREVIEW_CACHE_MAX = 6000
_PREVIEW_CACHE: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
_PREVIEW_LOCK = threading.Lock()
_CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0

# [설정 원장 동시성 보호] ThreadingHTTPServer 다중 스레드(/files·/locks·/pull-sync)가
# work_sdrive_config.json을 동시에 read-modify-write 하면서 Tombstone이 유실되던 경합을 직렬화합니다.
_CONFIG_LOCK = threading.RLock()

# Windows 예약 장치 파일명 (CON, NUL 등) — 업로드·동기화 경로로 사용 금지
_WIN_RESERVED_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}

# 업로드·동기화 1건 최대 크기 (명세 5.8: 최대 50MB)
WORK_MAX_FILE_BYTES = 50 * 1024 * 1024


def _get_merlin_appdata_dir() -> Path:
    local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    d = Path(local_app) / "Merlin"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _config_file_path() -> Path:
    return _get_merlin_appdata_dir() / "work_sdrive_config.json"


def _load_sdrive_config() -> Dict[str, Any]:
    with _CONFIG_LOCK:
        cfg_p = _config_file_path()
        if cfg_p.exists():
            try:
                data = json.loads(cfg_p.read_text(encoding="utf-8", errors="ignore"))
                if isinstance(data, dict):
                    return data
            except Exception:
                pass
        return {}


def _write_sdrive_config_atomic(cur: Dict[str, Any]) -> None:
    cfg_p = _config_file_path()
    tmp_p = cfg_p.with_name(cfg_p.name + ".tmp")
    try:
        tmp_p.write_text(json.dumps(cur, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp_p, cfg_p)
    except Exception:
        try:
            tmp_p.unlink(missing_ok=True)
        except Exception:
            pass


def _save_sdrive_config(patch: Dict[str, Any]) -> Dict[str, Any]:
    with _CONFIG_LOCK:
        cur = _load_sdrive_config()
        cur.update(patch)
        _write_sdrive_config_atomic(cur)
        return cur


def _mutate_sdrive_config(mutator: Callable[[Dict[str, Any]], None]) -> Dict[str, Any]:
    """설정 원장을 잠금 안에서 최신 상태로 다시 읽어 수정·저장합니다 (Tombstone·knownRelPaths 경합 유실 방지)."""
    with _CONFIG_LOCK:
        cur = _load_sdrive_config()
        mutator(cur)
        _write_sdrive_config_atomic(cur)
        return cur


# [업무 드라이브 문자] 멀린님 확정(2026-11-21): S: 유지.
# 선호 문자(S:)가 이미 다른 연결(회사 NAS·USB 등)에 쓰이고 있으면 기존 연결은 절대 해제하지 않고(/d 금지)
# 비어 있는 다음 문자로 만들고 안내합니다.
WORK_DRIVE_PREFERRED = "S:"
_WORK_DRIVE_FALLBACKS: Tuple[str, ...] = ("Y:", "X:", "W:", "V:", "U:", "T:", "R:", "Q:", "P:")

_SUBST_CACHE: Dict[str, Any] = {"at": 0.0, "map": {}}
_SUBST_CACHE_TTL_SEC = 2.0


def _norm_letter(drive_letter: Optional[str]) -> str:
    s = str(drive_letter or "").strip().rstrip("\\/").upper()
    if not s or not s[0].isalpha():
        return WORK_DRIVE_PREFERRED
    return f"{s[0]}:"


def _drive_root(drive_letter: str) -> str:
    return f"{_norm_letter(drive_letter)}\\"


def _to_long_clean_path_str(p: Path | str) -> str:
    raw = os.path.abspath(str(p or ""))
    if os.name == "nt" and raw:
        try:
            from ctypes import wintypes as _wt_lp
            k32 = ctypes.windll.kernel32
            k32.GetLongPathNameW.argtypes = [_wt_lp.LPCWSTR, _wt_lp.LPWSTR, _wt_lp.DWORD]
            k32.GetLongPathNameW.restype = _wt_lp.DWORD
            buf = ctypes.create_unicode_buffer(2048)
            n = k32.GetLongPathNameW(raw, buf, 2048)
            if 0 < n < 2048 and buf.value:
                raw = os.path.abspath(buf.value)
        except Exception:
            pass
    return raw.rstrip("\\/") if len(raw) > 3 else raw


def _same_path(a: Path | str, b: Path | str) -> bool:
    try:
        return os.path.normcase(_to_long_clean_path_str(a)) == os.path.normcase(_to_long_clean_path_str(b))
    except Exception:
        return False


def _norm_vault_path(p: Path | str) -> Path:
    """로컬 NTFS는 심볼릭/정션 실경로로 정규화하되, 네이버 MYBOX(NNFS/CBFS)·구글 드라이브 등 가상 드라이브 문자(N:\\, G:\\)가
    GetFinalPathNameByHandleW 오류를 내거나 \\\\?\\UNC\\... 네트워크 경로로 변질되는 현상을 원천 방지합니다."""
    abs_str = _to_long_clean_path_str(p)
    abs_path = Path(abs_str)
    has_drive_letter = len(abs_str) >= 2 and abs_str[0].isalpha() and abs_str[1] == ":"
    try:
        resolved = abs_path.resolve(strict=False)
        res_str = str(resolved)
        if res_str.startswith("\\\\?\\"):
            res_str = res_str[4:]
            if res_str.upper().startswith("UNC\\"):
                res_str = "\\\\" + res_str[4:]
            resolved = Path(res_str)
        if has_drive_letter and (str(resolved).startswith("\\\\") or not (len(str(resolved)) >= 2 and str(resolved)[1] == ":")):
            return abs_path
        return resolved
    except Exception:
        return abs_path


def _query_dos_device_raw(drive_letter: str) -> str:
    if os.name != "nt":
        return ""
    letter = _norm_letter(drive_letter)
    try:
        from ctypes import wintypes as _wt_qd
        k32 = ctypes.windll.kernel32
        k32.QueryDosDeviceW.argtypes = [_wt_qd.LPCWSTR, _wt_qd.LPWSTR, _wt_qd.DWORD]
        k32.QueryDosDeviceW.restype = _wt_qd.DWORD
        buf = ctypes.create_unicode_buffer(2048)
        if k32.QueryDosDeviceW(letter, buf, 2048):
            return buf.value or ""
    except Exception:
        pass
    return ""


def _notify_shell_drive_change(drive_letter: str, added: bool = True) -> None:
    if os.name != "nt":
        return
    try:
        from ctypes import wintypes as _wt_sh
        sh32 = ctypes.windll.shell32
        sh32.SHChangeNotify.argtypes = [ ctypes.c_long, _wt_sh.UINT, _wt_sh.LPCWSTR, _wt_sh.LPCWSTR ]
        sh32.SHChangeNotify.restype = None
        # SHCNE_DRIVEADD = 0x00000100, SHCNE_DRIVEREMOVED = 0x00000080, SHCNF_PATHW = 0x0005
        event_id = 0x00000100 if added else 0x00000080
        sh32.SHChangeNotify(event_id, 0x0005, _drive_root(drive_letter), None)
    except Exception:
        pass


def _list_subst_map(force: bool = False) -> Dict[str, Path]:
    """`subst` 및 Win32 DosDevice(네이버 MYBOX 가상드라이브 커널 매핑 포함) 현재 매핑 전체를 { 'S:': Path(...) } 형태로 반환합니다."""
    if os.name != "nt":
        return {}
    import time as _time

    now = _time.time()
    if not force and now - float(_SUBST_CACHE.get("at") or 0.0) < _SUBST_CACHE_TTL_SEC:
        return dict(_SUBST_CACHE.get("map") or {})
    out: Dict[str, Path] = {}
    try:
        res = subprocess.run(
            ["subst"],
            capture_output=True,
            text=True,
            encoding="cp949",
            errors="ignore",
            timeout=4,
            creationflags=_CREATE_NO_WINDOW,
        )
        for line in (res.stdout or "").splitlines():
            s = line.strip()
            m = re.match(r"^([A-Za-z]):\\:\s*=>\s*(.+)$", s)
            if m:
                out[f"{m.group(1).upper()}:"] = Path(_to_long_clean_path_str(m.group(2).strip()))
    except Exception:
        pass

    # QueryDosDeviceW 보강: 네이버 MYBOX(NNFS/WebDAV) 등 subst가 직접 출력하지 않는 Raw NT Device 매핑까지 정확히 역추적
    try:
        cfg_saved = _load_sdrive_config()
        saved_target = str(cfg_saved.get("targetDir") or "").strip()
        saved_src_letter = saved_target[:2].upper() if len(saved_target) >= 2 and saved_target[1] == ":" else ""
        saved_src_raw = _query_dos_device_raw(saved_src_letter) if saved_src_letter else ""
        for cand_l in (WORK_DRIVE_PREFERRED, *_WORK_DRIVE_FALLBACKS):
            if cand_l in out:
                continue
            raw_t = _query_dos_device_raw(cand_l)
            if not raw_t:
                continue
            if raw_t.startswith("\\??\\") and len(raw_t) >= 6 and raw_t[5] == ":":
                out[cand_l] = Path(_to_long_clean_path_str(raw_t[4:]))
            elif saved_target and saved_src_raw and raw_t.lower().startswith(saved_src_raw.rstrip("\\").lower()):
                sub_rel = raw_t[len(saved_src_raw.rstrip("\\")) :].lstrip("\\")
                reconstructed = f"{saved_src_letter}\\{sub_rel}" if sub_rel else f"{saved_src_letter}\\"
                out[cand_l] = Path(_to_long_clean_path_str(reconstructed))
    except Exception:
        pass

    _SUBST_CACHE["at"] = now
    _SUBST_CACHE["map"] = out
    return dict(out)


def _query_subst_target(drive_letter: str = WORK_DRIVE_PREFERRED) -> Optional[Path]:
    return _list_subst_map().get(_norm_letter(drive_letter))


def _letters_mapped_to(vault_dir: Path) -> List[str]:
    """이 업무 폴더를 가리키는 '우리(귀신같이)' subst 문자 목록 — 남의 연결은 절대 포함하지 않습니다."""
    return sorted(letter for letter, target in _list_subst_map().items() if _same_path(target, vault_dir))


def _is_drive_letter_occupied(drive_letter: str) -> bool:
    """로컬 디스크·USB·네트워크 드라이브(연결 끊김 상태의 영구 매핑 포함)·subst 중 하나라도 쓰고 있으면 True."""
    letter = _norm_letter(drive_letter)
    if letter in _list_subst_map():
        return True
    if os.name != "nt":
        return os.path.exists(_drive_root(letter))
    try:
        mask = int(ctypes.windll.kernel32.GetLogicalDrives())
        if mask & (1 << (ord(letter[0]) - ord("A"))):
            return True
    except Exception:
        if os.path.exists(_drive_root(letter)):
            return True
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, f"Network\\{letter[0]}"):
            return True  # 재부팅 후 복원 대기 중인 영구 네트워크 드라이브(net use /persistent:yes)
    except Exception:
        pass
    return False


def _mounted_letter_for_vault(vault_dir: Path) -> Optional[str]:
    ours = _letters_mapped_to(vault_dir)
    if not ours:
        return None
    if WORK_DRIVE_PREFERRED in ours:
        return WORK_DRIVE_PREFERRED
    saved = _norm_letter(_load_sdrive_config().get("driveLetter") or "")
    return saved if saved in ours else ours[0]


def _validate_custom_work_target(raw_target: Any) -> Tuple[Optional[Path], str]:
    """업무 폴더 지정(targetDir) 안전 검증 — 드라이브 루트·Windows·Program Files·AppData·사용자 폴더 최상위 등
    시스템/민감 경로를 업무 폴더로 지정해 원격 다운로드·삭제 대상이 되는 것을 원천 차단합니다.
    네이버 MYBOX 탐색기(N:\\폴더 등 가상드라이브 및 로컬 동기화 폴더)와 구글 드라이브(G:\\내 드라이브\\폴더)를 100% 지원합니다."""
    s = str(raw_target or "").strip()
    if not s:
        return None, "EMPTY_TARGET_DIR"
    if s.startswith("\\\\?\\") and not s.upper().startswith("\\\\?\\UNC\\"):
        s = s[4:]
    if s.startswith("\\\\") or s.startswith("//"):
        return None, "NETWORK_PATH_NOT_SUPPORTED"
    cand = Path(s)
    if not cand.is_absolute():
        return None, "TARGET_DIR_NOT_ABSOLUTE"
    try:
        resolved = _norm_vault_path(cand)
    except Exception:
        return None, "TARGET_DIR_UNRESOLVABLE"
    if resolved.parent == resolved or len(str(resolved).rstrip("\\/")) <= 2:
        return None, "DRIVE_ROOT_NOT_ALLOWED"
    # 이미 subst로 만든 가상 드라이브 자체(S:\, Z:\ 등)를 다시 업무 폴더로 지정하는 순환 금지
    # (단, 네이버 MYBOX N:\ · 구글 드라이브 G:\ 같은 클라우드 드라이브 문자는 subst 매핑이 아니므로 정상 통과)
    subst_map_now = _list_subst_map()
    cand_drv = _norm_letter(str(resolved)[:2])
    if cand_drv == WORK_DRIVE_PREFERRED or (cand_drv in subst_map_now and str(subst_map_now[cand_drv]) != str(resolved)):
        return None, "VIRTUAL_DRIVE_NOT_ALLOWED"

    lowered_parts = {p.lower() for p in resolved.parts}
    if "$recycle.bin" in lowered_parts or "system volume information" in lowered_parts:
        return None, "SYSTEM_FOLDER_NOT_ALLOWED"

    def _env_path(name: str) -> Optional[Path]:
        v = os.environ.get(name)
        if not v:
            return None
        try:
            return _norm_vault_path(v)
        except Exception:
            return None

    def _is_under(child: Path, parent: Optional[Path]) -> bool:
        if parent is None:
            return False
        try:
            Path(os.path.normcase(str(child))).relative_to(Path(os.path.normcase(str(parent))))
            return True
        except ValueError:
            return False

    merlin_dir = _norm_vault_path(_get_merlin_appdata_dir())
    if _is_under(resolved, merlin_dir):
        return resolved, ""  # 기본 업무 폴더(%LOCALAPPDATA%\Merlin\...)는 허용

    for env_name in ("SystemRoot", "windir", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "APPDATA", "LOCALAPPDATA"):
        if _is_under(resolved, _env_path(env_name)):
            return None, f"SYSTEM_FOLDER_NOT_ALLOWED:{env_name}"

    user_profile = _env_path("USERPROFILE")
    if user_profile is not None:
        if _same_path(resolved, user_profile) or _same_path(resolved, user_profile.parent):
            return None, "USER_PROFILE_ROOT_NOT_ALLOWED"
        if _is_under(resolved, user_profile / "AppData"):
            return None, "SYSTEM_FOLDER_NOT_ALLOWED:AppData"

    if resolved.exists() and not resolved.is_dir():
        return None, "TARGET_IS_NOT_A_FOLDER"
    return resolved, ""


def _purge_legacy_vite_mock_files_once(vault_dir: Path) -> None:
    """과거 vite.config.ts 미들웨어가 자동 생성했던 4종의 가짜 샘플 텍스트·CSV만 정밀 소거합니다 (실제 유저 파일은 100% 보존).
    ※ 영구 삭제가 아닌 OS 휴지통 이동만 사용합니다."""
    for rel in _LEGACY_VITE_MOCK_REL_PATHS:
        cand = vault_dir / Path(rel)
        try:
            if cand.is_file() and cand.stat().st_size <= 640:
                txt = cand.read_text(encoding="utf-8", errors="ignore")
                if any(
                    marker in txt
                    for marker in (
                        "제14조 (지체상금 및 하자보수 보증)",
                        "성수목공(A안),대림디자인(B안)",
                        "(주)한빛테크,\"35,000,000원\"",
                        "바리스타존 커피머신 가동 시 차단기 트립 방지",
                    )
                ):
                    _move_to_recycle_bin_safe(cand)
        except Exception:
            pass


def _default_work_vault_dir() -> Path:
    if not getattr(sys, "frozen", False) and os.environ.get("GHOSTI_WORK_DEV_REPO_VAULT") == "1":
        repo_cand = Path(__file__).resolve().parents[3] / "업무공유폴더_S"
        if repo_cand.exists():
            return repo_cand
    return _get_merlin_appdata_dir() / "업무공유폴더_S"


def _default_room_vault_dir(room_id: str) -> Path:
    safe_rid = re.sub(r"[^a-zA-Z0-9_-]", "_", str(room_id or "").strip())[:48] or "default"
    return _get_merlin_appdata_dir() / "업무공유폴더_S_팀별" / safe_rid


def get_work_vault_dir(
    custom_target: Optional[str] = None,
    ensure_dirs: bool = True,
    room_id: Optional[str] = None,
) -> Path:
    """업무 폴더 실제 경로. room_id가 주어지면 팀별 독립 폴더(targetDirByRoomId)에서 서빙하여
    방장 PC에서 A팀을 S:로 열어둔 상태에서도 B팀 팀원이 24시간 동시 접속할 수 있습니다."""
    cfg = _load_sdrive_config()
    active_rid = str(cfg.get("activeWorkRoomId") or "").strip()
    req_rid = str(room_id or "").strip()
    effective_rid = req_rid or active_rid
    target_by_room: Dict[str, str] = dict(cfg.get("targetDirByRoomId") or {})

    if custom_target and str(custom_target).strip():
        valid_p, _reason = _validate_custom_work_target(custom_target)
        if valid_p is not None:
            patch_cfg: Dict[str, Any] = {"targetDir": str(valid_p)}
            if effective_rid:
                target_by_room[effective_rid] = str(valid_p)
                patch_cfg["targetDirByRoomId"] = target_by_room
            _save_sdrive_config(patch_cfg)
            cfg = _load_sdrive_config()
            target_by_room = dict(cfg.get("targetDirByRoomId") or {})

    saved_dir = str(cfg.get("targetDir") or "").strip()
    default_dir = _default_work_vault_dir()
    is_invited_mirror_mode = (
        cfg.get("isWorkHost") is False
        and str(cfg.get("workPlanId") or "").strip() == "work_invited_member"
    )
    vault_dir: Optional[Path] = None
    is_custom = False

    if req_rid and req_rid in target_by_room and not is_invited_mirror_mode:
        valid_r, _rr = _validate_custom_work_target(target_by_room[req_rid])
        if valid_r is not None:
            vault_dir = valid_r
            is_custom = not _same_path(valid_r, default_dir)
    elif req_rid and active_rid and req_rid != active_rid and not is_invited_mirror_mode:
        # 현재 활성 방과 다른 팀방 요청(멀티 팀방 백그라운드 동시 서빙) -> 팀별 독립 폴더 자동 격리
        vault_dir = _default_room_vault_dir(req_rid)
        target_by_room[req_rid] = str(vault_dir)
        _save_sdrive_config({"targetDirByRoomId": target_by_room})
    elif saved_dir and not is_invited_mirror_mode:
        valid_saved, _r = _validate_custom_work_target(saved_dir)
        if valid_saved is not None:
            vault_dir = valid_saved
            is_custom = not _same_path(valid_saved, default_dir)
            if effective_rid and effective_rid not in target_by_room:
                target_by_room[effective_rid] = str(valid_saved)
                _save_sdrive_config({"targetDirByRoomId": target_by_room})

    if vault_dir is None:
        vault_dir = default_dir

    if ensure_dirs:
        try:
            vault_dir.mkdir(parents=True, exist_ok=True)
            is_invited_or_non_host = (
                cfg.get("isWorkHost") is False
                or str(cfg.get("workPlanId") or "").strip() == "work_invited_member"
            )
            if not is_custom and not is_invited_or_non_host:
                for _, folder_name in SUBFOLDER_SPECS:
                    (vault_dir / folder_name).mkdir(parents=True, exist_ok=True)
                _purge_legacy_vite_mock_files_once(vault_dir)
        except Exception:
            pass

    return vault_dir


def inspect_s_drive_status(drive_letter: str = WORK_DRIVE_PREFERRED) -> Dict[str, Any]:
    vault_dir = get_work_vault_dir(ensure_dirs=False)
    default_dir = _default_work_vault_dir()
    mounted_letter = _mounted_letter_for_vault(vault_dir)
    return {
        "ok": True,
        "track": "paid-work",
        "driveLetter": mounted_letter or WORK_DRIVE_PREFERRED,
        "preferredLetter": WORK_DRIVE_PREFERRED,
        "mounted": bool(mounted_letter),
        "targetDir": str(vault_dir),
        "defaultTargetDir": str(default_dir),
        "isCustomTarget": not _same_path(vault_dir, default_dir),
    }


class _COM_GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", ctypes.c_uint32),
        ("Data2", ctypes.c_uint16),
        ("Data3", ctypes.c_uint16),
        ("Data4", ctypes.c_ubyte * 8),
    ]


class _WIN_RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class _WIN_MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_uint32),
        ("rcMonitor", _WIN_RECT),
        ("rcWork", _WIN_RECT),
        ("dwFlags", ctypes.c_uint32),
    ]


_CLSID_FileOpenDialog = _COM_GUID(
    0xDC1C5A9C, 0xE88A, 0x4DDE, (ctypes.c_ubyte * 8)(0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7)
)
_IID_IFileOpenDialog = _COM_GUID(
    0xD57C7288, 0xD4AD, 0x4768, (ctypes.c_ubyte * 8)(0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60)
)
_IID_IShellItem = _COM_GUID(
    0x43826D1E, 0xE718, 0x42EE, (ctypes.c_ubyte * 8)(0xBC, 0x55, 0xA1, 0xE2, 0x61, 0xC3, 0x7B, 0xFE)
)

_PICKER_SINGLE_FLIGHT_LOCK = threading.Lock()
_ACTIVE_PICKER_STATE: Dict[str, Any] = {
    "running": False,
    "owner_hwnd": 0,
    "done": None,
    "result": (None, None),
}


def _suggest_initial_picker_dir(initial_dir: str = "") -> str:
    """네이버 MYBOX 탐색기(N:\\ 등 가상드라이브 및 로컬 동기화 폴더) -> 구글 드라이브(G:\\내 드라이브) -> 사용자 폴더 순으로 시작 위치를 자동 제안합니다."""
    if initial_dir and "appdata" not in initial_dir.lower() and os.path.isdir(initial_dir):
        return initial_dir

    # 1순위: 네이버 MYBOX 탐색기 마운트 드라이브 또는 로컬 동기화 폴더 자동 감지
    mybox_cands: List[str] = []
    if os.name == "nt":
        try:
            import winreg

            for reg_path, val_name in (
                (r"Software\NHN Corporation\NaverNDrive", "Recent Drive letter"),
                (r"Software\Naver\Naver MYBOX", "DriveLetter"),
                (r"Software\NAVER Cloud\MYBOX", "DriveLetter"),
            ):
                try:
                    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, reg_path) as rk:
                        v, _ = winreg.QueryValueEx(rk, val_name)
                        dl = str(v or "").strip().rstrip(":\\/")
                        if len(dl) == 1 and dl.isalpha():
                            mybox_cands.append(f"{dl.upper()}:\\")
                except Exception:
                    pass

            # 볼륨명에 MYBOX / NDRIVE 가 포함된 드라이브 스캔
            k32 = ctypes.windll.kernel32
            mask = int(k32.GetLogicalDrives())
            vol_buf = ctypes.create_unicode_buffer(260)
            for idx in range(26):
                if not (mask & (1 << idx)):
                    continue
                ch = chr(ord("A") + idx)
                if ch in ("A", "B", "C", "S"):
                    continue
                root_s = f"{ch}:\\"
                vol_buf.value = ""
                try:
                    if k32.GetVolumeInformationW(ctypes.c_wchar_p(root_s), vol_buf, 260, None, None, None, None, 0):
                        vname = (vol_buf.value or "").lower()
                        if any(tok in vname for tok in ("mybox", "ndrive", "네이버", "naver")):
                            mybox_cands.insert(0, root_s)
                except Exception:
                    pass
        except Exception:
            pass

    home_s = str(Path.home())
    mybox_cands.extend([
        os.path.join(home_s, "네이버 MYBOX"),
        os.path.join(home_s, "Naver MYBOX"),
        os.path.join(home_s, "MYBOX"),
        "D:\\네이버 MYBOX",
        "D:\\MYBOX",
    ])
    for mc in mybox_cands:
        try:
            if mc and os.path.isdir(mc):
                return mc
        except Exception:
            pass

    # 2순위: Google Drive(G:/H:) 내 드라이브
    for cand_g in ("G:\\내 드라이브", "G:\\My Drive", "H:\\내 드라이브", "H:\\My Drive"):
        try:
            if os.path.isdir(cand_g):
                return cand_g
        except Exception:
            pass

    return home_s if os.path.isdir(home_s) else ""


def _bring_picker_window_to_front(owner_hwnd_int: int) -> None:
    """Win32 Foreground Lock을 안전하게 해제하여 이미 열려 있거나 막 생성된 폴더 선택창을 크롬 창 맨 앞으로 즉시 끌어올립니다."""
    if os.name != "nt" or not owner_hwnd_int:
        return
    try:
        from ctypes import wintypes as _wt_fg

        u32 = ctypes.windll.user32
        k32 = ctypes.windll.kernel32
        u32.GetLastActivePopup.argtypes = [_wt_fg.HWND]
        u32.GetLastActivePopup.restype = _wt_fg.HWND
        u32.GetForegroundWindow.restype = _wt_fg.HWND
        u32.GetWindowThreadProcessId.argtypes = [_wt_fg.HWND, ctypes.POINTER(_wt_fg.DWORD)]
        u32.GetWindowThreadProcessId.restype = _wt_fg.DWORD
        u32.SetWindowPos.argtypes = [_wt_fg.HWND, _wt_fg.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, _wt_fg.UINT]
        u32.SetWindowPos.restype = _wt_fg.BOOL

        owner_hw = _wt_fg.HWND(owner_hwnd_int)
        popup_hw = u32.GetLastActivePopup(owner_hw) or owner_hw
        fg_hw = u32.GetForegroundWindow()
        fg_tid = u32.GetWindowThreadProcessId(fg_hw, None) if fg_hw else 0
        pop_tid = u32.GetWindowThreadProcessId(popup_hw, None)
        cur_tid = k32.GetCurrentThreadId()

        # VK_MENU(Alt) keyup 신호로 OS Foreground Lock 합법 해제
        u32.keybd_event(0x12, 0, 0x0002, 0)
        attached_fg = False
        attached_pop = False
        try:
            if fg_tid and fg_tid != cur_tid:
                attached_fg = bool(u32.AttachThreadInput(fg_tid, cur_tid, True))
            if pop_tid and pop_tid not in (0, cur_tid, fg_tid):
                attached_pop = bool(u32.AttachThreadInput(pop_tid, cur_tid, True))
            u32.ShowWindow(popup_hw, 9)  # SW_RESTORE
            u32.SetWindowPos(popup_hw, _wt_fg.HWND(-1), 0, 0, 0, 0, 0x0001 | 0x0002)  # HWND_TOPMOST | NOSIZE | NOMOVE
            u32.BringWindowToTop(popup_hw)
            u32.SetForegroundWindow(popup_hw)
        finally:
            if attached_pop:
                u32.AttachThreadInput(pop_tid, cur_tid, False)
            if attached_fg:
                u32.AttachThreadInput(fg_tid, cur_tid, False)
    except Exception:
        pass


def _pick_folder_dialog_win32(
    initial_dir: str = "",
    dialog_title: str = "",
    ok_label: str = "",
) -> Tuple[Optional[str], Optional[str]]:
    """방장이 [업무 폴더 변경]을 클릭했을 때 0.05초 내 크롬 맨 앞에 현대식 Windows 탐색기 폴더 선택창(IFileOpenDialog, 좌측 사이드바 네이버 MYBOX·구글 드라이브·내 PC 표시)을 띄웁니다.
    반환: (선택된 폴더 경로, 오류 메시지) — 사용자가 취소(X/취소)한 경우 (None, None)."""
    if os.name != "nt":
        return None, "Windows 환경에서만 사용할 수 있습니다."

    with _PICKER_SINGLE_FLIGHT_LOCK:
        if _ACTIVE_PICKER_STATE.get("running") and isinstance(_ACTIVE_PICKER_STATE.get("done"), threading.Event):
            existing_owner = int(_ACTIVE_PICKER_STATE.get("owner_hwnd") or 0)
            existing_done: threading.Event = _ACTIVE_PICKER_STATE["done"]
            should_join_existing = True
        else:
            done_ev = threading.Event()
            _ACTIVE_PICKER_STATE["running"] = True
            _ACTIVE_PICKER_STATE["owner_hwnd"] = 0
            _ACTIVE_PICKER_STATE["done"] = done_ev
            _ACTIVE_PICKER_STATE["result"] = (None, None)
            existing_owner = 0
            existing_done = done_ev
            should_join_existing = False

    if should_join_existing:
        _bring_picker_window_to_front(existing_owner)
        existing_done.wait(timeout=180.0)
        res_pair = _ACTIVE_PICKER_STATE.get("result") or (None, None)
        return res_pair[0], res_pair[1]

    start_dir = _suggest_initial_picker_dir(initial_dir)

    def _sta_picker_worker() -> None:
        from ctypes import wintypes as _wt

        picked_out: Optional[str] = None
        err_out: Optional[str] = None
        owner_hwnd_val = 0
        co_init_ok = False
        u32 = ctypes.windll.user32
        k32 = ctypes.windll.kernel32
        ole32 = ctypes.windll.ole32
        sh32 = ctypes.windll.shell32

        try:
            try:
                import merlin_z_core_os as _zos_pk

                _zos_pk.attach_thread_to_interactive_desktop()
            except Exception:
                pass

            hr_ci = ole32.CoInitializeEx(None, 0x2)  # COINIT_APARTMENTTHREADED
            co_init_ok = hr_ci in (0, 1)

            u32.GetForegroundWindow.restype = _wt.HWND
            u32.MonitorFromWindow.argtypes = [_wt.HWND, _wt.DWORD]
            u32.MonitorFromWindow.restype = _wt.HANDLE
            u32.GetMonitorInfoW.argtypes = [_wt.HANDLE, ctypes.POINTER(_WIN_MONITORINFO)]
            u32.GetMonitorInfoW.restype = _wt.BOOL
            u32.CreateWindowExW.argtypes = [
                _wt.DWORD, _wt.LPCWSTR, _wt.LPCWSTR, _wt.DWORD,
                ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                _wt.HWND, _wt.HMENU, _wt.HINSTANCE, _wt.LPVOID,
            ]
            u32.CreateWindowExW.restype = _wt.HWND
            u32.DestroyWindow.argtypes = [_wt.HWND]
            u32.DestroyWindow.restype = _wt.BOOL

            cx, cy = 640, 380
            fg_hwnd = u32.GetForegroundWindow()
            if fg_hwnd:
                hmon = u32.MonitorFromWindow(fg_hwnd, 2)
                if hmon:
                    mi = _WIN_MONITORINFO()
                    mi.cbSize = ctypes.sizeof(_WIN_MONITORINFO)
                    if u32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
                        cx = int((mi.rcWork.left + mi.rcWork.right) // 2)
                        cy = int((mi.rcWork.top + mi.rcWork.bottom) // 2)

            # WS_EX_TOPMOST(0x8) | WS_EX_APPWINDOW(0x40000), WS_POPUP(0x80000000) | WS_VISIBLE(0x10000000)
            # 화면 정중앙(cx, cy)에 위치 + 작업표시줄 노출 보장 -> 모달 자식인 IFileOpenDialog가 크롬 맨 앞 중앙에 즉시 렌더링!
            owner_hw = u32.CreateWindowExW(
                0x00000008 | 0x00040000,
                "STATIC",
                "귀신같이 S: 업무 폴더 선택",
                0x80000000 | 0x10000000,
                cx,
                cy,
                1,
                1,
                None,
                None,
                None,
                None,
            )
            owner_hwnd_val = int(owner_hw) if owner_hw else 0
            _ACTIVE_PICKER_STATE["owner_hwnd"] = owner_hwnd_val
            if owner_hwnd_val:
                _bring_picker_window_to_front(owner_hwnd_val)

            ole32.CoCreateInstance.argtypes = [
                ctypes.POINTER(_COM_GUID),
                ctypes.c_void_p,
                _wt.DWORD,
                ctypes.POINTER(_COM_GUID),
                ctypes.POINTER(ctypes.c_void_p),
            ]
            ole32.CoCreateInstance.restype = ctypes.c_long
            sh32.SHCreateItemFromParsingName.argtypes = [
                _wt.LPCWSTR,
                ctypes.c_void_p,
                ctypes.POINTER(_COM_GUID),
                ctypes.POINTER(ctypes.c_void_p),
            ]
            sh32.SHCreateItemFromParsingName.restype = ctypes.c_long

            dlg = ctypes.c_void_p()
            hr = ole32.CoCreateInstance(
                ctypes.byref(_CLSID_FileOpenDialog),
                None,
                1,
                ctypes.byref(_IID_IFileOpenDialog),
                ctypes.byref(dlg),
            )
            if hr != 0 or not dlg.value:
                err_out = "윈도우 탐색기 폴더 선택창을 열지 못했습니다."
                return

            vtbl = ctypes.cast(
                ctypes.cast(dlg, ctypes.POINTER(ctypes.c_void_p))[0],
                ctypes.POINTER(ctypes.c_void_p),
            )
            ReleaseDlg = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vtbl[2])
            ShowDlg = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.HWND)(vtbl[3])
            SetOptions = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.DWORD)(vtbl[9])
            GetOptions = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(_wt.DWORD))(vtbl[10])
            SetFolder = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_void_p)(vtbl[12])
            SetTitle = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.LPCWSTR)(vtbl[17])
            SetOkButtonLabel = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.LPCWSTR)(vtbl[18])
            GetResult = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p))(vtbl[20])

            try:
                cur_opts = _wt.DWORD(0)
                GetOptions(dlg, ctypes.byref(cur_opts))
                # FOS_PICKFOLDERS(0x20) | FOS_FORCEFILESYSTEM(0x40) | FOS_NOCHANGEDIR(0x8) | FOS_PATHMUSTEXIST(0x800)
                SetOptions(dlg, cur_opts.value | 0x20 | 0x40 | 0x08 | 0x800)
                SetTitle(
                    dlg,
                    dialog_title
                    or "S: 업무 공유 드라이브로 연결할 폴더 선택 (네이버 MYBOX · 구글 드라이브 · 내 PC 하위 폴더)",
                )
                SetOkButtonLabel(dlg, ok_label or "이 폴더를 S:로 연결")

                if start_dir:
                    si_init = ctypes.c_void_p()
                    if sh32.SHCreateItemFromParsingName(start_dir, None, ctypes.byref(_IID_IShellItem), ctypes.byref(si_init)) == 0 and si_init.value:
                        try:
                            SetFolder(dlg, si_init)
                        finally:
                            si_init_vtbl = ctypes.cast(ctypes.cast(si_init, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
                            ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(si_init_vtbl[2])(si_init)

                # 모달 창이 생성된 직후(0.12초·0.35초) 팝업 자체도 한 번 더 최상단 포커스 보장
                if owner_hwnd_val:
                    for delay_s in (0.12, 0.35):
                        t_front = threading.Timer(delay_s, _bring_picker_window_to_front, args=(owner_hwnd_val,))
                        t_front.daemon = True
                        t_front.start()

                hr_show = ShowDlg(dlg, _wt.HWND(owner_hwnd_val) if owner_hwnd_val else None)
                hr_u32 = hr_show & 0xFFFFFFFF
                if hr_show == 0:
                    si_res = ctypes.c_void_p()
                    if GetResult(dlg, ctypes.byref(si_res)) == 0 and si_res.value:
                        si_vtbl = ctypes.cast(ctypes.cast(si_res, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
                        GetDisplayName = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.DWORD, ctypes.POINTER(ctypes.c_void_p))(si_vtbl[5])
                        ReleaseSi = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(si_vtbl[2])
                        try:
                            for sigdn in (0x80058000, 0x80028000):  # SIGDN_FILESYSPATH, SIGDN_DESKTOPABSOLUTEPARSING
                                psz = ctypes.c_void_p()
                                if GetDisplayName(si_res, sigdn, ctypes.byref(psz)) == 0 and psz.value:
                                    cand_str = ctypes.wstring_at(psz.value).strip()
                                    ole32.CoTaskMemFree(psz)
                                    if cand_str:
                                        picked_out = cand_str
                                        break
                        finally:
                            ReleaseSi(si_res)
                elif hr_u32 == 0x800704C7:  # ERROR_CANCELLED (사용자가 X 또는 취소를 누름)
                    picked_out = None
                    err_out = None
                else:
                    err_out = f"윈도우 폴더 선택창 호출 중 오류가 발생했습니다 (0x{hr_u32:08X})."
            finally:
                ReleaseDlg(dlg)
        except Exception as exc:
            err_out = f"폴더 선택창 실행 오류: {exc}"
        finally:
            if owner_hwnd_val:
                try:
                    u32.DestroyWindow(_wt.HWND(owner_hwnd_val))
                except Exception:
                    pass
            if co_init_ok:
                try:
                    ole32.CoUninitialize()
                except Exception:
                    pass
            with _PICKER_SINGLE_FLIGHT_LOCK:
                _ACTIVE_PICKER_STATE["result"] = (picked_out, err_out)
                _ACTIVE_PICKER_STATE["running"] = False
                _ACTIVE_PICKER_STATE["owner_hwnd"] = 0
                done_ref = _ACTIVE_PICKER_STATE.get("done")
                if isinstance(done_ref, threading.Event):
                    done_ref.set()

    th = threading.Thread(target=_sta_picker_worker, name="ghosti-sdrive-folder-picker", daemon=True)
    th.start()
    existing_done.wait(timeout=182.0)
    res_final = _ACTIVE_PICKER_STATE.get("result") or (None, "폴더 선택 응답 시간이 초과되었습니다.")
    return res_final[0], res_final[1]


def _run_subst(args: List[str]) -> Tuple[bool, str]:
    try:
        res = subprocess.run(
            ["subst", *args],
            capture_output=True,
            text=True,
            encoding="cp949",
            errors="ignore",
            timeout=6,
            creationflags=_CREATE_NO_WINDOW,
        )
        return res.returncode == 0, (res.stderr or res.stdout or "").strip()
    except Exception as exc:
        return False, str(exc)


def _mount_drive_letter_sota(letter: str, vault_dir: Path) -> Tuple[bool, str]:
    """1차 표준 subst 마운트 -> 실패 시(네이버 MYBOX NNFS/WebDAV 등 가상·리디렉터 드라이브) Win32 DefineDosDeviceW 커널 심볼릭 링크 폴백."""
    clean_letter = _norm_letter(letter)
    target_str = str(vault_dir)
    ok_s, err_s = _run_subst([clean_letter, target_str])
    if ok_s and os.path.exists(_drive_root(clean_letter)):
        _notify_shell_drive_change(clean_letter, added=True)
        return True, ""

    if os.name != "nt":
        return False, err_s

    try:
        from ctypes import wintypes as _wt_dd
        k32 = ctypes.windll.kernel32
        k32.DefineDosDeviceW.argtypes = [_wt_dd.DWORD, _wt_dd.LPCWSTR, _wt_dd.LPCWSTR]
        k32.DefineDosDeviceW.restype = _wt_dd.BOOL

        # 2차: Win32 DefineDosDeviceW 기본 매핑 (subst.exe의 DRIVE_REMOTE 사용자모드 검사 우회)
        if k32.DefineDosDeviceW(0, clean_letter, target_str) and os.path.exists(_drive_root(clean_letter)):
            _notify_shell_drive_change(clean_letter, added=True)
            return True, ""

        # 3차: 원본 드라이브 문자(예: N:\테스트폴더)의 NT 커널 디바이스 경로(\Device\NNFS\...) 직결 매핑
        if len(target_str) >= 3 and target_str[1] == ":":
            src_letter = f"{target_str[0].upper()}:"
            sub_rel = target_str[2:].lstrip("\\/")
            src_raw = _query_dos_device_raw(src_letter)
            if src_raw:
                nt_target = f"{src_raw.rstrip('\\')}\\{sub_rel}" if sub_rel else src_raw
                # DDD_RAW_TARGET_PATH = 0x1
                if k32.DefineDosDeviceW(0x1, clean_letter, nt_target) and os.path.exists(_drive_root(clean_letter)):
                    _notify_shell_drive_change(clean_letter, added=True)
                    return True, ""
    except Exception as exc:
        err_s = f"{err_s} | DefineDosDeviceW: {exc}".strip(" |")

    return False, err_s


def _unmount_drive_letter_sota(letter: str) -> bool:
    clean_letter = _norm_letter(letter)
    ok_d, _ = _run_subst([clean_letter, "/d"])
    if not ok_d and os.name == "nt":
        try:
            from ctypes import wintypes as _wt_ud
            k32 = ctypes.windll.kernel32
            k32.DefineDosDeviceW.argtypes = [_wt_ud.DWORD, _wt_ud.LPCWSTR, _wt_ud.LPCWSTR]
            k32.DefineDosDeviceW.restype = _wt_ud.BOOL
            raw_cur = _query_dos_device_raw(clean_letter)
            if raw_cur:
                # DDD_REMOVE_DEFINITION(0x2) | DDD_RAW_TARGET_PATH(0x1) | DDD_EXACT_MATCH_ON_REMOVE(0x4)
                ok_d = bool(k32.DefineDosDeviceW(0x1 | 0x2 | 0x4, clean_letter, raw_cur)) or bool(
                    k32.DefineDosDeviceW(0x2, clean_letter, None)
                )
        except Exception:
            pass
    if ok_d:
        _notify_shell_drive_change(clean_letter, added=False)
    return ok_d


_OWNER_LOCK = threading.RLock()
_PC_OWNER_TTL_MS = 75_000  # 백그라운드 크롬 탭 타이머 스로틀링(최대 60초) 보호 + 비정상 종료 자동 만료


def _owner_file_paths() -> Tuple[Path, Path]:
    primary = _get_merlin_appdata_dir() / "active_pc_account_owner.json"
    local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    compat_dir = Path(local_app) / "Merlin_Z_Core"
    return primary, compat_dir / "active_pc_account_owner.json"


def _mask_email_for_display(email: str) -> str:
    clean = str(email or "").strip().lower()
    if "@" not in clean:
        return clean[:2] + "***" if len(clean) > 2 else "다른 계정"
    local_part, domain = clean.split("@", 1)
    if len(local_part) <= 2:
        masked_local = (local_part[:1] or "a") + "***"
    else:
        masked_local = local_part[:2] + "***"
    return f"{masked_local}@{domain}"


def _now_epoch_ms() -> int:
    import time as _t

    return int(_t.time() * 1000)


def _load_pc_owner_state_unlocked() -> Dict[str, Any]:
    primary, compat = _owner_file_paths()
    for cand in (primary, compat):
        if cand.exists():
            try:
                raw = json.loads(cand.read_text(encoding="utf-8", errors="ignore"))
                if isinstance(raw, dict):
                    return raw
            except Exception:
                pass
    return {"activeEmail": "", "updatedAtMs": 0, "sessions": {}}


def _save_pc_owner_state_unlocked(state: Dict[str, Any]) -> None:
    primary, compat = _owner_file_paths()
    txt = json.dumps(state, ensure_ascii=False, indent=2)
    for dst in (primary, compat):
        try:
            dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = dst.with_name(dst.name + ".tmp")
            tmp.write_text(txt, encoding="utf-8")
            os.replace(tmp, dst)
        except Exception:
            pass


def _prune_and_get_live_owner_unlocked(state: Dict[str, Any], now_ms: int) -> Tuple[str, Dict[str, int]]:
    active_email = str(state.get("activeEmail") or "").strip().lower()
    raw_sessions = state.get("sessions")
    live_sessions: Dict[str, int] = {}
    if isinstance(raw_sessions, dict):
        for sid, ts_val in raw_sessions.items():
            try:
                ts_int = int(ts_val or 0)
            except Exception:
                ts_int = 0
            if sid and (now_ms - ts_int) <= _PC_OWNER_TTL_MS:
                live_sessions[str(sid)] = ts_int
    upd_ms = int(state.get("updatedAtMs") or 0)
    if not active_email:
        return "", {}
    if live_sessions:
        return active_email, live_sessions
    # 구버전 세션ID 미전송 호출 호환: updatedAtMs가 TTL 이내이고 sessions 기록 자체가 없었던 경우만 활성 인정
    if not isinstance(raw_sessions, dict) and (now_ms - upd_ms) <= _PC_OWNER_TTL_MS:
        return active_email, {"legacy": upd_ms}
    return "", {}


def check_pc_account_owner_allowed(req_email: Optional[str]) -> Optional[Dict[str, Any]]:
    """[정책 §5.4-⑨] 현재 PC를 다른 계정이 실시간 단독 점유 중이면 409 PC_OWNED_BY_OTHER_ACCOUNT 차단을 반환합니다."""
    clean_req = str(req_email or "").strip().lower()
    with _OWNER_LOCK:
        now_ms = _now_epoch_ms()
        st = _load_pc_owner_state_unlocked()
        live_owner, _ = _prune_and_get_live_owner_unlocked(st, now_ms)
        if live_owner and clean_req and clean_req != live_owner:
            masked = _mask_email_for_display(live_owner)
            return {
                "ok": False,
                "error": "PC_OWNED_BY_OTHER_ACCOUNT",
                "reason": "PC_OWNED_BY_OTHER_ACCOUNT",
                "activeEmailMasked": masked,
                "message": f"현재 이 PC는 다른 계정({masked})에 연결되어 있습니다. 한 PC에서는 한 번에 하나의 계정만 사용할 수 있습니다.",
            }
    return None


def handle_pc_account_owner(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """카카오톡 PC 방식 1 PC = 1 활성 계정 단독 점유 게이트웨이 (GET/POST /__merlin/account-owner)."""
    payload = data or {}
    action = str(payload.get("action") or "status").strip().lower()
    email = str(payload.get("email") or "").strip().lower()
    session_id = str(payload.get("sessionId") or "default").strip()[:80] or "default"
    force_switch = bool(payload.get("forceSwitch", False))

    need_force_unmount_prev = False

    with _OWNER_LOCK:
        now_ms = _now_epoch_ms()
        st = _load_pc_owner_state_unlocked()
        live_owner, live_sessions = _prune_and_get_live_owner_unlocked(st, now_ms)
        last_recorded_email = str(st.get("activeEmail") or "").strip().lower()

        if action == "status":
            return {
                "ok": True,
                "activeEmail": live_owner,
                "activeEmailMasked": _mask_email_for_display(live_owner) if live_owner else "",
                "sessionCount": len(live_sessions),
                "updatedAtMs": int(st.get("updatedAtMs") or 0),
            }

        if action == "release_session":
            if email and last_recorded_email == email and isinstance(st.get("sessions"), dict):
                next_sessions = dict(live_sessions)
                next_sessions.pop(session_id, None)
                st["sessions"] = next_sessions
                if not next_sessions:
                    st["updatedAtMs"] = 0
                _save_pc_owner_state_unlocked(st)
            return {"ok": True, "releasedSession": session_id}

        if action == "release":
            if not email or last_recorded_email == email or live_owner == email:
                st = {"activeEmail": "", "updatedAtMs": 0, "sessions": {}}
                _save_pc_owner_state_unlocked(st)
                need_force_unmount_prev = True
            res_rel = {"ok": True, "released": True}
        elif action in ("claim", "heartbeat"):
            if not email:
                return {"ok": False, "reason": "EMPTY_EMAIL"}
            if live_owner and live_owner != email and not force_switch:
                reason_code = (
                    "DISPLACED_BY_OTHER_ACCOUNT"
                    if action == "heartbeat"
                    else "PC_OWNED_BY_OTHER_ACCOUNT"
                )
                return {
                    "ok": False,
                    "reason": reason_code,
                    "activeEmailMasked": _mask_email_for_display(live_owner),
                }
            switched_accounts = bool(last_recorded_email and last_recorded_email != email)
            next_sessions = dict(live_sessions) if (live_owner == email and not force_switch) else {}
            next_sessions[session_id] = now_ms
            st = {
                "activeEmail": email,
                "updatedAtMs": now_ms,
                "sessions": next_sessions,
            }
            _save_pc_owner_state_unlocked(st)
            if switched_accounts or (live_owner and live_owner != email and force_switch):
                need_force_unmount_prev = True
            res_rel = {
                "ok": True,
                "activeEmail": email,
                "activeEmailMasked": _mask_email_for_display(email),
                "switched": switched_accounts,
            }
        else:
            return {"ok": False, "reason": f"UNKNOWN_OWNER_ACTION:{action}"}

    if need_force_unmount_prev:
        def _lock_prev_work_cfg(cur: Dict[str, Any]) -> None:
            cur["workEntitlementLocked"] = True
            cur["isWorkHost"] = False
            cur.pop("accountWorkEntitlements", None)

        _mutate_sdrive_config(_lock_prev_work_cfg)
        mount_or_unmount_s_drive({"action": "unmount", "forceUnmount": True})
        stop_outbound_work_tunnel()

    return res_rel


def _suggest_local_disk_picker_dir() -> str:
    for cand in ("D:\\", "E:\\", str(Path.home() / "Documents"), str(Path.home())):
        try:
            if cand and os.path.isdir(cand):
                return cand
        except Exception:
            pass
    return ""


def _suggest_google_drive_picker_dir() -> str:
    for letter_ch in "GHIJKLMNOPQRSTUVWXYZDEF":
        for sub in ("내 드라이브", "My Drive", "공유 드라이브", "Shared drives"):
            cand = f"{letter_ch}:\\{sub}"
            try:
                if os.path.isdir(cand):
                    return cand
            except Exception:
                pass
    return _suggest_initial_picker_dir("")


def _is_google_drive_or_virtual_cloud_path(p: Path) -> bool:
    s = str(p or "").lower()
    if any(tok in s for tok in ("내 드라이브", "my drive", "google drive", "공유 드라이브", "shared drives")):
        return True
    if os.name == "nt" and len(s) >= 2 and s[1] == ":":
        try:
            vol_buf = ctypes.create_unicode_buffer(260)
            if ctypes.windll.kernel32.GetVolumeInformationW(
                ctypes.c_wchar_p(f"{s[0].upper()}:\\"), vol_buf, 260, None, None, None, None, 0
            ):
                if "google" in (vol_buf.value or "").lower():
                    return True
        except Exception:
            pass
    return False


def _pick_cloud_files_or_folder_dialog_win32(
    initial_dir: str = "",
    dialog_title: str = "",
    ok_label: str = "",
) -> Tuple[Optional[str], List[str], Optional[str]]:
    """구글 드라이브 등에서 파일을 가져올 때, 기존 FOS_PICKFOLDERS(폴더만 보이고 .gsheet/.gdoc 등 내부 파일이 숨겨지는 OS 한계) 대신
    폴더 안의 .gsheet·.gdoc·일반 문서 파일들이 모두 눈에 보이게 표시하며,
    ① 파일 선택 없이 바로 [파일·시트 가져오기]를 누르면 현재 열린 폴더 전체를 통째로 가져오고,
    ② 특정 파일(.gsheet 등 1~여러 개)을 직접 클릭·선택해 누르면 선택한 파일들을 가져옵니다.
    반환: (폴더전체경로 또는 None, 개별선택파일경로목록, 오류메시지) — 취소 시 (None, [], None)"""
    if os.name != "nt":
        return None, [], "Windows 환경에서만 사용할 수 있습니다."

    with _PICKER_SINGLE_FLIGHT_LOCK:
        if _ACTIVE_PICKER_STATE.get("running") and isinstance(_ACTIVE_PICKER_STATE.get("done"), threading.Event):
            existing_owner = int(_ACTIVE_PICKER_STATE.get("owner_hwnd") or 0)
            _bring_picker_window_to_front(existing_owner)
            return None, [], "이미 열려 있는 선택창에서 먼저 선택을 완료해 주세요."
        done_ev = threading.Event()
        _ACTIVE_PICKER_STATE["running"] = True
        _ACTIVE_PICKER_STATE["owner_hwnd"] = 0
        _ACTIVE_PICKER_STATE["done"] = done_ev
        _ACTIVE_PICKER_STATE["result"] = (None, [], None)

    start_dir = _suggest_initial_picker_dir(initial_dir)
    placeholder_token = "[이 폴더 전체 파일·시트 일괄 가져오기]"

    def _sta_file_visible_worker() -> None:
        from ctypes import wintypes as _wt

        class _COMDLG_FILTERSPEC(ctypes.Structure):
            _fields_ = [("pszName", _wt.LPCWSTR), ("pszSpec", _wt.LPCWSTR)]

        folder_out: Optional[str] = None
        files_out: List[str] = []
        err_out: Optional[str] = None
        owner_hwnd_val = 0
        co_init_ok = False
        u32 = ctypes.windll.user32
        ole32 = ctypes.windll.ole32
        sh32 = ctypes.windll.shell32

        def _extract_shell_item_path(si_ptr: ctypes.c_void_p) -> str:
            if not si_ptr or not si_ptr.value:
                return ""
            si_vt = ctypes.cast(
                ctypes.cast(si_ptr, ctypes.POINTER(ctypes.c_void_p))[0],
                ctypes.POINTER(ctypes.c_void_p),
            )
            GetDisp = ctypes.WINFUNCTYPE(
                ctypes.c_long, ctypes.c_void_p, _wt.DWORD, ctypes.POINTER(ctypes.c_void_p)
            )(si_vt[5])
            for sigdn in (0x80058000, 0x80028000):
                psz = ctypes.c_void_p()
                if GetDisp(si_ptr, sigdn, ctypes.byref(psz)) == 0 and psz.value:
                    s = ctypes.wstring_at(psz.value).strip()
                    ole32.CoTaskMemFree(psz)
                    if s:
                        return s
            return ""

        def _release_com(ptr: ctypes.c_void_p) -> None:
            if ptr and ptr.value:
                vt = ctypes.cast(
                    ctypes.cast(ptr, ctypes.POINTER(ctypes.c_void_p))[0],
                    ctypes.POINTER(ctypes.c_void_p),
                )
                ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vt[2])(ptr)

        try:
            try:
                import merlin_z_core_os as _zos_pk2

                _zos_pk2.attach_thread_to_interactive_desktop()
            except Exception:
                pass

            hr_ci = ole32.CoInitializeEx(None, 0x2)
            co_init_ok = hr_ci in (0, 1)

            u32.GetForegroundWindow.restype = _wt.HWND
            u32.MonitorFromWindow.argtypes = [_wt.HWND, _wt.DWORD]
            u32.MonitorFromWindow.restype = _wt.HANDLE
            u32.GetMonitorInfoW.argtypes = [_wt.HANDLE, ctypes.POINTER(_WIN_MONITORINFO)]
            u32.GetMonitorInfoW.restype = _wt.BOOL
            u32.CreateWindowExW.argtypes = [
                _wt.DWORD, _wt.LPCWSTR, _wt.LPCWSTR, _wt.DWORD,
                ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                _wt.HWND, _wt.HMENU, _wt.HINSTANCE, _wt.LPVOID,
            ]
            u32.CreateWindowExW.restype = _wt.HWND
            u32.DestroyWindow.argtypes = [_wt.HWND]
            u32.DestroyWindow.restype = _wt.BOOL

            cx, cy = 640, 380
            fg_hwnd = u32.GetForegroundWindow()
            if fg_hwnd:
                hmon = u32.MonitorFromWindow(fg_hwnd, 2)
                if hmon:
                    mi = _WIN_MONITORINFO()
                    mi.cbSize = ctypes.sizeof(_WIN_MONITORINFO)
                    if u32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
                        cx = int((mi.rcWork.left + mi.rcWork.right) // 2)
                        cy = int((mi.rcWork.top + mi.rcWork.bottom) // 2)

            owner_hw = u32.CreateWindowExW(
                0x00000008 | 0x00040000,
                "STATIC",
                "귀신같이 구글 드라이브 파일·시트 가져오기",
                0x80000000 | 0x10000000,
                cx, cy, 1, 1, None, None, None, None,
            )
            owner_hwnd_val = int(owner_hw) if owner_hw else 0
            _ACTIVE_PICKER_STATE["owner_hwnd"] = owner_hwnd_val
            if owner_hwnd_val:
                _bring_picker_window_to_front(owner_hwnd_val)

            ole32.CoCreateInstance.argtypes = [
                ctypes.POINTER(_COM_GUID), ctypes.c_void_p, _wt.DWORD,
                ctypes.POINTER(_COM_GUID), ctypes.POINTER(ctypes.c_void_p),
            ]
            ole32.CoCreateInstance.restype = ctypes.c_long
            sh32.SHCreateItemFromParsingName.argtypes = [
                _wt.LPCWSTR, ctypes.c_void_p, ctypes.POINTER(_COM_GUID), ctypes.POINTER(ctypes.c_void_p),
            ]
            sh32.SHCreateItemFromParsingName.restype = ctypes.c_long

            dlg = ctypes.c_void_p()
            hr = ole32.CoCreateInstance(
                ctypes.byref(_CLSID_FileOpenDialog), None, 1,
                ctypes.byref(_IID_IFileOpenDialog), ctypes.byref(dlg),
            )
            if hr != 0 or not dlg.value:
                err_out = "윈도우 탐색기 선택창을 열지 못했습니다."
                return

            vtbl = ctypes.cast(
                ctypes.cast(dlg, ctypes.POINTER(ctypes.c_void_p))[0],
                ctypes.POINTER(ctypes.c_void_p),
            )
            ShowDlg = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.HWND)(vtbl[3])
            SetFileTypes = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_uint, ctypes.POINTER(_COMDLG_FILTERSPEC))(vtbl[4])
            SetOptions = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.DWORD)(vtbl[9])
            GetOptions = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(_wt.DWORD))(vtbl[10])
            SetFolder = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_void_p)(vtbl[12])
            GetFolder = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p))(vtbl[13])
            SetFileName = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.LPCWSTR)(vtbl[15])
            SetTitle = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.LPCWSTR)(vtbl[17])
            SetOkButtonLabel = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.LPCWSTR)(vtbl[18])
            SetFileNameLabel = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.LPCWSTR)(vtbl[19])
            GetResult = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p))(vtbl[20])
            GetResults = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p))(vtbl[27])

            try:
                cur_opts = _wt.DWORD(0)
                GetOptions(dlg, ctypes.byref(cur_opts))
                # ~FOS_PICKFOLDERS(~0x20)로 .gsheet/.gdoc/.txt 등 모든 파일 표시 + FOS_NOVALIDATE(0x100) + ~FOS_FILEMUSTEXIST(~0x1000) + FOS_ALLOWMULTISELECT(0x200) + FOS_NODEREFERENCELINKS(0x100000)
                new_opts = (cur_opts.value | 0x08 | 0x40 | 0x100 | 0x200 | 0x100000 | 0x02000000) & ~0x20 & ~0x1000
                SetOptions(dlg, new_opts)
                specs = (_COMDLG_FILTERSPEC * 2)(
                    _COMDLG_FILTERSPEC("모든 업무 파일 및 구글 시트·문서 (*.*)", "*.*"),
                    _COMDLG_FILTERSPEC("구글 시트·문서·프레젠테이션 (*.gsheet;*.gdoc;*.gslides)", "*.gsheet;*.gdoc;*.gslides"),
                )
                SetFileTypes(dlg, 2, specs)
                SetFileName(dlg, placeholder_token)
                SetFileNameLabel(dlg, "가져올 대상:")
                SetTitle(dlg, dialog_title or "가져올 구글 드라이브 폴더 열기 (.gsheet·.gdoc 확인 후 바로 [파일·시트 가져오기] 클릭)")
                SetOkButtonLabel(dlg, ok_label or "파일·시트 가져오기")

                if start_dir:
                    si_init = ctypes.c_void_p()
                    if sh32.SHCreateItemFromParsingName(start_dir, None, ctypes.byref(_IID_IShellItem), ctypes.byref(si_init)) == 0 and si_init.value:
                        try:
                            SetFolder(dlg, si_init)
                        finally:
                            _release_com(si_init)

                if owner_hwnd_val:
                    for delay_s in (0.12, 0.35):
                        t_front = threading.Timer(delay_s, _bring_picker_window_to_front, args=(owner_hwnd_val,))
                        t_front.daemon = True
                        t_front.start()

                hr_show = ShowDlg(dlg, _wt.HWND(owner_hwnd_val) if owner_hwnd_val else None)
                hr_u32 = hr_show & 0xFFFFFFFF
                if hr_show == 0:
                    raw_candidates: List[str] = []
                    psi_arr = ctypes.c_void_p()
                    if GetResults(dlg, ctypes.byref(psi_arr)) == 0 and psi_arr.value:
                        try:
                            arr_vt = ctypes.cast(
                                ctypes.cast(psi_arr, ctypes.POINTER(ctypes.c_void_p))[0],
                                ctypes.POINTER(ctypes.c_void_p),
                            )
                            GetCount = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(_wt.DWORD))(arr_vt[7])
                            GetItemAt = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, _wt.DWORD, ctypes.POINTER(ctypes.c_void_p))(arr_vt[8])
                            cnt = _wt.DWORD(0)
                            if GetCount(psi_arr, ctypes.byref(cnt)) == 0:
                                for i_idx in range(int(cnt.value)):
                                    si_it = ctypes.c_void_p()
                                    if GetItemAt(psi_arr, i_idx, ctypes.byref(si_it)) == 0 and si_it.value:
                                        try:
                                            p_s = _extract_shell_item_path(si_it)
                                            if p_s:
                                                raw_candidates.append(p_s)
                                        finally:
                                            _release_com(si_it)
                        finally:
                            _release_com(psi_arr)

                    if not raw_candidates:
                        si_one = ctypes.c_void_p()
                        if GetResult(dlg, ctypes.byref(si_one)) == 0 and si_one.value:
                            try:
                                p_one = _extract_shell_item_path(si_one)
                                if p_one:
                                    raw_candidates.append(p_one)
                            finally:
                                _release_com(si_one)

                    real_selected = [
                        c for c in raw_candidates
                        if placeholder_token not in os.path.basename(c) and os.path.exists(c)
                    ]
                    if real_selected:
                        if len(real_selected) == 1 and os.path.isdir(real_selected[0]):
                            folder_out = real_selected[0]
                        else:
                            files_out = real_selected
                    else:
                        si_cur_dir = ctypes.c_void_p()
                        if GetFolder(dlg, ctypes.byref(si_cur_dir)) == 0 and si_cur_dir.value:
                            try:
                                folder_out = _extract_shell_item_path(si_cur_dir) or None
                            finally:
                                _release_com(si_cur_dir)
                        if not folder_out and raw_candidates:
                            parent_cand = os.path.dirname(raw_candidates[0])
                            if parent_cand and os.path.isdir(parent_cand):
                                folder_out = parent_cand
                elif hr_u32 == 0x800704C7:
                    folder_out = None
                    files_out = []
                    err_out = None
                else:
                    err_out = f"선택창 호출 중 오류가 발생했습니다 (0x{hr_u32:08X})."
            finally:
                _release_com(dlg)
        except Exception as exc:
            err_out = f"선택창 실행 오류: {exc}"
        finally:
            if owner_hwnd_val:
                try:
                    u32.DestroyWindow(_wt.HWND(owner_hwnd_val))
                except Exception:
                    pass
            if co_init_ok:
                try:
                    ole32.CoUninitialize()
                except Exception:
                    pass
            with _PICKER_SINGLE_FLIGHT_LOCK:
                _ACTIVE_PICKER_STATE["result"] = (folder_out, files_out, err_out)
                _ACTIVE_PICKER_STATE["running"] = False
                _ACTIVE_PICKER_STATE["owner_hwnd"] = 0
                done_ref = _ACTIVE_PICKER_STATE.get("done")
                if isinstance(done_ref, threading.Event):
                    done_ref.set()

    th = threading.Thread(target=_sta_file_visible_worker, name="ghosti-sdrive-cloud-import-picker", daemon=True)
    th.start()
    done_ev.wait(timeout=182.0)
    res_triple = _ACTIVE_PICKER_STATE.get("result") or (None, [], "선택 응답 시간이 초과되었습니다.")
    return res_triple[0], res_triple[1], res_triple[2]


def _copy_work_folder_with_gdoc_synthesis(
    src_dir: Path,
    dst_dir: Path,
    explicit_files: Optional[List[Path]] = None,
) -> Dict[str, Any]:
    """구글 드라이브(DriveFS 가상 스텁 WinError 1 / 잘못된 MS-DOS 함수) 내 .gsheet/.gdoc/.gslides 파일을
    정식 URL·doc_id JSON 바로가기 파일로 자동 합성 복사하고 일반 업무 파일·서브폴더도 무손실 이관합니다."""
    dst_dir.mkdir(parents=True, exist_ok=True)
    if explicit_files:
        entries: List[Tuple[Path, str, os.stat_result]] = []
        for ef in explicit_files:
            try:
                if ef.is_dir():
                    sub_entries, _, _ = _scan_work_vault(ef, set(), include_hidden=False)
                    for sf, srel, sst in sub_entries:
                        entries.append((sf, f"{ef.name}/{srel}", sst))
                elif ef.exists():
                    entries.append((ef, ef.name, ef.stat()))
            except Exception:
                continue
    else:
        entries, _, _ = _scan_work_vault(src_dir, set(), include_hidden=False)

    regular_copied = 0
    gdoc_copied = 0
    copied_rels: List[str] = []
    now_ts = time.time()

    for src_full, rel_p, st in entries:
        dst_full = _safe_resolve_inside_vault(dst_dir, rel_p)
        if dst_full is None:
            continue
        try:
            if _same_path(src_full, dst_full):
                continue
        except Exception:
            pass
        dst_full.parent.mkdir(parents=True, exist_ok=True)
        ext_low = src_full.suffix.lower()
        fresh_ts = max(float(st.st_mtime), now_ts)
        try:
            if ext_low in (".gsheet", ".gdoc", ".gslides"):
                g_bytes = read_work_file_bytes_safe(src_full)
                if not g_bytes:
                    continue
                dst_full.write_bytes(g_bytes)
                try:
                    os.utime(dst_full, (fresh_ts, fresh_ts))
                except Exception:
                    pass
                gdoc_copied += 1
                copied_rels.append(rel_p)
            else:
                try:
                    shutil.copy2(src_full, dst_full)
                    try:
                        os.utime(dst_full, (fresh_ts, fresh_ts))
                    except Exception:
                        pass
                except OSError:
                    fallback_b = read_work_file_bytes_safe(src_full)
                    dst_full.write_bytes(fallback_b)
                    try:
                        os.utime(dst_full, (fresh_ts, fresh_ts))
                    except Exception:
                        pass
                regular_copied += 1
                copied_rels.append(rel_p)
        except Exception:
            continue

    if copied_rels:
        def _clear_migrated_tombstones(cur: Dict[str, Any]) -> None:
            tombs = dict(cur.get("deletedTombstones") or {})
            for rp in copied_rels:
                tombs.pop(rp, None)
                tombs.pop(rp.lower(), None)
            cur["deletedTombstones"] = tombs
            cur["knownRelPaths"] = []

        _mutate_sdrive_config(_clear_migrated_tombstones)

    return {
        "copiedCount": regular_copied + gdoc_copied,
        "gdocCopiedCount": gdoc_copied,
        "regularCopiedCount": regular_copied,
        "copiedRelPaths": copied_rels,
    }


def mount_or_unmount_s_drive(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    payload = data or {}
    action = str(payload.get("action") or "mount").strip().lower()
    open_explorer = bool(payload.get("openExplorer", False))
    custom_target = payload.get("targetDir")
    source_dir_raw = str(payload.get("sourceDir") or "").strip()
    req_email = str(payload.get("email") or payload.get("accountEmail") or "").strip().lower()
    req_room_id = str(payload.get("roomId") or payload.get("workRoom") or "").strip()
    if action == "mount" and req_room_id and not custom_target:
        cfg_rm = _load_sdrive_config()
        t_by_r = dict(cfg_rm.get("targetDirByRoomId") or {})
        prev_active_rm = str(cfg_rm.get("activeWorkRoomId") or "").strip()
        if req_room_id in t_by_r and str(t_by_r[req_room_id]).strip():
            custom_target = str(t_by_r[req_room_id]).strip()
        elif prev_active_rm and prev_active_rm != req_room_id:
            if prev_active_rm not in t_by_r and str(cfg_rm.get("targetDir") or "").strip():
                t_by_r[prev_active_rm] = str(cfg_rm.get("targetDir") or "").strip()
            new_room_dir = _default_room_vault_dir(req_room_id)
            new_room_dir.mkdir(parents=True, exist_ok=True)
            t_by_r[req_room_id] = str(new_room_dir)
            custom_target = str(new_room_dir)
        _save_sdrive_config({"activeWorkRoomId": req_room_id, "targetDirByRoomId": t_by_r})

    prev_vault_dir = get_work_vault_dir(ensure_dirs=False, room_id=req_room_id or None)
    migration_stats: Optional[Dict[str, int]] = None
    migration_msg_override: str = ""

    if action != "status" and not bool(payload.get("forceUnmount")):
        owner_block = check_pc_account_owner_allowed(req_email)
        if owner_block is not None:
            return owner_block
        if action == "unmount" and not req_email:
            with _OWNER_LOCK:
                live_owner, _ = _prune_and_get_live_owner_unlocked(_load_pc_owner_state_unlocked(), _now_epoch_ms())
            cfg_cur = _load_sdrive_config()
            if (
                live_owner
                and str(cfg_cur.get("activeAccountEmail") or "").strip().lower() == live_owner
                and cfg_cur.get("workEntitlementLocked") is False
            ):
                return {
                    "ok": False,
                    "error": "PC_OWNED_BY_OTHER_ACCOUNT",
                    "reason": "PC_OWNED_BY_OTHER_ACCOUNT",
                    "activeEmailMasked": _mask_email_for_display(live_owner),
                }

    if action == "pick_folder":
        picked, picker_err = _pick_folder_dialog_win32(str(prev_vault_dir))
        if picker_err:
            return {
                "ok": False,
                "cancelled": False,
                "targetDir": str(prev_vault_dir),
                "message": picker_err,
            }
        if not picked:
            return {
                "ok": False,
                "cancelled": True,
                "targetDir": str(prev_vault_dir),
                "message": "폴더 선택이 취소되었습니다.",
            }
        custom_target = picked
        action = "mount"
    elif action == "migrate_to_local":
        dst_cand = str(custom_target or "").strip()
        if not dst_cand:
            picked_dst, dst_err = _pick_folder_dialog_win32(
                _suggest_local_disk_picker_dir(),
                dialog_title="구글 드라이브 파일·시트(.gsheet·.gdoc)를 통째 복사해 옮길 내 PC 로컬 폴더 선택 (예: D:\\업무공유_로컬)",
                ok_label="이 로컬 폴더로 통째 복사·전환",
            )
            if dst_err:
                return {
                    "ok": False,
                    "cancelled": False,
                    "targetDir": str(prev_vault_dir),
                    "message": dst_err,
                }
            if not picked_dst:
                return {
                    "ok": False,
                    "cancelled": True,
                    "targetDir": str(prev_vault_dir),
                    "message": "로컬 폴더 선택이 취소되었습니다.",
                }
            dst_cand = picked_dst
        valid_dst, dst_reason = _validate_custom_work_target(dst_cand)
        if valid_dst is None:
            return {
                "ok": False,
                "error": "INVALID_TARGET_DIR",
                "reason": dst_reason,
                "targetDir": str(prev_vault_dir),
                "message": "복사할 대상은 드라이브 최상위(예: D:\\) 대신 내 PC 안의 하위 폴더(예: D:\\업무공유_로컬)를 선택해 주세요!",
            }
        if _is_google_drive_or_virtual_cloud_path(valid_dst):
            return {
                "ok": False,
                "error": "CLOUD_DESTINATION_NOT_ALLOWED",
                "targetDir": str(prev_vault_dir),
                "message": "구글 드라이브가 아닌 내 PC 하드디스크 안의 로컬 폴더(예: D:\\업무공유_로컬)를 선택해 주세요!",
            }
        src_for_mig = Path(source_dir_raw) if source_dir_raw and os.path.isdir(source_dir_raw) else prev_vault_dir
        migration_stats = _copy_work_folder_with_gdoc_synthesis(src_for_mig, valid_dst)
        custom_target = str(valid_dst)
        action = "mount"
        migration_msg_override = (
            f"✓ 구글 시트·문서({migration_stats['gdocCopiedCount']}건)를 포함한 총 {migration_stats['copiedCount']}개 파일을 "
            f"[{valid_dst}]로 통째 복사하고 S: 드라이브를 무중단 전환했습니다!"
        )
    elif action == "import_from_cloud":
        src_cand = source_dir_raw
        explicit_src_files: List[Path] = []
        if not src_cand:
            picked_folder, picked_files, src_err = _pick_cloud_files_or_folder_dialog_win32(
                _suggest_google_drive_picker_dir(),
                dialog_title=f"가져올 구글 드라이브 폴더 열기 (.gsheet·.gdoc 파일 확인 후 바로 [파일·시트 가져오기] 클릭)",
                ok_label="파일·시트 가져오기",
            )
            if src_err:
                return {
                    "ok": False,
                    "cancelled": False,
                    "targetDir": str(prev_vault_dir),
                    "message": src_err,
                }
            if picked_files:
                explicit_src_files = [Path(fp) for fp in picked_files]
                src_cand = str(explicit_src_files[0].parent)
            elif picked_folder:
                src_cand = picked_folder
            else:
                return {
                    "ok": False,
                    "cancelled": True,
                    "targetDir": str(prev_vault_dir),
                    "message": "원본 구글 드라이브 폴더·파일 선택이 취소되었습니다.",
                }
        src_p = Path(src_cand)
        if not explicit_src_files and (not src_p.exists() or not src_p.is_dir()):
            return {
                "ok": False,
                "error": "SOURCE_DIR_NOT_FOUND",
                "targetDir": str(prev_vault_dir),
                "message": "선택한 원본 폴더를 찾을 수 없습니다. 구글 드라이브가 열려 있는지 확인해 주세요.",
            }
        if not explicit_src_files and _same_path(src_p, prev_vault_dir):
            return {
                "ok": False,
                "error": "SAME_SOURCE_AND_TARGET",
                "targetDir": str(prev_vault_dir),
                "message": "현재 연결된 로컬 폴더와 다른 원본 구글 드라이브 폴더를 선택해 주세요.",
            }
        migration_stats = _copy_work_folder_with_gdoc_synthesis(
            src_p,
            prev_vault_dir,
            explicit_files=explicit_src_files if explicit_src_files else None,
        )
        custom_target = str(prev_vault_dir)
        action = "mount"
        migration_msg_override = (
            f"✓ 구글 시트·문서({migration_stats['gdocCopiedCount']}건) 포함 총 {migration_stats['copiedCount']}개 파일을 "
            f"현재 로컬 폴더([{prev_vault_dir}])로 안전하게 가져왔습니다!"
        )
    elif action in ("reset_default", "reset_default_folder"):
        default_dir = _default_work_vault_dir()
        custom_target = str(default_dir)
        action = "mount"

    folder_switched = False
    if custom_target and str(custom_target).strip():
        valid_p, reason = _validate_custom_work_target(custom_target)
        if valid_p is None:
            if reason == "DRIVE_ROOT_NOT_ALLOWED":
                invalid_msg = "드라이브 최상위(예: N:\\ 또는 G:\\) 전체 대신 그 안의 업무용 하위 폴더(예: 네이버 MYBOX\\테스트폴더)를 선택해 주세요!"
            elif reason == "VIRTUAL_DRIVE_NOT_ALLOWED":
                invalid_msg = "이미 S: 업무 드라이브로 연결된 경로 자체는 다시 선택할 수 없어요. 원본 폴더(예: 네이버 MYBOX·구글 드라이브 안의 폴더)를 선택해 주세요."
            else:
                invalid_msg = "이 폴더는 업무 공유 폴더로 지정할 수 없어요. (시스템·프로그램 폴더 대신 네이버 MYBOX·구글 드라이브·문서 안의 업무용 하위 폴더를 선택해 주세요)"
            return {
                "ok": False,
                "error": "INVALID_TARGET_DIR",
                "reason": reason,
                "message": invalid_msg,
            }
        if not _same_path(prev_vault_dir, valid_p):
            folder_switched = True
            # 이전 업무 폴더에 연결돼 있던 우리 S: 드라이브를 먼저 해제해 동일 S: 문자를 그대로 이어받게 보장
            if os.name == "nt":
                for old_letter in _letters_mapped_to(prev_vault_dir):
                    _unmount_drive_letter_sota(old_letter)
                _list_subst_map(force=True)
            def _reset_known_on_switch(cur: Dict[str, Any]) -> None:
                cur["targetDir"] = str(valid_p)
                cur["knownRelPaths"] = []
            _mutate_sdrive_config(_reset_known_on_switch)
        else:
            _save_sdrive_config({"targetDir": str(valid_p)})

    vault_dir = get_work_vault_dir(ensure_dirs=True)
    default_dir = _default_work_vault_dir()
    is_custom_now = not _same_path(vault_dir, default_dir)

    if action == "status":
        return inspect_s_drive_status()

    if action == "unmount":
        if bool(payload.get("purgeInvitedVault")):
            _isolate_invited_room_local_vault(
                str(payload.get("roomId") or _load_sdrive_config().get("activeWorkRoomId") or ""),
                req_email,
            )
        released: List[str] = []
        failed: List[str] = []
        if os.name == "nt":
            for letter in _letters_mapped_to(vault_dir):  # 우리 연결만 해제 (남의 NAS·USB는 절대 미접촉)
                ok_d = _unmount_drive_letter_sota(letter)
                (released if ok_d else failed).append(letter)
            _list_subst_map(force=True)
        still = _mounted_letter_for_vault(vault_dir)
        return {
            "ok": not failed,
            "mounted": bool(still),
            "driveLetter": still or WORK_DRIVE_PREFERRED,
            "releasedLetters": released,
            "targetDir": str(vault_dir),
            "message": "윈도우 탐색기에서 업무 드라이브 연결을 해제했습니다. 파일은 원래 폴더에 그대로 있습니다.",
        }

    # action == "mount"
    if os.name != "nt":
        return {"ok": False, "error": "WINDOWS_ONLY", "mounted": False, "targetDir": str(vault_dir)}

    cfg_now = _load_sdrive_config()
    if cfg_now.get("workEntitlementLocked") is True and not bool(payload.get("forceMount")):
        for letter in _letters_mapped_to(vault_dir):
            _unmount_drive_letter_sota(letter)
        _list_subst_map(force=True)
        return {
            "ok": False,
            "error": "WORK_SUBSCRIPTION_LOCKED",
            "mounted": False,
            "driveLetter": WORK_DRIVE_PREFERRED,
            "targetDir": str(vault_dir),
            "message": "🔒 업무 공유 무료체험(또는 구독)이 종료되어 S: 드라이브 연결이 해제되었습니다. 폴더 안의 원본 파일은 100% 그대로 보존됩니다.",
        }

    ours = _letters_mapped_to(vault_dir)
    preferred = WORK_DRIVE_PREFERRED
    chosen: Optional[str] = None
    mount_error = ""

    # [업무 폴더 변경 시 기존 우리 S: 자동 교체 (Y: 중복 생성 영구 방지)]:
    # 방장이 [업무 폴더 변경]으로 네이버 MYBOX·구글 드라이브·다른 로컬 폴더를 선택했을 때,
    # 기존에 귀신같이 자신이 걸어놓은 S: 가상 드라이브를 외부 NAS로 오인해 Y:를 새로 만들지 않고
    # 먼저 기존 우리 S: 연결을 해제한 뒤 새 폴더를 깔끔하게 S: 1개로 교체 마운트합니다!
    if preferred not in ours and _is_drive_letter_occupied(preferred):
        subst_map_now = _list_subst_map(force=True)
        cur_pref_target = subst_map_now.get(preferred)
        if cur_pref_target:
            known_own_targets: List[Path] = [_default_work_vault_dir()]
            for k_dir in ("lastMountedVaultDir", "customRootDir"):
                raw_d = str(cfg_now.get(k_dir) or "").strip()
                if raw_d:
                    known_own_targets.append(Path(raw_d))
            for st_acc in (cfg_now.get("accountStates") or {}).values():
                if isinstance(st_acc, dict):
                    raw_ad = str(st_acc.get("customRootDir") or "").strip()
                    if raw_ad:
                        known_own_targets.append(Path(raw_ad))
            is_our_prev_s = any(_same_path(cur_pref_target, kt) for kt in known_own_targets)
            if is_our_prev_s:
                _unmount_drive_letter_sota(preferred)
                _list_subst_map(force=True)

    if preferred in ours:
        chosen = preferred  # 이미 동일 경로로 연결됨 → 열린 엑셀 핸들 보호를 위해 재연결 생략
    elif not _is_drive_letter_occupied(preferred):
        ok_m, mount_error = _mount_drive_letter_sota(preferred, vault_dir)
        if ok_m:
            chosen = preferred
    elif ours:
        chosen = ours[0]  # 선호 문자를 남이 쓰는 중이면 기존 대체 문자 연결을 그대로 유지
    else:
        for letter in _WORK_DRIVE_FALLBACKS:
            if letter == preferred or _is_drive_letter_occupied(letter):
                continue
            ok_m, mount_error = _mount_drive_letter_sota(letter, vault_dir)
            if ok_m:
                chosen = letter
                break

    _list_subst_map(force=True)
    verified = bool(chosen) and (chosen in _letters_mapped_to(vault_dir) or os.path.exists(_drive_root(chosen)))

    if not verified:
        return {
            "ok": False,
            "error": "MOUNT_FAILED" if chosen or mount_error else "NO_FREE_DRIVE_LETTER",
            "detail": mount_error,
            "mounted": False,
            "driveLetter": preferred,
            "targetDir": str(vault_dir),
            "message": "업무 드라이브를 만들지 못했어요. 선택한 폴더가 현재 열려 있는지(네이버 MYBOX·구글 드라이브 로그인 상태) 확인해 주세요.",
        }

    # 구버전(S:) 또는 이전 대체 문자(Y: 등) 연결이 남아 있으면 새 연결 성공 후 깔끔히 정리 (우리 연결만)
    for stale in _letters_mapped_to(vault_dir):
        if stale != chosen:
            _unmount_drive_letter_sota(stale)
    if chosen == preferred:
        # 이전 폴백 문자(Y: 등)에 우리 기본 폴더나 이전 폴더가 남아있으면 함께 정리
        subst_after = _list_subst_map(force=True)
        for fb_l in _WORK_DRIVE_FALLBACKS:
            fb_t = subst_after.get(fb_l)
            if fb_t and (_same_path(fb_t, vault_dir) or _same_path(fb_t, _default_work_vault_dir())):
                _unmount_drive_letter_sota(fb_l)
    _list_subst_map(force=True)
    _save_sdrive_config({"driveLetter": chosen, "lastMountedVaultDir": str(vault_dir)})

    root = _drive_root(chosen)
    if open_explorer:
        try:
            subprocess.Popen(["explorer.exe", root])
        except Exception:
            pass

    used_fallback = chosen != preferred
    msg = (
        migration_msg_override
        if migration_msg_override
        else f"{preferred[0]} 드라이브가 이미 다른 연결(회사 NAS 등)에 쓰이고 있어 {chosen[0]} 드라이브로 만들었어요. 기존 연결은 그대로 두었습니다."
        if used_fallback
        else f"✓ 윈도우 탐색기에 업무 드라이브({chosen[0]}:)가 연결되었습니다."
    )
    return {
        "ok": True,
        "mounted": True,
        "driveLetter": chosen,
        "preferredLetter": preferred,
        "usedFallback": used_fallback,
        "targetDir": str(vault_dir),
        "defaultTargetDir": str(default_dir),
        "isCustomTarget": is_custom_now,
        "folderSwitched": folder_switched,
        "openedExplorer": open_explorer,
        "copiedCount": int(migration_stats["copiedCount"]) if migration_stats else 0,
        "gdocCopiedCount": int(migration_stats["gdocCopiedCount"]) if migration_stats else 0,
        "copiedRelPaths": list(migration_stats.get("copiedRelPaths") or []) if migration_stats else [],
        "message": msg,
    }


def is_temp_or_lock_artifact(file_name: str) -> bool:
    n = (file_name or "").strip()
    if not n:
        return True
    low = n.lower()
    if n.startswith(("~$", ".~lock.", "._")) or low in ("desktop.ini", "thumbs.db", ".ds_store", "icon\r"):
        return True
    if low.endswith((
        ".lck",
        ".tmp",
        ".crdownload",
        ".part",
        ".ghosti_sync_tmp",
        ".dwl",
        ".dwl2",
        ".tmp.drivedownload",
        ".tmp.driveupload",
    )):
        return True
    if n.startswith("~") and low.endswith(".hwp"):
        return True
    return False


_INVALID_LOCK_OWNER_RE = re.compile(
    r"(hcell|hwpshare|hshowshare|sharefileinfo|hancom|libreoffice|soffice|microsoft|msoffice|lockfile|winword|powerpnt|excel\.exe)",
    re.IGNORECASE,
)


def _iso_utc(ts: Optional[float] = None) -> str:
    dt = (
        datetime.fromtimestamp(ts, tz=timezone.utc)
        if ts is not None
        else datetime.now(tz=timezone.utc)
    )
    return dt.isoformat().replace("+00:00", "Z")


def _is_valid_human_lock_owner(cand: str) -> bool:
    s = (cand or "").strip()
    if len(s) < 2 or len(s) > 32:
        return False
    if _INVALID_LOCK_OWNER_RE.search(s):
        return False
    if re.fullmatch(r"[0-9A-Fa-f_.-]+", s):
        return False
    return bool(re.search(r"[가-힣A-Za-z]", s))


def _extract_owner_from_office_lock_file(lock_file: Path) -> Optional[str]:
    """MS Office ~$ 소유자 파일 내부에 기록된 사용자 이름(ASCII + UTF-16LE)을 비파괴 파싱합니다.
    한셀(HCellShareFileInfo)·한글 등 내부 매직 헤더 문자열은 절대 사용자명으로 반환하지 않습니다.
    """
    try:
        raw = lock_file.read_bytes()[:512]
        if not raw:
            return None
        # 한컴오피스(한셀/한글/한쇼) 전용 공유 잠금 헤더(HCellShareFileInfo 등)가 감지되면
        # 바이너리 내부 식별자가 노출되지 않도록 즉시 None 반환 -> 실제 사용자 별명 폴백
        txt_u16_full = raw.decode("utf-16-le", errors="ignore")
        txt_ascii_full = raw.decode("ascii", errors="ignore")
        if _INVALID_LOCK_OWNER_RE.search(txt_u16_full) or _INVALID_LOCK_OWNER_RE.search(txt_ascii_full):
            return None

        # Word/Excel/PPT owner files typically store 1-byte length at offset 0 followed by ANSI name, then UTF-16LE name
        first_len = raw[0]
        if 1 <= first_len <= 64 and len(raw) >= 1 + first_len:
            rem = raw[1 + first_len :]
            if len(rem) >= 4:
                u16_len_chars = rem[0] if rem[1] == 0 else 0
                if 1 <= u16_len_chars <= 48 and len(rem) >= 2 + u16_len_chars * 2:
                    cand_u16 = rem[2 : 2 + u16_len_chars * 2].decode("utf-16-le", errors="ignore").strip("\x00 ").strip()
                    if _is_valid_human_lock_owner(cand_u16):
                        return cand_u16[:32]
            cand_ansi = raw[1 : 1 + first_len].decode("cp949", errors="ignore").strip("\x00 ").strip()
            if _is_valid_human_lock_owner(cand_ansi):
                return cand_ansi[:32]
        # Fallback: scan UTF-16LE printable characters
        m = re.search(r"([가-힣A-Za-z0-9_. -]{2,24})", txt_u16_full)
        if m:
            cand = m.group(1).strip()
            if _is_valid_human_lock_owner(cand):
                return cand[:32]
    except Exception:
        pass
    return None


def _is_win32_exclusively_locked(file_path: Path) -> bool:
    """파일 내용이나 수정시각(mtime)을 일절 건드리지 않고 다른 프로세스(엑셀·한글·CAD)가 쓰기 점유 중인지 확인합니다."""
    if os.name != "nt":
        return False
    GENERIC_READ = 0x80000000
    OPEN_EXISTING = 3
    FILE_ATTRIBUTE_NORMAL = 0x80
    INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value
    ERROR_SHARING_VIOLATION = 32
    ERROR_LOCK_VIOLATION = 33
    try:
        k32 = ctypes.windll.kernel32
        handle = k32.CreateFileW(
            ctypes.c_wchar_p(str(file_path)),
            GENERIC_READ,
            # FILE_SHARE_READ: 다른 앱이 '쓰기'로 열고 있을 때만 ERROR_SHARING_VIOLATION.
            # (구: dwShareMode=0 → 검사 순간 사용자가 엑셀로 열면 '다른 사용자가 사용 중' 오류를 유발할 수 있었음)
            0x00000001,
            None,
            OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL,
            None,
        )
        if handle == INVALID_HANDLE_VALUE or handle is None:
            err = k32.GetLastError()
            return err in (ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION)
        k32.CloseHandle(handle)
        return False
    except Exception:
        return False


def _lock_artifact_candidates(file_path: Path) -> List[Path]:
    """오피스(~$)·LibreOffice(.~lock)·아래아한글(.lck)·AutoCAD(.dwl) 잠금 파일 후보 경로."""
    parent = file_path.parent
    name = file_path.name
    stem = file_path.stem
    ext = file_path.suffix
    cands: List[Path] = [
        parent / f"~${name}",
        parent / f".~lock.{name}#",
        parent / f"{name}.lck",
        parent / f"~{name}.lck",
        parent / f"~${stem}.lck",
        parent / f"{stem}.lck",
        parent / f"{stem}.dwl",
        parent / f"{stem}.dwl2",
    ]
    if len(stem) >= 8:
        cands.append(parent / f"~${stem[2:]}{ext}")
    elif len(stem) == 7:
        cands.append(parent / f"~${stem[1:]}{ext}")
    return cands


def _fallback_lock_owner(fallback_owner: str = "") -> str:
    clean_fallback = (fallback_owner or "").strip()
    if not _is_valid_human_lock_owner(clean_fallback):
        clean_fallback = (os.environ.get("USERNAME") or "").strip() or "현재 PC 사용자"
    return clean_fallback


# 구글 시트·문서·슬라이드는 원래 실시간 동시 공동편집(코웍)용이므로 잠금 감지 및 충돌 안내 대상에서 100% 제외
_GOOGLE_COWORK_EXTS = {".gsheet", ".gdoc", ".gslides"}

# 파일 잠금 파일(~$)이나 배타 핸들을 만들지 않는 메모장(notepad.exe) 등 문서 편집기 창 제목 실시간 감지용
_EDITOR_EXE_NAMES = {
    "notepad.exe",
    "notepad++.exe",
    "wordpad.exe",
    "excel.exe",
    "winword.exe",
    "powerpnt.exe",
    "hwp.exe",
    "hwpapp.exe",
    "hwpmain.exe",
    "hwpviewer.exe",
    "hwp2018.exe",
    "hwp2020.exe",
    "hwp2022.exe",
    "hwp2024.exe",
    "hancomdocs.exe",
    "hword.exe",
    "hancomofficeviewer.exe",
    "hcell.exe",
    "hshow.exe",
    "hpdf.exe",
    "polarisoffice.exe",
    "poffice.exe",
    "soffice.bin",
    "acrord32.exe",
    "acrobat.exe",
    "foxitpdfreader.exe",
    "photos.exe",
    "applicationframehost.exe",
}
_NON_EDITOR_SHELL_EXES = {
    "explorer.exe",
    "chrome.exe",
    "whale.exe",
    "firefox.exe",
    "brave.exe",
    "opera.exe",
    "merlin_z_core_setup.exe",
    "merlin_z_core.exe",
    "python.exe",
    "pythonw.exe",
    "cmd.exe",
    "powershell.exe",
    "windowsterminal.exe",
    "conhost.exe",
    "searchhost.exe",
    "shellexperiencehost.exe",
    "startmenuexperiencehost.exe",
    "textinputhost.exe",
    "taskmgr.exe",
}
_PID_EXE_CACHE: Dict[int, Tuple[float, str]] = {}


def _get_process_exe_name_fast(pid: int) -> str:
    if os.name != "nt" or pid <= 0:
        return ""
    now_m = time.monotonic()
    cached = _PID_EXE_CACHE.get(pid)
    if cached and (now_m - cached[0]) < 15.0:
        return cached[1]
    exe_name = ""
    try:
        k32 = ctypes.windll.kernel32
        h_proc = k32.OpenProcess(0x1000, False, int(pid))  # PROCESS_QUERY_LIMITED_INFORMATION
        if h_proc:
            try:
                buf = ctypes.create_unicode_buffer(520)
                sz = wintypes.DWORD(520)
                if k32.QueryFullProcessImageNameW(h_proc, 0, buf, ctypes.byref(sz)):
                    exe_name = os.path.basename(buf.value or "").lower()
            finally:
                k32.CloseHandle(h_proc)
    except Exception:
        exe_name = ""
    if len(_PID_EXE_CACHE) > 512:
        _PID_EXE_CACHE.clear()
    _PID_EXE_CACHE[pid] = (now_m, exe_name)
    return exe_name


def _collect_open_editor_windows_win32() -> List[Tuple[int, str, str]]:
    """현재 데스크톱에 열려 있는 문서 편집기(메모장·엑셀·한글·워드 등) 최상위 창 목록 [(hwnd, title_lower, exe_name)] 반환 (<0.5ms)."""
    if os.name != "nt":
        return []
    results: List[Tuple[int, str, str]] = []
    try:
        u32 = ctypes.windll.user32
        WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        my_pid = os.getpid()

        def _cb(hwnd: int, _lp: int) -> bool:
            try:
                if not u32.IsWindowVisible(hwnd):
                    return True
                length = u32.GetWindowTextLengthW(hwnd)
                if length <= 0 or length > 300:
                    return True
                pid_dw = wintypes.DWORD(0)
                u32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid_dw))
                pid = int(pid_dw.value or 0)
                if pid <= 0 or pid == my_pid:
                    return True
                exe_n = _get_process_exe_name_fast(pid)
                if exe_n in _NON_EDITOR_SHELL_EXES:
                    return True
                buf = ctypes.create_unicode_buffer(length + 2)
                u32.GetWindowTextW(hwnd, buf, length + 2)
                title = (buf.value or "").strip()
                if title:
                    results.append((int(hwnd), title, exe_n))
            except Exception:
                pass
            return True

        cb_ref = WNDENUMPROC(_cb)
        u32.EnumWindows(cb_ref, 0)
    except Exception:
        pass
    return results


def _match_editor_window_title_to_file(
    file_path: Path, open_windows: List[Tuple[int, str, str]]
) -> Optional[int]:
    """열려 있는 편집기 창 제목에서 해당 파일(예: '메모.txt - Windows 메모장', '*메모 - 메모장', '견적서.xlsx - Excel')과 일치하는 HWND를 찾습니다."""
    if file_path.suffix.lower() in _GOOGLE_COWORK_EXTS or not open_windows:
        return None
    fn_low = file_path.name.lower()
    stem_low = file_path.stem.lower()
    for hwnd, raw_title, _exe in open_windows:
        t = raw_title.lstrip("*●• ").strip().lower()
        if not t or "[읽기전용]_" in t:
            continue
        if (
            t == fn_low
            or fn_low in t
            or t.startswith(fn_low + " -")
            or t.startswith(fn_low + " [")
            or t.startswith(fn_low + " (")
            or f"\\{fn_low}" in t
            or f"/{fn_low}" in t
            or f"[{fn_low}]" in t
        ):
            return hwnd
        if _exe in _EDITOR_EXE_NAMES and len(stem_low) >= 2 and (
            t.startswith(stem_low + " - ")
            or t.startswith(stem_low + "* -")
            or t.startswith(stem_low + " [")
            or t.startswith(stem_low + " (")
            or t.endswith(" - " + stem_low)
            or t == f"{stem_low} - 메모장"
            or t == f"{stem_low} - windows 메모장"
            or t == f"{stem_low} - notepad"
            or t == f"{stem_low} - 한글"
            or t == f"{stem_low} - 한컴오피스 한글"
        ):
            return hwnd
    return None


def detect_file_lock_owner(
    file_path: Path,
    fallback_owner: str = "",
    open_windows: Optional[List[Tuple[int, str, str]]] = None,
) -> Optional[str]:
    """~$ 오피스·한셀 잠금 파일, .lck 한글 잠금 파일, .dwl CAD 잠금, OS 파일 핸들 및 메모장 등 편집기 창 열림을 실시간 감지합니다.
    (구글 시트·문서 .gsheet/.gdoc/.gslides는 공동편집 문서이므로 잠금 감지 제외)"""
    try:
        if file_path.suffix.lower() in _GOOGLE_COWORK_EXTS:
            return None
        clean_fallback = _fallback_lock_owner(fallback_owner)
        for lc in _lock_artifact_candidates(file_path):
            if lc.exists() and lc.is_file():
                owner = _extract_owner_from_office_lock_file(lc)
                return owner or clean_fallback

        if file_path.suffix.lower() in _LOCK_PROBE_EXTS and _is_win32_exclusively_locked(file_path):
            return clean_fallback

        wins = open_windows if open_windows is not None else _collect_open_editor_windows_win32()
        if _match_editor_window_title_to_file(file_path, wins) is not None:
            return clean_fallback
    except Exception:
        pass
    return None


def _parse_xlsx_preview_stdlib(file_path: Path) -> Tuple[List[str], List[List[str]], str]:
    """외부 무거운 의존성 없이 표준 zipfile+XML로 엑셀(.xlsx) 첫 시트 표 미리보기 + 전체 시트 본문(최대 12,000자)을 초고속 추출합니다."""
    headers: List[str] = []
    rows: List[List[str]] = []
    flat_lines: List[str] = []
    total_chars = 0
    try:
        with zipfile.ZipFile(file_path, "r") as zf:
            shared_strings: List[str] = []
            if "xl/sharedStrings.xml" in zf.namelist():
                ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
                for si in ss_root.iter():
                    if si.tag.endswith("}si") or si.tag == "si":
                        chunks = [t.text or "" for t in si.iter() if (t.tag.endswith("}t") or t.tag == "t")]
                        shared_strings.append("".join(chunks).strip())

            sheet_names = sorted(
                n for n in zf.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")
            )
            if not sheet_names:
                return headers, rows, ""

            first_sheet_matrix: List[List[str]] = []
            total_rows_seen = 0
            for s_idx, s_name in enumerate(sheet_names[:12]):
                ws_root = ET.fromstring(zf.read(s_name))
                for row_el in ws_root.iter():
                    if not (row_el.tag.endswith("}row") or row_el.tag == "row"):
                        continue
                    row_vals: List[str] = []
                    for c_el in row_el:
                        if not (c_el.tag.endswith("}c") or c_el.tag == "c"):
                            continue
                        c_type = c_el.attrib.get("t", "")
                        val_str = ""
                        for child in c_el:
                            if child.tag.endswith("}v") or child.tag == "v":
                                raw_v = (child.text or "").strip()
                                if c_type == "s" and raw_v.isdigit():
                                    idx = int(raw_v)
                                    val_str = shared_strings[idx] if 0 <= idx < len(shared_strings) else raw_v
                                else:
                                    val_str = raw_v
                            elif child.tag.endswith("}is") or child.tag == "is":
                                val_str = "".join(
                                    t.text or "" for t in child.iter() if (t.tag.endswith("}t") or t.tag == "t")
                                ).strip()
                        row_vals.append(val_str)
                        if len(row_vals) >= 24:
                            break
                    if any(v.strip() for v in row_vals):
                        if s_idx == 0 and len(first_sheet_matrix) < 12:
                            first_sheet_matrix.append(row_vals[:6])
                        line_joined = " | ".join(v for v in row_vals if v.strip())
                        flat_lines.append(line_joined)
                        total_chars += len(line_joined) + 1
                        total_rows_seen += 1
                    if total_rows_seen >= 400 or total_chars >= 12500:
                        break
                if total_rows_seen >= 400 or total_chars >= 12500:
                    break

            if first_sheet_matrix:
                headers = [h or f"열 {i + 1}" for i, h in enumerate(first_sheet_matrix[0][:6])]
                col_len = len(headers)
                for r in first_sheet_matrix[1:8]:
                    padded = (r + [""] * col_len)[:col_len]
                    rows.append(padded)
    except Exception:
        pass
    return headers, rows, "\n".join(flat_lines)[:12000]


def _make_lightweight_image_data_url(file_path: Path, size_bytes: int) -> str:
    ext_low = file_path.suffix.lower()
    if size_bytes <= 0 or size_bytes > 20 * 1024 * 1024:
        return ""
    if ext_low == ".gif" and size_bytes <= 350 * 1024:
        try:
            return f"data:image/gif;base64,{base64.b64encode(file_path.read_bytes()).decode('ascii')}"
        except Exception:
            return ""
    try:
        from PIL import Image

        with Image.open(file_path) as im:
            rgb = im.convert("RGB")
            resamp = getattr(getattr(Image, "Resampling", Image), "BILINEAR", Image.NEAREST)
            rgb.thumbnail((480, 360), resamp)
            bio = io.BytesIO()
            try:
                rgb.save(bio, format="WEBP", quality=68)
                mime = "image/webp"
            except Exception:
                bio = io.BytesIO()
                rgb.save(bio, format="JPEG", quality=68)
                mime = "image/jpeg"
            return f"data:{mime};base64,{base64.b64encode(bio.getvalue()).decode('ascii')}"
    except Exception:
        if size_bytes <= 250 * 1024:
            mime = mimetypes.guess_type(file_path.name)[0] or "image/jpeg"
            try:
                return f"data:{mime};base64,{base64.b64encode(file_path.read_bytes()).decode('ascii')}"
            except Exception:
                return ""
    return ""


def _preview_sig_key(file_path: Path, st: os.stat_result) -> str:
    return f"{os.path.normcase(os.path.abspath(str(file_path)))}|{st.st_size}|{st.st_mtime_ns}|v3_gdfs_xlsx"


def _get_cached_preview(sig_key: str, *, force_recheck_unexported: bool = False) -> Optional[Dict[str, Any]]:
    with _PREVIEW_LOCK:
        hit = _PREVIEW_CACHE.get(sig_key)
        if hit is not None:
            retry_after = float(hit.get("_gdoc_retry_after_mono") or 0.0)
            if retry_after > 0.0 and (force_recheck_unexported or time.monotonic() >= retry_after):
                _PREVIEW_CACHE.pop(sig_key, None)
                return None
            _PREVIEW_CACHE.move_to_end(sig_key)
        return hit


def _put_cached_preview(sig_key: str, res: Dict[str, Any]) -> None:
    with _PREVIEW_LOCK:
        _PREVIEW_CACHE[sig_key] = res
        _PREVIEW_CACHE.move_to_end(sig_key)
        while len(_PREVIEW_CACHE) > _PREVIEW_CACHE_MAX:
            _PREVIEW_CACHE.popitem(last=False)


def _sync_doc_body_to_ghost_search_cache(
    real_path: Path,
    s_drive_full_path: Optional[str],
    st: os.stat_result,
    preview_text: str,
) -> None:
    """업무 공유(S:)에서 추출된 한글(.hwp)·엑셀(.xlsx)·PDF·워드 본문을 Ctrl+0 귀신검색창 공용 캐시(doc_text_cache_v1.json)에
    원본 경로 + S:\\ 가상드라이브 경로 양쪽으로 즉시 동시 등록하여, 마이박스 폴더 연결 직후 1초 내 본문 검색을 보장합니다."""
    clean_body = (preview_text or "").strip()
    if not clean_body:
        return
    if "로컬 문서 파일입니다. 파일명 및 키워드로 즉시 검색됩니다." in clean_body:
        return
    try:
        import plugin_ghosti_os

        plugin_ghosti_os._load_doc_text_cache()
        mt_int = int(st.st_mtime)
        sz_int = int(st.st_size)
        path_keys = {str(real_path), str(_norm_vault_path(real_path))}
        if s_drive_full_path:
            path_keys.add(str(s_drive_full_path))
        for pk in path_keys:
            if pk:
                sig = f"{pk}|{sz_int}|{mt_int}|v3_sota50k"
                plugin_ghosti_os._save_doc_text_cache_entry(sig, clean_body, flush_disk=False)
                prev_mem = plugin_ghosti_os._DOCS_FULL_TEXT_MEM_MAP.get(pk.lower())
                if prev_mem != clean_body:
                    plugin_ghosti_os._DOCS_FULL_TEXT_MEM_MAP[pk.lower()] = clean_body
                    plugin_ghosti_os._DOCS_RESP_MEM_CACHE["sig"] = ""
    except Exception:
        pass


def _flush_ghost_search_doc_cache() -> None:
    try:
        import plugin_ghosti_os

        plugin_ghosti_os._flush_doc_text_cache_if_dirty()
    except Exception:
        pass


def _compute_rich_preview(file_path: Path, st: os.stat_result, *, allow_pdf_ocr: bool = False) -> Dict[str, Any]:
    ext_low = file_path.suffix.lower()
    ext_upper = ext_low.lstrip(".").upper() or "FILE"
    is_image = ext_low in _IMAGE_EXTS
    preview_text = ""
    table_headers: List[str] = []
    table_rows: List[List[str]] = []
    image_base64 = ""
    gdoc_retry_after = 0.0
    gdoc_doc_id = ""

    try:
        if is_image:
            image_base64 = _make_lightweight_image_data_url(file_path, st.st_size)
        elif ext_low == ".csv":
            raw_bytes = file_path.read_bytes()[:524288]
            try:
                raw_txt = raw_bytes.decode("utf-8-sig")
            except UnicodeDecodeError:
                raw_txt = raw_bytes.decode("cp949", errors="ignore")
            reader = list(csv.reader(io.StringIO(raw_txt)))
            non_empty = [r for r in reader if any(c.strip() for c in r)]
            if non_empty:
                table_headers = [c.strip() or f"열 {i + 1}" for i, c in enumerate(non_empty[0][:6])]
                col_n = len(table_headers)
                for r in non_empty[1:8]:
                    table_rows.append([(c.strip() if i < len(r) else "") for i, c in enumerate((r + [""] * col_n)[:col_n])])
                preview_text = "\n".join(" | ".join(r[:16]) for r in non_empty[:200])[:12000]
        elif ext_low == ".xlsx":
            table_headers, table_rows, preview_text = _parse_xlsx_preview_stdlib(file_path)
        elif ext_low in (".gdoc", ".gsheet", ".gslides"):
            import ghosti_safe_ops

            g_meta = ghosti_safe_ops.resolve_google_workspace_shortcut_meta(file_path)
            doc_id = str(g_meta.get("doc_id") or "").strip()
            gdoc_doc_id = doc_id
            g_url = str(g_meta.get("url") or "").strip()
            kind_ko = str(g_meta.get("kind_ko") or "Google 문서")
            exported_body = ""
            is_private_gdoc = False
            # 링크 공유('링크가 있는 모든 사용자 보기') 설정된 사내 구글시트/구글문서는 백신 오진(브라우저 쿠키 접근) 없이
            # 공식 export 엔드포인트(CSV/TXT, 임시 메모리 CookieJar 307 리다이렉트 지원)로 표(행·열)와 본문 텍스트 전체(최대 12,000자)를 자동 인덱싱
            if doc_id and ext_low in (".gsheet", ".gdoc", ".gslides"):
                exp_res = ghosti_safe_ops.export_public_google_workspace_body(
                    doc_id,
                    ext_low,
                    max_rows=200,
                    max_chars=12000,
                    timeout_sec=4.5,
                )
                is_private_gdoc = bool(exp_res.get("is_private"))
                if exp_res.get("exported"):
                    table_headers = list(exp_res.get("table_headers") or [])
                    table_rows = list(exp_res.get("table_rows") or [])
                    exported_body = str(exp_res.get("body_text") or "")
            gdoc_is_owner = bool(g_meta.get("is_owner", True))
            gdoc_retry_after = 0.0 if exported_body else (time.monotonic() + 10.0)
            preview_text = (
                f"[{kind_ko} 바로가기 — {file_path.stem}]\n"
                + (f"원본 열기: {g_url}\n" if g_url else "")
                + (
                    f"{exported_body}"
                    if exported_body
                    else (
                        (
                            "현재 구글 문서·시트 공유 상태가 '제한됨(비공개)'입니다. "
                            + (
                                "(다른 계정이 만든 문서는 만든 계정에서만 공유 범위를 바꿀 수 있습니다. "
                                if not gdoc_is_owner
                                else "("
                            )
                            + "구글 시트 우측 상단 [공유] → 일반 액세스를 '링크가 있는 모든 사용자'로 설정하고 [완료]를 누르면 모든 시트 탭의 표와 셀 단어까지 자동 검색됩니다.)"
                        )
                        if is_private_gdoc
                        else "구글 드라이브 웹 문서입니다. 파일명으로 즉시 검색되며(링크 공유 시트·문서는 본문·표까지 자동 인덱싱) 원본 열기로 웹에서 바로 편집할 수 있습니다."
                    )
                )
            )
        elif ext_low in (".txt", ".md", ".json", ".log"):
            raw_bytes = file_path.read_bytes()[:262144]
            try:
                preview_text = raw_bytes.decode("utf-8-sig")[:12000]
            except UnicodeDecodeError:
                preview_text = raw_bytes.decode("cp949", errors="ignore")[:12000]
        elif ext_low in (".pdf", ".hwp", ".hwpx", ".docx", ".doc", ".pptx", ".ppt", ".xls"):
            try:
                import plugin_ghosti_os

                use_ocr = bool(allow_pdf_ocr and ext_low == ".pdf" and st.st_size <= 15 * 1024 * 1024)
                extracted = plugin_ghosti_os._extract_doc_text(
                    file_path,
                    allow_pdf_winrt_ocr=use_ocr,
                    flush_disk=False,
                )
                if (
                    extracted
                    and "로컬 문서 파일입니다. 파일명 및 키워드로 즉시 검색됩니다." not in extracted
                    and "PDF 문서입니다." not in extracted
                ):
                    preview_text = extracted[:12000]
            except Exception:
                pass
    except Exception:
        pass

    sha256_hex = ""
    if ext_low in (".gdoc", ".gsheet", ".gslides"):
        sha256_hex = f"gdoc_{gdoc_doc_id or 'local'}_{int(st.st_mtime)}"
    elif st.st_size <= 25 * 1024 * 1024:
        try:
            h = hashlib.sha256()
            with open(file_path, "rb") as fp:
                while True:
                    chunk = fp.read(262144)
                    if not chunk:
                        break
                    h.update(chunk)
            sha256_hex = h.hexdigest()
        except Exception:
            sha256_hex = f"stat_{st.st_size}_{int(st.st_mtime)}"
    else:
        sha256_hex = f"stat_{st.st_size}_{int(st.st_mtime)}"

    res_out: Dict[str, Any] = {
        "ext": ext_upper,
        "isImage": is_image,
        "previewText": preview_text.strip(),
        "tableHeaders": table_headers,
        "tableRows": table_rows,
        "imageBase64": image_base64,
        "sha256": sha256_hex,
    }
    if gdoc_retry_after > 0.0:
        res_out["_gdoc_retry_after_mono"] = gdoc_retry_after
    return res_out


def _extract_rich_preview_cached(file_path: Path, st: os.stat_result) -> Dict[str, Any]:
    key = _preview_sig_key(file_path, st)
    hit = _get_cached_preview(key)
    if hit is not None:
        return hit
    res = _compute_rich_preview(file_path, st)
    _put_cached_preview(key, res)
    return res


# ─────────────────────────────────────────────────────────────────────────────
# [백그라운드 미리보기 추출] 파일 수 제한(구 500개) 없이 수천~수만 개 회사 폴더를 지원하기 위해,
# 목록 응답은 즉시 반환하고 본문·표·썸네일 추출은 낮은 우선순위 스레드 1개가 순차 처리합니다.
# ─────────────────────────────────────────────────────────────────────────────
_PREVIEW_PENDING: "OrderedDict[str, Path]" = OrderedDict()
_PREVIEW_PENDING_LOCK = threading.Lock()
_PREVIEW_WAKE = threading.Event()
_PREVIEW_WORKER: Dict[str, Any] = {"thread": None}
_PREVIEW_SYNC_BUDGET_SEC = 1.6  # 목록 요청 1회당 즉시 추출에 쓰는 최대 시간 (나머지는 백그라운드)


def _preview_worker_loop() -> None:
    if os.name == "nt":
        try:
            k32 = ctypes.windll.kernel32
            k32.SetThreadPriority(k32.GetCurrentThread(), -2)  # THREAD_PRIORITY_LOWEST
        except Exception:
            pass
    while True:
        _PREVIEW_WAKE.wait(timeout=30)
        did_extract = False
        while True:
            with _PREVIEW_PENDING_LOCK:
                if not _PREVIEW_PENDING:
                    _PREVIEW_WAKE.clear()
                    break
                key, path = _PREVIEW_PENDING.popitem(last=False)
            try:
                st = path.stat()
                if _preview_sig_key(path, st) != key:
                    continue  # 대기 중 파일이 바뀜 → 다음 스캔에서 새 시그니처로 재등록
                if _get_cached_preview(key) is None:
                    meta_bg = _compute_rich_preview(path, st, allow_pdf_ocr=True)
                    _put_cached_preview(key, meta_bg)
                    if meta_bg.get("previewText") and not meta_bg.get("isImage"):
                        s_full_bg: Optional[str] = None
                        try:
                            v_dir_bg = get_work_vault_dir(ensure_dirs=False)
                            m_let_bg = _mounted_letter_for_vault(v_dir_bg)
                            if m_let_bg:
                                rel_bg = str(Path(os.path.normcase(str(_norm_vault_path(path)))).relative_to(Path(os.path.normcase(str(_norm_vault_path(v_dir_bg))))))
                                s_full_bg = _drive_root(m_let_bg) + rel_bg.replace("/", "\\")
                        except Exception:
                            s_full_bg = None
                        _sync_doc_body_to_ghost_search_cache(path, s_full_bg, st, str(meta_bg["previewText"]))
                        did_extract = True
            except Exception:
                pass
        if did_extract:
            _flush_ghost_search_doc_cache()


def _enqueue_preview(sig_key: str, path: Path) -> None:
    with _PREVIEW_PENDING_LOCK:
        if sig_key not in _PREVIEW_PENDING:
            _PREVIEW_PENDING[sig_key] = path
        th = _PREVIEW_WORKER.get("thread")
        if th is None or not th.is_alive():
            th = threading.Thread(target=_preview_worker_loop, name="ghosti-work-preview", daemon=True)
            _PREVIEW_WORKER["thread"] = th
            th.start()
    _PREVIEW_WAKE.set()


def _resolve_folder_meta(rel_path: str, drive_letter: Optional[str] = None) -> Tuple[str, str, str]:
    root = _drive_root(drive_letter or WORK_DRIVE_PREFERRED)
    norm_rel = rel_path.replace("\\", "/")
    dir_part = os.path.dirname(norm_rel)
    folder_path = root if not dir_part or dir_part == "." else root + dir_part.replace("/", "\\")
    for folder_id, folder_name in SUBFOLDER_SPECS:
        prefix = folder_name.split("_", 2)[0] + "_" + folder_name.split("_", 2)[1][:3]
        if norm_rel.startswith(folder_name) or norm_rel.startswith(prefix):
            return folder_id, folder_name, folder_path
    return "root", f"{root} 루트 (최상단)", folder_path


def _format_size(num_bytes: int) -> str:
    if num_bytes >= 1024 * 1024:
        return f"{num_bytes / (1024 * 1024):.1f} MB"
    return f"{max(0.1, num_bytes / 1024):.1f} KB"


def _format_mtime_ko(ts: float) -> str:
    dt = datetime.fromtimestamp(ts)
    return f"{dt.month}월 {dt.day}일 {dt.hour:02d}:{dt.minute:02d}"


_INVALID_PATH_CHARS = set('<>"|?*')


def _safe_resolve_inside_vault(vault_dir: Path, rel_path: str) -> Optional[Path]:
    clean = (rel_path or "").strip().replace("/", "\\").lstrip("\\")
    if not clean:
        return None
    parts = Path(clean).parts
    if ".." in parts or ":" in clean:
        return None
    for part in parts:
        if not part or part != part.rstrip(" ."):
            return None
        if any(ord(ch) < 32 or ch in _INVALID_PATH_CHARS for ch in part):
            return None
        if part.split(".")[0].strip().upper() in _WIN_RESERVED_NAMES:
            return None
    cand = _norm_vault_path(vault_dir / clean)
    vault_resolved = _norm_vault_path(vault_dir)
    try:
        Path(os.path.normcase(str(cand))).relative_to(Path(os.path.normcase(str(vault_resolved))))
    except ValueError:
        return None
    return cand


_FILE_ATTRIBUTE_REPARSE_POINT = 0x400
_SCAN_MAX_DEPTH = 64  # 정션 순환 무한루프 방지용 안전장치 (파일 개수 제한 아님)


def _scan_work_vault(
    vault_dir: Path, hidden_rel_set: set, include_hidden: bool
) -> Tuple[List[Tuple[Path, str, os.stat_result]], Dict[str, set], bool]:
    """업무 폴더 전체를 개수 제한 없이 1패스 스캔합니다.
    반환: (파일 목록, 폴더별 잠금파일 이름 집합, 스캔 완전성)
    스캔 도중 접근 오류가 하나라도 나면 complete=False → 호출부는 '삭제됨' 판정을 절대 하지 않습니다."""
    entries: List[Tuple[Path, str, os.stat_result]] = []
    lock_names_by_dir: Dict[str, set] = {}
    state = {"complete": True}

    def _walk(cur_dir: Path, depth: int) -> None:
        if depth > _SCAN_MAX_DEPTH:
            state["complete"] = False
            return
        try:
            it = os.scandir(cur_dir)
        except OSError:
            state["complete"] = False
            return
        dir_key = os.path.normcase(str(cur_dir))
        with it:
            for entry in it:
                try:
                    name = entry.name
                    if entry.is_symlink():
                        continue
                    if entry.is_dir(follow_symlinks=False):
                        if name.startswith(".") or name.lower() in ("_versions", "work_undo_vault", "_work_undo_staging"):
                            continue
                        try:
                            attrs = getattr(entry.stat(follow_symlinks=False), "st_file_attributes", 0) or 0
                        except OSError:
                            attrs = 0
                        if attrs & _FILE_ATTRIBUTE_REPARSE_POINT:
                            continue  # 정션·마운트 포인트는 따라가지 않음 (업무 폴더 밖 탈출·순환 방지)
                        _walk(Path(entry.path), depth + 1)
                        continue
                    if not entry.is_file(follow_symlinks=False):
                        continue
                    if is_temp_or_lock_artifact(name):
                        lock_names_by_dir.setdefault(dir_key, set()).add(name.lower())
                        continue
                    if name.startswith("."):
                        continue
                    full_p = Path(entry.path)
                    rel_p = str(full_p.relative_to(vault_dir)).replace("\\", "/")
                    if not include_hidden and rel_p in hidden_rel_set:
                        continue
                    entries.append((full_p, rel_p, entry.stat(follow_symlinks=False)))
                except (OSError, ValueError):
                    state["complete"] = False

    _walk(vault_dir, 0)
    return entries, lock_names_by_dir, state["complete"]


# Win32 핸들 점유 검사(잠금파일을 만들지 않는 프로그램 대비): 최근 48시간 내 수정 파일은 매번,
# 나머지는 회전식으로 1회 최대 250개씩 검사해 수만 개 폴더에서도 1초 폴링 부하를 일정하게 유지합니다.
_LOCK_PROBE_RECENT_SEC = 48 * 3600
_LOCK_PROBE_BUDGET = 250
_LOCK_PROBE_STATE: Dict[str, Any] = {"cursor": 0, "memo": {}}
_LOCK_PROBE_LOCK = threading.Lock()


def _win32_lock_owner_map(entries: List[Tuple[Path, str, os.stat_result]], fallback: str) -> Dict[str, Optional[str]]:
    import time as _time

    now = _time.time()
    recent: List[Tuple[Path, str]] = []
    others: List[Tuple[Path, str]] = []
    for full_p, rel_p, st in entries:
        if full_p.suffix.lower() not in _LOCK_PROBE_EXTS:
            continue
        # Google Drive 스트리밍 미다운로드(OFFLINE / RECALL_ON_DATA_ACCESS) 파일은 CreateFileW 열기 시 강제 다운로드가 유발되므로 생략
        f_attrs = getattr(st, "st_file_attributes", 0) or 0
        if f_attrs & (0x1000 | 0x400000):
            continue
        (recent if now - st.st_mtime <= _LOCK_PROBE_RECENT_SEC else others).append((full_p, rel_p))

    with _LOCK_PROBE_LOCK:
        memo: Dict[str, bool] = _LOCK_PROBE_STATE["memo"]
        to_probe = list(recent)
        if others:
            others.sort(key=lambda x: x[1])
            n = len(others)
            start = int(_LOCK_PROBE_STATE["cursor"]) % n
            take = min(_LOCK_PROBE_BUDGET, n)
            to_probe.extend(others[(start + i) % n] for i in range(take))
            _LOCK_PROBE_STATE["cursor"] = (start + take) % n
        for full_p, rel_p in to_probe:
            memo[rel_p] = _is_win32_exclusively_locked(full_p)
        live = {rel for _, rel in recent} | {rel for _, rel in others}
        for stale in [k for k in memo if k not in live]:
            memo.pop(stale, None)
        return {rel: (fallback if locked else None) for rel, locked in memo.items()}


def _lock_owner_from_scan(
    full_p: Path,
    dir_lock_names: Optional[set],
    fallback: str,
    win32_map: Dict[str, Optional[str]],
    rel_p: str,
    open_windows: Optional[List[Tuple[int, str, str]]] = None,
) -> Optional[str]:
    if full_p.suffix.lower() in _GOOGLE_COWORK_EXTS:
        return None
    if dir_lock_names:
        for lc in _lock_artifact_candidates(full_p):
            if lc.name.lower() in dir_lock_names:
                owner = None
                try:
                    owner = _extract_owner_from_office_lock_file(lc)
                except Exception:
                    owner = None
                return owner or fallback
    w_owner = win32_map.get(rel_p)
    if w_owner:
        return w_owner
    if open_windows and _match_editor_window_title_to_file(full_p, open_windows) is not None:
        return fallback
    return None


def list_work_files(params: Dict[str, Any] | None = None) -> Dict[str, Any]:
    import time as _time

    qp = params or {}
    include_hidden = str(qp.get("includeHidden") or "").lower() in ("1", "true", "yes")
    include_sync_b64 = str(qp.get("includeSyncBase64") or "").lower() in ("1", "true", "yes")
    lite_list = str(qp.get("lite") or qp.get("skipImages") or "").lower() in ("1", "true", "yes")
    known_sig = str(qp.get("knownSig") or "").strip()
    req_room_id = str(qp.get("workRoom") or qp.get("roomId") or "").strip() or None
    vault_dir = get_work_vault_dir(ensure_dirs=True, room_id=req_room_id)
    cfg = _load_sdrive_config()
    # [초대 팀원 방 나가기/추방 후 격리 보호]: 비방장 미연결 잠금 상태에서는 이전 업무방의 잔여 파일 목록을 절대 반환하지 않음
    if (
        cfg.get("workEntitlementLocked") is True
        and not bool(cfg.get("isWorkHost"))
        and not str(cfg.get("activeWorkRoomId") or "").strip()
        and str(cfg.get("workLockReason") or "") != "WORK_TRIAL_EXPIRED"
    ):
        return {
            "ok": True,
            "mounted": False,
            "driveLetter": WORK_DRIVE_PREFERRED,
            "targetDir": str(vault_dir),
            "listSig": "locked_isolated_empty",
            "scanComplete": True,
            "fileCount": 0,
            "previewPendingCount": 0,
            "locallyDeletedRelPaths": [],
            "localDeletedTombstones": {},
            "files": [],
        }
    hidden_rel_set = set(cfg.get("hiddenRelPaths") or [])
    uploader_map: Dict[str, str] = cfg.get("uploaderByRelPath") or {}
    default_author = str(qp.get("author") or cfg.get("hostNickname") or os.environ.get("USERNAME") or "내 PC (로컬)")
    fallback_owner = _fallback_lock_owner(default_author)
    mounted_letter = _mounted_letter_for_vault(vault_dir)

    entries, lock_names_by_dir, scan_complete = _scan_work_vault(vault_dir, hidden_rel_set, include_hidden)
    entries.sort(key=lambda x: x[2].st_mtime, reverse=True)
    win32_map = _win32_lock_owner_map(entries, fallback_owner)
    open_editor_wins = _collect_open_editor_windows_win32()

    deadline = _time.monotonic() + _PREVIEW_SYNC_BUDGET_SEC
    pending_count = 0
    synced_doc_cache_any = False
    sig_h = hashlib.sha256()
    sig_h.update(f"{mounted_letter or ''}|{vault_dir}\n".encode("utf-8", "ignore"))
    files_out: List[Dict[str, Any]] = []
    for full_p, rel_p, st in entries:
        s_full_str = (_drive_root(mounted_letter) + rel_p.replace("/", "\\")) if mounted_letter else str(full_p)
        key = _preview_sig_key(full_p, st)
        meta = _get_cached_preview(key, force_recheck_unexported=not bool(known_sig))
        if meta is None and _time.monotonic() < deadline:
            meta = _compute_rich_preview(full_p, st)
            _put_cached_preview(key, meta)
        pending = meta is None
        if pending:
            _enqueue_preview(key, full_p)
            pending_count += 1
            ext_low = full_p.suffix.lower()
            meta = {
                "ext": ext_low.lstrip(".").upper() or "FILE",
                "isImage": ext_low in _IMAGE_EXTS,
                "previewText": "",
                "tableHeaders": [],
                "tableRows": [],
                "imageBase64": "",
                "sha256": "",
            }
        elif meta.get("previewText") and not meta.get("isImage"):
            _sync_doc_body_to_ghost_search_cache(full_p, s_full_str, st, str(meta["previewText"]))
            synced_doc_cache_any = True
        folder_id, folder_name, folder_path = _resolve_folder_meta(rel_p, mounted_letter)
        locked_by = _lock_owner_from_scan(
            full_p,
            lock_names_by_dir.get(os.path.normcase(str(full_p.parent))),
            fallback_owner,
            win32_map,
            rel_p,
            open_editor_wins,
        )
        is_hidden = rel_p in hidden_rel_set
        sig_h.update(
            f"{rel_p}|{st.st_size}|{st.st_mtime_ns}|{locked_by or ''}|{0 if pending else 1}|{1 if is_hidden else 0}|{len(meta.get('previewText') or '')}|{len(meta.get('tableRows') or [])}\n".encode(
                "utf-8", "ignore"
            )
        )
        files_out.append(
            {
                "name": full_p.name,
                "relPath": rel_p,
                "fullPath": s_full_str,
                "realDiskPath": str(full_p),
                "folderId": folder_id,
                "folderName": folder_name,
                "folderPath": folder_path,
                "ext": meta["ext"],
                "size": st.st_size,
                "sizeFormatted": _format_size(st.st_size),
                "mtime": _iso_utc(st.st_mtime),
                "mtimeFormatted": _format_mtime_ko(st.st_mtime),
                "author": uploader_map.get(rel_p) or default_author,
                "lockedBy": locked_by,
                "isHidden": is_hidden,
                "sha256": meta["sha256"],
                "previewText": meta["previewText"],
                "tableHeaders": meta["tableHeaders"],
                "tableRows": meta["tableRows"],
                "isImage": meta["isImage"],
                "imageBase64": "" if lite_list else meta["imageBase64"],
                "previewPending": pending,
            }
        )
    if synced_doc_cache_any:
        _flush_ghost_search_doc_cache()
    list_sig = sig_h.hexdigest()[:40]

    # ── 탐색기에서 직접 지운 파일 감지 (스캔이 100% 완료된 경우에만 · 실제 부재 재확인 후에만) ──
    cur_rel_set = {rel for _, rel, _ in entries}
    vault_key = os.path.normcase(str(vault_dir))
    known_vault = os.path.normcase(str(cfg.get("knownRelPathsVault") or ""))
    prev_known_set = set(cfg.get("knownRelPaths") or []) if known_vault in ("", vault_key) else set()
    pending_exp_del = [
        str(r or "").strip().replace("\\", "/").lstrip("/")
        for r in (cfg.get("pendingExplorerDeletedRelPaths") or [])
        if str(r or "").strip()
    ]
    locally_deleted: List[str] = []
    if scan_complete:
        cand_deleted_set = (prev_known_set - cur_rel_set - hidden_rel_set) | set(pending_exp_del)
        for rel in sorted(cand_deleted_set):
            cand = _safe_resolve_inside_vault(vault_dir, rel)
            if cand is not None and cand.exists():
                continue  # 스캔에서 빠졌을 뿐 실제로는 존재 → 절대 삭제로 판정하지 않음
            locally_deleted.append(rel)

    local_tombs: Dict[str, Any] = dict(cfg.get("deletedTombstones") or {})
    cur_rel_low_set = {rel.lower() for rel in cur_rel_set}
    # [방장 PC 실물 정본 100% 최우선 원칙]:
    # 방장 S:\ 폴더에 실물 파일이 실제로 존재한다면, 과거 삭제 기록(deletedTombstones)의
    # deletedAt이나 원본 파일의 옛날 mtime과 무관하게 즉시 소거(복원 인정)하여
    # 팀원 PC에서 기존 문서가 잠깐 보였다가 다시 지워지는 충돌을 원천 차단합니다.
    resurrected = [
        tk
        for tk in list(local_tombs.keys())
        if str(tk or "").strip().replace("\\", "/").lstrip("/").lower() in cur_rel_low_set
    ]
    next_known = sorted(cur_rel_set | (prev_known_set & hidden_rel_set)) if scan_complete else None
    known_changed = next_known is not None and (next_known != sorted(prev_known_set) or known_vault != vault_key)

    if locally_deleted or resurrected or known_changed or pending_exp_del:
        now_iso = _iso_utc()

        def _apply(cur: Dict[str, Any]) -> None:
            tombs = dict(cur.get("deletedTombstones") or {})
            for del_rel in locally_deleted:
                if del_rel not in tombs:
                    tombs[del_rel] = {"deletedAt": now_iso, "deletedBy": default_author}
            for rel_p in resurrected:  # 방장 S:\에 실물이 살아있는 파일은 과거 tombstone 즉시 소거
                tombs.pop(rel_p, None)
            cur["deletedTombstones"] = tombs
            cur["pendingExplorerDeletedRelPaths"] = []
            if next_known is not None:
                cur["knownRelPaths"] = next_known
                cur["knownRelPathsVault"] = str(vault_dir)

        local_tombs = dict(_mutate_sdrive_config(_apply).get("deletedTombstones") or {})

    host_lan_url = ""
    if bool(cfg.get("isWorkHost")):
        try:
            _s_lan = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            try:
                _s_lan.connect(("8.8.8.8", 80))
                _lan_ip = str(_s_lan.getsockname()[0] or "").strip()
            finally:
                _s_lan.close()
            if _lan_ip and not _lan_ip.startswith(("127.", "169.254.", "0.")):
                host_lan_url = f"http://{_lan_ip}:5199"
        except Exception:
            host_lan_url = ""

    resp: Dict[str, Any] = {
        "ok": True,
        "mounted": bool(mounted_letter),
        "driveLetter": mounted_letter or WORK_DRIVE_PREFERRED,
        "targetDir": str(vault_dir),
        "hostLanUrl": host_lan_url,
        "listSig": list_sig,
        "scanComplete": scan_complete,
        "fileCount": len(entries),
        "previewPendingCount": pending_count,
        "locallyDeletedRelPaths": locally_deleted,
        "localDeletedTombstones": local_tombs,
    }
    if known_sig and known_sig == list_sig and not locally_deleted:
        resp["unchanged"] = True  # 변경 없음 → Base64 인코딩 및 수천 개 파일 목록 재전송 완전 생략
        return resp

    if include_sync_b64:
        for item, (full_p, _rel, st) in zip(files_out, entries):
            if st.st_size <= 512 * 1024 and full_p.suffix.lower() not in _BLOCKED_EXEC_EXTS:
                try:
                    raw_sync = read_work_file_bytes_safe(full_p)
                    if raw_sync:
                        item["syncBase64"] = base64.b64encode(raw_sync).decode("ascii")
                except Exception:
                    pass
    resp["files"] = files_out
    return resp


def get_work_locks_fast(params: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """[초경량 실시간 잠금 감지 전용]: 본문 파싱 없이 1패스 스캔으로 잠금파일(~$·.lck·.dwl)을 모아 열람자를 즉시 판정합니다."""
    qp = params or {}
    exclude_peer_id = str(qp.get("excludePeerId") or "").strip()
    my_peer_id = _get_or_create_local_lock_peer_id()
    vault_dir = get_work_vault_dir(ensure_dirs=False)
    if not vault_dir.exists():
        return {"ok": True, "locks": {}, "fileCount": 0}
    cfg = _load_sdrive_config()
    if (
        cfg.get("workEntitlementLocked") is True
        and not bool(cfg.get("isWorkHost"))
        and not str(cfg.get("activeWorkRoomId") or "").strip()
        and str(cfg.get("workLockReason") or "") != "WORK_TRIAL_EXPIRED"
    ):
        return {"ok": True, "locks": {}, "fileCount": 0}
    hidden_rel_set = set(cfg.get("hiddenRelPaths") or [])
    default_author = str(qp.get("author") or cfg.get("hostNickname") or os.environ.get("USERNAME") or "현재 PC 사용자")
    fallback_owner = _fallback_lock_owner(default_author)

    entries, lock_names_by_dir, _complete = _scan_work_vault(vault_dir, hidden_rel_set, include_hidden=False)
    locks_out: Dict[str, Optional[str]] = {}
    if not exclude_peer_id or exclude_peer_id != my_peer_id:
        win32_map = _win32_lock_owner_map(entries, fallback_owner)
        open_editor_wins = _collect_open_editor_windows_win32()
        for full_p, rel_p, _st in entries:
            owner = _lock_owner_from_scan(
                full_p,
                lock_names_by_dir.get(os.path.normcase(str(full_p.parent))),
                fallback_owner,
                win32_map,
                rel_p,
                open_editor_wins,
            )
            if owner:
                locks_out[rel_p] = owner
    # 다른 팀원 PC에서 보고된 활성 잠금(_PEER_LOCKS_BY_PEER)도 병합해 직통 터널 조회 시 전 팀원 잠금을 한 번에 반환
    for p_rel, p_owner in _get_active_other_peer_locks(exclude_peer_id=exclude_peer_id).items():
        if p_rel not in locks_out and p_owner:
            locks_out[p_rel] = p_owner
    return {
        "ok": True,
        "locks": locks_out,
        "fileCount": len(entries),
    }


def read_work_file_bytes_safe(target: Path) -> bytes:
    """일반 파일은 원본 바이트를 그대로 읽고, Google DriveFS 가상 스텁(.gsheet/.gdoc/.gslides, WinError 1)은
    팀원 PC 탐색기 S:\\에서도 더블클릭·웹 열기가 100% 작동하도록 정식 JSON 바로가기 바이트로 합성 반환합니다."""
    ext_l = target.suffix.lower()
    try:
        raw_b = target.read_bytes()
        if raw_b or ext_l not in (".gsheet", ".gdoc", ".gslides"):
            return raw_b
    except OSError:
        if ext_l not in (".gsheet", ".gdoc", ".gslides"):
            raise
    import ghosti_safe_ops

    g_meta = ghosti_safe_ops.resolve_google_workspace_shortcut_meta(target)
    payload_obj = {
        "url": str(g_meta.get("url") or ""),
        "doc_id": str(g_meta.get("doc_id") or ""),
    }
    return json.dumps(payload_obj, ensure_ascii=False).encode("utf-8")


def get_single_work_file_sync_payload(params: Dict[str, Any] | None = None) -> Dict[str, Any]:
    qp = params or {}
    rel_p = str(qp.get("relPath") or "").strip()
    vault_dir = get_work_vault_dir(ensure_dirs=False)
    target = _safe_resolve_inside_vault(vault_dir, rel_p)
    if target is None or not target.is_file():
        return {"ok": False, "error": "FILE_NOT_FOUND"}
    if target.suffix.lower() in _BLOCKED_EXEC_EXTS:
        return {"ok": False, "error": "BLOCKED_EXECUTABLE_EXTENSION"}
    st = target.stat()
    if st.st_size > 15 * 1024 * 1024:
        return {"ok": False, "error": "FILE_TOO_LARGE_FOR_INLINE_RELAY", "size": st.st_size}
    raw_bytes = read_work_file_bytes_safe(target)
    b64 = base64.b64encode(raw_bytes).decode("ascii")
    return {
        "ok": True,
        "relPath": rel_p.replace("\\", "/"),
        "fileName": target.name,
        "size": len(raw_bytes),
        "mtime": _iso_utc(st.st_mtime),
        "base64Data": b64,
    }


def write_uploaded_work_file(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    payload = data or {}
    req_room_id = str(payload.get("workRoom") or payload.get("roomId") or "").strip() or None
    vault_dir = get_work_vault_dir(ensure_dirs=True, room_id=req_room_id)
    raw_name = os.path.basename(str(payload.get("fileName") or "").strip())
    rel_path = str(payload.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
    folder_id = str(payload.get("folderId") or "").strip()
    b64_raw = str(payload.get("base64Data") or "").strip()
    uploader = str(payload.get("author") or payload.get("uploaderNickname") or "").strip()

    if not rel_path:
        if not raw_name:
            return {"ok": False, "error": "EMPTY_FILE_NAME"}
        sub_map = dict(SUBFOLDER_SPECS)
        if folder_id.startswith("dir:") and folder_id[4:].strip():
            rel_path = f"{folder_id[4:].strip()}/{raw_name}"
        elif folder_id in sub_map and (vault_dir / sub_map[folder_id]).is_dir():
            rel_path = f"{sub_map[folder_id]}/{raw_name}"
        else:
            # 사용자 폴더 구조를 임의로 오염시키지 않도록 01_~04_ 미존재 폴더를 자동 생성하지 않고 S:\ 최상단에 바로 저장
            rel_path = raw_name

    target = _safe_resolve_inside_vault(vault_dir, rel_path)
    if target is None:
        return {"ok": False, "error": "INVALID_RELATIVE_PATH"}
    if target.suffix.lower() in _BLOCKED_EXEC_EXTS:
        return {"ok": False, "error": "BLOCKED_EXECUTABLE_EXTENSION"}
    if not b64_raw:
        return {"ok": False, "error": "EMPTY_FILE_CONTENT"}

    if b64_raw.startswith("data:") and "," in b64_raw:
        b64_raw = b64_raw.split(",", 1)[1]

    if len(b64_raw) > (WORK_MAX_FILE_BYTES * 4) // 3 + 8:
        return {"ok": False, "error": "EXCEEDS_50MB_LIMIT"}
    try:
        file_bytes = base64.b64decode(b64_raw)
    except Exception as exc:
        return {"ok": False, "error": f"INVALID_BASE64: {exc}"}
    if len(file_bytes) > WORK_MAX_FILE_BYTES:
        return {"ok": False, "error": "EXCEEDS_50MB_LIMIT", "size": len(file_bytes)}

    if detect_file_lock_owner(target):
        return {"ok": False, "error": "FILE_CURRENTLY_LOCKED_OPEN"}

    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_p = target.with_name(f".{target.name}.ghosti_sync_tmp")
    tmp_p.write_bytes(file_bytes)
    os.replace(tmp_p, target)

    def _apply_upload(cur: Dict[str, Any]) -> None:
        if uploader:
            up_map = dict(cur.get("uploaderByRelPath") or {})
            up_map[rel_path] = uploader
            cur["uploaderByRelPath"] = up_map
        tombs_up = dict(cur.get("deletedTombstones") or {})
        if rel_path in tombs_up:
            tombs_up.pop(rel_path, None)
            cur["deletedTombstones"] = tombs_up

    _mutate_sdrive_config(_apply_upload)

    # Ensure the work drive is mounted when writing on Windows
    mount_res = mount_or_unmount_s_drive({"action": "mount", "openExplorer": False})
    letter = mount_res.get("driveLetter") if mount_res.get("mounted") else None
    return {
        "ok": True,
        "relPath": rel_path,
        "savedPath": str(target),
        "sDrivePath": (_drive_root(letter) + rel_path.replace("/", "\\")) if letter else str(target),
        "driveLetter": letter or WORK_DRIVE_PREFERRED,
        "size": len(file_bytes),
    }


def write_uploaded_work_file_chunk(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """외부망(LTE/5G) 2~50MB 대용량 사진·문서를 768KB 이하 안전 청크로 분할 수신하여
    os.sundreamer.app 3단 RAM 파이프 단일 요청 크기 제한(502 PIPE_SOCKET_ERROR)을 100% 회피하고 원자적으로 저장합니다."""
    payload = data or {}
    req_room_id = str(payload.get("workRoom") or payload.get("roomId") or "").strip() or None
    vault_dir = get_work_vault_dir(ensure_dirs=True, room_id=req_room_id)
    upload_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(payload.get("uploadId") or "").strip())[:64]
    raw_name = os.path.basename(str(payload.get("fileName") or "").strip())
    rel_path = str(payload.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
    folder_id = str(payload.get("folderId") or "").strip()
    uploader = str(payload.get("author") or payload.get("uploaderNickname") or "").strip()
    b64_chunk = str(payload.get("chunkBase64") or "").strip()
    try:
        chunk_index = int(payload.get("chunkIndex", -1))
        total_chunks = int(payload.get("totalChunks", 0))
    except Exception:
        return {"ok": False, "error": "INVALID_CHUNK_INDEX"}

    if not upload_id or chunk_index < 0 or total_chunks <= 0 or chunk_index >= total_chunks or total_chunks > 200:
        return {"ok": False, "error": "INVALID_CHUNK_PARAMS"}

    if not rel_path:
        if not raw_name:
            return {"ok": False, "error": "EMPTY_FILE_NAME"}
        sub_map = dict(SUBFOLDER_SPECS)
        if folder_id.startswith("dir:") and folder_id[4:].strip():
            rel_path = f"{folder_id[4:].strip()}/{raw_name}"
        elif folder_id in sub_map and (vault_dir / sub_map[folder_id]).is_dir():
            rel_path = f"{sub_map[folder_id]}/{raw_name}"
        else:
            rel_path = raw_name

    target = _safe_resolve_inside_vault(vault_dir, rel_path)
    if target is None:
        return {"ok": False, "error": "INVALID_RELATIVE_PATH"}
    if target.suffix.lower() in _BLOCKED_EXEC_EXTS:
        return {"ok": False, "error": "BLOCKED_EXECUTABLE_EXTENSION"}
    if not b64_chunk:
        return {"ok": False, "error": "EMPTY_CHUNK_CONTENT"}
    if b64_chunk.startswith("data:") and "," in b64_chunk:
        b64_chunk = b64_chunk.split(",", 1)[1]
    try:
        chunk_bytes = base64.b64decode(b64_chunk)
    except Exception as exc:
        return {"ok": False, "error": f"INVALID_BASE64: {exc}"}

    chunks_dir = _get_merlin_appdata_dir() / "_work_upload_chunks"
    chunks_dir.mkdir(parents=True, exist_ok=True)
    chunk_file = chunks_dir / f"{upload_id}.{chunk_index:04d}.chk"

    try:
        chunk_file.write_bytes(chunk_bytes)
    except Exception as exc:
        return {"ok": False, "error": f"CHUNK_WRITE_FAILED: {exc}"}

    if chunk_index < total_chunks - 1:
        return {
            "ok": True,
            "completed": False,
            "uploadId": upload_id,
            "chunkIndex": chunk_index,
            "totalChunks": total_chunks,
        }

    # 마지막 청크 수신 완료 -> 0..total_chunks-1 멱등 청크를 순서대로 검증·스트리밍 병합 후 S:\ 정본 위치에 저장
    chunk_paths = [chunks_dir / f"{upload_id}.{i:04d}.chk" for i in range(total_chunks)]
    missing_idx = [i for i, cp in enumerate(chunk_paths) if not cp.is_file()]
    if missing_idx:
        return {"ok": False, "error": f"CHUNK_MISSING_{missing_idx[0]}"}

    final_size = sum(cp.stat().st_size for cp in chunk_paths)
    if final_size > WORK_MAX_FILE_BYTES:
        for cp in chunk_paths:
            cp.unlink(missing_ok=True)
        return {"ok": False, "error": "EXCEEDS_50MB_LIMIT"}

    if detect_file_lock_owner(target):
        for cp in chunk_paths:
            cp.unlink(missing_ok=True)
        return {"ok": False, "error": "FILE_CURRENTLY_LOCKED_OPEN"}

    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_p = target.with_name(f".{target.name}.{upload_id[:8]}.ghosti_sync_tmp")
    committed = False
    try:
        with open(tmp_p, "wb") as out_fp:
            for cp in chunk_paths:
                with open(cp, "rb") as in_fp:
                    shutil.copyfileobj(in_fp, out_fp, length=262144)
        os.replace(tmp_p, target)
        committed = True
    except Exception:
        try:
            tmp_p.unlink(missing_ok=True)
        except OSError:
            pass
    if not committed:
        # 네이버 MYBOX(N:\) 등 가상 드라이브에서 dot 임시파일 rename/replace가 차단될 때 직접 스트리밍 쓰기 폴백
        try:
            with open(target, "wb") as out_fp:
                for cp in chunk_paths:
                    with open(cp, "rb") as in_fp:
                        shutil.copyfileobj(in_fp, out_fp, length=262144)
            committed = target.is_file()
        except Exception as exc2:
            for cp in chunk_paths:
                cp.unlink(missing_ok=True)
            return {"ok": False, "error": f"CHUNK_COMMIT_FAILED: {exc2}"}
    for cp in chunk_paths:
        cp.unlink(missing_ok=True)

    def _apply_upload(cur: Dict[str, Any]) -> None:
        if uploader:
            up_map = dict(cur.get("uploaderByRelPath") or {})
            up_map[rel_path] = uploader
            cur["uploaderByRelPath"] = up_map
        tombs_up = dict(cur.get("deletedTombstones") or {})
        for tk in list(tombs_up.keys()):
            if str(tk or "").strip().replace("\\", "/").lstrip("/").lower() == rel_path.lower():
                tombs_up.pop(tk, None)
        cur["deletedTombstones"] = tombs_up

    _mutate_sdrive_config(_apply_upload)
    letter = WORK_DRIVE_PREFERRED if Path(f"{WORK_DRIVE_PREFERRED}\\").exists() else None
    if not letter:
        mount_res = mount_or_unmount_s_drive({"action": "mount", "openExplorer": False})
        letter = mount_res.get("driveLetter") if mount_res.get("mounted") else None
    return {
        "ok": True,
        "completed": True,
        "relPath": rel_path,
        "savedPath": str(target),
        "sDrivePath": (_drive_root(letter) + rel_path.replace("/", "\\")) if letter else str(target),
        "driveLetter": letter or WORK_DRIVE_PREFERRED,
        "size": final_size,
    }


def _parse_iso_mtime_sec(raw_iso: Any) -> float:
    s = str(raw_iso or "").strip()
    if not s:
        return 0.0
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        return datetime.fromisoformat(s).timestamp()
    except Exception:
        return 0.0


_EXPLORER_RECYCLE_GUARD_LOCK = threading.RLock()
_PULL_SYNC_MUTEX = threading.Lock()


def _get_explorer_recycle_guard_dir(vault_dir: Path) -> Path:
    v_norm = os.path.normcase(os.path.abspath(str(vault_dir)))
    v_hash = hashlib.sha256(v_norm.encode("utf-8")).hexdigest()[:16]
    return _get_merlin_appdata_dir() / "_sdrive_explorer_recycle_guard" / v_hash


def _purge_explorer_recycle_guard_entry(target: Path, vault_dir: Optional[Path] = None) -> None:
    """Z-코어가 직접 파일을 휴지통으로 옮길 때, 탐색기 삭제 가드가 중복으로 한 번 더 휴지통에 넣지 않도록 가드 사본을 먼저 비웁니다."""
    try:
        v_dir = vault_dir or get_work_vault_dir(ensure_dirs=False)
        rel_p = str(target.resolve(strict=False).relative_to(v_dir.resolve(strict=False))).replace("\\", "/").lstrip("/")
        if not rel_p or ".." in rel_p:
            return
        guard_root = _get_explorer_recycle_guard_dir(v_dir)
        guard_p = _safe_resolve_inside_vault(guard_root, rel_p)
        if guard_p is not None and guard_p.exists():
            with _EXPLORER_RECYCLE_GUARD_LOCK:
                guard_p.unlink(missing_ok=True)
    except Exception:
        pass


def _stage_file_into_undo_vault(src_file: Path, logical_target_for_key: Path) -> None:
    """1초 실행 취소(Undo) 시 대용량·클라우드 폴더 파일까지 100% 실물 복원하기 위해 임시 안전 금고에 보관합니다."""
    try:
        if src_file.is_file() and src_file.stat().st_size <= WORK_MAX_FILE_BYTES:
            undo_vault = _get_merlin_appdata_dir() / "work_undo_vault"
            undo_vault.mkdir(parents=True, exist_ok=True)
            key_prefix = hashlib.sha256(
                os.path.normcase(os.path.abspath(str(logical_target_for_key))).encode("utf-8")
            ).hexdigest()[:16]
            undo_dest = undo_vault / f"{key_prefix}_{logical_target_for_key.name}"
            if undo_dest.exists():
                undo_dest.unlink(missing_ok=True)
            linked = False
            try:
                os.link(str(src_file), str(undo_dest))
                linked = True
            except OSError:
                pass
            if not linked:
                try:
                    shutil.copy2(str(src_file), str(undo_dest))
                except OSError:
                    if src_file.suffix.lower() in _GOOGLE_COWORK_EXTS:
                        undo_dest.write_bytes(read_work_file_bytes_safe(src_file))
                    else:
                        undo_dest.write_bytes(src_file.read_bytes())
                if not undo_dest.is_file():
                    try:
                        undo_dest.write_bytes(src_file.read_bytes())
                    except OSError:
                        pass
            now_t = time.time()
            staged_files = sorted(
                [p for p in undo_vault.iterdir() if p.is_file()],
                key=lambda p: p.stat().st_mtime,
                reverse=True,
            )
            for idx_u, up in enumerate(staged_files):
                try:
                    if idx_u >= 20 or (now_t - up.stat().st_mtime) > 7200:
                        up.unlink(missing_ok=True)
                except OSError:
                    pass
    except Exception:
        pass


def _shell_recycle_path_win32(p: Path) -> bool:
    if os.name != "nt" or not p.exists():
        return False

    class SHFILEOPSTRUCTW(ctypes.Structure):
        _fields_ = [
            ("hwnd", ctypes.c_void_p),
            ("wFunc", ctypes.c_uint),
            ("pFrom", ctypes.c_wchar_p),
            ("pTo", ctypes.c_wchar_p),
            ("fFlags", ctypes.c_ushort),
            ("fAnyOperationsAborted", ctypes.c_int),
            ("hNameMappings", ctypes.c_void_p),
            ("lpszProgressTitle", ctypes.c_wchar_p),
        ]

    try:
        from_buf = ctypes.create_unicode_buffer(str(p) + "\x00\x00")
        op = SHFILEOPSTRUCTW()
        op.hwnd = None
        op.wFunc = 0x0003  # FO_DELETE
        op.pFrom = ctypes.cast(from_buf, ctypes.c_wchar_p)
        op.pTo = None
        # ALLOWUNDO | NOCONFIRMATION | SILENT | NOERRORUI | WANTNUKEWARNING
        op.fFlags = 0x0040 | 0x0010 | 0x0004 | 0x0400 | 0x4000
        rc = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
        return rc == 0 and not op.fAnyOperationsAborted and not p.exists()
    except Exception:
        return False


_RECYCLE_BRIDGE_MANIFEST_LOCK = threading.RLock()


def _get_recycle_bridge_root() -> Path:
    return _get_merlin_appdata_dir() / "_recycle_bin_bridge"


def _record_recycle_bridge_manifest(token: str, rel_path: str, vault_dir: Optional[Path] = None) -> None:
    """가상 드라이브(N:\\, G:\\) 파일이 _recycle_bin_bridge/<token>/ 경유로 휴지통에 들어갈 때
    원래 S:\\ 상대 경로를 기록해 두어, 사용자가 Windows [휴지통]에서 [복원] 시 1.2초 내 원래 S:\\로 자동 복귀시킵니다."""
    try:
        root = _get_recycle_bridge_root()
        root.mkdir(parents=True, exist_ok=True)
        mf_path = root / "_manifest.json"
        with _RECYCLE_BRIDGE_MANIFEST_LOCK:
            data: Dict[str, Any] = {}
            if mf_path.is_file():
                try:
                    loaded = json.loads(mf_path.read_text(encoding="utf-8") or "{}")
                    if isinstance(loaded, dict):
                        data = loaded
                except Exception:
                    data = {}
            # 최근 500건만 유지
            if len(data) > 500:
                sorted_keys = sorted(
                    data.keys(),
                    key=lambda k: str((data.get(k) or {}).get("createdAt") or ""),
                )
                for old_k in sorted_keys[: len(data) - 450]:
                    data.pop(old_k, None)
            data[str(token)] = {
                "relPath": str(rel_path).replace("\\", "/").lstrip("/"),
                "vaultDir": str(vault_dir) if vault_dir else "",
                "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            }
            mf_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass


def _reclaim_restored_recycle_bridge_files(vault_dir: Path) -> List[str]:
    """사용자가 Windows [휴지통]에서 [복원]을 눌러 _recycle_bin_bridge/<token>/<파일명>으로 돌아온 파일을
    감지 즉시 원래 S:\\(vault_dir) 위치로 자동 복귀시키고 복원된 상대 경로 목록을 반환합니다."""
    reclaimed: List[str] = []
    if os.name != "nt" or not vault_dir or not vault_dir.exists():
        return reclaimed
    root = _get_recycle_bridge_root()
    if not root.is_dir():
        return reclaimed
    mf_path = root / "_manifest.json"
    with _RECYCLE_BRIDGE_MANIFEST_LOCK:
        manifest: Dict[str, Any] = {}
        if mf_path.is_file():
            try:
                loaded = json.loads(mf_path.read_text(encoding="utf-8") or "{}")
                if isinstance(loaded, dict):
                    manifest = loaded
            except Exception:
                manifest = {}
        manifest_dirty = False
        try:
            entries = list(root.iterdir())
        except OSError:
            return reclaimed
        for sub in entries:
            if not sub.is_dir():
                continue
            token = sub.name
            try:
                files_in_sub = [p for p in sub.rglob("*") if p.is_file()]
            except OSError:
                continue
            if not files_in_sub:
                try:
                    sub.rmdir()
                except OSError:
                    pass
                continue
            meta = manifest.get(token) if isinstance(manifest.get(token), dict) else {}
            mapped_rel = str(meta.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
            for src_f in files_in_sub:
                # 방금 삭제 스테이징 중인 파일(1.5초 이내 mtime)은 건드리지 않음
                try:
                    if (time.time() - src_f.stat().st_mtime) < 1.5 and src_f.name.startswith("."):
                        continue
                except OSError:
                    continue
                target_rel = mapped_rel if (mapped_rel and len(files_in_sub) == 1) else src_f.name
                dest_p = _safe_resolve_inside_vault(vault_dir, target_rel)
                if dest_p is None:
                    dest_p = _safe_resolve_inside_vault(vault_dir, src_f.name)
                    target_rel = src_f.name
                if dest_p is None:
                    continue
                try:
                    dest_p.parent.mkdir(parents=True, exist_ok=True)
                    moved = False
                    try:
                        os.replace(str(src_f), str(dest_p))
                        moved = True
                    except OSError:
                        pass
                    if not moved:
                        try:
                            shutil.copy2(str(src_f), str(dest_p))
                        except OSError:
                            dest_p.write_bytes(src_f.read_bytes())
                        try:
                            src_f.unlink(missing_ok=True)
                        except OSError:
                            pass
                    if dest_p.is_file():
                        reclaimed.append(target_rel)
                except Exception:
                    continue
            try:
                remaining = [p for p in sub.rglob("*") if p.is_file()]
                if not remaining:
                    shutil.rmtree(str(sub), ignore_errors=True)
                    if token in manifest:
                        manifest.pop(token, None)
                        manifest_dirty = True
            except Exception:
                pass
        if manifest_dirty:
            try:
                mf_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
            except Exception:
                pass
    return reclaimed


def _volume_supports_windows_recycle_bin(target: Path) -> bool:
    """해당 드라이브가 자체 Windows $Recycle.Bin을 실제 지원하는 로컬 볼륨인지 검증합니다.
    네이버 MYBOX(N:\\), Google Drive(G:\\), subst(S:\\) 등 가상 드라이브는 SHFileOperationW가
    윈도우 휴지통을 우회해 영구 삭제하면서 rc=0을 반환하므로 반드시 False를 반환해 C:\\ 브리지 경유를 강제합니다."""
    if os.name != "nt" or not target or not target.drive:
        return False
    drv = target.drive.upper()
    if drv == "S:":
        return False
    try:
        drive_root = f"{drv}\\"
        # DRIVE_FIXED (3)만 로컬 고정 디스크로 인정 (가상/네트워크/이동식 드라이브 배제)
        dtype = ctypes.windll.kernel32.GetDriveTypeW(ctypes.c_wchar_p(drive_root))
        if dtype != 3:
            return False
        if not Path(f"{drv}\\$Recycle.Bin").is_dir():
            return False

        class SHQUERYRBINFO(ctypes.Structure):
            _fields_ = [
                ("cbSize", ctypes.c_uint32),
                ("i64Size", ctypes.c_int64),
                ("i64NumItems", ctypes.c_int64),
            ]

        info = SHQUERYRBINFO()
        info.cbSize = ctypes.sizeof(SHQUERYRBINFO)
        hr = ctypes.windll.shell32.SHQueryRecycleBinW(ctypes.c_wchar_p(drive_root), ctypes.byref(info))
        return hr == 0
    except Exception:
        return False


def _move_to_recycle_bin_safe(target: Path) -> bool:
    """OS [휴지통]으로만 이동합니다. 휴지통 이동이 실패하면 절대 영구 삭제하지 않고 False를 반환합니다.
    Google Drive(G:\\) · 네이버 MYBOX(N:\\) 등 자체 $Recycle.Bin이 없는 가상 클라우드 드라이브 파일은
    직접 SHFileOperationW 호출(휴지통 우회 삭제)을 차단하고, 먼저 로컬 C:\\ 스테이징 경로로 실물 사본을 만든 뒤
    윈도우 [휴지통]에 안전 격리한 것이 100% 검증된 경우에만 가상드라이브 원본을 치웁니다."""
    if not target or not target.exists():
        _purge_explorer_recycle_guard_entry(target)
        return True
    _purge_explorer_recycle_guard_entry(target)
    _stage_file_into_undo_vault(target, target)
    if os.name != "nt":
        return False

    if _volume_supports_windows_recycle_bin(target) and _shell_recycle_path_win32(target):
        return True

    # Google Drive(G:\) · 네이버 MYBOX(N:\) 등 가상 드라이브는 볼륨 자체 $Recycle.Bin이 없어 직접 SHFileOperationW가 거부됨 ->
    # C:\(%LOCALAPPDATA%) 스테이징 폴더에 동일 파일명으로 사본을 만들어 윈도우 [휴지통]에 먼저 넣은 뒤에만 가상 드라이브 원본 제거!
    if target.is_file():
        token = secrets.token_hex(6)
        bridge_dir = _get_recycle_bridge_root() / token
        rel_for_mf = target.name
        v_dir_for_mf: Optional[Path] = None
        try:
            v_dir_for_mf = get_work_vault_dir(ensure_dirs=False)
            if v_dir_for_mf and v_dir_for_mf.exists():
                rel_for_mf = str(target.relative_to(v_dir_for_mf)).replace("\\", "/")
        except Exception:
            rel_for_mf = target.name
        try:
            bridge_dir.mkdir(parents=True, exist_ok=True)
            staged_p = bridge_dir / target.name
            try:
                shutil.copy2(str(target), str(staged_p))
            except OSError:
                if target.suffix.lower() in _GOOGLE_COWORK_EXTS:
                    staged_p.write_bytes(read_work_file_bytes_safe(target))
                else:
                    staged_p.write_bytes(target.read_bytes())
            if staged_p.is_file() and _shell_recycle_path_win32(staged_p):
                _record_recycle_bridge_manifest(token, rel_for_mf, v_dir_for_mf)
                target.unlink()
                try:
                    bridge_dir.rmdir()
                except OSError:
                    pass
                return not target.exists()
        except Exception:
            pass
        finally:
            shutil.rmtree(str(bridge_dir), ignore_errors=True)
    return False


def _download_and_verify_peer_work_file(
    peer_url: str,
    peer_key: str,
    rel_p: str,
    target: Path,
    expected_size: int,
    expected_sha: str,
    remote_mtime: float,
) -> bool:
    """원격 방장 PC 직통 터널·무저장 RAM 파이프에서 원본 바이너리를 받아
    Content-Length 및 SHA-256 해시 무결성을 100% 검증한 뒤에만 원자적으로 S:\\에 기록합니다 (손상 이미지 저장 0% 보장)."""
    tmp_p = target.with_name(f".{target.name}.{secrets.token_hex(4)}.ghosti_sync_tmp")
    try:
        raw_b: Optional[bytes] = None
        expected_cl = 0
        for dl_try in range(2):
            try:
                dl_req = urllib.request.Request(
                    f"{peer_url}/__work/download?relPath={urllib.parse.quote(rel_p)}",
                    method="GET",
                    headers={
                        "Origin": "https://ghosti.sundreamer.app",
                        **({"X-Ghosti-Work-Key": peer_key} if peer_key else {}),
                    },
                )
                with urllib.request.urlopen(dl_req, timeout=20.0) as dl_resp:
                    if dl_resp.status != 200:
                        if dl_try == 0:
                            time.sleep(1.0)
                            continue
                        return False
                    cl_hdr = str(dl_resp.headers.get("Content-Length") or "").strip()
                    expected_cl = int(cl_hdr) if cl_hdr.isdigit() else 0
                    if expected_cl > WORK_MAX_FILE_BYTES:
                        return False
                    # 중요: .read(amt) 인자 호출은 조기 연결 종료 시 IncompleteRead 예외를 발생시키지 않고 잘린 바이트를 반환하므로
                    # 반드시 인자 없는 .read()로 전체 스트림 완결을 보장하고 바이트 길이와 SHA-256을 2중 검증합니다!
                    raw_b = dl_resp.read()
                break
            except Exception:
                if dl_try == 0:
                    time.sleep(1.2)
                    continue
                return False
        if raw_b is None:
            return False
        if len(raw_b) > WORK_MAX_FILE_BYTES:
            return False
        if expected_cl > 0 and len(raw_b) != expected_cl:
            return False
        is_gdoc_ext = target.suffix.lower() in (".gsheet", ".gdoc", ".gslides")
        if expected_size > 0 and not is_gdoc_ext and len(raw_b) != expected_size:
            return False
        clean_sha = expected_sha.strip().lower()
        if len(clean_sha) == 64 and all(c in "0123456789abcdef" for c in clean_sha) and not is_gdoc_ext:
            if hashlib.sha256(raw_b).hexdigest().lower() != clean_sha:
                return False
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp_p.write_bytes(raw_b)
        os.replace(tmp_p, target)
        if remote_mtime > 0:
            try:
                os.utime(target, (remote_mtime, remote_mtime))
            except Exception:
                pass
        return True
    except Exception:
        return False
    finally:
        try:
            tmp_p.unlink(missing_ok=True)
        except Exception:
            pass


def pull_sync_work_files(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """초대받은 팀원(또는 방장) PC에 Z-코어가 연결되면 원격 공유 업무파일 목록을 S:\\ 로컬 폴더로 4병렬 바이너리·SHA-256 검증 동기화합니다."""
    with _PULL_SYNC_MUTEX:
        return _pull_sync_work_files_locked(data)


def _pull_sync_work_files_locked(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    payload = data or {}
    incoming = payload.get("files")
    remote_catalog = payload.get("remoteCatalog")
    tombstones = payload.get("deletedTombstones") or {}
    mirror_authoritative = bool(payload.get("mirrorAuthoritative", False))
    raw_auth_rels = payload.get("authoritativeRelPaths")
    if not isinstance(incoming, list):
        incoming = []
    if not isinstance(remote_catalog, list):
        remote_catalog = []

    vault_dir = get_work_vault_dir(ensure_dirs=True)
    mount_or_unmount_s_drive({"action": "mount", "openExplorer": False})
    peer_t_url = str(payload.get("peerTunnelUrl") or "").strip().rstrip("/")
    peer_t_key = str(payload.get("peerTunnelAccessKey") or "").strip()
    if peer_t_url:
        _save_sdrive_config(
            {
                "peerTunnelUrl": peer_t_url,
                **({"peerTunnelAccessKey": peer_t_key} if peer_t_key else {}),
            }
        )
    _ensure_work_conflict_guard_started()
    cfg = _load_sdrive_config()
    if not peer_t_url:
        peer_t_url = str(cfg.get("peerTunnelUrl") or "").strip().rstrip("/")
        peer_t_key = str(cfg.get("peerTunnelAccessKey") or "").strip()
    up_map = dict(cfg.get("uploaderByRelPath") or {})
    remote_tomb_low = {
        str(tk or "").strip().replace("\\", "/").lstrip("/").lower()
        for tk in (tombstones.keys() if isinstance(tombstones, dict) else [])
        if str(tk or "").strip()
    }
    pending_del_low = {
        str(x or "").strip().replace("\\", "/").lstrip("/").lower()
        for x in (cfg.get("pendingExplorerDeletedRelPaths") or [])
        if str(x or "").strip()
    }
    host_live_low: set = set()
    if not bool(cfg.get("isWorkHost")):
        if isinstance(raw_auth_rels, list):
            for r in raw_auth_rels:
                cr = str(r or "").strip().replace("\\", "/").lstrip("/").lower()
                if cr:
                    host_live_low.add(cr)
        for item_rc in remote_catalog:
            if isinstance(item_rc, dict):
                cr = str(item_rc.get("relPath") or "").strip().replace("\\", "/").lstrip("/").lower()
                if cr:
                    host_live_low.add(cr)
        for item_in in incoming:
            if isinstance(item_in, dict):
                cr = str(item_in.get("relPath") or "").strip().replace("\\", "/").lstrip("/").lower()
                if cr:
                    host_live_low.add(cr)

    removed_by_tombstone = 0
    removed_rel_set: set = set()
    added_rel_set: set = set()
    revived_rel_set: set = set()

    # [운전대 1개 단일화 정공법]:
    # 초대 팀원 PC(not isWorkHost)에서 웹 브라우저 경유(_pull_sync_work_files_locked) 호출은
    # 절대로 로컬 S:\ 파일을 삭제하거나 과거 Tombstone을 역주입하지 않습니다!
    # 팀원 PC 로컬 S:\의 파일 다운로드·삭제 정합화의 유일한 운전대는 방장 PC와 1:1 직결되는
    # _autonomous_peer_mirror_sync_tick 단 1개로 통일하여 Split-Brain(생겼다↔사라졌다)을 영구 박멸합니다.
    is_invited_member_pc = not bool(cfg.get("isWorkHost"))
    is_member_without_host_catalog = is_invited_member_pc
    merged_tombstones: Dict[str, Any] = {}
    for lk, lv in (cfg.get("deletedTombstones") or {}).items():
        clean_lk = str(lk or "").strip().replace("\\", "/").lstrip("/")
        if not clean_lk:
            continue
        if (
            host_live_low
            and clean_lk.lower() in host_live_low
            and clean_lk.lower() not in pending_del_low
        ):
            revived_rel_set.add(lk)
            revived_rel_set.add(clean_lk)
            continue
        merged_tombstones[clean_lk] = lv
    if isinstance(tombstones, dict) and not is_member_without_host_catalog:
        for tk, tv in tombstones.items():
            clean_tk = str(tk or "").strip().replace("\\", "/").lstrip("/")
            if not clean_tk:
                continue
            if (
                host_live_low
                and clean_tk.lower() in host_live_low
                and clean_tk.lower() not in pending_del_low
            ):
                revived_rel_set.add(tk)
                revived_rel_set.add(clean_tk)
                continue
            merged_tombstones[clean_tk] = tv
    if not is_member_without_host_catalog:
        for t_rel, t_info in merged_tombstones.items():
            clean_t = str(t_rel or "").strip().replace("\\", "/").lstrip("/")
            target_t = _safe_resolve_inside_vault(vault_dir, clean_t)
            if target_t and target_t.is_file() and not detect_file_lock_owner(target_t):
                del_ts = _parse_iso_mtime_sec(t_info.get("deletedAt") if isinstance(t_info, dict) else "")
                if del_ts <= 0 or target_t.stat().st_mtime <= del_ts + 5.0:
                    if _move_to_recycle_bin_safe(target_t):
                        removed_rel_set.add(clean_t)
                        removed_by_tombstone += 1

    # 팀원 PC에서는 웹 경유 mirror_authoritative 삭제를 영구 비활성화 (오직 방장 1:1 자율 미러링만 수행)
    is_managed_default_vault = _same_path(vault_dir, _default_work_vault_dir())
    if False and mirror_authoritative and is_managed_default_vault and isinstance(raw_auth_rels, list):
        auth_low_set = {
            str(r or "").strip().replace("\\", "/").lstrip("/").lower()
            for r in raw_auth_rels
            if str(r or "").strip()
        }
        for item_in in incoming:
            if isinstance(item_in, dict) and item_in.get("relPath"):
                auth_low_set.add(str(item_in["relPath"]).strip().replace("\\", "/").lstrip("/").lower())
        # [0개 응답 전량 삭제 차단 가드]: 방장 PC 재기동/드라이브 재연결 중 일시적으로 0개 목록이 왔을 때
        # 팀원 PC의 모든 공유 파일이 한꺼번에 사라지는 사고를 원천 차단 (실제 마지막 파일 삭제는 Tombstone으로 처리)
        if auth_low_set:
            now_sec = time.time()
            cur_entries, _, _ = _scan_work_vault(vault_dir, set(), include_hidden=True)
            for cur_full_p, cur_rel_p, cur_st in cur_entries:
                if cur_rel_p.lower() in auth_low_set:
                    continue
                if (now_sec - float(cur_st.st_mtime)) < 12.0:
                    continue
                if detect_file_lock_owner(cur_full_p):
                    continue
                if _move_to_recycle_bin_safe(cur_full_p):
                    removed_rel_set.add(cur_rel_p)
                    removed_by_tombstone += 1

    synced = 0
    skipped = 0
    for item in incoming:
        if not isinstance(item, dict):
            continue
        rel_p = str(item.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
        b64_raw = str(item.get("base64Data") or item.get("inlineSyncBase64") or "").strip()
        remote_sha = str(item.get("sha256") or "").strip()
        remote_mtime = _parse_iso_mtime_sec(item.get("fileMtimeIso") or item.get("fileMtime"))
        uploader = str(item.get("uploaderNickname") or item.get("author") or "").strip()
        try:
            expected_size = int(item.get("byteSize") or item.get("size") or 0)
        except Exception:
            expected_size = 0
        if not rel_p or not b64_raw:
            skipped += 1
            continue
        tomb_entry = merged_tombstones.get(rel_p)
        if tomb_entry is not None:
            del_ts = _parse_iso_mtime_sec(tomb_entry.get("deletedAt") if isinstance(tomb_entry, dict) else "")
            if del_ts <= 0 or remote_mtime <= 0 or remote_mtime <= del_ts + 5.0:
                skipped += 1
                continue
            merged_tombstones.pop(rel_p, None)
            revived_rel_set.add(rel_p)

        target = _safe_resolve_inside_vault(vault_dir, rel_p)
        if target is None or target.suffix.lower() in _BLOCKED_EXEC_EXTS:
            skipped += 1
            continue

        if target.exists() and target.is_file():
            if detect_file_lock_owner(target):
                skipped += 1
                continue
            st = target.stat()
            if target.suffix.lower() in (".gsheet", ".gdoc", ".gslides"):
                local_meta_g = _extract_rich_preview_cached(target, st)
                if (
                    (remote_sha and str(local_meta_g.get("sha256") or "").lower() == remote_sha.lower())
                    or _is_google_drive_or_virtual_cloud_path(vault_dir)
                ):
                    if uploader and up_map.get(rel_p) != uploader:
                        up_map[rel_p] = uploader
                    added_rel_set.add(rel_p)
                    skipped += 1
                    continue
            is_valid_hex_sha = len(remote_sha) == 64 and all(c in "0123456789abcdefABCDEF" for c in remote_sha)
            if is_valid_hex_sha:
                local_meta = _extract_rich_preview_cached(target, st)
                if str(local_meta.get("sha256") or "").lower() == remote_sha.lower():
                    if uploader and up_map.get(rel_p) != uploader:
                        up_map[rel_p] = uploader
                    added_rel_set.add(rel_p)
                    skipped += 1
                    continue
            # 이미 동일 크기·동일 수정시각(±3초)으로 동기화된 파일은 재기록하지 않고 스킵 (주기 폴링 시 무한 +N건 누적 원천 차단)
            if expected_size > 0 and st.st_size == expected_size and remote_mtime > 0 and abs(st.st_mtime - remote_mtime) <= 3.0:
                if uploader and up_map.get(rel_p) != uploader:
                    up_map[rel_p] = uploader
                added_rel_set.add(rel_p)
                skipped += 1
                continue
            if not is_valid_hex_sha and b64_raw:
                try:
                    cand_b64 = b64_raw.split(",", 1)[1] if (b64_raw.startswith("data:") and "," in b64_raw) else b64_raw
                    cand_bytes = base64.b64decode(cand_b64)
                    if st.st_size == len(cand_bytes) and hashlib.sha256(target.read_bytes()).digest() == hashlib.sha256(cand_bytes).digest():
                        if uploader and up_map.get(rel_p) != uploader:
                            up_map[rel_p] = uploader
                        added_rel_set.add(rel_p)
                        skipped += 1
                        continue
                except Exception:
                    pass
            # [최신본 보호 가드]: 원격 수정시각을 알 수 없거나(0) 내 로컬 파일이 2초 이상 더 최신이면 덮어쓰지 않음!
            if remote_mtime <= 0 or st.st_mtime > remote_mtime + 2.0:
                skipped += 1
                continue

        if b64_raw.startswith("data:") and "," in b64_raw:
            b64_raw = b64_raw.split(",", 1)[1]
        if len(b64_raw) > (WORK_MAX_FILE_BYTES * 4) // 3 + 8:
            skipped += 1
            continue
        tmp_p = target.with_name(f".{target.name}.{secrets.token_hex(4)}.ghosti_sync_tmp")
        try:
            raw_bytes = base64.b64decode(b64_raw)
            is_gdoc_ext = target.suffix.lower() in (".gsheet", ".gdoc", ".gslides")
            is_valid_hex_sha = len(remote_sha) == 64 and all(c in "0123456789abcdefABCDEF" for c in remote_sha)
            if is_valid_hex_sha and not is_gdoc_ext:
                if hashlib.sha256(raw_bytes).hexdigest().lower() != remote_sha.lower():
                    skipped += 1
                    continue
            target.parent.mkdir(parents=True, exist_ok=True)
            tmp_p.write_bytes(raw_bytes)
            os.replace(tmp_p, target)
            if remote_mtime > 0:
                try:
                    os.utime(target, (remote_mtime, remote_mtime))
                except Exception:
                    pass
            if uploader:
                up_map[rel_p] = uploader
            added_rel_set.add(rel_p)
            synced += 1
        except Exception:
            skipped += 1
        finally:
            try:
                tmp_p.unlink(missing_ok=True)
            except Exception:
                pass

    # [4병렬 원격 바이너리 직통 다운로드 — Base64 우회 & 손상 이미지 SHA-256 자가 치유]:
    if peer_t_url and remote_catalog:
        dl_jobs: List[Tuple[str, Path, int, str, float, str]] = []
        handled_low = {r.lower() for r in added_rel_set}
        for cat_item in remote_catalog:
            if not isinstance(cat_item, dict):
                continue
            rel_p = str(cat_item.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
            if not rel_p or rel_p.lower() in handled_low:
                continue
            r_mtime = _parse_iso_mtime_sec(cat_item.get("fileMtimeIso") or cat_item.get("mtime"))
            r_sha = str(cat_item.get("sha256") or "").strip().lower()
            uploader = str(cat_item.get("uploaderNickname") or cat_item.get("author") or "").strip()
            try:
                r_size = int(cat_item.get("byteSize") or cat_item.get("size") or 0)
            except Exception:
                r_size = 0
            if r_size > WORK_MAX_FILE_BYTES:
                skipped += 1
                continue
            tomb_e = merged_tombstones.get(rel_p)
            if tomb_e is not None:
                del_ts = _parse_iso_mtime_sec(tomb_e.get("deletedAt") if isinstance(tomb_e, dict) else "")
                if del_ts <= 0 or r_mtime <= 0 or r_mtime <= del_ts + 5.0:
                    skipped += 1
                    continue
                merged_tombstones.pop(rel_p, None)
                revived_rel_set.add(rel_p)
            target = _safe_resolve_inside_vault(vault_dir, rel_p)
            if target is None or target.suffix.lower() in _BLOCKED_EXEC_EXTS:
                skipped += 1
                continue
            if target.exists() and target.is_file():
                if detect_file_lock_owner(target):
                    added_rel_set.add(rel_p)
                    skipped += 1
                    continue
                st = target.stat()
                is_gdoc = target.suffix.lower() in (".gsheet", ".gdoc", ".gslides")
                if len(r_sha) == 64 and all(c in "0123456789abcdef" for c in r_sha) and not is_gdoc:
                    loc_meta = _extract_rich_preview_cached(target, st)
                    if str(loc_meta.get("sha256") or "").lower() == r_sha:
                        if uploader and up_map.get(rel_p) != uploader:
                            up_map[rel_p] = uploader
                        added_rel_set.add(rel_p)
                        skipped += 1
                        continue
                elif is_gdoc:
                    loc_meta_g = _extract_rich_preview_cached(target, st)
                    if r_sha and str(loc_meta_g.get("sha256") or "").lower() == r_sha:
                        added_rel_set.add(rel_p)
                        skipped += 1
                        continue
                elif r_size > 0 and st.st_size == r_size and r_mtime > 0 and abs(st.st_mtime - r_mtime) <= 3.0:
                    added_rel_set.add(rel_p)
                    skipped += 1
                    continue
                if r_mtime > 0 and st.st_mtime > r_mtime + 2.0 and st.st_size > 0 and (r_size <= 0 or st.st_size == r_size):
                    added_rel_set.add(rel_p)
                    skipped += 1
                    continue
            dl_jobs.append((rel_p, target, r_size, r_sha, r_mtime, uploader))

        if dl_jobs:
            with ThreadPoolExecutor(max_workers=min(4, len(dl_jobs))) as pool:
                fut_map = {
                    pool.submit(
                        _download_and_verify_peer_work_file,
                        peer_t_url,
                        peer_t_key,
                        jb[0],
                        jb[1],
                        jb[2],
                        jb[3],
                        jb[4],
                    ): jb
                    for jb in dl_jobs
                }
                for fut in as_completed(fut_map):
                    jb = fut_map[fut]
                    try:
                        ok_dl = bool(fut.result())
                    except Exception:
                        ok_dl = False
                    if ok_dl:
                        if jb[5]:
                            up_map[jb[0]] = jb[5]
                        added_rel_set.add(jb[0])
                        synced += 1
                    else:
                        skipped += 1

    def _apply_pull(cur: Dict[str, Any]) -> None:
        cur["knownRelPaths"] = sorted((set(cur.get("knownRelPaths") or []) - removed_rel_set) | added_rel_set)
        cur["knownRelPathsVault"] = str(vault_dir)
        tombs_now = dict(cur.get("deletedTombstones") or {})
        tombs_now.update(merged_tombstones)
        for rel_ok in revived_rel_set:
            tombs_now.pop(rel_ok, None)
        cur["deletedTombstones"] = tombs_now
        if up_map != (cfg.get("uploaderByRelPath") or {}):
            cur_up = dict(cur.get("uploaderByRelPath") or {})
            cur_up.update(up_map)
            cur["uploaderByRelPath"] = cur_up

    if mirror_authoritative and is_managed_default_vault:
        try:
            vault_norm = os.path.normcase(os.path.abspath(str(vault_dir)))
            for root_d, subdirs, files_d in os.walk(str(vault_dir), topdown=False):
                if os.path.normcase(os.path.abspath(root_d)) == vault_norm:
                    continue
                if not files_d and not subdirs:
                    try:
                        os.rmdir(root_d)
                        removed_by_tombstone += 1
                    except OSError:
                        pass
        except Exception:
            pass

    _mutate_sdrive_config(_apply_pull)
    mounted_letter = _mounted_letter_for_vault(vault_dir)

    return {
        "ok": True,
        "mounted": bool(mounted_letter),
        "driveLetter": mounted_letter or WORK_DRIVE_PREFERRED,
        "targetDir": str(vault_dir),
        "syncedCount": synced,
        "removedByTombstoneCount": removed_by_tombstone,
        "skippedCount": skipped,
    }


def _is_allowed_signed_storage_url(url: str) -> bool:
    """서명 URL은 Supabase Storage(https://<project>.supabase.co/storage/...)만 허용 — 임의 내부망·외부 주소 호출(SSRF) 차단."""
    try:
        import urllib.parse as _up

        u = _up.urlparse(str(url or "").strip())
        host = (u.hostname or "").lower()
        return u.scheme == "https" and host.endswith(".supabase.co") and u.path.startswith("/storage/")
    except Exception:
        return False


def push_work_blob_to_signed_url(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """512KB 초과 ~ 50MB 대용량 업무 파일(XLSX/PDF/HWP/현장사진)을 브라우저 메모리 거치지 않고 서명 URL로 직접 전송합니다."""
    payload = data or {}
    rel_p = str(payload.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
    signed_url = str(payload.get("signedUploadUrl") or "").strip()
    if not rel_p or not _is_allowed_signed_storage_url(signed_url):
        return {"ok": False, "error": "INVALID_PUSH_BLOB_ARGS"}
    vault_dir = get_work_vault_dir(ensure_dirs=False)
    target = _safe_resolve_inside_vault(vault_dir, rel_p)
    if target is None or not target.is_file():
        return {"ok": False, "error": "FILE_NOT_FOUND"}
    if target.suffix.lower() in _BLOCKED_EXEC_EXTS:
        return {"ok": False, "error": "BLOCKED_EXECUTABLE_EXTENSION"}
    st = target.stat()
    if st.st_size > 50 * 1024 * 1024:
        return {"ok": False, "error": "EXCEEDS_50MB_LIMIT", "size": st.st_size}
    try:
        raw_bytes = target.read_bytes()
        req = urllib.request.Request(
            signed_url,
            data=raw_bytes,
            headers={"Content-Type": "application/octet-stream"},
            method="PUT",
        )
        with urllib.request.urlopen(req, timeout=45) as resp:
            ok_up = 200 <= resp.status < 300
        return {"ok": ok_up, "relPath": rel_p, "size": st.st_size}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def pull_work_blob_from_signed_url(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """원격 팀원/방장이 공유한 512KB 초과 대용량 업무 파일을 서명 URL에서 내 S:\\ 폴더로 직접 수신합니다."""
    payload = data or {}
    rel_p = str(payload.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
    signed_url = str(payload.get("signedDownloadUrl") or "").strip()
    remote_sha = str(payload.get("sha256") or "").strip()
    remote_mtime = _parse_iso_mtime_sec(payload.get("fileMtimeIso") or payload.get("fileMtime"))
    uploader = str(payload.get("uploaderNickname") or payload.get("author") or "").strip()

    if not rel_p or not _is_allowed_signed_storage_url(signed_url):
        return {"ok": False, "error": "INVALID_PULL_BLOB_ARGS"}
    vault_dir = get_work_vault_dir(ensure_dirs=True)
    mount_or_unmount_s_drive({"action": "mount", "openExplorer": False})
    target = _safe_resolve_inside_vault(vault_dir, rel_p)
    if target is None or target.suffix.lower() in _BLOCKED_EXEC_EXTS:
        return {"ok": False, "error": "BLOCKED_OR_INVALID_PATH"}

    cfg_pre = _load_sdrive_config()
    local_tombs_pre = dict(cfg_pre.get("deletedTombstones") or {})
    tomb_entry = local_tombs_pre.get(rel_p)
    if isinstance(tomb_entry, dict):
        del_ts = _parse_iso_mtime_sec(tomb_entry.get("deletedAt"))
        if del_ts <= 0 or remote_mtime <= 0 or remote_mtime <= del_ts + 5.0:
            return {"ok": True, "skippedByTombstone": True, "relPath": rel_p}

    if target.exists() and target.is_file():
        if detect_file_lock_owner(target):
            return {"ok": False, "error": "FILE_CURRENTLY_LOCKED_OPEN"}
        st = target.stat()
        if remote_sha:
            local_meta = _extract_rich_preview_cached(target, st)
            if local_meta.get("sha256") == remote_sha:
                return {"ok": True, "alreadySynced": True, "relPath": rel_p}
        if remote_mtime <= 0 or st.st_mtime > remote_mtime + 2.0:
            return {"ok": True, "skippedNewerLocal": True, "relPath": rel_p}

    try:
        req = urllib.request.Request(signed_url, method="GET")
        with urllib.request.urlopen(req, timeout=45) as resp:
            raw_bytes = resp.read(WORK_MAX_FILE_BYTES + 1)
        if len(raw_bytes) > WORK_MAX_FILE_BYTES:
            return {"ok": False, "error": "EXCEEDS_50MB_LIMIT"}
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp_p = target.with_name(f".{target.name}.ghosti_sync_tmp")
        tmp_p.write_bytes(raw_bytes)
        os.replace(tmp_p, target)
        if remote_mtime > 0:
            try:
                os.utime(target, (remote_mtime, remote_mtime))
            except Exception:
                pass
        def _apply_blob(cur: Dict[str, Any]) -> None:
            cur["knownRelPaths"] = sorted(set(cur.get("knownRelPaths") or []) | {rel_p})
            if uploader:
                up_map = dict(cur.get("uploaderByRelPath") or {})
                up_map[rel_p] = uploader
                cur["uploaderByRelPath"] = up_map

        _mutate_sdrive_config(_apply_blob)
        return {"ok": True, "relPath": rel_p, "size": len(raw_bytes)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def delete_or_apply_tombstones(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """로컬 S:\\ 업무 파일을 OS 휴지통으로 안전 이동시키고 knownRelPaths 제거 + 영구 Tombstone 원장을 기록해 새로고침/동기화 역류(부활)를 100% 차단합니다."""
    payload = data or {}
    rel_p = str(payload.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
    actor = str(payload.get("actorNickname") or os.environ.get("USERNAME") or "팀원").strip()
    deleted_at = str(payload.get("deletedAt") or "").strip() or _iso_utc()
    if not rel_p:
        return {"ok": False, "error": "EMPTY_REL_PATH"}
    req_room_id = str(payload.get("workRoom") or payload.get("roomId") or "").strip() or None
    vault_dir = get_work_vault_dir(ensure_dirs=False, room_id=req_room_id)
    target = _safe_resolve_inside_vault(vault_dir, rel_p)
    if target is None:
        return {"ok": False, "error": "INVALID_REL_PATH"}
    if target.exists() and detect_file_lock_owner(target):
        return {"ok": False, "error": "FILE_CURRENTLY_LOCKED_OPEN"}

    ok_del = _move_to_recycle_bin_safe(target) if target.exists() else True
    if not ok_del:
        # 휴지통 이동 실패 → 파일은 그대로 두고(영구삭제 금지) Tombstone도 남기지 않음
        return {
            "ok": False,
            "error": "RECYCLE_BIN_MOVE_FAILED",
            "relPath": rel_p,
            "message": "휴지통으로 옮기지 못해 파일을 그대로 두었어요.",
        }

    def _apply_delete(cur: Dict[str, Any]) -> None:
        known = set(cur.get("knownRelPaths") or [])
        known.discard(rel_p)
        cur["knownRelPaths"] = sorted(known)
        tombs = dict(cur.get("deletedTombstones") or {})
        tombs[rel_p] = {"deletedAt": deleted_at, "deletedBy": actor}
        cur["deletedTombstones"] = tombs

    local_tombs = dict(_mutate_sdrive_config(_apply_delete).get("deletedTombstones") or {})
    return {"ok": True, "relPath": rel_p, "deletedAt": deleted_at, "localDeletedTombstones": local_tombs}


def _restore_from_windows_recycle_bin(target: Path, rel_p: str = "") -> bool:
    """Windows OS [휴지통]($Recycle.Bin) $I/$R 메타 매칭으로 원래 경로(및 가상드라이브 C:\\ 브리지 경유) 파일을 안전하게 복원합니다."""
    if os.name != "nt" or not target.drive:
        return False
    try:
        import struct

        drives_to_scan: List[str] = []
        t_drv = target.drive.upper()
        if t_drv:
            drives_to_scan.append(t_drv)
        if "C:" not in drives_to_scan:
            drives_to_scan.append("C:")

        want_norm = os.path.normcase(os.path.abspath(str(target)))
        want_rel_lower = (rel_p or "").strip().replace("\\", "/").lstrip("/").lower()
        bridge_root = _get_recycle_bridge_root()
        bridge_root_norm = os.path.normcase(os.path.abspath(str(bridge_root)))
        bridge_manifest: Dict[str, Any] = {}
        try:
            mf_path = bridge_root / "_manifest.json"
            if mf_path.is_file():
                loaded_mf = json.loads(mf_path.read_text(encoding="utf-8"))
                if isinstance(loaded_mf, dict):
                    bridge_manifest = loaded_mf
        except Exception:
            bridge_manifest = {}

        candidates: List[Tuple[int, int, Path, Path]] = []
        for drv in drives_to_scan:
            rb_root = Path(f"{drv}\\$Recycle.Bin")
            if not rb_root.is_dir():
                continue
            for sid_dir in rb_root.iterdir():
                try:
                    if not sid_dir.is_dir():
                        continue
                    for i_file in sid_dir.glob("$I*"):
                        try:
                            raw = i_file.read_bytes()[:2048]
                            if len(raw) < 28:
                                continue
                            ver, _sz, del_ft = struct.unpack_from("<QQQ", raw, 0)
                            if ver == 2:
                                char_cnt = struct.unpack_from("<I", raw, 24)[0]
                                orig_str = raw[28 : min(len(raw), 28 + char_cnt * 2)].decode("utf-16-le", errors="ignore").rstrip("\x00").strip()
                            elif ver == 1:
                                orig_str = raw[24:544].decode("utf-16-le", errors="ignore").split("\x00", 1)[0].strip()
                            else:
                                continue
                            if not orig_str:
                                continue
                            orig_norm = os.path.normcase(os.path.abspath(orig_str))
                            match_priority = 0
                            if orig_norm == want_norm:
                                match_priority = 3
                            elif orig_norm.startswith(bridge_root_norm + os.sep):
                                orig_p = Path(orig_str)
                                if orig_p.name.lower() == target.name.lower():
                                    tok = orig_p.parent.name
                                    mf_entry = bridge_manifest.get(tok) if isinstance(bridge_manifest.get(tok), dict) else None
                                    mf_rel = str((mf_entry or {}).get("relPath") or "").strip().replace("\\", "/").lstrip("/").lower()
                                    if want_rel_lower and mf_rel and mf_rel == want_rel_lower:
                                        match_priority = 2
                                    elif not want_rel_lower or not mf_rel:
                                        match_priority = 1
                            if match_priority <= 0:
                                continue
                            r_file = i_file.with_name("$R" + i_file.name[2:])
                            if r_file.is_file():
                                candidates.append((match_priority, int(del_ft), r_file, i_file))
                        except OSError:
                            continue
                except OSError:
                    continue
        if not candidates:
            return False
        candidates.sort(key=lambda x: (x[0], x[1]), reverse=True)
        _prio, _ft, best_r, best_i = candidates[0]
        target.parent.mkdir(parents=True, exist_ok=True)
        copied_ok = False
        try:
            shutil.copy2(str(best_r), str(target))
            copied_ok = target.is_file()
        except OSError:
            pass
        if not copied_ok:
            try:
                target.write_bytes(best_r.read_bytes())
                copied_ok = target.is_file()
            except OSError:
                copied_ok = False
        if not copied_ok:
            return False
        best_r.unlink(missing_ok=True)
        best_i.unlink(missing_ok=True)
        return True
    except Exception:
        return False


def restore_deleted_work_file(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """[↩️ 1초 실행 취소(Undo)] 방장 PC 로컬 및 직통 터널을 통해 삭제된 파일을 OS 휴지통·임시 금고에서 용량 무관 100% 실물 파일로 복원하고 Tombstone을 즉시 해제합니다."""
    payload = data or {}
    rel_p = str(payload.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
    if not rel_p:
        return {"ok": False, "error": "EMPTY_REL_PATH"}
    req_room_id = str(payload.get("workRoom") or payload.get("roomId") or "").strip() or None
    vault_dir = get_work_vault_dir(ensure_dirs=True, room_id=req_room_id)
    target = _safe_resolve_inside_vault(vault_dir, rel_p)
    if target is None or target.suffix.lower() in _BLOCKED_EXEC_EXTS:
        return {"ok": False, "error": "INVALID_REL_PATH"}
    if target.exists() and detect_file_lock_owner(target):
        return {"ok": False, "error": "FILE_CURRENTLY_LOCKED_OPEN"}

    restored_real_file = target.is_file()
    if not restored_real_file and _restore_from_windows_recycle_bin(target, rel_p):
        restored_real_file = True

    undo_vault = _get_merlin_appdata_dir() / "work_undo_vault"
    if not restored_real_file and undo_vault.is_dir():
        norm_key = hashlib.sha256(os.path.normcase(os.path.abspath(str(target))).encode("utf-8")).hexdigest()[:16] + "_" + target.name
        legacy_key = hashlib.sha256(str(target).encode("utf-8")).hexdigest()[:16] + "_" + target.name
        undo_source = undo_vault / norm_key
        if not undo_source.is_file():
            undo_source = undo_vault / legacy_key
        if not undo_source.is_file():
            matches = sorted(
                [c for c in undo_vault.glob(f"*_{target.name}") if c.is_file()],
                key=lambda p: p.stat().st_mtime,
                reverse=True,
            )
            if matches:
                undo_source = matches[0]
        if undo_source.is_file():
            tmp_r = target.with_name(f".{target.name}.ghosti_restore_tmp")
            try:
                target.parent.mkdir(parents=True, exist_ok=True)
                try:
                    shutil.copy2(str(undo_source), str(tmp_r))
                    os.replace(str(tmp_r), str(target))
                except OSError:
                    try:
                        tmp_r.unlink(missing_ok=True)
                    except OSError:
                        pass
                    try:
                        shutil.copy2(str(undo_source), str(target))
                    except OSError:
                        target.write_bytes(undo_source.read_bytes())
                if target.is_file():
                    undo_source.unlink(missing_ok=True)
                    restored_real_file = True
            except Exception:
                try:
                    tmp_r.unlink(missing_ok=True)
                except OSError:
                    pass

    if not restored_real_file:
        return {
            "ok": False,
            "relPath": rel_p,
            "restoredRealFile": False,
            "message": "복원할 원본 파일을 찾지 못했습니다. 윈도우 [휴지통]을 확인해 주세요.",
        }

    now_sec = time.time()
    try:
        os.utime(str(target), (now_sec, now_sec))
    except OSError:
        pass

    def _apply_restore(cur: Dict[str, Any]) -> None:
        known = set(cur.get("knownRelPaths") or [])
        known.add(rel_p)
        cur["knownRelPaths"] = sorted(known)
        tombs = dict(cur.get("deletedTombstones") or {})
        for k_rm in [k for k in tombs if k.lower() == rel_p.lower()]:
            tombs.pop(k_rm, None)
        cur["deletedTombstones"] = tombs

    local_tombs = dict(_mutate_sdrive_config(_apply_restore).get("deletedTombstones") or {})
    return {
        "ok": True,
        "relPath": rel_p,
        "restoredRealFile": True,
        "localDeletedTombstones": local_tombs,
        "message": f"'{target.name}' 파일이 100% 정상 복원되었습니다.",
    }


def toggle_hide_work_file(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    payload = data or {}
    rel_p = str(payload.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
    if not rel_p:
        return {"ok": False, "error": "EMPTY_REL_PATH"}
    state = {"hidden": False}

    def _apply_hide(cur: Dict[str, Any]) -> None:
        cur_list = list(cur.get("hiddenRelPaths") or [])
        if rel_p in cur_list:
            cur["hiddenRelPaths"] = [x for x in cur_list if x != rel_p]
            state["hidden"] = False
        else:
            cur_list.append(rel_p)
            cur["hiddenRelPaths"] = cur_list
            state["hidden"] = True

    _mutate_sdrive_config(_apply_hide)
    return {"ok": True, "relPath": rel_p, "hidden": state["hidden"]}


def resolve_work_download_file(params: Dict[str, Any] | None = None) -> Tuple[Optional[Path], str, int]:
    qp = params or {}
    rel_p = str(qp.get("relPath") or qp.get("p") or "").strip()
    req_room_id = str(qp.get("workRoom") or qp.get("roomId") or "").strip() or None
    vault_dir = get_work_vault_dir(ensure_dirs=False, room_id=req_room_id)
    target = _safe_resolve_inside_vault(vault_dir, rel_p)
    if target is None or not target.is_file():
        return None, "application/octet-stream", 404
    mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
    return target, mime, 200


# ─────────────────────────────────────────────────────────────────────────────
# [상시 아웃바운드 HTTPS 직통 터널 (특허 제2호 Stage 2 — 방화벽·LTE 0초 통과 & 서버 파일 저장 0 Byte)]
# 24시간 켜두는 회사 방장 PC의 PC 엔진이 안에서 밖으로(Outbound 443) 암호화 터널을 미리 열어두어
# 외부 팀원이 대기시간 0초로 S:\에 직결되며, 모든 외부 요청은 방 전용 256-bit 접근 키(X-Ghosti-Work-Key)로 검증합니다.
# ─────────────────────────────────────────────────────────────────────────────
_TUNNEL_LOCK = threading.RLock()
_TUNNEL_STATE: Dict[str, Any] = {
    "proc": None,
    "url": "",
    "provider": "",
    "status": "idle",  # idle | downloading_binary | starting | connected | error | stopped
    "error": "",
    "startedAt": "",
    "startingMono": 0.0,
    "cfCooldownUntilMono": 0.0,
    "lastBridgeNotifyMono": 0.0,
    "lastBridgeNotifiedUrl": "",
}
_CLOUDFLARED_RELEASE_URL = (
    "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
)
_OUTBOUND_TUNNEL_URL_RE = re.compile(
    r"(https://(?:[a-z0-9-]+\.trycloudflare\.com|(?:os\.sundreamer\.app|merlinfamilyos\.onrender\.com)/api/p2p-pipe/p_[a-f0-9]{28}))",
    re.IGNORECASE,
)
_TRYCLOUDFLARE_URL_RE = _OUTBOUND_TUNNEL_URL_RE
_MERLINHUB_PIPE_ENDPOINTS: Tuple[Tuple[str, int, str], ...] = (
    ("os.sundreamer.app", 443, "https://os.sundreamer.app/api/p2p-pipe"),
    ("merlinfamilyos.onrender.com", 443, "https://merlinfamilyos.onrender.com/api/p2p-pipe"),
)


def _get_or_create_p2p_pipe_credentials() -> Tuple[str, str]:
    """자기검증(Self-Authenticating) 256-bit 파이프 비밀키(secret)와 PC 고유 파이프 ID(p_<28자hex>)를 생성·영속화합니다."""
    cfg = _load_sdrive_config()
    secret = str(cfg.get("p2pPipeSecret") or "").strip().lower()
    if not re.fullmatch(r"[a-f0-9]{64}", secret):
        secret = secrets.token_hex(32)
    pipe_id = "p_" + hashlib.sha256(secret.encode("utf-8")).hexdigest()[:28]
    if cfg.get("p2pPipeSecret") != secret or cfg.get("p2pPipeId") != pipe_id:
        _save_sdrive_config({"p2pPipeSecret": secret, "p2pPipeId": pipe_id})
    return pipe_id, secret


class _MerlinRamPipeHandle:
    """subprocess.Popen 호환 핸들(.poll / .terminate / .kill / .wait) —
    _TUNNEL_STATE['proc']에 단일 인터페이스로 등록되어 상태 조회·워치독·종료가 100% 일관되게 동작합니다."""

    def __init__(self, sock: socket.socket, stop_ev: threading.Event) -> None:
        self._sock = sock
        self._stop_ev = stop_ev
        self.pid = 0

    def poll(self) -> Optional[int]:
        return 0 if self._stop_ev.is_set() else None

    def terminate(self) -> None:
        self._stop_ev.set()
        try:
            self._sock.shutdown(socket.SHUT_RDWR)
        except Exception:
            pass
        try:
            self._sock.close()
        except Exception:
            pass

    def kill(self) -> None:
        self.terminate()

    def wait(self, timeout: float = 1.0) -> int:
        self._stop_ev.wait(timeout=max(0.05, timeout))
        return 0


def _ws_xor_mask(data: bytes, mask4: bytes) -> bytes:
    """RFC 6455 클라이언트 마스킹/언마스킹 — C 레벨 정수 XOR 연산으로 64KB 청크를 0.03ms에 처리합니다."""
    n = len(data)
    if n == 0:
        return b""
    pad = (mask4 * ((n // 4) + 1))[:n]
    return (int.from_bytes(data, "big") ^ int.from_bytes(pad, "big")).to_bytes(n, "big")


def get_or_create_work_access_key(rotate: bool = False) -> str:
    cfg = _load_sdrive_config()
    cur_key = str(cfg.get("workRoomAccessKey") or "").strip()
    if cur_key and len(cur_key) >= 24 and not rotate:
        return cur_key
    new_key = secrets.token_urlsafe(24)
    _save_sdrive_config({"workRoomAccessKey": new_key})
    return new_key


def rotate_work_access_key(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """팀원 추방 시 서버가 회전한 새 256-bit hostAccessKey를 방장 PC 로컬 데몬에 0.01초 즉시 동기화합니다."""
    payload = data or {}
    explicit_key = str(payload.get("accessKey") or payload.get("rotatedHostAccessKey") or "").strip()
    if len(explicit_key) >= 24:
        _save_sdrive_config({"workRoomAccessKey": explicit_key})
        final_key = explicit_key
    else:
        final_key = get_or_create_work_access_key(rotate=True)
    return {"ok": True, "accessKey": final_key}


def verify_tunnel_access_key(provided_key: Optional[str], is_external_tunnel_req: bool) -> bool:
    """외부 터널(*.trycloudflare.com / CF-Connecting-IP) 경유 요청은 반드시 방 전용 비밀 키가 일치해야만 통과합니다."""
    if not is_external_tunnel_req:
        return True
    expected = get_or_create_work_access_key(rotate=False)
    cand = str(provided_key or "").strip()
    if not cand or not expected:
        return False
    try:
        return hmac.compare_digest(cand.encode("utf-8"), expected.encode("utf-8"))
    except Exception:
        return False


def _find_local_cloudflared_binary_only() -> Optional[Path]:
    """Z-코어 기본 내장(bundled) 및 PC 설치 cloudflared.exe를 0ms 즉시 조회합니다."""
    bundled_candidates: List[Path] = []
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        bundled_candidates.append(Path(meipass) / "bin" / "cloudflared.exe")
    try:
        exe_dir = Path(sys.executable).resolve().parent
        bundled_candidates.append(exe_dir / "_internal" / "bin" / "cloudflared.exe")
        bundled_candidates.append(exe_dir / "bin" / "cloudflared.exe")
    except Exception:
        pass
    try:
        bundled_candidates.append(Path(__file__).resolve().parent.parent / "bin" / "cloudflared.exe")
    except Exception:
        pass
    bundled_candidates.append(_get_merlin_appdata_dir() / "bin" / "cloudflared.exe")
    for cand in bundled_candidates:
        try:
            if cand.is_file() and cand.stat().st_size > 5 * 1024 * 1024:
                return cand
        except Exception:
            continue
    which_p = shutil.which("cloudflared")
    if which_p:
        return Path(which_p)
    return None


def _find_or_download_cloudflared_binary() -> Optional[Path]:
    bin_dir = _get_merlin_appdata_dir() / "bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    local_bin = bin_dir / "cloudflared.exe"
    if local_bin.is_file() and local_bin.stat().st_size > 5 * 1024 * 1024:
        return local_bin
    which_p = shutil.which("cloudflared")
    if which_p:
        return Path(which_p)
    if os.name != "nt" or os.environ.get("GHOSTI_DISABLE_TUNNEL_DOWNLOAD") == "1":
        return None
    with _TUNNEL_LOCK:
        if _TUNNEL_STATE.get("status") not in ("connected", "starting"):
            _TUNNEL_STATE["status"] = "downloading_binary"
    tmp_bin = bin_dir / f"cloudflared_{os.getpid()}.tmp"
    try:
        req = urllib.request.Request(
            _CLOUDFLARED_RELEASE_URL,
            headers={"User-Agent": "MerlinZCore/2.7.1"},
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = resp.read()
        if len(data) > 5 * 1024 * 1024:
            tmp_bin.write_bytes(data)
            os.replace(tmp_bin, local_bin)
            return local_bin
    except Exception as exc:
        with _TUNNEL_LOCK:
            _TUNNEL_STATE["status"] = "error"
            _TUNNEL_STATE["error"] = f"TUNNEL_BINARY_DOWNLOAD_FAILED: {exc}"
    finally:
        try:
            tmp_bin.unlink(missing_ok=True)
        except Exception:
            pass
    return None


def stop_outbound_work_tunnel() -> Dict[str, Any]:
    with _TUNNEL_LOCK:
        proc = _TUNNEL_STATE.get("proc")
        _TUNNEL_STATE["proc"] = None
        _TUNNEL_STATE["url"] = ""
        _TUNNEL_STATE["provider"] = ""
        _TUNNEL_STATE["allowDeviceSync"] = False
        _TUNNEL_STATE["status"] = "stopped"
    if proc is not None:
        try:
            proc.terminate()
            proc.wait(timeout=3)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
    _save_sdrive_config({"lastTunnelUrl": ""})
    return {"ok": True, "status": "stopped", "tunnelUrl": ""}


atexit.register(lambda: stop_outbound_work_tunnel())


def get_outbound_work_tunnel_status() -> Dict[str, Any]:
    cfg = _load_sdrive_config()
    access_key = get_or_create_work_access_key(rotate=False)
    active_owner = str(cfg.get("activeAccountEmail") or "").strip().lower()
    now_mono = time.monotonic()
    with _TUNNEL_LOCK:
        proc = _TUNNEL_STATE.get("proc")
        alive = proc is not None and (proc.poll() is None)
        url = str(_TUNNEL_STATE.get("url") or "") if alive else ""
        provider = str(_TUNNEL_STATE.get("provider") or "") if alive else ""
        status = str(_TUNNEL_STATE.get("status") or "idle")
        starting_mono = float(_TUNNEL_STATE.get("startingMono") or 0.0)
        in_startup_grace = status in ("starting", "downloading_binary") and (now_mono - starting_mono) < 22.0
        if not alive and status in ("connected", "starting") and not in_startup_grace:
            status = "stopped"
            _TUNNEL_STATE["status"] = status
            _TUNNEL_STATE["url"] = ""
            _TUNNEL_STATE["provider"] = ""
        err = str(_TUNNEL_STATE.get("error") or "")
    return {
        "ok": True,
        "status": status,
        "alive": alive,
        "tunnelUrl": url,
        "provider": provider,
        "accessKey": access_key,
        "error": err,
        "isWorkHost": bool(cfg.get("isWorkHost")),
        "workEntitlementLocked": bool(cfg.get("workEntitlementLocked", True)),
        "activeOwnerEmail": active_owner if not bool(cfg.get("workEntitlementLocked", True)) else "",
        "nightPowerSaveEnabled": bool(cfg.get("nightPowerSaveEnabled")),
    }


def _cleanup_orphan_cloudflared_processes(keep_pid: int = 0) -> None:
    """이전 Z-코어 세션에서 종료되지 않고 남은 고아 cloudflared.exe 등 외부 터널 프로세스를 정리해 중복 누수를 원천 차단합니다."""
    if os.name != "nt":
        return
    try:
        ps_cmd = (
            f"$kp={int(keep_pid or 0)}; "
            "Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe' or Name='ssh.exe'\" -ErrorAction SilentlyContinue | "
            "Where-Object { $_.ProcessId -ne $kp -and $_.CommandLine -like '*127.0.0.1:5199*' } | "
            "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
        )
        subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_cmd],
            capture_output=True,
            timeout=3.0,
            creationflags=_CREATE_NO_WINDOW,
        )
    except Exception:
        pass


_TUNNEL_WATCHDOG: Dict[str, Any] = {"thread": None}
_SERVER_BRIDGE_ENDPOINTS = (
    "https://ghosti.sundreamer.app/.netlify/functions/hub-supabase-bridge",
    "https://ghosti-app.netlify.app/.netlify/functions/hub-supabase-bridge",
)


def _probe_external_tunnel_url_alive(tunnel_url: str, access_key: str = "", timeout_sec: float = 2.8) -> bool:
    """방장 PC 외부 터널 URL(*.trycloudflare.com / os.sundreamer.app 무저장 RAM 파이프)이 실제로 HTTP 200 응답을 반환하는지 자가 진단합니다."""
    clean_url = str(tunnel_url or "").strip().rstrip("/")
    if not clean_url or not _OUTBOUND_TUNNEL_URL_RE.fullmatch(clean_url):
        return False
    key = str(access_key or "").strip() or get_or_create_work_access_key(rotate=False)
    try:
        req = urllib.request.Request(
            f"{clean_url}/__work/locks",
            method="GET",
            headers={
                "X-Ghosti-Work-Key": key,
                "User-Agent": "MerlinZCoreTunnelProbe/2.15",
                "Cache-Control": "no-cache",
            },
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            if resp.status != 200:
                return False
            raw = resp.read().decode("utf-8", errors="ignore")
            parsed = json.loads(raw or "{}")
            return bool(parsed.get("ok"))
    except Exception:
        return False


def _notify_server_bridge_tunnel_url(
    tunnel_url: str = "",
    verify_edge_warmup: bool = False,
    extra_tombstones: Optional[Dict[str, Any]] = None,
    sync_signal_kind: str = "",
) -> bool:
    """방장 PC의 Z-코어가 새 아웃바운드 터널 주소 또는 탐색기 S:\\ 직접 삭제·추가 변경을 감지한 즉시,
    브라우저 창 닫힘 여부와 무관하게 서버 중매 상태(p2p_state_v2.json) 및 실시간 동기화 신호에 즉시 전파합니다."""
    clean_url = str(tunnel_url or "").strip().rstrip("/")
    if not clean_url:
        with _TUNNEL_LOCK:
            clean_url = str(_TUNNEL_STATE.get("url") or "").strip().rstrip("/")
        if not clean_url:
            clean_url = str(_load_sdrive_config().get("lastTunnelUrl") or "").strip().rstrip("/")
    if clean_url and not _OUTBOUND_TUNNEL_URL_RE.fullmatch(clean_url):
        clean_url = ""
    if not clean_url and not extra_tombstones and not sync_signal_kind:
        return False
    if verify_edge_warmup and clean_url:
        for _ in range(5):
            with _TUNNEL_LOCK:
                cur_active_u = str(_TUNNEL_STATE.get("url") or "").strip().rstrip("/")
            if cur_active_u and cur_active_u != clean_url:
                return False
            try:
                req_h = urllib.request.Request(
                    f"{clean_url}/health",
                    method="GET",
                    headers={"User-Agent": "MerlinZCoreEdgeWarmup/2.15", "Cache-Control": "no-cache"},
                )
                with urllib.request.urlopen(req_h, timeout=2.5) as resp_h:
                    if 200 <= resp_h.status < 300:
                        break
            except Exception:
                time.sleep(0.75)
    cfg = _load_sdrive_config()
    if cfg.get("workEntitlementLocked") is True or not cfg.get("isWorkHost"):
        return False
    host_email = str(cfg.get("activeAccountEmail") or "").strip().lower()
    room_id = str(cfg.get("activeWorkRoomId") or "").strip()
    if not room_id and host_email and "@" in host_email:
        room_id = f"room_{hashlib.sha256(f'{host_email}:work'.encode('utf-8')).hexdigest()[:16]}"
    access_key = get_or_create_work_access_key(rotate=False)
    if not room_id or not host_email or len(access_key) < 24:
        return False
    req_obj: Dict[str, Any] = {
        "action": "work_refresh_tunnel_by_key",
        "roomId": room_id,
        "hostEmail": host_email,
        "accessKey": access_key,
        "tunnelUrl": clean_url,
        "masterServerName": str(cfg.get("masterServerName") or "").strip()[:48],
        "backupServers": list(cfg.get("backupServers") or [])[:2],
    }
    if extra_tombstones:
        req_obj["deletedTombstones"] = extra_tombstones
    if sync_signal_kind:
        req_obj["syncSignalKind"] = sync_signal_kind
    payload_bytes = json.dumps(req_obj, ensure_ascii=False).encode("utf-8")
    for endpoint in _SERVER_BRIDGE_ENDPOINTS:
        try:
            req = urllib.request.Request(
                endpoint,
                data=payload_bytes,
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "Origin": "https://sundreamer.app",
                    "User-Agent": "MerlinZCoreWorkTunnel/2.14",
                },
            )
            with urllib.request.urlopen(req, timeout=6.0) as resp:
                body_raw = resp.read().decode("utf-8", errors="ignore")
                parsed = json.loads(body_raw or "{}")
                if resp.status == 200 and parsed.get("ok"):
                    srv_key = str(parsed.get("accessKey") or "").strip()
                    if len(srv_key) >= 24 and srv_key != access_key:
                        _save_sdrive_config({"workRoomAccessKey": srv_key})
                    with _TUNNEL_LOCK:
                        _TUNNEL_STATE["lastBridgeNotifyMono"] = time.monotonic()
                        _TUNNEL_STATE["lastBridgeNotifiedUrl"] = clean_url
                    return True
        except Exception:
            continue
    return False


_LAST_PEER_BRIDGE_RESOLVE_MONO = 0.0


def _resolve_peer_tunnel_url_from_server_bridge(
    cfg: Optional[Dict[str, Any]] = None, force: bool = False
) -> Tuple[str, str]:
    """팀원 PC 데몬이 웹 브라우저 종료 상태에서도 방장 터널 회전(502) 시 최신 터널 주소를 무인으로 재조회합니다."""
    global _LAST_PEER_BRIDGE_RESOLVE_MONO
    now_m = time.monotonic()
    if not force and (now_m - _LAST_PEER_BRIDGE_RESOLVE_MONO) < 5.0:
        c0 = cfg if cfg is not None else _load_sdrive_config()
        return (
            str(c0.get("peerTunnelUrl") or "").strip().rstrip("/"),
            str(c0.get("peerTunnelAccessKey") or "").strip(),
        )
    _LAST_PEER_BRIDGE_RESOLVE_MONO = now_m
    c = cfg if cfg is not None else _load_sdrive_config()
    if c.get("workEntitlementLocked") is True or bool(c.get("isWorkHost")):
        return "", ""
    room_id = str(c.get("activeWorkRoomId") or "").strip()
    member_email = str(c.get("activeAccountEmail") or "").strip().lower()
    p_key = str(c.get("peerTunnelAccessKey") or "").strip()
    if not room_id or not member_email or len(p_key) < 24:
        return (
            str(c.get("peerTunnelUrl") or "").strip().rstrip("/"),
            p_key,
        )
    payload_bytes = json.dumps(
        {
            "action": "work_resolve_tunnel_by_key",
            "roomId": room_id,
            "memberEmail": member_email,
            "accessKey": p_key,
        },
        ensure_ascii=False,
    ).encode("utf-8")
    for endpoint in _SERVER_BRIDGE_ENDPOINTS:
        try:
            req = urllib.request.Request(
                endpoint,
                data=payload_bytes,
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "Origin": "https://sundreamer.app",
                    "User-Agent": "MerlinZCorePeerSync/2.14",
                },
            )
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                parsed = json.loads(resp.read().decode("utf-8", errors="ignore") or "{}")
                if resp.status == 200 and parsed.get("ok"):
                    new_url = str(parsed.get("tunnelUrl") or "").strip().rstrip("/")
                    new_key = str(parsed.get("accessKey") or p_key).strip()
                    srv_tombs = parsed.get("deletedTombstones")
                    if new_url and _OUTBOUND_TUNNEL_URL_RE.fullmatch(new_url):
                        def _save_resolved(cur: Dict[str, Any]) -> None:
                            cur["peerTunnelUrl"] = new_url
                            if new_key:
                                cur["peerTunnelAccessKey"] = new_key
                            if isinstance(srv_tombs, dict) and srv_tombs:
                                t_cur = dict(cur.get("deletedTombstones") or {})
                                for tk, tv in srv_tombs.items():
                                    clean_tk = str(tk or "").strip().replace("\\", "/").lstrip("/")
                                    if clean_tk:
                                        t_cur[clean_tk] = tv
                                cur["deletedTombstones"] = t_cur

                        _mutate_sdrive_config(_save_resolved)
                        return new_url, new_key
        except Exception:
            continue
    return (
        str(c.get("peerTunnelUrl") or "").strip().rstrip("/"),
        p_key,
    )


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


def _forward_piped_http_request(
    req_id_b: bytes,
    meta: Dict[str, Any],
    body_bytes: bytes,
    abort_ev: threading.Event,
    ws_host: str,
    send_pipe_frame_fn: Callable[[int, bytes, Optional[Dict[str, Any]], bytes], None],
    req_sem: threading.Semaphore,
    active_aborts: Dict[bytes, threading.Event],
    aborts_lock: threading.Lock,
) -> None:
    """MerlinHub 무저장(RAM) WebSocket 파이프로 수신된 단일 HTTP 요청을 로컬 Z-Core(127.0.0.1:5199)로 전달하고,
    응답 청크(최대 64KB)를 디스크 저장 0 Byte로 즉시 역스트리밍합니다."""
    res_started = False
    conn: Optional[http.client.HTTPConnection] = None
    try:
        with req_sem:
            if abort_ev.is_set():
                return
            method = str(meta.get("method") or "GET").strip().upper() or "GET"
            raw_path = str(meta.get("path") or "/").strip() or "/"
            if not raw_path.startswith("/"):
                raw_path = "/" + raw_path
            in_headers = meta.get("headers") if isinstance(meta.get("headers"), dict) else {}
            fwd_headers: Dict[str, str] = {}
            xff_val = "p2p-pipe"
            for hk, hv in in_headers.items():
                if hv is None:
                    continue
                low_k = str(hk).strip().lower()
                if not low_k or low_k in _HOP_BY_HOP_HEADERS or low_k in ("host", "content-length"):
                    continue
                if low_k == "x-forwarded-for":
                    xff_val = str(hv).strip() or "p2p-pipe"
                    continue
                fwd_headers[str(hk).strip()] = str(hv)
            fwd_headers["Host"] = ws_host
            fwd_headers["X-Forwarded-For"] = xff_val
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
            send_pipe_frame_fn(4, req_id_b, {"status": int(resp.status), "headers": out_headers}, b"")
            res_started = True
            while not abort_ev.is_set():
                chunk = resp.read(131072)
                if not chunk:
                    break
                send_pipe_frame_fn(5, req_id_b, None, chunk)
            if not abort_ev.is_set():
                send_pipe_frame_fn(6, req_id_b, None, b"")
    except Exception as exc:
        if not res_started and not abort_ev.is_set():
            try:
                err_raw = json.dumps(
                    {"ok": False, "error": f"LOCAL_ZCORE_PIPE_ERROR: {exc}"},
                    ensure_ascii=False,
                ).encode("utf-8")
                send_pipe_frame_fn(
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
                send_pipe_frame_fn(5, req_id_b, None, err_raw)
                send_pipe_frame_fn(6, req_id_b, None, b"")
            except Exception:
                pass
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
        with aborts_lock:
            active_aborts.pop(req_id_b, None)


def _run_merlinhub_ram_pipe_single_session(
    ws_host: str,
    ws_port: int,
    public_base_url: str,
    use_tls: bool = True,
    ws_path_prefix: str = "/api/p2p-pipe-ws",
) -> Tuple[bool, str]:
    """단일 MerlinHub 엔드포인트와 RFC 6455 바이너리 WebSocket 스트림 파이프를 수립하고 멀티플렉싱 루프를 수행합니다.
    반환값: (ever_connected, last_error_str)"""
    pipe_id, secret = _get_or_create_p2p_pipe_credentials()
    public_url = f"{public_base_url.rstrip('/')}/{pipe_id}"
    stop_ev = threading.Event()
    send_lock = threading.Lock()
    raw_sock: Optional[socket.socket] = None
    ws_sock: Optional[socket.socket] = None
    handle: Optional[_MerlinRamPipeHandle] = None
    try:
        raw_sock = socket.create_connection((ws_host, ws_port), timeout=10.0)
        try:
            raw_sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            raw_sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1048576)
            raw_sock.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 1048576)
        except Exception:
            pass
        if use_tls:
            ssl_ctx = ssl.create_default_context()
            ws_sock = ssl_ctx.wrap_socket(raw_sock, server_hostname=ws_host)
        else:
            ws_sock = raw_sock
        ws_sock.settimeout(12.0)

        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        expected_accept = base64.b64encode(
            hashlib.sha1((ws_key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()
        ).decode("ascii")
        host_hdr_val = ws_host if ws_port in (80, 443) else f"{ws_host}:{ws_port}"
        upgrade_req = (
            f"GET {ws_path_prefix}?pipeId={pipe_id}&secret={secret} HTTP/1.1\r\n"
            f"Host: {host_hdr_val}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {ws_key}\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "Origin: https://sundreamer.app\r\n"
            "User-Agent: MerlinZCoreRamPipe/2.15\r\n"
            "\r\n"
        ).encode("ascii")
        ws_sock.sendall(upgrade_req)

        hdr_buf = bytearray()
        while b"\r\n\r\n" not in hdr_buf:
            chunk_h = ws_sock.recv(4096)
            if not chunk_h:
                return False, "PIPE_HANDSHAKE_EOF"
            hdr_buf.extend(chunk_h)
            if len(hdr_buf) > 32768:
                return False, "PIPE_HANDSHAKE_HEADER_OVERFLOW"

        sep_idx = hdr_buf.index(b"\r\n\r\n")
        raw_hdr_text = bytes(hdr_buf[:sep_idx]).decode("iso-8859-1", errors="replace")
        recv_buf = bytearray(hdr_buf[sep_idx + 4 :])
        lines_h = raw_hdr_text.split("\r\n")
        status_line = lines_h[0] if lines_h else ""
        if " 101 " not in status_line and not status_line.endswith(" 101"):
            return False, f"PIPE_UPGRADE_REJECTED:{status_line[:80]}"
        accept_val = ""
        for lh in lines_h[1:]:
            if ":" in lh:
                hk, hv = lh.split(":", 1)
                if hk.strip().lower() == "sec-websocket-accept":
                    accept_val = hv.strip()
                    break
        if accept_val and accept_val != expected_accept:
            return False, "PIPE_INVALID_ACCEPT_KEY"

        ws_sock.settimeout(35.0)
        handle = _MerlinRamPipeHandle(ws_sock, stop_ev)
        with _TUNNEL_LOCK:
            prev_url = str(_TUNNEL_STATE.get("url") or "")
            _TUNNEL_STATE["proc"] = handle
            _TUNNEL_STATE["url"] = public_url
            _TUNNEL_STATE["provider"] = "merlinhub_ram_pipe"
            _TUNNEL_STATE["status"] = "connected"
            _TUNNEL_STATE["error"] = ""
            _TUNNEL_STATE["startedAt"] = _iso_utc()
            _TUNNEL_STATE["startingMono"] = time.monotonic()
        _save_sdrive_config({"lastTunnelUrl": public_url, "lastTunnelProvider": "merlinhub_ram_pipe"})
        if public_url != prev_url or True:
            threading.Thread(
                target=_notify_server_bridge_tunnel_url,
                args=(public_url, True),
                daemon=True,
            ).start()

        sock_ref = ws_sock

        def _send_ws_frame(opcode: int, payload: bytes) -> None:
            if stop_ev.is_set():
                return
            plen = len(payload)
            b0 = 0x80 | (opcode & 0x0F)
            if plen < 126:
                hdr_b = struct.pack("!BB", b0, 0x80 | plen)
            elif plen <= 65535:
                hdr_b = struct.pack("!BBH", b0, 0x80 | 126, plen)
            else:
                hdr_b = struct.pack("!BBQ", b0, 0x80 | 127, plen)
            mask4 = os.urandom(4)
            masked_b = _ws_xor_mask(payload, mask4)
            with send_lock:
                sock_ref.sendall(hdr_b + mask4 + masked_b)

        def _send_pipe_frame(
            frame_type: int,
            req_id_bytes: bytes,
            meta_obj: Optional[Dict[str, Any]],
            chunk_bytes: bytes = b"",
        ) -> None:
            req16 = req_id_bytes[:16].ljust(16, b"0")
            meta_b = json.dumps(meta_obj, ensure_ascii=False).encode("utf-8") if meta_obj is not None else b""
            frame_body = struct.pack("!B16sI", frame_type, req16, len(meta_b)) + meta_b + chunk_bytes
            _send_ws_frame(0x2, frame_body)

        last_rx_state = [time.monotonic()]

        def _heartbeat_worker() -> None:
            while not stop_ev.wait(22.0):
                if (time.monotonic() - last_rx_state[0]) > 70.0:
                    handle.terminate()
                    break
                try:
                    _send_pipe_frame(9, b"0000000000000000", None, b"")
                    _send_ws_frame(0x9, b"hb")
                except Exception:
                    handle.terminate()
                    break

        threading.Thread(target=_heartbeat_worker, name="ghosti-ram-pipe-hb", daemon=True).start()

        req_sem = threading.Semaphore(12)
        inflight: Dict[bytes, Dict[str, Any]] = {}
        active_aborts: Dict[bytes, threading.Event] = {}
        aborts_lock = threading.Lock()
        frag_opcode = 0
        frag_chunks: List[bytes] = []

        while not stop_ev.is_set():
            while True:
                blen = len(recv_buf)
                if blen < 2:
                    break
                b0 = recv_buf[0]
                b1 = recv_buf[1]
                fin = bool(b0 & 0x80)
                opcode = b0 & 0x0F
                masked = bool(b1 & 0x80)
                plen = b1 & 0x7F
                off = 2
                if plen == 126:
                    if blen < off + 2:
                        break
                    plen = struct.unpack_from("!H", recv_buf, off)[0]
                    off += 2
                elif plen == 127:
                    if blen < off + 8:
                        break
                    plen = struct.unpack_from("!Q", recv_buf, off)[0]
                    off += 8
                if plen > 64 * 1024 * 1024:
                    raise RuntimeError("WS_FRAME_EXCEEDS_64MB")
                mask4_in = b""
                if masked:
                    if blen < off + 4:
                        break
                    mask4_in = bytes(recv_buf[off : off + 4])
                    off += 4
                if blen < off + plen:
                    break
                frame_data = bytes(recv_buf[off : off + plen])
                del recv_buf[: off + plen]
                if masked:
                    frame_data = _ws_xor_mask(frame_data, mask4_in)
                last_rx_state[0] = time.monotonic()

                if opcode == 0x8:  # Close
                    stop_ev.set()
                    break
                if opcode == 0x9:  # Ping -> Pong
                    _send_ws_frame(0xA, frame_data[:125])
                    continue
                if opcode == 0xA:  # Pong
                    continue

                complete_msg: Optional[bytes] = None
                msg_opcode = 0
                if opcode in (0x1, 0x2):
                    if fin:
                        msg_opcode = opcode
                        complete_msg = frame_data
                    else:
                        frag_opcode = opcode
                        frag_chunks = [frame_data]
                elif opcode == 0x0 and frag_opcode:
                    frag_chunks.append(frame_data)
                    if fin:
                        msg_opcode = frag_opcode
                        complete_msg = b"".join(frag_chunks)
                        frag_opcode = 0
                        frag_chunks = []

                if complete_msg is None or msg_opcode != 0x2 or len(complete_msg) < 21:
                    continue

                f_type, r_id_b, m_len = struct.unpack_from("!B16sI", complete_msg, 0)
                if 21 + m_len > len(complete_msg):
                    continue
                m_raw = complete_msg[21 : 21 + m_len]
                c_payload = complete_msg[21 + m_len :]

                if f_type == 9:  # HEARTBEAT
                    continue
                if f_type == 1:  # REQ_START
                    now_ri = time.monotonic()
                    if len(inflight) >= 32:
                        stale_keys = [k for k, v in inflight.items() if (now_ri - float(v["t0"])) > 50.0]
                        for sk in stale_keys:
                            inflight.pop(sk, None)
                    try:
                        meta_parsed = json.loads(m_raw.decode("utf-8", errors="replace") or "{}")
                    except Exception:
                        meta_parsed = {}
                    inflight[r_id_b] = {
                        "meta": meta_parsed if isinstance(meta_parsed, dict) else {},
                        "buf": bytearray(c_payload),
                        "abort": threading.Event(),
                        "t0": now_ri,
                    }
                elif f_type == 2:  # REQ_BODY_CHUNK
                    ent = inflight.get(r_id_b)
                    if ent is not None:
                        buf_cur: bytearray = ent["buf"]
                        if len(buf_cur) + len(c_payload) > 60 * 1024 * 1024:
                            inflight.pop(r_id_b, None)
                            err_413 = b'{"ok":false,"error":"EXCEEDS_50MB_LIMIT"}'
                            _send_pipe_frame(
                                4,
                                r_id_b,
                                {
                                    "status": 413,
                                    "headers": {
                                        "Content-Type": "application/json; charset=utf-8",
                                        "Content-Length": str(len(err_413)),
                                    },
                                },
                                b"",
                            )
                            _send_pipe_frame(5, r_id_b, None, err_413)
                            _send_pipe_frame(6, r_id_b, None, b"")
                        else:
                            buf_cur.extend(c_payload)
                elif f_type == 3:  # REQ_END
                    ent = inflight.pop(r_id_b, None)
                    if ent is not None:
                        if c_payload:
                            ent["buf"].extend(c_payload)
                        ab_ev: threading.Event = ent["abort"]
                        with aborts_lock:
                            active_aborts[r_id_b] = ab_ev
                        threading.Thread(
                            target=_forward_piped_http_request,
                            args=(
                                r_id_b,
                                ent["meta"],
                                bytes(ent["buf"]),
                                ab_ev,
                                ws_host,
                                _send_pipe_frame,
                                req_sem,
                                active_aborts,
                                aborts_lock,
                            ),
                            daemon=True,
                        ).start()
                elif f_type == 8:  # REQ_ABORT
                    ent_ab = inflight.pop(r_id_b, None)
                    if ent_ab is not None:
                        ent_ab["abort"].set()
                    with aborts_lock:
                        act_ab = active_aborts.pop(r_id_b, None)
                    if act_ab is not None:
                        act_ab.set()

            if stop_ev.is_set():
                break
            try:
                net_chunk = ws_sock.recv(65536)
            except socket.timeout:
                if (time.monotonic() - last_rx_state[0]) > 70.0:
                    break
                try:
                    _send_ws_frame(0x9, b"hb")
                except Exception:
                    break
                continue
            if not net_chunk:
                break
            recv_buf.extend(net_chunk)

        return True, ""
    except Exception as exc:
        return (handle is not None), str(exc)
    finally:
        stop_ev.set()
        if handle is not None:
            handle.terminate()
        elif ws_sock is not None:
            try:
                ws_sock.close()
            except Exception:
                pass
        elif raw_sock is not None:
            try:
                raw_sock.close()
            except Exception:
                pass


def _run_merlinhub_ram_pipe_and_stream() -> Tuple[bool, str]:
    """사내 공유 공인 IP 등으로 cloudflared HTTP 429 발생 시,
    기존 보유 상시 서버(os.sundreamer.app)의 무저장(RAM, 디스크 저장 0 Byte) WebSocket 스트림 파이프로 0.3초 내 자동 직결합니다."""
    test_override = (
        os.environ.get("GHOSTI_P2P_PIPE_TEST_ENDPOINT", "").strip()
        if os.environ.get("GHOSTI_HEADLESS_TEST") == "1"
        else ""
    )
    if test_override and "|" in test_override:
        ws_u_str, pub_base = test_override.split("|", 1)
        import urllib.parse as _up_t

        u_t = _up_t.urlparse(ws_u_str)
        return _run_merlinhub_ram_pipe_single_session(
            u_t.hostname or "127.0.0.1",
            int(u_t.port or (443 if u_t.scheme == "wss" else 80)),
            pub_base,
            use_tls=(u_t.scheme == "wss"),
            ws_path_prefix=u_t.path or "/api/p2p-pipe-ws",
        )

    ever_ok = False
    last_err = "MERLINHUB_PIPE_UNAVAILABLE"
    for ws_host, ws_port, pub_base in _MERLINHUB_PIPE_ENDPOINTS:
        ok_sess, err_sess = _run_merlinhub_ram_pipe_single_session(ws_host, ws_port, pub_base, use_tls=True)
        if ok_sess:
            ever_ok = True
            break
        if err_sess:
            last_err = err_sess
    return ever_ok, last_err


def _tunnel_watchdog_loop() -> None:
    import time as _time

    first_pass = True
    consecutive_probe_failures = 0
    last_probe_mono = 0.0
    while True:
        _time.sleep(3.5 if first_pass else 8.0)
        first_pass = False
        try:
            cfg = _load_sdrive_config()
            with _TUNNEL_LOCK:
                allow_dev_sync = bool(_TUNNEL_STATE.get("allowDeviceSync"))
            if not allow_dev_sync and (cfg.get("workEntitlementLocked") is True or not cfg.get("isWorkHost")):
                continue
            now_m = _time.monotonic()
            need_start = False
            need_repush_url = ""
            probe_url = ""
            with _TUNNEL_LOCK:
                proc = _TUNNEL_STATE.get("proc")
                alive = proc is not None and (proc.poll() is None)
                status = str(_TUNNEL_STATE.get("status") or "idle")
                cur_url = str(_TUNNEL_STATE.get("url") or "")
                starting_m = float(_TUNNEL_STATE.get("startingMono") or 0.0)
                last_push_m = float(_TUNNEL_STATE.get("lastBridgeNotifyMono") or 0.0)
                last_push_url = str(_TUNNEL_STATE.get("lastBridgeNotifiedUrl") or "")
                if not alive:
                    if status not in ("starting", "downloading_binary") or (now_m - starting_m) > 22.0:
                        _TUNNEL_STATE["status"] = "stopped"
                        _TUNNEL_STATE["url"] = ""
                        need_start = True
                elif cur_url:
                    if cur_url != last_push_url or (now_m - last_push_m) >= 8.0:
                        need_repush_url = cur_url
                    if (now_m - last_probe_mono) >= 24.0:
                        probe_url = cur_url
                        last_probe_mono = now_m
            if probe_url and not need_start:
                if _probe_external_tunnel_url_alive(probe_url):
                    consecutive_probe_failures = 0
                else:
                    consecutive_probe_failures += 1
                    if consecutive_probe_failures >= 2 or not _probe_external_tunnel_url_alive(probe_url, timeout_sec=3.0):
                        consecutive_probe_failures = 0
                        stop_outbound_work_tunnel()
                        need_start = True
                        need_repush_url = ""
            if need_start:
                ensure_outbound_work_tunnel({"allowDeviceSync": allow_dev_sync})
            elif need_repush_url:
                _notify_server_bridge_tunnel_url(need_repush_url)
        except Exception:
            pass


def _ensure_tunnel_watchdog_started() -> None:
    th = _TUNNEL_WATCHDOG.get("thread")
    if th is None or not th.is_alive():
        th = threading.Thread(target=_tunnel_watchdog_loop, name="ghosti-work-tunnel-watchdog", daemon=True)
        _TUNNEL_WATCHDOG["thread"] = th
        th.start()


def ensure_outbound_work_tunnel(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """방장 PC 또는 3. 사진 공유 · 4. 내 기기 통합(allowDeviceSync=True) PC에서 상시 아웃바운드 HTTPS 직통 터널을 기동합니다.
    - 1순위: Cloudflare QuickTunnel (cloudflared.exe -> *.trycloudflare.com, 대용량 50MB+ P2P 직통)
    - 2순위(자동 무중단 폴백): 사무실 공유 공인 IP 다중 기동 등으로 trycloudflare HTTP 429 레이트리밋 발생 시,
      os.sundreamer.app 무저장(RAM, 서버 디스크·DB 저장 0 Byte) WebSocket 스트림 파이프로 0.3초 내 즉시 자동 전환합니다."""
    payload = data or {}
    allow_device_sync = bool(payload.get("allowDeviceSync"))
    wait_seconds = max(0.0, min(15.0, float(payload.get("waitSeconds") or 0.0)))
    verify_alive = bool(payload.get("verifyAlive"))
    req_room_id = str(payload.get("roomId") or "").strip()
    req_master_name = str(payload.get("masterServerName") or "").strip()[:48]
    req_backups = payload.get("backupServers")
    cfg_patch: Dict[str, Any] = {}
    if req_room_id.startswith("room_"):
        cfg_patch["activeWorkRoomId"] = req_room_id
    if req_master_name:
        cfg_patch["masterServerName"] = req_master_name
    if isinstance(req_backups, list):
        cfg_patch["backupServers"] = req_backups[:2]
    if cfg_patch:
        _save_sdrive_config(cfg_patch)
    cfg = _load_sdrive_config()
    if allow_device_sync:
        with _TUNNEL_LOCK:
            _TUNNEL_STATE["allowDeviceSync"] = True
    with _TUNNEL_LOCK:
        effective_allow_sync = allow_device_sync or bool(_TUNNEL_STATE.get("allowDeviceSync"))
    if not effective_allow_sync and (cfg.get("workEntitlementLocked") is True or not bool(cfg.get("isWorkHost"))):
        stop_outbound_work_tunnel()
        return {
            "ok": False,
            "error": "WORK_SUBSCRIPTION_LOCKED" if cfg.get("workEntitlementLocked") is True else "WORK_HOST_ONLY_TUNNEL",
            "status": "locked" if cfg.get("workEntitlementLocked") is True else "member_client_only",
            "tunnelUrl": "",
        }

    _ensure_tunnel_watchdog_started()

    if verify_alive:
        with _TUNNEL_LOCK:
            proc_chk = _TUNNEL_STATE.get("proc")
            url_chk = str(_TUNNEL_STATE.get("url") or "")
            alive_chk = proc_chk is not None and (proc_chk.poll() is None)
        if alive_chk and url_chk and not _probe_external_tunnel_url_alive(url_chk, timeout_sec=2.6):
            stop_outbound_work_tunnel()
            if effective_allow_sync:
                with _TUNNEL_LOCK:
                    _TUNNEL_STATE["allowDeviceSync"] = True

    now_mono = time.monotonic()
    already_running = False
    with _TUNNEL_LOCK:
        proc_existing = _TUNNEL_STATE.get("proc")
        alive_existing = proc_existing is not None and (proc_existing.poll() is None)
        cur_status = str(_TUNNEL_STATE.get("status") or "idle")
        cur_url = str(_TUNNEL_STATE.get("url") or "")
        starting_mono = float(_TUNNEL_STATE.get("startingMono") or 0.0)
        if (alive_existing and cur_url) or (
            cur_status in ("starting", "downloading_binary") and (now_mono - starting_mono) < 22.0
        ):
            already_running = True
        else:
            # 동시 요청 경합(Race Condition) 및 get_outbound_work_tunnel_status 조기 stopped 오판 원천 차단!
            _TUNNEL_STATE["status"] = "starting"
            _TUNNEL_STATE["startingMono"] = now_mono
            _TUNNEL_STATE["error"] = ""
    if already_running:
        return get_outbound_work_tunnel_status()

    def _run_tunnel_cmd_and_stream(cmd_args: List[str], provider_tag: str) -> Tuple[bool, bool]:
        """터널 프로세스를 실행하고 URL 발급 시 connected 전환 및 서버 즉시 통보를 수행합니다.
        반환값: (ever_connected, hit_rate_limit_429)"""
        ever_connected = False
        hit_429 = False
        proc = subprocess.Popen(
            cmd_args,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="ignore",
            creationflags=_CREATE_NO_WINDOW,
        )
        with _TUNNEL_LOCK:
            _TUNNEL_STATE["proc"] = proc
            _TUNNEL_STATE["startedAt"] = _iso_utc()
            _TUNNEL_STATE["startingMono"] = time.monotonic()
        assert proc.stdout is not None
        for line in proc.stdout:
            low_line = (line or "").lower()
            if "status 429" in low_line or "429 too many requests" in low_line or "provisioning failed" in low_line:
                hit_429 = True
            m = _OUTBOUND_TUNNEL_URL_RE.search(line or "")
            if m:
                found_url = m.group(1).rstrip("/")
                ever_connected = True
                with _TUNNEL_LOCK:
                    prev_url = str(_TUNNEL_STATE.get("url") or "")
                    _TUNNEL_STATE["url"] = found_url
                    _TUNNEL_STATE["provider"] = provider_tag
                    _TUNNEL_STATE["status"] = "connected"
                    _TUNNEL_STATE["error"] = ""
                if found_url != prev_url:
                    _save_sdrive_config({"lastTunnelUrl": found_url, "lastTunnelProvider": provider_tag})
                    threading.Thread(
                        target=_notify_server_bridge_tunnel_url,
                        args=(found_url, True),
                        daemon=True,
                    ).start()
        try:
            proc.wait(timeout=1.5)
        except Exception:
            pass
        return ever_connected, hit_429

    def _spawn_worker() -> None:
        _cleanup_orphan_cloudflared_processes(keep_pid=0)
        ever_ok = False
        with _TUNNEL_LOCK:
            cf_cooldown_until = float(_TUNNEL_STATE.get("cfCooldownUntilMono") or 0.0)

        # 1순위(주력 정공법): Z-코어 기본 내장 cloudflared.exe(*.trycloudflare.com) — 대용량(50MB+) 사진·파일 POST 무제한 & 0초 대기!
        if os.environ.get("GHOSTI_FORCE_RAM_PIPE") != "1" and time.monotonic() >= cf_cooldown_until:
            bin_p = _find_local_cloudflared_binary_only() or _find_or_download_cloudflared_binary()
            if bin_p is not None:
                try:
                    ever_ok, hit_429 = _run_tunnel_cmd_and_stream(
                        [
                            str(bin_p),
                            "tunnel",
                            "--url",
                            "http://127.0.0.1:5199",
                            "--no-autoupdate",
                        ],
                        "cloudflare",
                    )
                    if hit_429 or not ever_ok:
                        with _TUNNEL_LOCK:
                            _TUNNEL_STATE["cfCooldownUntilMono"] = time.monotonic() + (900.0 if hit_429 else 180.0)
                except Exception as exc:
                    with _TUNNEL_LOCK:
                        _TUNNEL_STATE["error"] = str(exc)

        # 2순위(무저장 RAM 파이프 정공법): 사무실 다중 PC 공유 공인 IP HTTP 429 차단 시
        # os.sundreamer.app 무저장(RAM, 디스크 저장 0 Byte) WebSocket 스트림 파이프로 즉시 자동 연결!
        if not ever_ok:
            try:
                with _TUNNEL_LOCK:
                    _TUNNEL_STATE["status"] = "starting"
                    _TUNNEL_STATE["startingMono"] = time.monotonic()
                ever_ok, pipe_err = _run_merlinhub_ram_pipe_and_stream()
                if not ever_ok:
                    with _TUNNEL_LOCK:
                        _TUNNEL_STATE["status"] = "error"
                        _TUNNEL_STATE["error"] = f"RAM_PIPE_FALLBACK_FAILED: {pipe_err}"
            except Exception as exc:
                with _TUNNEL_LOCK:
                    _TUNNEL_STATE["status"] = "error"
                    _TUNNEL_STATE["error"] = f"RAM_PIPE_FALLBACK_FAILED: {exc}"

        # 프로세스/파이프 종료 시 상태 정리 -> 워치독이 자동 재기동
        with _TUNNEL_LOCK:
            proc_cur = _TUNNEL_STATE.get("proc")
            if proc_cur is None or proc_cur.poll() is not None:
                _TUNNEL_STATE["proc"] = None
                _TUNNEL_STATE["url"] = ""
                _TUNNEL_STATE["provider"] = ""
                if _TUNNEL_STATE.get("status") != "error":
                    _TUNNEL_STATE["status"] = "stopped"

    threading.Thread(target=_spawn_worker, name="ghosti-work-outbound-tunnel", daemon=True).start()
    if wait_seconds > 0.0:
        deadline = time.monotonic() + wait_seconds
        while time.monotonic() < deadline:
            st_now = get_outbound_work_tunnel_status()
            if st_now.get("tunnelUrl"):
                return st_now
            if st_now.get("status") == "error":
                break
            time.sleep(0.35)
    return get_outbound_work_tunnel_status()


# ─────────────────────────────────────────────────────────────────────────────
# [🌙 야간·퇴근 초절전 모드] (모니터 지연 절전 OFF + 전용 상주 스레드 본체 수면 방지)
# ─────────────────────────────────────────────────────────────────────────────
_NIGHT_POWER_LOCK = threading.Lock()
_NIGHT_POWER_STOP_EVT = threading.Event()
_NIGHT_POWER_THREAD: Optional[threading.Thread] = None


def _ensure_night_power_keepalive_thread(enable: bool) -> bool:
    """SetThreadExecutionState는 호출 스레드 종료 시 OS가 자동 해제하므로
    전용 상주 스레드에서 유지해야 밤새 본체가 절대 절전되지 않습니다."""
    global _NIGHT_POWER_THREAD
    if os.name != "nt":
        return False
    ES_CONTINUOUS = 0x80000000
    ES_SYSTEM_REQUIRED = 0x00000001
    ES_AWAYMODE_REQUIRED = 0x00000040
    with _NIGHT_POWER_LOCK:
        if not enable:
            _NIGHT_POWER_STOP_EVT.set()
            return True
        if _NIGHT_POWER_THREAD and _NIGHT_POWER_THREAD.is_alive():
            return True
        _NIGHT_POWER_STOP_EVT.clear()

        def _keepalive_loop() -> None:
            k32 = ctypes.windll.kernel32
            flags = ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_AWAYMODE_REQUIRED
            try:
                while not _NIGHT_POWER_STOP_EVT.is_set():
                    try:
                        k32.SetThreadExecutionState(ctypes.c_uint(flags))
                    except Exception:
                        pass
                    _NIGHT_POWER_STOP_EVT.wait(30.0)
            finally:
                try:
                    k32.SetThreadExecutionState(ctypes.c_uint(ES_CONTINUOUS))
                except Exception:
                    pass

        t = threading.Thread(target=_keepalive_loop, name="GhostiNightPowerKeepalive", daemon=True)
        t.start()
        _NIGHT_POWER_THREAD = t
        return True


def _schedule_delayed_monitor_off(delay_sec: float = 2.0) -> None:
    """버튼 클릭 직후 마우스 릴리즈/미세 흔들림/브라우저 리페인트로 모니터가 다시 켜지는 현상을
    원천 차단하기 위해 2.0초 지연 후 백그라운드에서 SC_MONITORPOWER(2)를 발사합니다."""
    def _worker() -> None:
        try:
            time.sleep(max(0.5, delay_sec))
            if _NIGHT_POWER_STOP_EVT.is_set():
                return
            # HWND_BROADCAST(0xFFFF), WM_SYSCOMMAND(0x0112), SC_MONITORPOWER(0xF170), 2(모니터 전원 OFF)
            ctypes.windll.user32.PostMessageW(0xFFFF, 0x0112, 0xF170, 2)
        except Exception:
            pass

    threading.Thread(target=_worker, name="GhostiDelayedMonitorOff", daemon=True).start()


def set_night_power_save_mode(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    payload = data or {}
    enable = bool(payload.get("enabled", True))
    turn_off_monitor = bool(payload.get("turnOffMonitor", enable))

    applied_exec_state = False
    monitor_turned_off = False
    if os.name == "nt":
        applied_exec_state = _ensure_night_power_keepalive_thread(enable)
        if enable and turn_off_monitor and os.environ.get("GHOSTI_HEADLESS_TEST") != "1":
            _schedule_delayed_monitor_off(2.0)
            monitor_turned_off = True

    _save_sdrive_config({
        "nightPowerSaveEnabled": enable,
        "nightPowerSaveUpdatedAt": _iso_utc(),
    })
    return {
        "ok": True,
        "enabled": enable,
        "appliedExecutionState": applied_exec_state,
        "monitorTurnedOff": monitor_turned_off,
        "message": (
            "🌙 2초 뒤 모니터가 꺼집니다. 마우스에서 손을 떼고 퇴근하세요. (본체와 S: 드라이브 직통 연결 24시간 유지)"
            if enable
            else "☀️ 야간·퇴근 초절전 모드를 해제하고 일반 전원 모드로 돌아왔습니다."
        ),
    }


# ─────────────────────────────────────────────────────────────────────────────
# [🛡️ 백업 PC (예비 서버 1·2호)] — 단방향 자동 백업 미러링 + 최근 5버전 타임머신 + <10GB 용량 부족 우회 + 1클릭 수동 방장 승격
# ─────────────────────────────────────────────────────────────────────────────
WORK_BACKUP_LOW_DISK_BYTES = 10 * 1024 * 1024 * 1024  # 10GB 미만 시 사전 경고 및 2호 경로 자동 우회
MAX_BACKUP_VERSIONS_PER_FILE = 5


def _probe_backup_free_bytes(target_dir: Path, simulated_override: Optional[int] = None) -> int:
    if simulated_override is not None and simulated_override >= 0:
        return int(simulated_override)
    probe = target_dir
    while not probe.exists() and probe.parent != probe:
        probe = probe.parent
    try:
        return int(shutil.disk_usage(str(probe)).free)
    except Exception:
        return WORK_BACKUP_LOW_DISK_BYTES * 2


def _archive_backup_file_version(backup_root: Path, rel_p: str, src_file: Path) -> Optional[str]:
    """백업 시 업무 파일을 <backup_root>/_versions/<rel_dir>/<stem>__v<UTC시각><ext>로 스냅샷 보관하고,
    파일당 최신 5개 버전(MAX_BACKUP_VERSIONS_PER_FILE = 5)만 자동 유지합니다."""
    if not src_file.is_file():
        return None
    clean_rel = rel_p.replace("\\", "/").lstrip("/")
    if not clean_rel or clean_rel.startswith("_versions/"):
        return None
    try:
        versions_root = backup_root / "_versions"
        rel_obj = Path(clean_rel)
        parent_str = str(rel_obj.parent).replace("\\", "/")
        ver_parent = (
            _safe_resolve_inside_vault(versions_root, parent_str)
            if parent_str not in ("", ".")
            else versions_root
        )
        if ver_parent is None:
            return None
        ver_parent.mkdir(parents=True, exist_ok=True)
        stem, ext = rel_obj.stem, rel_obj.suffix
        existing = sorted(
            [
                f
                for f in ver_parent.iterdir()
                if f.is_file() and f.name.startswith(f"{stem}__v") and f.name.endswith(ext)
            ],
            key=lambda p: p.name,
            reverse=True,
        )
        src_st = src_file.stat()
        if existing:
            latest_f = existing[0]
            if latest_f.stat().st_size == src_st.st_size:
                if hashlib.sha256(latest_f.read_bytes()).digest() == hashlib.sha256(src_file.read_bytes()).digest():
                    return str(latest_f.relative_to(versions_root)).replace("\\", "/")

        stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S_%f")
        ver_file = ver_parent / f"{stem}__v{stamp}{ext}"
        shutil.copy2(str(src_file), str(ver_file))
        all_vers = sorted(
            [
                f
                for f in ver_parent.iterdir()
                if f.is_file() and f.name.startswith(f"{stem}__v") and f.name.endswith(ext)
            ],
            key=lambda p: p.name,
            reverse=True,
        )
        for old_v in all_vers[MAX_BACKUP_VERSIONS_PER_FILE:]:
            try:
                old_v.unlink(missing_ok=True)
            except OSError:
                pass
        return str(ver_file.relative_to(versions_root)).replace("\\", "/")
    except Exception:
        return None


def _list_backup_versions(backup_root: Path, filter_rel_path: str = "") -> List[Dict[str, Any]]:
    versions_root = backup_root / "_versions"
    if not versions_root.is_dir():
        return []
    clean_filter = filter_rel_path.strip().replace("\\", "/").lstrip("/").lower()
    items: List[Dict[str, Any]] = []
    for root_w, _dirs_w, files_w in os.walk(str(versions_root)):
        for fname in files_w:
            if "__v" not in fname:
                continue
            fp = Path(root_w) / fname
            try:
                ver_id = str(fp.relative_to(versions_root)).replace("\\", "/")
                stem_part, rest = fname.rsplit("__v", 1)
                dot_idx = rest.find(".")
                ext = rest[dot_idx:] if dot_idx >= 0 else ""
                stamp_raw = rest[:dot_idx] if dot_idx >= 0 else rest
                orig_name = f"{stem_part}{ext}"
                parent_rel = str(Path(ver_id).parent).replace("\\", "/")
                orig_rel = orig_name if parent_rel in ("", ".") else f"{parent_rel}/{orig_name}"
                if clean_filter and orig_rel.lower() != clean_filter:
                    continue
                st = fp.stat()
                saved_ts = st.st_mtime
                try:
                    if len(stamp_raw) >= 22 and "_" in stamp_raw[15:]:
                        dt = datetime.strptime(stamp_raw[:22], "%Y%m%d_%H%M%S_%f").replace(tzinfo=timezone.utc)
                    else:
                        dt = datetime.strptime(stamp_raw[:15], "%Y%m%d_%H%M%S").replace(tzinfo=timezone.utc)
                    saved_ts = dt.timestamp()
                except Exception:
                    pass
                items.append({
                    "versionId": ver_id,
                    "relPath": orig_rel,
                    "fileName": orig_name,
                    "savedAtIso": _iso_utc(saved_ts),
                    "savedAtFormatted": _format_mtime_ko(saved_ts),
                    "size": st.st_size,
                    "sizeFormatted": _format_size(st.st_size),
                })
            except Exception:
                continue
    items.sort(key=lambda x: (x["savedAtIso"], x["versionId"]), reverse=True)
    return items[:120]


def _is_allowed_outbound_work_tunnel_url(raw_url: str) -> bool:
    clean_s = str(raw_url or "").strip().rstrip("/")
    if not clean_s:
        return False
    if _OUTBOUND_TUNNEL_URL_RE.fullmatch(clean_s):
        return True
    try:
        import urllib.parse as _up

        u = _up.urlparse(clean_s)
        host = (u.hostname or "").lower()
        return u.scheme == "http" and host in ("127.0.0.1", "localhost")
    except Exception:
        return False


def _validate_backup_target_dir(raw_target: Any) -> Tuple[Optional[Path], str]:
    """백업 전용 경로 검증: 로컬·외장 드라이브 하위 폴더뿐만 아니라 사내 NAS 네트워크 공유 폴더(\\\\NAS\\공유\\백업)도 안전하게 허용합니다."""
    s = str(raw_target or "").strip()
    if not s:
        return None, "EMPTY_BACKUP_DIR"
    if (s.startswith("\\\\") or s.startswith("//")) and not s.upper().startswith("\\\\?\\"):
        norm_unc = s.replace("/", "\\").rstrip("\\")
        parts = [p for p in norm_unc.lstrip("\\").split("\\") if p]
        if len(parts) < 3 or ".." in parts:
            return None, "UNC_SHARE_SUBFOLDER_REQUIRED"
        if any(p.lower() in ("$recycle.bin", "system volume information", "admin$", "c$") for p in parts):
            return None, "SYSTEM_UNC_SHARE_NOT_ALLOWED"
        return Path("\\\\" + "\\".join(parts)), ""
    if os.environ.get("GHOSTI_HEADLESS_TEST") == "1":
        cand_test = Path(s)
        if cand_test.is_absolute() and len(cand_test.parts) >= 3:
            return _norm_vault_path(cand_test), ""
    return _validate_custom_work_target(s)


def manage_backup_server_nodes(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    payload = data or {}
    act = str(payload.get("subAction") or payload.get("action") or "get").strip().lower()
    cfg = _load_sdrive_config()
    default_master = str(cfg.get("masterServerName") or os.environ.get("COMPUTERNAME") or "사내 방장 PC (S:)")
    cur_nodes: List[Dict[str, Any]] = list(cfg.get("backupServers") or [])
    local_backup_dir_str = str(cfg.get("localBackupServerDir") or "").strip()
    secondary_backup_dir_str = str(cfg.get("secondaryBackupServerDir") or "").strip()

    if act == "save":
        new_master = str(payload.get("masterServerName") or default_master).strip()[:48] or default_master
        raw_nodes = payload.get("backupServers")
        clean_nodes: List[Dict[str, Any]] = []
        if isinstance(raw_nodes, list):
            for idx, item in enumerate(raw_nodes[:2]):  # 예비 서버 최대 2대 (1호·2호)
                if not isinstance(item, dict):
                    continue
                member_email = str(item.get("memberEmail") or "").strip().lower()[:120]
                label = str(item.get("label") or member_email.split("@")[0] or "").strip()[:48]
                if not label:
                    continue
                clean_nodes.append({
                    "id": str(item.get("id") or (f"backup-{member_email}" if member_email else f"backup-{idx + 1}")),
                    "slot": idx + 1,
                    "memberEmail": member_email,
                    "label": label,
                    "role": f"예비 서버 {idx + 1}호",
                    "status": str(item.get("status") or "단방향 자동 백업 미러링 대기"),
                    "freeGb": item.get("freeGb"),
                    "lowSpace": bool(item.get("lowSpace", False)),
                    "lastMirroredAt": str(item.get("lastMirroredAt") or ""),
                    "mirroredCount": int(item.get("mirroredCount") or 0),
                    "updatedAt": _iso_utc(),
                })
        patch: Dict[str, Any] = {
            "masterServerName": new_master,
            "backupServers": clean_nodes,
        }
        if "localBackupServerDir" in payload:
            raw_bdir = str(payload.get("localBackupServerDir") or "").strip()
            if raw_bdir:
                valid_b, reason = _validate_backup_target_dir(raw_bdir)
                if valid_b is None:
                    return {"ok": False, "error": "INVALID_BACKUP_DIR", "reason": reason}
                patch["localBackupServerDir"] = str(valid_b)
                local_backup_dir_str = str(valid_b)
            else:
                patch["localBackupServerDir"] = ""
                local_backup_dir_str = ""
        if "secondaryBackupServerDir" in payload:
            raw_sdir = str(payload.get("secondaryBackupServerDir") or "").strip()
            if raw_sdir:
                valid_s, reason_s = _validate_backup_target_dir(raw_sdir)
                if valid_s is None:
                    return {"ok": False, "error": "INVALID_SECONDARY_BACKUP_DIR", "reason": reason_s}
                patch["secondaryBackupServerDir"] = str(valid_s)
                secondary_backup_dir_str = str(valid_s)
            else:
                patch["secondaryBackupServerDir"] = ""
                secondary_backup_dir_str = ""
        _save_sdrive_config(patch)
        cur_nodes = clean_nodes
        default_master = new_master
        cfg = _load_sdrive_config()

    vault_dir = get_work_vault_dir(ensure_dirs=True)
    default_bdir = (
        Path(local_backup_dir_str)
        if local_backup_dir_str
        else (_get_merlin_appdata_dir() / "업무공유_예비서버_백업")
    )

    if act == "list-versions":
        active_bdir = Path(str(cfg.get("lastActiveBackupDir") or default_bdir))
        versions = _list_backup_versions(active_bdir, str(payload.get("relPath") or ""))
        if not versions and default_bdir.is_dir() and not _same_path(active_bdir, default_bdir):
            versions = _list_backup_versions(default_bdir, str(payload.get("relPath") or ""))
        return {"ok": True, "versions": versions, "backupDir": str(active_bdir)}

    if act == "restore-version":
        version_id = str(payload.get("versionId") or "").strip().replace("\\", "/").lstrip("/")
        if not version_id or ".." in version_id:
            return {"ok": False, "error": "INVALID_VERSION_ID"}
        active_bdir = Path(str(cfg.get("lastActiveBackupDir") or default_bdir))
        ver_file = _safe_resolve_inside_vault(active_bdir / "_versions", version_id)
        if (ver_file is None or not ver_file.is_file()) and default_bdir.is_dir():
            ver_file = _safe_resolve_inside_vault(default_bdir / "_versions", version_id)
            active_bdir = default_bdir
        if ver_file is None or not ver_file.is_file() or "__v" not in ver_file.name:
            return {"ok": False, "error": "VERSION_FILE_NOT_FOUND"}

        stem_part, rest = ver_file.name.rsplit("__v", 1)
        dot_idx = rest.find(".")
        ext = rest[dot_idx:] if dot_idx >= 0 else ""
        orig_name = f"{stem_part}{ext}"
        parent_rel = str(Path(version_id).parent).replace("\\", "/")
        orig_rel = orig_name if parent_rel in ("", ".") else f"{parent_rel}/{orig_name}"

        dest_vault_file = _safe_resolve_inside_vault(vault_dir, orig_rel)
        if dest_vault_file is None or dest_vault_file.suffix.lower() in _BLOCKED_EXEC_EXTS:
            return {"ok": False, "error": "INVALID_RESTORE_TARGET"}
        if dest_vault_file.exists() and detect_file_lock_owner(dest_vault_file):
            return {"ok": False, "error": "FILE_CURRENTLY_LOCKED_OPEN"}

        if dest_vault_file.is_file():
            _archive_backup_file_version(active_bdir, orig_rel, dest_vault_file)
        dest_vault_file.parent.mkdir(parents=True, exist_ok=True)
        tmp_v = dest_vault_file.with_name(f".{dest_vault_file.name}.ghosti_ver_tmp")
        shutil.copy2(str(ver_file), str(tmp_v))
        os.replace(str(tmp_v), str(dest_vault_file))
        now_sec = time.time()
        try:
            os.utime(str(dest_vault_file), (now_sec, now_sec))
        except OSError:
            pass

        def _clear_tomb_ver(cur: Dict[str, Any]) -> None:
            known = set(cur.get("knownRelPaths") or [])
            known.add(orig_rel)
            cur["knownRelPaths"] = sorted(known)
            tombs = dict(cur.get("deletedTombstones") or {})
            for k_rm in [k for k in tombs if k.lower() == orig_rel.lower()]:
                tombs.pop(k_rm, None)
            cur["deletedTombstones"] = tombs

        _mutate_sdrive_config(_clear_tomb_ver)
        return {
            "ok": True,
            "relPath": orig_rel,
            "fileName": orig_name,
            "versionId": version_id,
            "restoredPath": str(dest_vault_file),
            "message": f"'{orig_name}' 파일을 선택한 이전 버전으로 복원했습니다.",
        }

    if act in ("promote-master", "promote-to-master"):
        # [⚡ 이 백업 PC를 방장 PC로 즉시 승격]: 미러링 백업 폴더를 S: 정본으로 마운트 + 아웃바운드 직통 터널 즉시 기동 (무인 Auto-Failover 배제)
        new_master_name = str(
            payload.get("newMasterServerName")
            or payload.get("masterServerName")
            or os.environ.get("COMPUTERNAME")
            or "승격된 방장 PC (S:)"
        ).strip()[:48]
        cand_dirs = [
            str(payload.get("backupDir") or "").strip(),
            str(cfg.get("lastActiveBackupDir") or "").strip(),
            local_backup_dir_str,
            str(_get_merlin_appdata_dir() / "업무공유_예비서버_미러"),
            str(_get_merlin_appdata_dir() / "업무공유_예비서버_백업"),
        ]
        chosen_mirror: Optional[Path] = None
        for cd in cand_dirs:
            if not cd:
                continue
            p_cand = Path(cd)
            if p_cand.is_dir():
                entries_chk, _, _ = _scan_work_vault(p_cand, set(), include_hidden=True)
                if entries_chk:
                    chosen_mirror = p_cand
                    break
        if chosen_mirror is None:
            chosen_mirror = vault_dir

        email = str(payload.get("email") or cfg.get("activeAccountEmail") or "").strip().lower()
        room_id = str(payload.get("roomId") or cfg.get("activeWorkRoomId") or "").strip()
        _save_sdrive_config({
            "targetDir": str(chosen_mirror),
            "masterServerName": new_master_name,
            "isPromotedMaster": True,
            "isWorkHost": True,
            "workEntitlementLocked": False,
            "promotedAt": _iso_utc(),
            **({"activeAccountEmail": email} if email else {}),
            **({"activeWorkRoomId": room_id} if room_id else {}),
        })
        mount_res = mount_or_unmount_s_drive({
            "action": "mount",
            "targetDir": str(chosen_mirror),
            "email": email,
            "forceMount": True,
            "openExplorer": False,
        })
        tunnel_info = ensure_outbound_work_tunnel({"waitSeconds": 6})
        cfg = _load_sdrive_config()
        return {
            "ok": True,
            "masterServerName": new_master_name,
            "isPromotedMaster": True,
            "targetDir": str(chosen_mirror),
            "mounted": bool(mount_res.get("mounted")),
            "driveLetter": mount_res.get("driveLetter") or WORK_DRIVE_PREFERRED,
            "tunnel": tunnel_info,
            "backupServers": list(cfg.get("backupServers") or []),
            "message": f"'{new_master_name}' 컴퓨터가 사내 방장 PC(S:)로 1클릭 수동 승격되었습니다.",
        }

    def _resolve_target_with_disk_guard(default_subdir: str) -> Tuple[Optional[Path], bool, str, int, float]:
        target_bdir_str = str(payload.get("localBackupServerDir") or local_backup_dir_str).strip()
        if not target_bdir_str:
            t_bdir = _get_merlin_appdata_dir() / default_subdir
        else:
            valid_b, reason = _validate_backup_target_dir(target_bdir_str)
            if valid_b is None:
                return None, False, f"INVALID_BACKUP_DIR:{reason}", 1, 0.0
            t_bdir = valid_b
        if _same_path(t_bdir, vault_dir):
            return None, False, "BACKUP_DIR_SAME_AS_VAULT", 1, 0.0

        sim_free = payload.get("simulatePrimaryFreeBytes")
        free_bytes = _probe_backup_free_bytes(
            t_bdir, int(sim_free) if isinstance(sim_free, (int, float)) else None
        )
        free_gb = round(free_bytes / (1024 ** 3), 1)
        if free_bytes < WORK_BACKUP_LOW_DISK_BYTES:
            sec_str = str(payload.get("secondaryBackupServerDir") or secondary_backup_dir_str).strip()
            fallback_bdir: Optional[Path] = None
            if sec_str:
                vs, _rs = _validate_backup_target_dir(sec_str)
                if vs is not None and not _same_path(vs, vault_dir) and not _same_path(vs, t_bdir):
                    fallback_bdir = vs
            if fallback_bdir is None:
                fallback_bdir = _get_merlin_appdata_dir() / "업무공유_예비서버_2호_백업"
            msg = f"⚠️ 백업 PC 1호 용량 부족 (가용 {free_gb:.1f}GB < 10GB) — 백업 2호 경로로 자동 우회 백업합니다."
            return fallback_bdir, True, msg, 2, free_gb
        return t_bdir, False, "", 1, free_gb

    if act == "mirror-from-tunnel":
        import urllib.parse as _up_q

        tunnel_url = str(payload.get("tunnelUrl") or "").strip().rstrip("/")
        access_key = str(payload.get("accessKey") or "").strip()
        if not tunnel_url or not _is_allowed_outbound_work_tunnel_url(tunnel_url):
            return {"ok": False, "error": "INVALID_MASTER_TUNNEL_URL"}
        target_bdir, warn_low, warn_msg, slot_used, free_gb = _resolve_target_with_disk_guard("업무공유_예비서버_미러")
        if target_bdir is None:
            return {"ok": False, "error": warn_msg}
        target_bdir.mkdir(parents=True, exist_ok=True)
        hdrs = {"X-Ghosti-Work-Key": access_key} if access_key else {}
        try:
            req_list = urllib.request.Request(f"{tunnel_url}/__work/files", headers=hdrs, method="GET")
            with urllib.request.urlopen(req_list, timeout=12) as resp_l:
                list_data = json.loads(resp_l.read().decode("utf-8", errors="replace"))
        except Exception as exc:
            return {"ok": False, "error": f"MASTER_TUNNEL_UNREACHABLE: {exc}"}
        if not list_data.get("ok") or not isinstance(list_data.get("files"), list):
            return {"ok": False, "error": "MASTER_FILES_INVALID_RESPONSE"}

        remote_files: List[Dict[str, Any]] = list_data["files"]
        remote_tombs: Dict[str, Any] = list_data.get("localDeletedTombstones") or {}
        for t_rel in remote_tombs.keys():
            clean_t = str(t_rel or "").strip().replace("\\", "/").lstrip("/")
            dst_t = _safe_resolve_inside_vault(target_bdir, clean_t)
            if dst_t and dst_t.is_file() and not detect_file_lock_owner(dst_t):
                _archive_backup_file_version(target_bdir, clean_t, dst_t)
                _move_to_recycle_bin_safe(dst_t)

        mirrored_new = 0
        for rf in remote_files:
            if not isinstance(rf, dict):
                continue
            rel_p = str(rf.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
            if not rel_p or rel_p.startswith("_versions/"):
                continue
            dest = _safe_resolve_inside_vault(target_bdir, rel_p)
            if dest is None or dest.suffix.lower() in _BLOCKED_EXEC_EXTS:
                continue
            r_size = int(rf.get("size") or 0)
            r_mtime = _parse_iso_mtime_sec(rf.get("mtime"))
            r_sha = str(rf.get("sha256") or "").strip().lower()
            if dest.is_file():
                dst_st = dest.stat()
                if r_sha and len(r_sha) == 64 and dst_st.st_size == r_size:
                    if hashlib.sha256(dest.read_bytes()).hexdigest().lower() == r_sha:
                        continue
                elif dst_st.st_size == r_size and r_mtime > 0 and abs(dst_st.st_mtime - r_mtime) <= 2.0:
                    continue
                _archive_backup_file_version(target_bdir, rel_p, dest)

            dl_url = f"{tunnel_url}/__work/download?relPath={_up_q.quote(rel_p)}"
            try:
                req_dl = urllib.request.Request(dl_url, headers=hdrs, method="GET")
                with urllib.request.urlopen(req_dl, timeout=30) as resp_dl:
                    raw_bytes = resp_dl.read(WORK_MAX_FILE_BYTES + 1)
                if len(raw_bytes) > WORK_MAX_FILE_BYTES:
                    continue
                dest.parent.mkdir(parents=True, exist_ok=True)
                tmp_m = dest.with_name(f".{dest.name}.ghosti_mirror_tmp")
                tmp_m.write_bytes(raw_bytes)
                os.replace(str(tmp_m), str(dest))
                if r_mtime > 0:
                    try:
                        os.utime(str(dest), (r_mtime, r_mtime))
                    except OSError:
                        pass
                _archive_backup_file_version(target_bdir, rel_p, dest)
                mirrored_new += 1
            except Exception:
                continue

        now_iso = _iso_utc()
        _save_sdrive_config({
            "lastActiveBackupDir": str(target_bdir),
            "lastBackupSyncedAt": now_iso,
            "lastBackupSyncedCount": len(remote_files),
        })
        return {
            "ok": True,
            "lastBackupSyncedAt": now_iso,
            "lastBackupSyncedCount": len(remote_files),
            "newlyCopiedCount": mirrored_new,
            "activeBackupDir": str(target_bdir),
            "primaryFreeGb": free_gb,
            "warningLowDisk": warn_low,
            "warningDiskMsg": warn_msg,
            "targetSlotUsed": slot_used,
            "versions": _list_backup_versions(target_bdir)[:20],
        }

    synced_files = 0
    warning_low_disk = False
    warning_disk_msg = ""
    target_slot_used = 1
    primary_free_gb = round(_probe_backup_free_bytes(default_bdir) / (1024 ** 3), 1)

    if act == "sync-now":
        target_bdir, warning_low_disk, warning_disk_msg, target_slot_used, primary_free_gb = (
            _resolve_target_with_disk_guard("업무공유_예비서버_백업")
        )
        if target_bdir is None:
            if warning_disk_msg == "BACKUP_DIR_SAME_AS_VAULT":
                return {"ok": False, "error": "BACKUP_DIR_SAME_AS_VAULT"}
            return {"ok": False, "error": "INVALID_BACKUP_DIR", "reason": warning_disk_msg}

        target_bdir.mkdir(parents=True, exist_ok=True)
        entries, _locks, _complete = _scan_work_vault(vault_dir, set(), include_hidden=True)
        for full_p, rel_p, st in entries:
            dest = _safe_resolve_inside_vault(target_bdir, rel_p)
            if dest is None:
                continue
            try:
                if dest.is_file():
                    dst_st = dest.stat()
                    if dst_st.st_size == st.st_size and abs(dst_st.st_mtime - st.st_mtime) < 1.0:
                        continue
                    _archive_backup_file_version(target_bdir, rel_p, dest)

                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(full_p, dest)
                _archive_backup_file_version(target_bdir, rel_p, dest)
                synced_files += 1
            except Exception:
                pass
        now_iso = _iso_utc()
        if target_slot_used == 1:
            local_backup_dir_str = str(target_bdir)
        _save_sdrive_config({
            "localBackupServerDir": local_backup_dir_str,
            "lastActiveBackupDir": str(target_bdir),
            "lastBackupSyncedAt": now_iso,
            "lastBackupSyncedCount": len(entries),
        })
        cfg = _load_sdrive_config()

    active_ver_root = Path(str(cfg.get("lastActiveBackupDir") or default_bdir))
    return {
        "ok": True,
        "masterServerName": default_master,
        "backupServers": cur_nodes,
        "localBackupServerDir": local_backup_dir_str,
        "secondaryBackupServerDir": secondary_backup_dir_str,
        "lastActiveBackupDir": str(active_ver_root),
        "lastBackupSyncedAt": str(cfg.get("lastBackupSyncedAt") or ""),
        "lastBackupSyncedCount": int(cfg.get("lastBackupSyncedCount") or 0),
        "newlyCopiedCount": synced_files,
        "primaryFreeGb": primary_free_gb,
        "warningLowDisk": warning_low_disk,
        "warningDiskMsg": warning_disk_msg,
        "targetSlotUsed": target_slot_used,
        "versions": _list_backup_versions(active_ver_root)[:25],
    }


# ─────────────────────────────────────────────────────────────────────────────
# [과금·체험 권한 게이트 & 계정/방 격리 동기화]
# - 만료/미개통(unlocked=False) 시: 즉시 S: 드라이브 연결 해제(폴더 내 원본 파일은 100% 보존) + 외부 터널 종료
# - 계정(email) 또는 방(roomId) 변경 시: 이전 계정의 knownRelPaths·Tombstone을 계정별 슬롯으로 분리해 혼입 0% 보장
# ─────────────────────────────────────────────────────────────────────────────
def _isolate_invited_room_local_vault(room_id: str = "", email: str = "") -> int:
    """초대 팀원이 [이 업무방 나가기]를 누르거나 방장에게 [내보내기(강퇴)] 되었을 때,
    기본 공유 수신 폴더(%LOCALAPPDATA%\\Merlin\\업무공유폴더_S)에 동기화되어 있던 이전 방의 문서·폴더 잔상을
    영구 삭제 없이 격리 보관소(_isolated_left_rooms)로 즉시 분리하고 S: 드라이브와 원장 캐시를 깨끗이 비웁니다.
    (방장 본인이 지정한 사용자 폴더는 절대 건드리지 않습니다.)"""
    moved_count = 0
    vault_dir = get_work_vault_dir(ensure_dirs=False)
    default_dir = _default_work_vault_dir()
    if os.name == "nt":
        for letter in _letters_mapped_to(vault_dir):
            _unmount_drive_letter_sota(letter)
        _list_subst_map(force=True)

    if _same_path(vault_dir, default_dir) and vault_dir.exists():
        safe_room_tag = re.sub(r"[^A-Za-z0-9_.-]+", "_", (room_id or "left_room").strip())[:48] or "left_room"
        ts_tag = datetime.now().strftime("%Y%m%d_%H%M%S")
        iso_root = _get_merlin_appdata_dir() / "_isolated_left_rooms" / f"{safe_room_tag}_{ts_tag}"
        entries, _locks, _complete = _scan_work_vault(vault_dir, set(), include_hidden=True)
        for full_p, rel_p, _st in entries:
            try:
                if detect_file_lock_owner(full_p):
                    continue
                dst = iso_root / Path(rel_p.replace("/", "\\"))
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(full_p), str(dst))
                moved_count += 1
            except Exception:
                pass
        # 비어 있는 기본 서브폴더(01_...~04_... 등) 정리 -> 탐색기나 재스캔 시 빈 폴더 잔상 0건 보장
        try:
            for root_w, dirs_w, _files_w in os.walk(str(vault_dir), topdown=False):
                for d_name in dirs_w:
                    dp = Path(root_w) / d_name
                    try:
                        if not any(dp.iterdir()):
                            dp.rmdir()
                    except Exception:
                        pass
        except Exception:
            pass

    clean_email = (email or "").strip().lower()
    clean_room = (room_id or "").strip()

    def _clear_ledger(cur: Dict[str, Any]) -> None:
        cur["knownRelPaths"] = []
        cur["deletedTombstones"] = {}
        cur["uploaderByRelPath"] = {}
        cur["hiddenRelPaths"] = []
        scoped = dict(cur.get("scopedWorkLedgers") or {})
        if clean_email:
            scoped.pop(f"{clean_email}::", None)
            if clean_room:
                scoped.pop(f"{clean_email}::{clean_room}", None)
            else:
                for k_sc in [k for k in scoped if k.startswith(f"{clean_email}::")]:
                    scoped.pop(k_sc, None)
        cur["scopedWorkLedgers"] = scoped

    _mutate_sdrive_config(_clear_ledger)
    return moved_count


def sync_work_entitlement_state(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    payload = data or {}
    unlocked = bool(payload.get("unlocked", False))
    email = str(payload.get("email") or "").strip().lower()
    raw_room_id = str(payload.get("roomId") or "").strip()
    plan_id = str(payload.get("planId") or "").strip()
    reason = str(payload.get("reason") or "").strip()
    purge_invited = bool(payload.get("purgeInvitedVault", False))
    has_explicit_is_host = "isHost" in payload
    raw_is_host = bool(payload.get("isHost", False))

    # [정책 §5.4-⑨] 1 PC 1계정 단독 점유: 타 계정이 현재 PC를 실시간 점유 중이면 비소유 계정의 권한/언마운트 요청을 100% 차단(No-op)
    owner_block = check_pc_account_owner_allowed(email)
    if owner_block is not None:
        return owner_block

    effective_state: Dict[str, Any] = {
        "roomId": raw_room_id,
        "isHost": raw_is_host,
        "prevRoom": "",
        "prevWasInvited": False,
    }

    def _apply_ent(cur: Dict[str, Any]) -> None:
        prev_email = str(cur.get("activeAccountEmail") or "").strip().lower()
        prev_room = str(cur.get("activeWorkRoomId") or "").strip()
        prev_is_host = bool(cur.get("isWorkHost", False))
        prev_plan = str(cur.get("workPlanId") or "").strip()
        effective_state["prevRoom"] = prev_room
        effective_state["prevWasInvited"] = bool(
            (not prev_is_host) and (prev_room or prev_plan == "work_invited_member")
        )
        by_scope: Dict[str, Any] = dict(cur.get("scopedWorkLedgers") or {})
        cur.pop("accountWorkEntitlements", None)

        # 동일 계정에서 탭 외부(내 기기 통합 등) 공용 권한 호출이 roomId=""로 들어와 기존 활성 업무방 ID·원장을 지우는 현상 원천 차단
        room_id = raw_room_id
        if unlocked and not room_id and not purge_invited and email and email == prev_email and prev_room:
            room_id = prev_room
        is_host = (
            raw_is_host
            if (raw_room_id or purge_invited or not (email and email == prev_email and prev_room))
            else (raw_is_host or prev_is_host)
        )
        if not has_explicit_is_host and not purge_invited and email and email == prev_email:
            is_host = prev_is_host

        effective_state["roomId"] = room_id
        effective_state["isHost"] = is_host

        # 기존 계정·방의 원장을 슬롯에 백업하고 새 계정·방 원장으로 전환 (단, 방 나가기/추방 격리 시에는 이전 초대방 잔상을 백업하지 않고 소거)
        if (prev_email or prev_room) and not purge_invited:
            prev_key = f"{prev_email}::{prev_room}"
            by_scope[prev_key] = {
                "knownRelPaths": list(cur.get("knownRelPaths") or []),
                "deletedTombstones": dict(cur.get("deletedTombstones") or {}),
                "uploaderByRelPath": dict(cur.get("uploaderByRelPath") or {}),
                "hiddenRelPaths": list(cur.get("hiddenRelPaths") or []),
            }
        new_key = f"{email}::{room_id}"
        if purge_invited:
            by_scope.pop(new_key, None)
            if prev_email or prev_room:
                by_scope.pop(f"{prev_email}::{prev_room}", None)
            cur["knownRelPaths"] = []
            cur["deletedTombstones"] = {}
            cur["uploaderByRelPath"] = {}
            cur["hiddenRelPaths"] = []
        elif (email != prev_email or room_id != prev_room) and (email or room_id):
            restored = by_scope.get(new_key) if isinstance(by_scope.get(new_key), dict) else {}
            cur["knownRelPaths"] = list(restored.get("knownRelPaths") or [])
            cur["deletedTombstones"] = dict(restored.get("deletedTombstones") or {})
            cur["uploaderByRelPath"] = dict(restored.get("uploaderByRelPath") or {})
            cur["hiddenRelPaths"] = list(restored.get("hiddenRelPaths") or [])

        cur["scopedWorkLedgers"] = by_scope
        cur["activeAccountEmail"] = email
        cur["activeWorkRoomId"] = room_id if unlocked else ""
        cur["isWorkHost"] = bool(is_host and unlocked)
        cur["workEntitlementLocked"] = not unlocked
        cur["workPlanId"] = plan_id if unlocked else ""
        cur["workLockReason"] = "" if unlocked else (reason or "SUBSCRIPTION_REQUIRED")
        cur["workEntitlementSyncedAt"] = _iso_utc()

    _mutate_sdrive_config(_apply_ent)

    should_isolate_invited = bool(
        purge_invited or (not unlocked and effective_state.get("prevWasInvited"))
    )
    if should_isolate_invited:
        _isolate_invited_room_local_vault(
            str(effective_state.get("prevRoom") or raw_room_id or ""),
            email,
        )

    if not unlocked:
        unmount_res = mount_or_unmount_s_drive({"action": "unmount", "email": email, "forceUnmount": True})
        stop_outbound_work_tunnel()
        return {
            "ok": True,
            "unlocked": False,
            "mounted": False,
            "unmountedOnExpiry": True,
            "isolatedInvitedVault": should_isolate_invited,
            "targetDir": unmount_res.get("targetDir"),
            "reason": reason or "SUBSCRIPTION_REQUIRED",
            "message": "🔒 업무 공유 연결이 해제되었습니다.",
        }

    if os.name == "nt":
        status_before = inspect_s_drive_status()
        if not status_before.get("mounted"):
            mount_or_unmount_s_drive({"action": "mount", "email": email, "openExplorer": False})
        _ensure_work_conflict_guard_started()

    is_host_final = bool(effective_state.get("isHost"))
    tunnel_info = ensure_outbound_work_tunnel() if is_host_final else get_outbound_work_tunnel_status()
    if is_host_final and tunnel_info.get("tunnelUrl") and effective_state.get("roomId"):
        threading.Thread(
            target=_notify_server_bridge_tunnel_url,
            args=(str(tunnel_info.get("tunnelUrl")),),
            daemon=True,
        ).start()
    status_info = inspect_s_drive_status()
    return {
        "ok": True,
        "unlocked": True,
        "activeOwnerEmail": email,
        "mounted": status_info.get("mounted", False),
        "driveLetter": status_info.get("driveLetter", WORK_DRIVE_PREFERRED),
        "targetDir": status_info.get("targetDir"),
        "tunnel": tunnel_info,
    }


def auto_mount_s_drive_if_unlocked() -> Dict[str, Any]:
    """Z-코어 기동 시(PC 재부팅·엔진 자동 업데이트 후) 기존에 업무 공유 권한이 해금된 PC라면
    탐색기 [S: 드라이브]와 방장 직통 터널(Outbound 443)을 즉시 자동 복원합니다 (미개통·만료 상태는 절대 마운트하지 않음)."""
    if os.name != "nt":
        return {"ok": False, "skipped": "NOT_WINDOWS"}
    try:
        cfg = _load_sdrive_config()
        if cfg.get("workEntitlementLocked") is False:
            mount_res = mount_or_unmount_s_drive({"action": "mount", "openExplorer": False})
            _ensure_work_conflict_guard_started()
            if cfg.get("isWorkHost") or (
                str(cfg.get("workPlanId") or "").strip() not in ("", "work_invited_member")
            ):
                ensure_outbound_work_tunnel()
            return mount_res
        return {"ok": True, "skipped": "LOCKED_OR_UNINITIALIZED", "mounted": False}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def handle_action(act: str, data: Dict[str, Any]) -> Dict[str, Any] | None:
    """plugin_ghosti_os 및 merlin_z_core_daemon 라우터에서 위임받아 업무 공유(S:) 액션을 처리합니다."""
    if act not in WORK_SDRIVE_ACTIONS and not act.startswith(("paid-work-", "sdrive-")):
        return None

    letter = str(data.get("driveLetter") or WORK_DRIVE_PREFERRED)
    if act in ("paid-work-status", "sdrive-status", "sdrive-check-mount"):
        return inspect_s_drive_status(letter)
    if act == "sdrive-mount":
        return mount_or_unmount_s_drive({**data, "action": "mount"})
    if act == "sdrive-unmount":
        return mount_or_unmount_s_drive({**data, "action": "unmount"})
    if act == "sdrive-list-files":
        return list_work_files(data)
    if act == "sdrive-upload-file":
        return write_uploaded_work_file(data)
    if act == "sdrive-pull-sync":
        return pull_sync_work_files(data)
    if act == "sdrive-push-blob":
        return push_work_blob_to_signed_url(data)
    if act == "sdrive-pull-blob":
        return pull_work_blob_from_signed_url(data)
    if act == "sdrive-delete-file":
        return delete_or_apply_tombstones(data)
    if act == "sdrive-toggle-hide":
        return toggle_hide_work_file(data)
    if act == "sdrive-sync-entitlement":
        return sync_work_entitlement_state(data)
    if act == "sdrive-tunnel-status":
        return get_outbound_work_tunnel_status()
    if act == "sdrive-tunnel-start":
        return ensure_outbound_work_tunnel(data)
    if act == "sdrive-tunnel-stop":
        return stop_outbound_work_tunnel()
    if act == "sdrive-night-power-save":
        return set_night_power_save_mode(data)
    if act == "sdrive-backup-servers":
        return manage_backup_server_nodes(data)
    if act == "sdrive-peer-locks":
        return sync_peer_work_locks(data)

    return {"ok": False, "track": "paid-work", "error": f"UNHANDLED_PAID_WORK_ACTION: {act}"}


# ─────────────────────────────────────────────────────────────────────────────
# [방장 PC ↔ 팀원 PC 1초 실시간 잠금 공유 허브 & 탐색기(S:\)·귀신검색창 타인 사용 중 네이티브 선택 토스트]
# - 메모장(.txt), 엑셀(.xlsx), 한글(.hwp/.hwpx), 워드(.docx) 등 일반 파일: A가 열어둔 파일을 B가 탐색기/귀신검색창에서 열면
#   즉시 화면 최상단 토스트 안내창('[창 닫기] / [다른 이름으로 새로 만들기]')을 표시합니다.
# - 구글 시트·문서(.gsheet/.gdoc/.gslides): 원래 실시간 동시 공동편집(코웍) 문서이므로 안내창 없이 그대로 열립니다.
# ─────────────────────────────────────────────────────────────────────────────
_PEER_LOCK_HUB_LOCK = threading.RLock()
_PEER_LOCK_TTL_SEC = 12.0
# 방장 PC가 수신한 원격 팀원별 잠금: { peer_id: {"updatedMono": float, "owner": str, "locks": {rel_p: owner}} }
_PEER_LOCKS_BY_PEER: Dict[str, Dict[str, Any]] = {}
# 팀원 PC가 방장 터널 및 로컬 웹에서 수신한 타인 잠금 캐시: { rel_p_lower: (rel_p, owner, updatedMono) }
_REMOTE_OTHER_LOCKS_CACHE: Dict[str, Tuple[str, str, float]] = {}
_CONFLICT_GUARD_STARTED = False
_ACTIVE_CONFLICT_DIALOG_RELS: Dict[str, float] = {}
_RECENT_SELF_CREATED_COPIES: Dict[str, float] = {}


def _get_or_create_local_lock_peer_id() -> str:
    cfg = _load_sdrive_config()
    cur_pid = str(cfg.get("localLockPeerId") or "").strip()
    if len(cur_pid) >= 10:
        return cur_pid
    new_pid = f"pc_{secrets.token_hex(6)}"
    _save_sdrive_config({"localLockPeerId": new_pid})
    return new_pid


def _get_my_work_display_name(cfg: Optional[Dict[str, Any]] = None) -> str:
    c = cfg if cfg is not None else _load_sdrive_config()
    for k in ("actorNickname", "hostNickname"):
        v = str(c.get(k) or "").strip()
        if v and _is_valid_human_lock_owner(v):
            return v[:24]
    email = str(c.get("activeAccountEmail") or "").strip()
    if email and "@" in email:
        return email.split("@", 1)[0][:20]
    return (os.environ.get("USERNAME") or "").strip() or "팀원"


def _get_active_other_peer_locks(exclude_peer_id: str = "") -> Dict[str, str]:
    now_m = time.monotonic()
    out: Dict[str, str] = {}
    with _PEER_LOCK_HUB_LOCK:
        stale_peers = [
            pid
            for pid, info in _PEER_LOCKS_BY_PEER.items()
            if (now_m - float(info.get("updatedMono") or 0.0)) > _PEER_LOCK_TTL_SEC
        ]
        for pid in stale_peers:
            _PEER_LOCKS_BY_PEER.pop(pid, None)
        for pid, info in _PEER_LOCKS_BY_PEER.items():
            if exclude_peer_id and pid == exclude_peer_id:
                continue
            locks_map = info.get("locks")
            if isinstance(locks_map, dict):
                for rp, ow in locks_map.items():
                    clean_rp = str(rp or "").strip().replace("\\", "/").lstrip("/")
                    clean_ow = str(ow or info.get("owner") or "").strip()
                    if clean_rp and clean_ow and Path(clean_rp).suffix.lower() not in _GOOGLE_COWORK_EXTS:
                        out[clean_rp] = clean_ow
    return out


def _scan_local_open_work_locks_with_hwnd(
    vault_dir: Path, my_name: str
) -> Dict[str, Tuple[str, Optional[int], Path]]:
    """현재 내 PC에서 열려 있는 S:\\ 파일들을 스캔해 { rel_p: (owner_name, editor_hwnd, full_path) } 반환."""
    if not vault_dir.exists():
        return {}
    cfg = _load_sdrive_config()
    hidden_rel_set = set(cfg.get("hiddenRelPaths") or [])
    entries, lock_names_by_dir, _ = _scan_work_vault(vault_dir, hidden_rel_set, include_hidden=False)
    fallback_owner = _fallback_lock_owner(my_name)
    win32_map = _win32_lock_owner_map(entries, fallback_owner)
    open_wins = _collect_open_editor_windows_win32()
    found: Dict[str, Tuple[str, Optional[int], Path]] = {}
    for full_p, rel_p, _st in entries:
        if full_p.suffix.lower() in _GOOGLE_COWORK_EXTS:
            continue
        hwnd = _match_editor_window_title_to_file(full_p, open_wins)
        owner = _lock_owner_from_scan(
            full_p,
            lock_names_by_dir.get(os.path.normcase(str(full_p.parent))),
            fallback_owner,
            win32_map,
            rel_p,
            open_wins,
        )
        if owner or hwnd is not None:
            found[rel_p] = (my_name or owner or fallback_owner, hwnd, full_p)
    return found


def sync_peer_work_locks(data: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """웹(로컬 동기화) 및 원격 팀원 PC Z-코어의 실시간 잠금 하트비트를 수신하고 타인 잠금표를 반환합니다."""
    payload = data or {}
    my_peer_id = _get_or_create_local_lock_peer_id()
    now_m = time.monotonic()

    # 1) 로컬 웹 브라우저가 전달한 표시이름·방장 터널·Realtime 잠금 동기화
    if payload.get("localSync") is True:
        nick = str(payload.get("ownerNickname") or "").strip()[:24]
        p_url = str(payload.get("peerTunnelUrl") or "").strip().rstrip("/")
        p_key = str(payload.get("peerTunnelAccessKey") or "").strip()
        patch: Dict[str, Any] = {}
        if nick:
            patch["actorNickname"] = nick
            if payload.get("isHost"):
                patch["hostNickname"] = nick
        if p_url:
            patch["peerTunnelUrl"] = p_url
        if p_key:
            patch["peerTunnelAccessKey"] = p_key
        if patch:
            _save_sdrive_config(patch)
        rem_locks = payload.get("remoteLocks")
        if isinstance(rem_locks, dict):
            with _PEER_LOCK_HUB_LOCK:
                for rp, ow in rem_locks.items():
                    clean_rp = str(rp or "").strip().replace("\\", "/").lstrip("/")
                    clean_ow = str(ow or "").strip()
                    if not clean_rp or Path(clean_rp).suffix.lower() in _GOOGLE_COWORK_EXTS:
                        continue
                    if not clean_ow:
                        _REMOTE_OTHER_LOCKS_CACHE.pop(clean_rp.lower(), None)
                    else:
                        # Realtime 채널 수신 시 이미 senderId != myPeerId로 필터링되었으므로 동일 표시명(예: 달나라↔달나라)이어도 보존
                        _REMOTE_OTHER_LOCKS_CACHE[clean_rp.lower()] = (clean_rp, clean_ow, now_m)
        _ensure_work_conflict_guard_started()
        return {"ok": True, "peerId": my_peer_id}

    # 2) 원격 팀원 PC Z-코어가 직통 터널로 보낸 잠금 하트비트 수신 -> 방장 로컬 잠금 + 타 팀원 잠금 반환
    sender_peer = str(payload.get("peerId") or "").strip()[:40]
    sender_owner = str(payload.get("ownerNickname") or "팀원").strip()[:24] or "팀원"
    raw_locks = payload.get("locks")
    clean_sender_locks: Dict[str, str] = {}
    if isinstance(raw_locks, dict):
        for rp, ow in raw_locks.items():
            clean_rp = str(rp or "").strip().replace("\\", "/").lstrip("/")
            if clean_rp and Path(clean_rp).suffix.lower() not in _GOOGLE_COWORK_EXTS:
                clean_sender_locks[clean_rp] = str(ow or sender_owner).strip()[:24] or sender_owner
    if sender_peer and sender_peer != my_peer_id:
        with _PEER_LOCK_HUB_LOCK:
            _PEER_LOCKS_BY_PEER[sender_peer] = {
                "updatedMono": now_m,
                "owner": sender_owner,
                "locks": clean_sender_locks,
            }

    other_locks = _get_active_other_peer_locks(exclude_peer_id=sender_peer)
    # 방장 PC 본인이 현재 열고 있는 로컬 파일 잠금도 합쳐서 팀원 PC에 알려줌
    try:
        cfg = _load_sdrive_config()
        host_name = _get_my_work_display_name(cfg)
        vault_dir = get_work_vault_dir(ensure_dirs=False)
        for rp, (ow, _hwnd, _fp) in _scan_local_open_work_locks_with_hwnd(vault_dir, host_name).items():
            if sender_peer != my_peer_id:
                other_locks[rp] = ow
    except Exception:
        pass
    return {"ok": True, "otherLocks": other_locks}


def _lookup_other_owner_for_rel(rel_p: str) -> Optional[str]:
    clean_rp = str(rel_p or "").strip().replace("\\", "/").lstrip("/")
    if not clean_rp or Path(clean_rp).suffix.lower() in _GOOGLE_COWORK_EXTS:
        return None
    low_rp = clean_rp.lower()
    my_peer_id = _get_or_create_local_lock_peer_id()
    for rp, ow in _get_active_other_peer_locks(exclude_peer_id=my_peer_id).items():
        if rp.lower() == low_rp and ow:
            return ow
    now_m = time.monotonic()
    with _PEER_LOCK_HUB_LOCK:
        hit = _REMOTE_OTHER_LOCKS_CACHE.get(low_rp)
        if hit and (now_m - hit[2]) <= 60.0:
            return hit[1]
    return None


def _close_editor_window_for_file(full_p: Path, hint_hwnd: Optional[int] = None) -> None:
    if os.name != "nt":
        return
    try:
        u32 = ctypes.windll.user32
        hwnd = hint_hwnd
        if not hwnd:
            wins = _collect_open_editor_windows_win32()
            hwnd = _match_editor_window_title_to_file(full_p, wins)
        if hwnd:
            u32.PostMessageW(int(hwnd), 0x0010, 0, 0)  # WM_CLOSE
    except Exception:
        pass


def _open_path_in_windows_shell(target_path: Path) -> None:
    if os.name != "nt":
        return
    try:
        hr = ctypes.windll.ole32.CoInitializeEx(None, 0x2)
        inited = hr in (0, 1)
        try:
            shell32 = ctypes.windll.shell32
            shell32.ShellExecuteW.argtypes = [
                wintypes.HWND,
                wintypes.LPCWSTR,
                wintypes.LPCWSTR,
                wintypes.LPCWSTR,
                wintypes.LPCWSTR,
                ctypes.c_int,
            ]
            shell32.ShellExecuteW.restype = ctypes.c_void_p
            rc = int(
                shell32.ShellExecuteW(
                    None,
                    "open",
                    str(target_path),
                    None,
                    str(target_path.parent),
                    1,
                )
                or 0
            )
            if rc <= 32:
                os.startfile(str(target_path))
        finally:
            if inited:
                ctypes.windll.ole32.CoUninitialize()
    except Exception:
        try:
            os.startfile(str(target_path))
        except Exception:
            pass


def _create_and_open_new_named_work_copy(full_p: Path, vault_dir: Path) -> Optional[Path]:
    """타인이 사용 중인 원본 대신 같은 S:\\ 폴더 안에 '파일명_내이름_새사본.확장자'를 만들어 즉시 열고 방장 PC에도 반영합니다."""
    cfg = _load_sdrive_config()
    my_name = re.sub(r'[\\/:*?"<>|]+', "", _get_my_work_display_name(cfg)).strip() or "사본"
    stem = full_p.stem
    ext = full_p.suffix
    cand = full_p.parent / f"{stem}_{my_name}_새사본{ext}"
    idx = 2
    while cand.exists() and idx < 100:
        cand = full_p.parent / f"{stem}_{my_name}_새사본{idx}{ext}"
        idx += 1

    raw_bytes = read_work_file_bytes_safe(full_p)
    cand.write_bytes(raw_bytes)
    new_rel = str(cand.relative_to(vault_dir)).replace("\\", "/")
    with _PEER_LOCK_HUB_LOCK:
        _RECENT_SELF_CREATED_COPIES[new_rel.lower()] = time.monotonic()

    def _record_copy(cur: Dict[str, Any]) -> None:
        known = set(cur.get("knownRelPaths") or [])
        known.add(new_rel)
        cur["knownRelPaths"] = sorted(known)
        up = dict(cur.get("uploaderByRelPath") or {})
        up[new_rel] = my_name
        cur["uploaderByRelPath"] = up

    _mutate_sdrive_config(_record_copy)

    # 초대 팀원 PC인 경우 새로 만든 사본을 방장 PC(1순위 LAN 0.01초 -> 2순위 터널)로 즉시 업로드해 전체 팀원 S:\에 자동 공유
    if not bool(cfg.get("isWorkHost")):
        p_lan = str(cfg.get("peerLanUrl") or "").strip().rstrip("/")
        p_url = str(cfg.get("peerTunnelUrl") or "").strip().rstrip("/")
        p_key = str(cfg.get("peerTunnelAccessKey") or "").strip()
        target_bases = [u for u in (p_lan, p_url) if u]
        if target_bases and len(raw_bytes) <= WORK_MAX_FILE_BYTES:
            def _push_copy_bg() -> None:
                b64 = base64.b64encode(raw_bytes).decode("ascii")
                body_b = json.dumps(
                    {
                        "fileName": cand.name,
                        "relPath": new_rel,
                        "base64Data": b64,
                        "author": my_name,
                    },
                    ensure_ascii=False,
                ).encode("utf-8")
                headers = {
                    "Content-Type": "application/json",
                    "Origin": "https://ghosti.sundreamer.app",
                    **({"X-Ghosti-Work-Key": p_key} if p_key else {}),
                }
                for base_u in target_bases:
                    try:
                        req = urllib.request.Request(f"{base_u}/__work/upload", data=body_b, method="POST", headers=headers)
                        with urllib.request.urlopen(req, timeout=15):
                            return
                    except Exception:
                        continue

            threading.Thread(target=_push_copy_bg, daemon=True).start()

    mounted_letter = _mounted_letter_for_vault(vault_dir)
    open_target = Path(_drive_root(mounted_letter) + new_rel.replace("/", "\\")) if mounted_letter else cand
    _open_path_in_windows_shell(open_target if open_target.exists() else cand)
    return cand


_READONLY_INLINE_TEXT_EXTS = {".txt", ".md", ".csv", ".log", ".json", ".xml", ".ini", ".yaml", ".yml"}


def _open_native_readonly_text_viewer_async(file_name: str, text_content: str) -> None:
    """텍스트 파일(.txt 등)을 새 파일 생성 0개 · 타이핑/수정 100% 불가 순수 Win32 ES_READONLY 창으로 표시합니다."""
    if os.name != "nt":
        return

    def _viewer_worker() -> None:
        u32 = ctypes.windll.user32
        g32 = ctypes.windll.gdi32
        k32 = ctypes.windll.kernel32
        cls_name = f"GhostiWorkReadOnlyViewer_{os.getpid()}_{secrets.token_hex(4)}"
        h_inst = None
        f_edit = None
        hwnd_edit_box = [0]
        try:
            WNDPROC = ctypes.WINFUNCTYPE(
                ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM
            )

            class WNDCLASSEXW(ctypes.Structure):
                _fields_ = [
                    ("cbSize", wintypes.UINT),
                    ("style", wintypes.UINT),
                    ("lpfnWndProc", WNDPROC),
                    ("cbClsExtra", ctypes.c_int),
                    ("cbWndExtra", ctypes.c_int),
                    ("hInstance", wintypes.HINSTANCE),
                    ("hIcon", wintypes.HICON),
                    ("hCursor", wintypes.HANDLE),
                    ("hbrBackground", wintypes.HBRUSH),
                    ("lpszMenuName", wintypes.LPCWSTR),
                    ("lpszClassName", wintypes.LPCWSTR),
                    ("hIconSm", wintypes.HICON),
                ]

            k32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
            k32.GetModuleHandleW.restype = wintypes.HMODULE
            u32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
            u32.DefWindowProcW.restype = ctypes.c_ssize_t
            u32.CreateWindowExW.argtypes = [
                wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD,
                ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, wintypes.LPVOID,
            ]
            u32.CreateWindowExW.restype = wintypes.HWND
            u32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
            u32.SendMessageW.restype = ctypes.c_ssize_t
            u32.LoadCursorW.argtypes = [wintypes.HINSTANCE, ctypes.c_void_p]
            u32.LoadCursorW.restype = wintypes.HICON
            u32.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
            u32.MoveWindow.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.BOOL]
            u32.RegisterClassExW.argtypes = [ctypes.POINTER(WNDCLASSEXW)]
            u32.RegisterClassExW.restype = wintypes.ATOM
            u32.UnregisterClassW.argtypes = [wintypes.LPCWSTR, wintypes.HINSTANCE]
            u32.UnregisterClassW.restype = wintypes.BOOL
            u32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
            u32.UpdateWindow.argtypes = [wintypes.HWND]
            u32.SetForegroundWindow.argtypes = [wintypes.HWND]
            u32.DestroyWindow.argtypes = [wintypes.HWND]
            u32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
            u32.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
            u32.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
            g32.CreateFontW.argtypes = [
                ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD,
                wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, wintypes.LPCWSTR,
            ]
            g32.CreateFontW.restype = wintypes.HFONT
            g32.DeleteObject.argtypes = [wintypes.HGDIOBJ]

            def _wnd_proc(hwnd, msg, wparam, lparam):
                if msg == 0x0005:  # WM_SIZE
                    if hwnd_edit_box[0]:
                        w = lparam & 0xFFFF
                        h = (lparam >> 16) & 0xFFFF
                        u32.MoveWindow(hwnd_edit_box[0], 0, 0, w, h, True)
                    return 0
                if msg == 0x0010:  # WM_CLOSE
                    u32.DestroyWindow(hwnd)
                    return 0
                if msg == 0x0002:  # WM_DESTROY
                    u32.PostQuitMessage(0)
                    return 0
                return u32.DefWindowProcW(hwnd, msg, wparam, lparam)

            wnd_proc_cb = WNDPROC(_wnd_proc)
            h_inst = k32.GetModuleHandleW(None)
            wc = WNDCLASSEXW()
            wc.cbSize = ctypes.sizeof(WNDCLASSEXW)
            wc.lpfnWndProc = wnd_proc_cb
            wc.hInstance = h_inst
            wc.hCursor = u32.LoadCursorW(None, ctypes.c_void_p(32512))
            wc.hbrBackground = wintypes.HBRUSH(6)  # COLOR_WINDOW + 1
            wc.lpszClassName = cls_name
            if not u32.RegisterClassExW(ctypes.byref(wc)):
                return

            WS_OVERLAPPEDWINDOW = 0x00CF0000
            WS_VISIBLE = 0x10000000
            WS_CHILD = 0x40000000
            WS_VSCROLL = 0x00200000
            WS_HSCROLL = 0x00100000
            ES_MULTILINE = 0x0004
            ES_AUTOVSCROLL = 0x0040
            ES_AUTOHSCROLL = 0x0080
            ES_READONLY = 0x0800

            title = f"[읽기 전용 · 수정 불가] {file_name} — 귀신같이 업무 공유"
            hwnd_main = u32.CreateWindowExW(
                0,
                cls_name,
                title,
                WS_OVERLAPPEDWINDOW | WS_VISIBLE,
                160,
                120,
                760,
                540,
                None,
                None,
                h_inst,
                None,
            )
            if not hwnd_main:
                return

            rect = wintypes.RECT()
            u32.GetClientRect(hwnd_main, ctypes.byref(rect))
            hwnd_edit = u32.CreateWindowExW(
                0,
                "EDIT",
                text_content.replace("\r\n", "\n").replace("\n", "\r\n"),
                WS_CHILD | WS_VISIBLE | WS_VSCROLL | WS_HSCROLL | ES_MULTILINE | ES_AUTOVSCROLL | ES_AUTOHSCROLL | ES_READONLY,
                0,
                0,
                max(100, rect.right - rect.left),
                max(100, rect.bottom - rect.top),
                hwnd_main,
                None,
                h_inst,
                None,
            )
            hwnd_edit_box[0] = hwnd_edit
            f_edit = g32.CreateFontW(-15, 0, 0, 0, 400, 0, 0, 0, 129, 0, 0, 5, 0, "Malgun Gothic")
            if hwnd_edit and f_edit:
                u32.SendMessageW(hwnd_edit, 0x0030, f_edit, 1)  # WM_SETFONT

            u32.ShowWindow(hwnd_main, 5)
            u32.UpdateWindow(hwnd_main)
            u32.SetForegroundWindow(hwnd_main)

            msg_struct = wintypes.MSG()
            while u32.GetMessageW(ctypes.byref(msg_struct), None, 0, 0) > 0:
                u32.TranslateMessage(ctypes.byref(msg_struct))
                u32.DispatchMessageW(ctypes.byref(msg_struct))
        except Exception:
            pass
        finally:
            try:
                if h_inst:
                    u32.UnregisterClassW(cls_name, h_inst)
            except Exception:
                pass
            if f_edit:
                try:
                    g32.DeleteObject(f_edit)
                except Exception:
                    pass

    threading.Thread(target=_viewer_worker, name="ghosti-work-readonly-viewer", daemon=True).start()


def _open_work_file_readonly_safe(full_p: Path) -> Optional[Path]:
    """원본 S:\\ 파일 덮어쓰기 위험이 0%가 되도록 읽기 전용으로 엽니다.
    - 텍스트 파일(.txt 등): 새 파일 생성 없이 수정 불가 순수 Win32 읽기 전용 뷰어로 즉시 표시.
    - 오피스/바이너리 문서: S:\\ 외부 임시 폴더(%LOCALAPPDATA%\\Merlin\\readonly_preview)에
      원본 파일명 그대로 OS 읽기 전용 속성(FILE_ATTRIBUTE_READONLY)을 걸어 엽니다."""
    try:
        import stat

        raw_bytes = read_work_file_bytes_safe(full_p)
        if full_p.suffix.lower() in _READONLY_INLINE_TEXT_EXTS:
            decoded = ""
            for enc in ("utf-8-sig", "utf-8", "cp949", "euc-kr"):
                try:
                    decoded = raw_bytes.decode(enc)
                    break
                except Exception:
                    continue
            else:
                decoded = raw_bytes.decode("utf-8", errors="replace")
            _open_native_readonly_text_viewer_async(full_p.name, decoded)
            return full_p

        ro_dir = _get_merlin_appdata_dir() / "readonly_preview"
        ro_dir.mkdir(parents=True, exist_ok=True)
        ro_target = ro_dir / full_p.name
        if ro_target.exists():
            try:
                os.chmod(ro_target, stat.S_IWRITE | stat.S_IREAD)
            except Exception:
                pass
        ro_target.write_bytes(raw_bytes)
        try:
            os.chmod(ro_target, stat.S_IREAD)
        except Exception:
            pass
        _open_path_in_windows_shell(ro_target)
        return ro_target
    except Exception:
        return None


def _show_work_conflict_choice_toast_async(
    full_p: Path,
    rel_p: str,
    other_owner: str,
    vault_dir: Path,
    editor_hwnd: Optional[int] = None,
) -> None:
    """화면 우측 하단 최상단(TopMost)에 순수 Win32 네이티브 3버튼 토스트창([창 닫기] / [읽기 전용으로 열기] / [다른 이름으로 새로 만들기])을 띄웁니다.
    (PyInstaller 패키지에 _tkinter가 포함되지 않아도 100% 무의존·스레드안전·10ms 즉시 표시 보장)"""
    if os.name != "nt" or full_p.suffix.lower() in _GOOGLE_COWORK_EXTS:
        return
    low_rp = rel_p.lower()
    now_m = time.monotonic()
    with _PEER_LOCK_HUB_LOCK:
        prev_shown = _ACTIVE_CONFLICT_DIALOG_RELS.get(low_rp, 0.0)
        if (now_m - prev_shown) < 5.0:
            return
        _ACTIVE_CONFLICT_DIALOG_RELS[low_rp] = now_m

    # 정공법: Win11 메모장(WinUI)/워드패드는 EnableWindow만으로는 키보드 입력·자동저장이 차단되지 않으므로,
    # 충돌 감지 즉시 방금 연 원본 편집기 창을 먼저 닫아버려 수정·저장 가능성을 0%로 원천 차단합니다.
    if editor_hwnd:
        try:
            _close_editor_window_for_file(full_p, editor_hwnd)
        except Exception:
            pass

    def _run_action(choice: str) -> None:
        try:
            if choice == "close":
                if editor_hwnd:
                    _close_editor_window_for_file(full_p, editor_hwnd)
            elif choice == "readonly":
                if editor_hwnd:
                    _close_editor_window_for_file(full_p, editor_hwnd)
                time.sleep(0.08)
                _open_work_file_readonly_safe(full_p)
            elif choice == "copy":
                if editor_hwnd:
                    _close_editor_window_for_file(full_p, editor_hwnd)
                time.sleep(0.08)
                _create_and_open_new_named_work_copy(full_p, vault_dir)
        finally:
            with _PEER_LOCK_HUB_LOCK:
                _ACTIVE_CONFLICT_DIALOG_RELS[low_rp] = time.monotonic()

    def _ui_worker() -> None:
        u32 = ctypes.windll.user32
        g32 = ctypes.windll.gdi32
        k32 = ctypes.windll.kernel32
        cls_name = f"GhostiWorkConflictToast_{os.getpid()}_{secrets.token_hex(4)}"
        h_inst = None
        bg_brush = None
        border_brush = None
        f_title = None
        f_bold = None
        f_body = None
        chosen = [""]
        try:
            WNDPROC = ctypes.WINFUNCTYPE(
                ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM
            )

            class WNDCLASSEXW(ctypes.Structure):
                _fields_ = [
                    ("cbSize", wintypes.UINT),
                    ("style", wintypes.UINT),
                    ("lpfnWndProc", WNDPROC),
                    ("cbClsExtra", ctypes.c_int),
                    ("cbWndExtra", ctypes.c_int),
                    ("hInstance", wintypes.HINSTANCE),
                    ("hIcon", wintypes.HICON),
                    ("hCursor", wintypes.HICON),
                    ("hbrBackground", wintypes.HBRUSH),
                    ("lpszMenuName", wintypes.LPCWSTR),
                    ("lpszClassName", wintypes.LPCWSTR),
                    ("hIconSm", wintypes.HICON),
                ]

            class PAINTSTRUCT(ctypes.Structure):
                _fields_ = [
                    ("hdc", wintypes.HDC),
                    ("fErase", wintypes.BOOL),
                    ("rcPaint", wintypes.RECT),
                    ("fRestore", wintypes.BOOL),
                    ("fIncUpdate", wintypes.BOOL),
                    ("rgbReserved", ctypes.c_byte * 32),
                ]

            k32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
            k32.GetModuleHandleW.restype = wintypes.HMODULE
            u32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
            u32.DefWindowProcW.restype = ctypes.c_ssize_t
            u32.CreateWindowExW.argtypes = [
                wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD,
                ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, wintypes.LPVOID,
            ]
            u32.CreateWindowExW.restype = wintypes.HWND
            u32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
            u32.SendMessageW.restype = ctypes.c_ssize_t
            u32.LoadCursorW.argtypes = [wintypes.HINSTANCE, ctypes.c_void_p]
            u32.LoadCursorW.restype = wintypes.HICON
            u32.BeginPaint.argtypes = [wintypes.HWND, ctypes.POINTER(PAINTSTRUCT)]
            u32.BeginPaint.restype = wintypes.HDC
            u32.EndPaint.argtypes = [wintypes.HWND, ctypes.POINTER(PAINTSTRUCT)]
            u32.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
            u32.FrameRect.argtypes = [wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.HBRUSH]
            u32.RegisterClassExW.argtypes = [ctypes.POINTER(WNDCLASSEXW)]
            u32.RegisterClassExW.restype = wintypes.ATOM
            u32.UnregisterClassW.argtypes = [wintypes.LPCWSTR, wintypes.HINSTANCE]
            u32.UnregisterClassW.restype = wintypes.BOOL
            u32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
            u32.UpdateWindow.argtypes = [wintypes.HWND]
            u32.SetForegroundWindow.argtypes = [wintypes.HWND]
            u32.DestroyWindow.argtypes = [wintypes.HWND]
            u32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
            u32.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
            u32.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
            u32.SystemParametersInfoW.argtypes = [wintypes.UINT, wintypes.UINT, wintypes.LPVOID, wintypes.UINT]
            u32.SystemParametersInfoW.restype = wintypes.BOOL
            g32.CreateSolidBrush.argtypes = [wintypes.COLORREF]
            g32.CreateSolidBrush.restype = wintypes.HBRUSH
            g32.SetBkMode.argtypes = [wintypes.HDC, ctypes.c_int]
            g32.SetTextColor.argtypes = [wintypes.HDC, wintypes.COLORREF]
            g32.CreateFontW.argtypes = [
                ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD,
                wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD,
                wintypes.LPCWSTR,
            ]
            g32.CreateFontW.restype = wintypes.HFONT
            g32.DeleteObject.argtypes = [wintypes.HGDIOBJ]

            h_inst = k32.GetModuleHandleW(None)
            bg_rgb = 0x00EBFFFD  # warm cream (#FDFFEB / #FFFBEB in BGR: 0x00EBFF...)
            bg_rgb = 0x00EBFAFF  # RGB(255, 250, 235) = #FFFAEB
            border_rgb = 0x000B9EF5  # RGB(245, 158, 11) = #F59E0B
            bg_brush = g32.CreateSolidBrush(bg_rgb)
            border_brush = g32.CreateSolidBrush(border_rgb)
            f_title = g32.CreateFontW(-17, 0, 0, 0, 700, 0, 0, 0, 129, 0, 0, 5, 0, "Malgun Gothic")
            f_bold = g32.CreateFontW(-13, 0, 0, 0, 700, 0, 0, 0, 129, 0, 0, 5, 0, "Malgun Gothic")
            f_body = g32.CreateFontW(-13, 0, 0, 0, 400, 0, 0, 0, 129, 0, 0, 5, 0, "Malgun Gothic")

            ID_BTN_CLOSE = 1001
            ID_BTN_READONLY = 1002
            ID_BTN_COPY = 1003
            ID_BTN_DISMISS = 1004
            WM_DESTROY = 0x0002
            WM_PAINT = 0x000F
            WM_CLOSE = 0x0010
            WM_SETFONT = 0x0030
            WM_COMMAND = 0x0111
            WM_CTLCOLORSTATIC = 0x0138

            def _wnd_proc(hwnd: int, msg: int, wparam: int, lparam: int) -> int:
                if msg == WM_CTLCOLORSTATIC:
                    g32.SetBkMode(wparam, 1)  # TRANSPARENT
                    g32.SetTextColor(wparam, 0x000F3578)  # dark amber-brown
                    return int(bg_brush or 0)
                if msg == WM_PAINT:
                    ps = PAINTSTRUCT()
                    hdc = u32.BeginPaint(hwnd, ctypes.byref(ps))
                    rc = wintypes.RECT()
                    u32.GetClientRect(hwnd, ctypes.byref(rc))
                    u32.FrameRect(hdc, ctypes.byref(rc), border_brush)
                    rc_in = wintypes.RECT(rc.left + 1, rc.top + 1, rc.right - 1, rc.bottom - 1)
                    u32.FrameRect(hdc, ctypes.byref(rc_in), border_brush)
                    u32.EndPaint(hwnd, ctypes.byref(ps))
                    return 0
                if msg == WM_COMMAND:
                    cmd_id = int(wparam) & 0xFFFF
                    if cmd_id == ID_BTN_CLOSE:
                        chosen[0] = "close"
                        u32.DestroyWindow(hwnd)
                        return 0
                    if cmd_id == ID_BTN_READONLY:
                        chosen[0] = "readonly"
                        u32.DestroyWindow(hwnd)
                        return 0
                    if cmd_id == ID_BTN_COPY:
                        chosen[0] = "copy"
                        u32.DestroyWindow(hwnd)
                        return 0
                    if cmd_id == ID_BTN_DISMISS:
                        chosen[0] = "dismiss"
                        u32.DestroyWindow(hwnd)
                        return 0
                if msg == WM_CLOSE:
                    chosen[0] = chosen[0] or "dismiss"
                    u32.DestroyWindow(hwnd)
                    return 0
                if msg == WM_DESTROY:
                    u32.PostQuitMessage(0)
                    return 0
                return u32.DefWindowProcW(hwnd, msg, wparam, lparam)

            wndproc_cb = WNDPROC(_wnd_proc)
            wc = WNDCLASSEXW()
            wc.cbSize = ctypes.sizeof(WNDCLASSEXW)
            wc.style = 0x0003  # CS_HREDRAW | CS_VREDRAW
            wc.lpfnWndProc = wndproc_cb
            wc.hInstance = h_inst
            wc.hCursor = u32.LoadCursorW(None, ctypes.c_void_p(32512))  # IDC_ARROW
            wc.hbrBackground = bg_brush
            wc.lpszClassName = cls_name
            if not u32.RegisterClassExW(ctypes.byref(wc)):
                raise RuntimeError("RegisterClassExW failed")

            win_w, win_h = 520, 192
            work_rc = wintypes.RECT()
            if u32.SystemParametersInfoW(0x0030, 0, ctypes.byref(work_rc), 0):  # SPI_GETWORKAREA
                pos_x = max(20, int(work_rc.right) - win_w - 24)
                pos_y = max(20, int(work_rc.bottom) - win_h - 20)
            else:
                sw = int(u32.GetSystemMetrics(0) or 1920)
                sh = int(u32.GetSystemMetrics(1) or 1080)
                pos_x = max(20, sw - win_w - 24)
                pos_y = max(20, sh - win_h - 68)

            # WS_EX_TOPMOST(0x8) | WS_EX_TOOLWINDOW(0x80), WS_POPUP(0x80000000) (컨트롤 완성 후 ShowWindow)
            hwnd_main = u32.CreateWindowExW(
                0x00000088,
                cls_name,
                "귀신같이 · 업무 공유 파일 사용 중 안내",
                0x80000000,
                pos_x,
                pos_y,
                win_w,
                win_h,
                None,
                None,
                h_inst,
                None,
            )
            if not hwnd_main:
                raise RuntimeError("CreateWindowExW failed")

            WS_CHILD_VIS = 0x50000000
            WS_BTN = 0x50010000  # WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_PUSHBUTTON

            def _add_ctrl(c_cls: str, text: str, style: int, x: int, y: int, w: int, h: int, cid: int, font: Any) -> int:
                h_c = u32.CreateWindowExW(0, c_cls, text, style, x, y, w, h, hwnd_main, ctypes.c_void_p(cid), h_inst, None)
                if h_c and font:
                    u32.SendMessageW(h_c, WM_SETFONT, font, 1)
                return int(h_c or 0)

            _add_ctrl("STATIC", f"⚠️ 이미 {other_owner}님이 사용 중인 파일입니다", WS_CHILD_VIS, 20, 16, 448, 26, 0, f_title)
            _add_ctrl("BUTTON", "✕", WS_BTN, 476, 12, 28, 26, ID_BTN_DISMISS, f_bold)
            _add_ctrl("STATIC", f"파일: {full_p.name}", WS_CHILD_VIS, 20, 48, 480, 22, 0, f_bold)
            _add_ctrl(
                "STATIC",
                "동시 수정으로 내용이 덮어써지는 것을 막기 위해\n창을 닫거나, 읽기 전용으로 열거나, 다른 이름으로 새로 만들어 작업해 주세요.",
                WS_CHILD_VIS,
                20,
                76,
                480,
                42,
                0,
                f_body,
            )
            _add_ctrl("BUTTON", "창 닫기", WS_BTN, 20, 132, 110, 38, ID_BTN_CLOSE, f_bold)
            _add_ctrl("BUTTON", "읽기 전용으로 열기", WS_BTN, 138, 132, 160, 38, ID_BTN_READONLY, f_bold)
            _add_ctrl("BUTTON", "다른 이름으로 새로 만들기", WS_BTN, 306, 132, 194, 38, ID_BTN_COPY, f_bold)

            try:
                u32.MessageBeep(0x00000030)  # MB_ICONEXCLAMATION
            except Exception:
                pass
            u32.ShowWindow(hwnd_main, 5)  # SW_SHOW
            u32.UpdateWindow(hwnd_main)
            u32.SetForegroundWindow(hwnd_main)

            msg_struct = wintypes.MSG()
            while u32.GetMessageW(ctypes.byref(msg_struct), None, 0, 0) > 0:
                u32.TranslateMessage(ctypes.byref(msg_struct))
                u32.DispatchMessageW(ctypes.byref(msg_struct))

            if chosen[0] in ("close", "readonly", "copy"):
                _run_action(chosen[0])
            else:
                # [✕] 버튼으로 닫아도 원본 동시 수정 사고를 막기 위해 방금 연 원본 창을 안전하게 닫습니다.
                _run_action("close")
        except Exception:
            try:
                # 최후 폴백: Win32 네이티브 메시지박스 (예=읽기 전용으로 열기 / 아니오=다른 이름으로 새로 만들기 / 취소=창 닫기)
                MB_YESNOCANCEL = 0x00000003
                MB_ICONWARNING = 0x00000030
                MB_TOPMOST = 0x00040000
                rc_mb = int(
                    u32.MessageBoxW(
                        None,
                        f"이미 {other_owner}님이 사용 중인 파일입니다.\n파일: {full_p.name}\n\n"
                        "[예] 읽기 전용으로 열기\n[아니오] 다른 이름으로 새로 만들기\n[취소] 방금 연 창 닫기",
                        "귀신같이 · 업무 공유 파일 사용 중 안내",
                        MB_YESNOCANCEL | MB_ICONWARNING | MB_TOPMOST,
                    )
                )
                if rc_mb == 6:  # IDYES
                    _run_action("readonly")
                elif rc_mb == 7:  # IDNO
                    _run_action("copy")
                elif rc_mb == 2:  # IDCANCEL
                    _run_action("close")
            except Exception:
                pass
        finally:
            try:
                if h_inst:
                    u32.UnregisterClassW(cls_name, h_inst)
            except Exception:
                pass
            for obj_h in (bg_brush, border_brush, f_title, f_bold, f_body):
                if obj_h:
                    try:
                        g32.DeleteObject(obj_h)
                    except Exception:
                        pass

    threading.Thread(target=_ui_worker, name="ghosti-work-conflict-toast", daemon=True).start()


def check_and_handle_work_file_open_conflict(target_path_str: str) -> bool:
    """귀신검색창(Ctrl+0) 등에서 파일을 열기 직전 호출:
    S:\\ 업무 공유 파일이고 타인이 사용 중이면 원본을 열지 않고 즉시 선택 토스트창을 띄운 뒤 True를 반환합니다."""
    if os.name != "nt" or not target_path_str:
        return False
    try:
        p = Path(os.path.abspath(target_path_str))
        if p.suffix.lower() in _GOOGLE_COWORK_EXTS:
            return False
        cfg = _load_sdrive_config()
        if cfg.get("workEntitlementLocked") is True:
            return False
        vault_dir = get_work_vault_dir(ensure_dirs=False)
        if not vault_dir.exists():
            return False
        mounted_letter = _mounted_letter_for_vault(vault_dir)
        rel_p = ""
        try:
            rel_p = str(p.relative_to(vault_dir)).replace("\\", "/")
            full_p = p
        except ValueError:
            if mounted_letter and os.path.normcase(p.drive) == os.path.normcase(mounted_letter.rstrip("\\")):
                sub = str(p)[len(p.drive) :].lstrip("\\/")
                cand = _safe_resolve_inside_vault(vault_dir, sub.replace("\\", "/"))
                if cand is not None and cand.exists():
                    full_p = cand
                    rel_p = str(cand.relative_to(vault_dir)).replace("\\", "/")
                else:
                    return False
            else:
                return False

        other_owner = _lookup_other_owner_for_rel(rel_p)
        if not other_owner and not bool(cfg.get("isWorkHost")):
            # 팀원 PC에서 아직 캐시가 비어 있을 경우 방장 터널에 초단기 즉시 확인 (내 peerId 제외로 동명이인도 100% 구분)
            my_peer_id = _get_or_create_local_lock_peer_id()
            p_url = str(cfg.get("peerTunnelUrl") or "").strip().rstrip("/")
            p_key = str(cfg.get("peerTunnelAccessKey") or "").strip()
            if not p_url:
                p_url, p_key = _resolve_peer_tunnel_url_from_server_bridge(cfg)
            for attempt_idx in range(2):
                if not p_url:
                    break
                try:
                    req = urllib.request.Request(
                        f"{p_url}/__work/locks?excludePeerId={urllib.parse.quote(my_peer_id)}",
                        method="GET",
                        headers={
                            "Origin": "https://ghosti.sundreamer.app",
                            **({"X-Ghosti-Work-Key": p_key} if p_key else {}),
                        },
                    )
                    with urllib.request.urlopen(req, timeout=1.5) as resp:
                        j = json.loads(resp.read().decode("utf-8", errors="ignore") or "{}")
                        lmap = j.get("locks") if isinstance(j, dict) else {}
                        if isinstance(lmap, dict):
                            for k_rp, v_ow in lmap.items():
                                if str(k_rp).replace("\\", "/").lower() == rel_p.lower() and v_ow:
                                    other_owner = str(v_ow)
                                    break
                    break
                except Exception:
                    if attempt_idx == 0:
                        p_url, p_key = _resolve_peer_tunnel_url_from_server_bridge(cfg, force=True)
        if other_owner:
            _show_work_conflict_choice_toast_async(full_p, rel_p, other_owner, vault_dir, editor_hwnd=None)
            return True
    except Exception:
        return False
    return False


def _sync_and_rescue_host_explorer_vault(
    vault_dir: Path,
    cfg: Dict[str, Any],
    my_name: str,
    seeded_vault_box: List[str],
) -> None:
    """Windows subst 가상 드라이브(S:\\) 및 Google Drive(G:\\)는 자체 $Recycle.Bin이 없어(0x80070003)
    윈도우 파일탐색기에서 Delete로 지우면 휴지통에 들어가지 않고 바로 소멸되는 OS 제약을 근본 해결합니다:
    - 평상시 로컬 NTFS는 0 Byte 하드링크(os.link), 가상드라이브(G:\\)는 변경분 스냅샷으로 안전 가드를 유지하고,
    - 탐색기 S:\\에서 파일 삭제 감지 즉시 실제 윈도우 바탕화면 [휴지통]에 원본 파일명 그대로 안착시킨 뒤
      서버 Tombstone 및 실시간 동기화 신호를 즉시 전파합니다 (파일 이름 변경 MoveFile은 자동 식별해 오탐 0건)."""
    if not vault_dir.is_dir():
        return
    # Windows [휴지통]에서 [복원]한 가상 드라이브(N:\, G:\) 파일이 _recycle_bin_bridge로 돌아왔으면 즉시 원래 S:\로 자동 복귀
    reclaimed_rels = _reclaim_restored_recycle_bridge_files(vault_dir) if bool(cfg.get("isWorkHost")) else []
    hidden_rel_set = set(cfg.get("hiddenRelPaths") or [])
    cur_entries, _, scan_complete = _scan_work_vault(vault_dir, hidden_rel_set, include_hidden=False)
    if not scan_complete or not vault_dir.is_dir():
        return

    vault_norm = os.path.normcase(os.path.abspath(str(vault_dir)))
    is_initial_seed = seeded_vault_box[0] != vault_norm
    guard_root = _get_explorer_recycle_guard_dir(vault_dir)

    with _EXPLORER_RECYCLE_GUARD_LOCK:
        guard_root.mkdir(parents=True, exist_ok=True)
        cur_by_rel: Dict[str, Tuple[Path, os.stat_result]] = {
            rel_p: (full_p, st) for full_p, rel_p, st in cur_entries
        }
        guard_entries, _, guard_scan_ok = _scan_work_vault(guard_root, set(), include_hidden=True)
        guard_by_rel: Dict[str, Tuple[Path, os.stat_result]] = {
            g_rel: (g_full, g_st) for g_full, g_rel, g_st in guard_entries
        }

        rescued_tombs: Dict[str, Any] = {}
        rescued_rels: List[str] = []
        now_iso = _iso_utc()

        # 1) 초기 시드 이후 탐색기 S:\에서 사라진 파일 구출 -> 윈도우 [휴지통] 이동 (이름 변경은 자동 이동 처리)
        if not is_initial_seed and guard_scan_ok:
            brand_new_rels = [r for r in cur_by_rel.keys() if r not in guard_by_rel]
            claimed_new_rels: set = set()
            for g_rel, (g_full, g_st) in list(guard_by_rel.items()):
                if g_rel in cur_by_rel:
                    continue
                cand_v = _safe_resolve_inside_vault(vault_dir, g_rel)
                if cand_v is not None and cand_v.exists():
                    continue

                # 탐색기 내 파일 이름 변경(F2) / 하위 폴더 이동 식별
                renamed_to_rel = ""
                for nr in brand_new_rels:
                    if nr in claimed_new_rels:
                        continue
                    n_full, n_st = cur_by_rel[nr]
                    if g_st.st_ino and n_st.st_ino and g_st.st_ino == n_st.st_ino:
                        renamed_to_rel = nr
                        break
                    if (
                        g_st.st_size > 0
                        and n_st.st_size == g_st.st_size
                        and abs(float(n_st.st_mtime) - float(g_st.st_mtime)) <= 3.0
                    ):
                        try:
                            if hashlib.sha256(g_full.read_bytes()).digest() == hashlib.sha256(
                                read_work_file_bytes_safe(n_full)
                            ).digest():
                                renamed_to_rel = nr
                                break
                        except Exception:
                            pass

                if renamed_to_rel:
                    claimed_new_rels.add(renamed_to_rel)
                    new_guard_p = _safe_resolve_inside_vault(guard_root, renamed_to_rel)
                    if new_guard_p is not None:
                        try:
                            new_guard_p.parent.mkdir(parents=True, exist_ok=True)
                            os.replace(str(g_full), str(new_guard_p))
                            guard_by_rel[renamed_to_rel] = (new_guard_p, new_guard_p.stat())
                        except Exception:
                            g_full.unlink(missing_ok=True)
                    else:
                        g_full.unlink(missing_ok=True)
                    rescued_tombs[g_rel] = {"deletedAt": now_iso, "deletedBy": my_name}
                    rescued_rels.append(g_rel)
                    continue

                # 0바이트 임시 '새 텍스트 문서'가 내용 없이 사라진 경우는 휴지통 오염 생략
                is_empty_untitled = g_st.st_size == 0 and g_full.name.startswith(("새 ", "New "))
                logical_v_path = cand_v if cand_v is not None else (vault_dir / g_rel)
                if not is_empty_untitled and g_full.is_file():
                    _stage_file_into_undo_vault(g_full, logical_v_path)
                    token = secrets.token_hex(6)
                    bridge_dir = _get_recycle_bridge_root() / token
                    try:
                        bridge_dir.mkdir(parents=True, exist_ok=True)
                        staged_p = bridge_dir / g_full.name
                        os.replace(str(g_full), str(staged_p))
                        if _shell_recycle_path_win32(staged_p):
                            _record_recycle_bridge_manifest(token, g_rel, vault_dir)
                    except Exception:
                        pass
                    finally:
                        shutil.rmtree(str(bridge_dir), ignore_errors=True)
                try:
                    g_full.unlink(missing_ok=True)
                except Exception:
                    pass
                rescued_tombs[g_rel] = {"deletedAt": now_iso, "deletedBy": my_name}
                rescued_rels.append(g_rel)

        # 2) 새로 추가·수정된 S:\ 파일을 가드에 반영 (로컬 NTFS는 0 Byte os.link 최우선)
        added_or_modified = False
        for rel_p, (full_p, v_st) in cur_by_rel.items():
            if v_st.st_size > WORK_MAX_FILE_BYTES:
                continue
            g_pair = guard_by_rel.get(rel_p)
            if g_pair is not None:
                _, g_st = g_pair
                if (
                    (g_st.st_ino and v_st.st_ino and g_st.st_ino == v_st.st_ino)
                    or (
                        g_st.st_size == v_st.st_size
                        and abs(float(g_st.st_mtime) - float(v_st.st_mtime)) <= 2.0
                    )
                    or (
                        full_p.suffix.lower() in _GOOGLE_COWORK_EXTS
                        and abs(float(g_st.st_mtime) - float(v_st.st_mtime)) <= 2.0
                    )
                ):
                    continue
            g_dest = _safe_resolve_inside_vault(guard_root, rel_p)
            if g_dest is None:
                continue
            try:
                g_dest.parent.mkdir(parents=True, exist_ok=True)
                if g_dest.exists():
                    g_dest.unlink(missing_ok=True)
                linked_ok = False
                try:
                    os.link(str(full_p), str(g_dest))
                    linked_ok = True
                except OSError:
                    pass
                if not linked_ok:
                    try:
                        shutil.copy2(str(full_p), str(g_dest))
                    except OSError:
                        raw_g = read_work_file_bytes_safe(full_p)
                        g_dest.write_bytes(raw_g)
                        try:
                            os.utime(str(g_dest), (v_st.st_mtime, v_st.st_mtime))
                        except Exception:
                            pass
                if not is_initial_seed:
                    added_or_modified = True
            except Exception:
                continue

        seeded_vault_box[0] = vault_norm

    is_host_pc = bool(cfg.get("isWorkHost"))
    # 휴지통에서 복원된 파일(가상드라이브 브리지 자동 회수 + 로컬 C:\ 직접 휴지통 복원)이 deletedTombstones에 남아있으면 즉시 해제해 재삭제 원천 차단
    cur_tombs_snapshot = cfg.get("deletedTombstones") or {}
    restored_rels = sorted(
        set(reclaimed_rels)
        | {rp for rp in cur_by_rel.keys() if rp in cur_tombs_snapshot}
    )
    if restored_rels and is_host_pc:
        def _clear_restored_tombs(cur: Dict[str, Any]) -> None:
            tombs = dict(cur.get("deletedTombstones") or {})
            for rr in restored_rels:
                tombs.pop(rr, None)
            cur["deletedTombstones"] = tombs
            pend = [p for p in (cur.get("pendingExplorerDeletedRelPaths") or []) if p not in restored_rels]
            cur["pendingExplorerDeletedRelPaths"] = pend[-100:]
            cur["knownRelPaths"] = sorted(cur_by_rel.keys())
            cur["knownRelPathsVault"] = str(vault_dir)

        _mutate_sdrive_config(_clear_restored_tombs)
        threading.Thread(
            target=_notify_server_bridge_tunnel_url,
            kwargs={"sync_signal_kind": "file_restored"},
            daemon=True,
        ).start()

    if rescued_rels and is_host_pc:
        def _save_exp_del(cur: Dict[str, Any]) -> None:
            tombs = dict(cur.get("deletedTombstones") or {})
            tombs.update(rescued_tombs)
            cur["deletedTombstones"] = tombs
            pend = list(cur.get("pendingExplorerDeletedRelPaths") or [])
            for rr in rescued_rels:
                if rr not in pend:
                    pend.append(rr)
            cur["pendingExplorerDeletedRelPaths"] = pend[-100:]
            cur["knownRelPaths"] = sorted(cur_by_rel.keys())
            cur["knownRelPathsVault"] = str(vault_dir)

        _mutate_sdrive_config(_save_exp_del)
        threading.Thread(
            target=_notify_server_bridge_tunnel_url,
            kwargs={"extra_tombstones": rescued_tombs, "sync_signal_kind": "file_deleted"},
            daemon=True,
        ).start()
    elif added_or_modified and is_host_pc and not restored_rels:
        threading.Thread(
            target=_notify_server_bridge_tunnel_url,
            kwargs={"sync_signal_kind": "file_uploaded"},
            daemon=True,
        ).start()


def _autonomous_peer_mirror_sync_tick(
    cfg: Dict[str, Any], vault_dir: Path, last_synced_sig_box: List[str]
) -> None:
    """팀원 PC(2호컴 등)에서 웹 브라우저를 완전히 닫아둔 상태에서도 방장 PC 직통 터널·무저장 파이프로부터
    모든 공유 파일과 휴지통 삭제 내역을 S:\\ 로컬 미러 폴더에 1.8초 주기·4병렬 SHA-256 무결성 검증으로 동기화합니다."""
    is_invited_member = (
        str(cfg.get("workPlanId") or "").strip() == "work_invited_member"
        or (not bool(cfg.get("isWorkHost")) and bool(str(cfg.get("workRoomId") or "").strip()))
    )
    if (
        cfg.get("workEntitlementLocked") is True
        or bool(cfg.get("isWorkHost"))
        or not is_invited_member
        or not _same_path(vault_dir, _default_work_vault_dir())
    ):
        return
    if not _PULL_SYNC_MUTEX.acquire(blocking=False):
        return
    try:
        p_url = str(cfg.get("peerTunnelUrl") or "").strip().rstrip("/")
        p_key = str(cfg.get("peerTunnelAccessKey") or "").strip()
        p_lan_url = str(cfg.get("peerLanUrl") or "").strip().rstrip("/")
        if not p_url:
            p_url, p_key = _resolve_peer_tunnel_url_from_server_bridge(cfg)
        if not p_url and not p_lan_url:
            return

        active_base_url = p_url
        prev_url_sig = last_synced_sig_box[0]
        known_sig_q = ""
        if prev_url_sig.startswith(f"{p_url}::"):
            known_sig_q = prev_url_sig.split("::", 1)[1]

        remote_data: Optional[Dict[str, Any]] = None
        # 1순위: 같은 사내망/공유기 1단 LAN 직통(0.01초) 우선 시도 -> 실패 시 외부망 파이프(timeout=12.0초) 폴백
        candidate_bases: List[Tuple[str, float]] = []
        if p_lan_url:
            candidate_bases.append((p_lan_url, 1.8))
        if p_url:
            candidate_bases.append((p_url, 12.0))

        for attempt in range(2):
            for base_u, t_sec in candidate_bases:
                try:
                    qs_sig = f"&knownSig={urllib.parse.quote(known_sig_q)}" if known_sig_q else ""
                    req = urllib.request.Request(
                        f"{base_u}/__work/files?lite=1{qs_sig}",
                        method="GET",
                        headers={
                            "Origin": "https://ghosti.sundreamer.app",
                            **({"X-Ghosti-Work-Key": p_key} if p_key else {}),
                        },
                    )
                    with urllib.request.urlopen(req, timeout=t_sec) as resp:
                        parsed = json.loads(resp.read().decode("utf-8", errors="ignore") or "{}")
                        if resp.status == 200 and parsed.get("ok"):
                            remote_data = parsed
                            active_base_url = base_u
                            break
                except Exception:
                    continue
            if remote_data:
                break
            if attempt == 0:
                known_sig_q = ""
                p_url, p_key = _resolve_peer_tunnel_url_from_server_bridge(cfg, force=True)
                candidate_bases = []
                if p_lan_url:
                    candidate_bases.append((p_lan_url, 1.8))
                if p_url:
                    candidate_bases.append((p_url, 12.0))
                if not candidate_bases:
                    return
        if not remote_data:
            return

        # 방장 응답에 hostLanUrl이 포함되어 있으면 저장해 다음 틱부터 1단 LAN 직통(0.01초) 사용
        discovered_lan = str(remote_data.get("hostLanUrl") or "").strip().rstrip("/")
        if discovered_lan and discovered_lan != p_lan_url:
            p_lan_url = discovered_lan
            _save_sdrive_config({"peerLanUrl": p_lan_url})

        r_tombs = remote_data.get("localDeletedTombstones") if isinstance(remote_data.get("localDeletedTombstones"), dict) else {}
        if remote_data.get("unchanged") is True:
            # [로컬 누락 자가 치유]: 방장 listSig가 변하지 않았더라도(unchanged=True),
            # 팀원 PC 로컬 S:\의 실제 파일 수와 방장 fileCount가 다르면 즉시 전체 목록을 다시 받아 100% 복구합니다!
            need_full_resync = False
            try:
                remote_fc = int(remote_data.get("fileCount") or -1)
                if remote_fc >= 0:
                    loc_entries_chk, _, loc_ok_chk = _scan_work_vault(vault_dir, set(), include_hidden=True)
                    if loc_ok_chk and len(loc_entries_chk) != remote_fc:
                        need_full_resync = True
            except Exception:
                pass
            if not need_full_resync and r_tombs:
                cur_tombs_chk = cfg.get("deletedTombstones") or {}
                if not all(k in cur_tombs_chk for k in r_tombs.keys()):
                    need_full_resync = True
            if not need_full_resync:
                return
            # 파일 수 불일치 또는 신규 삭제 Tombstone 감지 시 전체 목록으로 1회 재조회
            last_synced_sig_box[0] = ""
            try:
                req_full = urllib.request.Request(
                    f"{active_base_url}/__work/files?lite=1",
                    method="GET",
                    headers={
                        "Origin": "https://ghosti.sundreamer.app",
                        **({"X-Ghosti-Work-Key": p_key} if p_key else {}),
                    },
                )
                with urllib.request.urlopen(req_full, timeout=12.0) as resp_full:
                    remote_data = json.loads(resp_full.read().decode("utf-8", errors="ignore") or "{}")
            except Exception:
                return

        if not isinstance(remote_data.get("files"), list):
            return

        r_files: List[Dict[str, Any]] = [f for f in (remote_data.get("files") or []) if isinstance(f, dict)]
        r_sig = str(remote_data.get("listSig") or "")
        r_scan_complete = bool(remote_data.get("scanComplete", False))
        r_tombs = remote_data.get("localDeletedTombstones") if isinstance(remote_data.get("localDeletedTombstones"), dict) else {}

        host_live_low = {
            str(rf.get("relPath") or "").strip().replace("\\", "/").lstrip("/").lower()
            for rf in r_files
            if str(rf.get("relPath") or "").strip()
        }
        host_tomb_low = {
            str(tk or "").strip().replace("\\", "/").lstrip("/").lower()
            for tk in r_tombs.keys()
            if str(tk or "").strip()
        }
        pending_del_low = {
            str(x or "").strip().replace("\\", "/").lstrip("/").lower()
            for x in (cfg.get("pendingExplorerDeletedRelPaths") or [])
            if str(x or "").strip()
        }

        removed_rels: set = set()
        added_rels: set = set()
        revived_rels: set = set()
        up_patch: Dict[str, str] = {}

        merged_tombs: Dict[str, Any] = {}
        for lk, lv in (cfg.get("deletedTombstones") or {}).items():
            clean_lk = str(lk or "").strip().replace("\\", "/").lstrip("/")
            if not clean_lk:
                continue
            # [방장 PC 실물 정본 100% 최우선 원칙]: 방장 정본(r_files)에 실물이 살아있으면 과거 Tombstone 즉시 소거
            if (
                clean_lk.lower() in host_live_low
                and clean_lk.lower() not in pending_del_low
            ):
                revived_rels.add(lk)
                revived_rels.add(clean_lk)
                continue
            merged_tombs[clean_lk] = lv
        for tk, tv in r_tombs.items():
            clean_tk = str(tk or "").strip().replace("\\", "/").lstrip("/")
            if not clean_tk:
                continue
            # 방장 정본(r_files)에 실물이 살아있는데 과거 Tombstone이 함께 왔더라도 실물을 100% 우선
            if (
                clean_tk.lower() in host_live_low
                and clean_tk.lower() not in pending_del_low
            ):
                revived_rels.add(tk)
                revived_rels.add(clean_tk)
                continue
            merged_tombs[clean_tk] = tv

        vault_dir.mkdir(parents=True, exist_ok=True)
        mount_or_unmount_s_drive({"action": "mount", "openExplorer": False})

        # 1) 삭제 Tombstone 반영 (영구 삭제 금지 -> OS 휴지통 안전 이동)
        for t_rel, t_info in list(merged_tombs.items()):
            clean_t = str(t_rel or "").strip().replace("\\", "/").lstrip("/")
            target_t = _safe_resolve_inside_vault(vault_dir, clean_t)
            if target_t and target_t.is_file() and not detect_file_lock_owner(target_t):
                del_ts = _parse_iso_mtime_sec(t_info.get("deletedAt") if isinstance(t_info, dict) else "")
                if del_ts <= 0 or target_t.stat().st_mtime <= del_ts + 5.0:
                    if _move_to_recycle_bin_safe(target_t):
                        removed_rels.add(clean_t)

        # 1.5) 팀원 PC 탐색기(S:\)에서 직접 새로 저장한 파일(다른 이름으로 저장·붙여넣기 등)을 방장 PC로 즉시 역업로드
        # (방장 폴더 전환으로 남은 과거 knownRelPaths나 삭제 Tombstone 파일은 절대 역업로드하지 않음)
        known_rel_low = {
            str(x or "").strip().replace("\\", "/").lstrip("/").lower()
            for x in (cfg.get("knownRelPaths") or [])
            if str(x or "").strip()
        }
        my_room_role = str(cfg.get("workRoomRole") or "").strip().lower()
        my_uploader_name = _get_my_work_display_name(cfg)
        auth_low = {
            str(rf.get("relPath") or "").strip().replace("\\", "/").lstrip("/").lower()
            for rf in r_files
            if str(rf.get("relPath") or "").strip()
        }
        if my_room_role != "viewer" and active_base_url:
            now_push_sec = time.time()
            cur_push_entries, _, _ = _scan_work_vault(vault_dir, set(), include_hidden=True)
            for cur_full_p, cur_rel_p, cur_st in cur_push_entries:
                rel_low = cur_rel_p.lower()
                if rel_low in auth_low or rel_low in known_rel_low or rel_low in host_tomb_low:
                    continue
                if rel_low in {k.lower() for k in merged_tombs.keys()}:
                    continue
                if (now_push_sec - float(cur_st.st_mtime)) > 120.0:
                    continue
                if cur_st.st_size > WORK_MAX_FILE_BYTES or cur_full_p.suffix.lower() in _BLOCKED_EXEC_EXTS:
                    continue
                if detect_file_lock_owner(cur_full_p):
                    continue
                try:
                    raw_up = read_work_file_bytes_safe(cur_full_p)
                    b64_up = base64.b64encode(raw_up).decode("ascii")
                    up_headers = {
                        "Content-Type": "application/json",
                        "Origin": "https://ghosti.sundreamer.app",
                        **({"X-Ghosti-Work-Key": p_key} if p_key else {}),
                    }
                    pushed_ok = False
                    if len(b64_up) > 700_000:
                        chunk_sz = 700_000
                        tot_c = (len(b64_up) + chunk_sz - 1) // chunk_sz
                        up_id = f"peer_{int(now_push_sec)}_{abs(hash(cur_rel_p)) % 100000}"
                        all_c_ok = True
                        for ci in range(tot_c):
                            c_body = json.dumps(
                                {
                                    "uploadId": up_id,
                                    "fileName": cur_full_p.name,
                                    "relPath": cur_rel_p,
                                    "chunkIndex": ci,
                                    "totalChunks": tot_c,
                                    "chunkBase64": b64_up[ci * chunk_sz : (ci + 1) * chunk_sz],
                                    "author": my_uploader_name,
                                },
                                ensure_ascii=False,
                            ).encode("utf-8")
                            c_req = urllib.request.Request(
                                f"{active_base_url}/__work/upload-chunk",
                                data=c_body,
                                method="POST",
                                headers=up_headers,
                            )
                            with urllib.request.urlopen(c_req, timeout=18.0) as c_resp:
                                c_j = json.loads(c_resp.read().decode("utf-8", errors="ignore") or "{}")
                                if not (c_resp.status == 200 and c_j.get("ok")):
                                    all_c_ok = False
                                    break
                        pushed_ok = all_c_ok
                    else:
                        u_body = json.dumps(
                            {
                                "fileName": cur_full_p.name,
                                "relPath": cur_rel_p,
                                "base64Data": b64_up,
                                "author": my_uploader_name,
                            },
                            ensure_ascii=False,
                        ).encode("utf-8")
                        u_req = urllib.request.Request(
                            f"{active_base_url}/__work/upload",
                            data=u_body,
                            method="POST",
                            headers=up_headers,
                        )
                        with urllib.request.urlopen(u_req, timeout=18.0) as u_resp:
                            u_j = json.loads(u_resp.read().decode("utf-8", errors="ignore") or "{}")
                            pushed_ok = bool(u_resp.status == 200 and u_j.get("ok"))
                    if pushed_ok:
                        auth_low.add(rel_low)
                        added_rels.add(cur_rel_p)
                        up_patch[cur_rel_p] = my_uploader_name
                        last_synced_sig_box[0] = ""
                except Exception:
                    pass

        # 2) 방장 정본에 없어진 구 파일 정리 (방장 스캔이 100% 완전하고, 1개 이상 정상 목록이 수신된 경우에만!)
        # [0개 응답 전량 삭제 차단 가드]: 방장 PC 재부팅·업데이트·구글드라이브 재연결 순간 일시적 0개 응답으로
        # 팀원 PC S:\의 모든 공유 파일이 통째로 사라지는 사고를 원천 차단합니다 (실제 삭제는 1번 Tombstone이 처리).
        if r_scan_complete:
            if auth_low:
                now_sec = time.time()
                cur_entries, _, _ = _scan_work_vault(vault_dir, set(), include_hidden=True)
                for cur_full_p, cur_rel_p, cur_st in cur_entries:
                    if cur_rel_p.lower() in auth_low:
                        continue
                    if (now_sec - float(cur_st.st_mtime)) < 15.0:
                        continue
                    if detect_file_lock_owner(cur_full_p):
                        continue
                    if _move_to_recycle_bin_safe(cur_full_p):
                        removed_rels.add(cur_rel_p)

        # 3) 누락되었거나 SHA-256 해시가 깨진(손상) 파일 4병렬 바이너리 직통 다운로드
        dl_jobs: List[Tuple[str, Path, int, str, float, str]] = []
        for rf in r_files:
            rel_p = str(rf.get("relPath") or "").strip().replace("\\", "/").lstrip("/")
            if not rel_p:
                continue
            target = _safe_resolve_inside_vault(vault_dir, rel_p)
            if target is None or target.suffix.lower() in _BLOCKED_EXEC_EXTS:
                continue
            r_mtime = _parse_iso_mtime_sec(rf.get("mtime"))
            r_sha = str(rf.get("sha256") or "").strip().lower()
            try:
                r_size = int(rf.get("size") or 0)
            except Exception:
                r_size = 0
            if r_size > WORK_MAX_FILE_BYTES:
                continue
            uploader = str(rf.get("author") or "").strip()

            tomb_e = merged_tombs.get(rel_p)
            if isinstance(tomb_e, dict):
                del_ts = _parse_iso_mtime_sec(tomb_e.get("deletedAt"))
                if del_ts <= 0 or r_mtime <= 0 or r_mtime <= del_ts + 5.0:
                    continue
                merged_tombs.pop(rel_p, None)
                revived_rels.add(rel_p)

            if target.exists() and target.is_file():
                if detect_file_lock_owner(target):
                    added_rels.add(rel_p)
                    continue
                st = target.stat()
                is_gdoc = target.suffix.lower() in (".gsheet", ".gdoc", ".gslides")
                # SHA-256을 크기·시각보다 먼저 대조하여 이전에 잘려서 저장된 손상 이미지까지 100% 자가 치유!
                if len(r_sha) == 64 and all(c in "0123456789abcdef" for c in r_sha) and not is_gdoc:
                    loc_meta = _extract_rich_preview_cached(target, st)
                    if str(loc_meta.get("sha256") or "").lower() == r_sha:
                        added_rels.add(rel_p)
                        continue
                elif is_gdoc:
                    loc_meta_g = _extract_rich_preview_cached(target, st)
                    if r_sha and str(loc_meta_g.get("sha256") or "").lower() == r_sha:
                        added_rels.add(rel_p)
                        continue
                elif r_size > 0 and st.st_size == r_size and r_mtime > 0 and abs(st.st_mtime - r_mtime) <= 3.0:
                    added_rels.add(rel_p)
                    continue
                if r_mtime > 0 and st.st_mtime > r_mtime + 2.0 and st.st_size > 0 and (r_size <= 0 or st.st_size == r_size):
                    added_rels.add(rel_p)
                    continue

            dl_jobs.append((rel_p, target, r_size, r_sha, r_mtime, uploader))

        any_failed = False
        if dl_jobs:
            # 외부망 파이프 502/타임아웃 폭주를 막기 위해 LAN 직통이면 4병렬, 외부 파이프면 2병렬로 안정 다운로드
            dl_base_url = active_base_url or p_url
            is_lan_dl = dl_base_url.startswith("http://")
            max_dl_workers = min(4 if is_lan_dl else 2, len(dl_jobs))
            with ThreadPoolExecutor(max_workers=max_dl_workers) as pool:
                fut_map = {
                    pool.submit(
                        _download_and_verify_peer_work_file,
                        dl_base_url,
                        p_key,
                        jb[0],
                        jb[1],
                        jb[2],
                        jb[3],
                        jb[4],
                    ): jb
                    for jb in dl_jobs
                }
                for fut in as_completed(fut_map):
                    jb = fut_map[fut]
                    try:
                        ok_dl = bool(fut.result())
                    except Exception:
                        ok_dl = False
                    if ok_dl:
                        if jb[5]:
                            up_patch[jb[0]] = jb[5]
                        added_rels.add(jb[0])
                    else:
                        any_failed = True

        if r_scan_complete:
            try:
                vault_norm = os.path.normcase(os.path.abspath(str(vault_dir)))
                for root_d, subdirs, files_d in os.walk(str(vault_dir), topdown=False):
                    if os.path.normcase(os.path.abspath(root_d)) == vault_norm:
                        continue
                    if not files_d and not subdirs:
                        try:
                            os.rmdir(root_d)
                        except OSError:
                            pass
            except Exception:
                pass

        if removed_rels or added_rels or revived_rels or up_patch:
            def _save_mirror_state(cur: Dict[str, Any]) -> None:
                cur["knownRelPaths"] = sorted((set(cur.get("knownRelPaths") or []) - removed_rels) | added_rels)
                cur["knownRelPathsVault"] = str(vault_dir)
                t_now = dict(cur.get("deletedTombstones") or {})
                t_now.update(merged_tombs)
                for rv in revived_rels:
                    t_now.pop(rv, None)
                cur["deletedTombstones"] = t_now
                if up_patch:
                    u_now = dict(cur.get("uploaderByRelPath") or {})
                    u_now.update(up_patch)
                    cur["uploaderByRelPath"] = u_now

            _mutate_sdrive_config(_save_mirror_state)

        if not any_failed and r_sig:
            last_synced_sig_box[0] = f"{p_url}::{r_sig}"
    finally:
        _PULL_SYNC_MUTEX.release()


def _ensure_work_conflict_guard_started() -> None:
    """탐색기(S:\\)에서 더블클릭으로 파일을 열었을 때 0.6초 내 3버튼 충돌 토스트를 띄우고,
    방장 PC에서는 탐색기 S:\\ 직접 삭제 시 윈도우 [휴지통] 안착 및 실시간 전파를,
    팀원 PC에서는 1.8초 주기 4병렬 SHA-256 무인 미러링을 수행하는 상시 워커."""
    global _CONFLICT_GUARD_STARTED
    if os.name != "nt":
        return
    with _PEER_LOCK_HUB_LOCK:
        if _CONFLICT_GUARD_STARTED:
            return
        _CONFLICT_GUARD_STARTED = True

    def _loop() -> None:
        prev_local_rels: set = set()
        first_tick = True
        my_peer_id = _get_or_create_local_lock_peer_id()
        last_peer_lock_exchange_mono = 0.0
        last_mirror_sync_mono = 0.0
        last_host_explorer_guard_mono = 0.0
        last_synced_sig_box = [""]
        seeded_vault_box = [""]
        while True:
            time.sleep(0.6)
            try:
                cfg = _load_sdrive_config()
                if cfg.get("workEntitlementLocked") is True:
                    prev_local_rels.clear()
                    last_synced_sig_box[0] = ""
                    seeded_vault_box[0] = ""
                    continue
                vault_dir = get_work_vault_dir(ensure_dirs=False)
                if not vault_dir.exists():
                    if not bool(cfg.get("isWorkHost")) and str(cfg.get("workPlanId") or "").strip() == "work_invited_member":
                        vault_dir = get_work_vault_dir(ensure_dirs=True)
                    else:
                        prev_local_rels.clear()
                        seeded_vault_box[0] = ""
                        continue
                my_name = _get_my_work_display_name(cfg)
                cur_local = _scan_local_open_work_locks_with_hwnd(vault_dir, my_name)
                cur_rels = set(cur_local.keys())
                now_tick = time.monotonic()

                # 방장 PC(또는 로컬 S:\ 운영 PC): 1.2초 주기로 탐색기 S:\ 삭제 시 윈도우 [휴지통] 구출 + 실시간 동기화 신호 전파
                if bool(cfg.get("isWorkHost")) and (now_tick - last_host_explorer_guard_mono) >= 1.2:
                    last_host_explorer_guard_mono = now_tick
                    _sync_and_rescue_host_explorer_vault(vault_dir, cfg, my_name, seeded_vault_box)

                # 팀원 PC인 경우: ① 1.2초 주기로 내 열림 목록 ↔ 타인 열림 목록 양방향 교환
                #               ② 1.8초 주기로 방장 S:\ 전 파일 무인 미러링 (방장 전용 삭제 감시기는 팀원 PC에서 실행 금지 -> 생성/소멸 충돌 원천 차단)
                if not bool(cfg.get("isWorkHost")):
                    if (now_tick - last_peer_lock_exchange_mono) >= 1.2:
                        last_peer_lock_exchange_mono = now_tick
                        p_url = str(cfg.get("peerTunnelUrl") or "").strip().rstrip("/")
                        p_key = str(cfg.get("peerTunnelAccessKey") or "").strip()
                        if not p_url:
                            p_url, p_key = _resolve_peer_tunnel_url_from_server_bridge(cfg)
                        if p_url:
                            for lock_try in range(2):
                                try:
                                    body_b = json.dumps(
                                        {
                                            "peerId": my_peer_id,
                                            "ownerNickname": my_name,
                                            "locks": {rp: info[0] for rp, info in cur_local.items()},
                                        },
                                        ensure_ascii=False,
                                    ).encode("utf-8")
                                    req = urllib.request.Request(
                                        f"{p_url}/__work/peer-locks",
                                        data=body_b,
                                        method="POST",
                                        headers={
                                            "Content-Type": "application/json",
                                            "Origin": "https://ghosti.sundreamer.app",
                                            **({"X-Ghosti-Work-Key": p_key} if p_key else {}),
                                        },
                                    )
                                    with urllib.request.urlopen(req, timeout=4.5) as resp:
                                        rj = json.loads(resp.read().decode("utf-8", errors="ignore") or "{}")
                                        o_locks = rj.get("otherLocks") if isinstance(rj, dict) else None
                                        if isinstance(o_locks, dict):
                                            now_m = time.monotonic()
                                            with _PEER_LOCK_HUB_LOCK:
                                                _REMOTE_OTHER_LOCKS_CACHE.clear()
                                                for k_rp, v_ow in o_locks.items():
                                                    c_rp = str(k_rp or "").strip().replace("\\", "/").lstrip("/")
                                                    c_ow = str(v_ow or "").strip()
                                                    if c_rp and c_ow:
                                                        _REMOTE_OTHER_LOCKS_CACHE[c_rp.lower()] = (c_rp, c_ow, now_m)
                                    break
                                except Exception:
                                    if lock_try == 0:
                                        p_url, p_key = _resolve_peer_tunnel_url_from_server_bridge(cfg, force=True)
                                        if not p_url:
                                            break

                    if (now_tick - last_mirror_sync_mono) >= 1.8:
                        last_mirror_sync_mono = now_tick
                        _autonomous_peer_mirror_sync_tick(_load_sdrive_config(), vault_dir, last_synced_sig_box)

                # 탐색기 충돌 감시는 별도 0.25초 초고속 스레드(_fast_conflict_loop)가 무블로킹으로 전담합니다.
            except Exception:
                pass

    def _fast_conflict_loop() -> None:
        """네트워크/미러링 블로킹과 완전히 분리된 0.25초 초고속 탐색기 동시열기 감지 스레드."""
        prev_local_rels: set = set()
        first_tick = True
        while True:
            time.sleep(0.25)
            try:
                cfg = _load_sdrive_config()
                if cfg.get("workEntitlementLocked") is True:
                    prev_local_rels.clear()
                    continue
                vault_dir = get_work_vault_dir(ensure_dirs=False)
                if not vault_dir.exists():
                    prev_local_rels.clear()
                    continue
                my_name = _get_my_work_display_name(cfg)
                cur_local = _scan_local_open_work_locks_with_hwnd(vault_dir, my_name)
                cur_rels = set(cur_local.keys())
                if first_tick:
                    prev_local_rels = cur_rels
                    first_tick = False
                    continue

                newly_opened = cur_rels - prev_local_rels
                prev_local_rels = cur_rels
                now_m = time.monotonic()
                for rel_p in newly_opened:
                    with _PEER_LOCK_HUB_LOCK:
                        created_at = _RECENT_SELF_CREATED_COPIES.get(rel_p.lower(), 0.0)
                    if (now_m - created_at) < 15.0:
                        continue
                    _my_ow, hwnd, full_p = cur_local[rel_p]
                    if full_p.suffix.lower() in _GOOGLE_COWORK_EXTS:
                        continue
                    other_owner = _lookup_other_owner_for_rel(rel_p)
                    if other_owner:
                        _show_work_conflict_choice_toast_async(
                            full_p, rel_p, other_owner, vault_dir, editor_hwnd=hwnd
                        )
            except Exception:
                pass

    threading.Thread(target=_loop, name="ghosti-work-explorer-sync-guard", daemon=True).start()
    threading.Thread(target=_fast_conflict_loop, name="ghosti-work-explorer-conflict-fast-guard", daemon=True).start()
