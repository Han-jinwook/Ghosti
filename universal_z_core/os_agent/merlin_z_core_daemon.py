#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
❖ Merlin_Z_Core Unified PC Daemon (merlin_z_core_daemon.py)
- 멀린 패밀리 16개 웹앱(귀신같이·3몬스터·센스톡·어그로필터·썬드리머 등)을 단일 표준 포트(127.0.0.1:5199)와
  '내장 소프트웨어 플러그인(Built-in Software Plugins)' 아키텍처로 통합 구동하는 마스터 PC 상주 데몬입니다.
- 유저는 오직 [Merlin_Z_Core_Setup.exe] 단 1개만 설치하면 되며, 추가 설치파일(0개)이나 크롬 확장팩(0개)이 필요 없습니다.
- 제공 기능:
  1. 시계 옆 시스템 트레이 상주 (pystray 지원 시 자동 활성화, 미설치 시 백그라운드 데몬 동작)
  2. 윈도우 시작 시 자동 실행 (HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\Merlin_Z_Core)
  3. 단일 표준 포트 127.0.0.1:5199 HTTP/JSON 브릿지:
     - GET  /__merlin/health        : 코어 버전, 자동실행 상태, 내장 플러그인 3종(ghosti_os, senstalk, aggrofilter) 상태 반환
     - POST /__merlin/query         : 단일 표준 게이트웨이 (plugin: "ghosti" | "senstalk" | "aggrofilter")
     - GET/POST /__zcore/*          : 귀신같이 & 3몬스터 OS 제어/포렌식/오버레이 플러그인 직결
     - GET/POST /api/senstalk/*     : 센스톡 6대 메신저 릴레이 발송 플러그인 직결 (구 28888 포트 완전 폐기 ➔ 5199 단일화)
     - GET/POST /api/aggrofilter/*  : 어그로필터 로컬 IP 유튜브 자막 추출 플러그인 직결 (크롬 확장팩 불필요)
"""

from __future__ import annotations

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from typing import Any, Dict

# [PyInstaller C-Bootloader 상속 오염 원천 차단]:
# 부모 .exe 종료 후 삭제된 _MEIxxxx\python312.dll 참조 팝업 크래시 및 종료 시 _MEI 삭제 실패 Warning 팝업을 막기 위해
# 기동 즉시 환경변수에서 _MEIPASS2 / _MEIPASS 소거 + PYINSTALLER_RESET_ENVIRONMENT=1 강제 설정
for _pyi_env_key in ("_MEIPASS2", "_MEIPASS"):
    os.environ.pop(_pyi_env_key, None)
os.environ["PYINSTALLER_RESET_ENVIRONMENT"] = "1"


def _is_mei_dir_in_use(mei_dir: Path) -> bool:
    """
    형제 프로세스(--seq-paste-daemon 등)가 해당 _MEI 폴더의 DLL/PYD를 메모리에 매핑해 실행 중인지 판별합니다.
    단 1개라도 잠겨 있으면 폴더 내부의 비잠금 파일(.tcl/.tk/.py/.png/.wav)을 절대 삭제하지 않도록 보호합니다!
    """
    try:
        for probe in mei_dir.iterdir():
            if probe.is_file() and probe.suffix.lower() in (".dll", ".pyd"):
                try:
                    os.rename(probe, probe)
                except PermissionError:
                    return True
                except OSError:
                    return True
    except Exception:
        return True
    return False


def cleanup_stale_mei_runtime_dirs() -> int:
    """
    기동 시점(startup)에 %LOCALAPPDATA%\\Merlin\\zcore_rt\\ 내 현재 실행 중인 프로세스들의 _MEI 폴더를 제외한
    과거 고아 _MEI* 임시 폴더들만 안전하게 청소합니다 (실행 중인 형제 프로세스 폴더는 100% 원형 보존).
    """
    cleaned = 0
    try:
        import shutil

        local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        rt_dir = Path(local_app) / "Merlin" / "zcore_rt"
        if not rt_dir.is_dir():
            return 0
        cur_mei = Path(getattr(sys, "_MEIPASS", "")).resolve() if getattr(sys, "_MEIPASS", None) else None
        now_ts = time.time()
        for item in rt_dir.iterdir():
            if not item.is_dir() or not item.name.startswith("_MEI"):
                continue
            try:
                if cur_mei and item.resolve() == cur_mei:
                    continue
                try:
                    if (now_ts - item.stat().st_mtime) < 180.0:
                        continue
                except Exception:
                    pass
                if _is_mei_dir_in_use(item):
                    continue
                shutil.rmtree(item, ignore_errors=True)
                if not item.exists():
                    cleaned += 1
            except Exception:
                pass
    except Exception:
        pass
    return cleaned

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

try:
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    elif hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    elif hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

if "--ppocr-worker" in sys.argv:
    _w_idx = sys.argv.index("--ppocr-worker")
    import ppocr_v5_worker

    if "--daemon-stdio" in sys.argv[_w_idx + 1 :]:
        sys.exit(ppocr_v5_worker.run_worker_stdio_loop())
    if len(sys.argv) > _w_idx + 2:
        sys.exit(ppocr_v5_worker.run_worker_cli(sys.argv[_w_idx + 1], sys.argv[_w_idx + 2]))
    sys.exit(1)

if "--pdf-worker" in sys.argv:
    _pw_idx = sys.argv.index("--pdf-worker")
    if len(sys.argv) > _pw_idx + 2:
        _in_p, _out_p = Path(sys.argv[_pw_idx + 1]), Path(sys.argv[_pw_idx + 2])
        _res_pw: Dict[str, Any] = {"ok": False}
        try:
            import re as _re_pw
            import unicodedata as _ud_pw
            import pypdfium2 as _pdfium_pw

            _req_pw = json.loads(_in_p.read_text(encoding="utf-8"))
            _mode_pw = str(_req_pw.get("mode") or "text")
            _pdf_path_pw = str(_req_pw.get("path") or "")
            _max_pages_pw = max(1, int(_req_pw.get("max_pages") or 160))
            _max_chars_pw = max(256, int(_req_pw.get("max_chars") or 50000))
            _pdf_doc = _pdfium_pw.PdfDocument(_pdf_path_pw)
            try:
                _n_pg = min(len(_pdf_doc), _max_pages_pw)
                if _mode_pw == "render_pngs":
                    _out_dir_pw = Path(str(_req_pw.get("out_dir") or ""))
                    _out_dir_pw.mkdir(parents=True, exist_ok=True)
                    _pngs: list[str] = []
                    for _pi in range(_n_pg):
                        _pg = _pdf_doc[_pi]
                        try:
                            _w_pt, _h_pt = _pg.get_size()
                            _scale = max(1.6, min(2.6, 1750.0 / max(1.0, max(_w_pt, _h_pt))))
                            _bmp = _pg.render(scale=_scale)
                            try:
                                _pil = _bmp.to_pil()
                            finally:
                                try:
                                    _bmp.close()
                                except Exception:
                                    pass
                            _png_f = _out_dir_pw / f"p_{_pi:03d}.png"
                            _pil.save(_png_f, "PNG")
                            _pngs.append(str(_png_f))
                        finally:
                            _pg.close()
                    _res_pw = {"ok": True, "pngs": _pngs}
                else:
                    _chunks_pw: list[str] = []
                    _tot_pw = 0
                    for _pi in range(_n_pg):
                        _pg = _pdf_doc[_pi]
                        try:
                            _tp = _pg.get_textpage()
                            try:
                                _rt = _tp.get_text_bounded() or ""
                            finally:
                                _tp.close()
                        finally:
                            _pg.close()
                        _nt = _ud_pw.normalize("NFC", _rt.replace("\r\n", "\n").replace("\r", "\n"))
                        _nt = _re_pw.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]+", " ", _nt)
                        _nt = _re_pw.sub(r"[ \t]+", " ", _nt)
                        _nt = _re_pw.sub(r"\n{3,}", "\n\n", _nt).strip()
                        if _nt:
                            _chunks_pw.append(_nt)
                            _tot_pw += len(_nt) + 2
                            if _tot_pw >= _max_chars_pw:
                                break
                    _res_pw = {"ok": True, "text": "\n\n".join(_chunks_pw).strip()[:_max_chars_pw]}
            finally:
                _pdf_doc.close()
        except Exception as _exc_pw:
            _res_pw = {"ok": False, "error": str(_exc_pw)}
        try:
            _out_p.write_text(json.dumps(_res_pw, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass
        os._exit(0)
    os._exit(1)

# [초고속 서브데몬 직행 분기]: --seq-paste-daemon / 압축 CLI / GUI 러너 실행 시
# 무거운 서버 플러그인 8종(plugin_ghosti_os, plugin_senstalk, plugin_aggrofilter 등) import를 100% 생략하여 초기 기동 지연을 원천 차단!
_early_argv = sys.argv[1:]
if "--seq-paste-daemon" in _early_argv:
    # [영구 충돌 방지 + Hang 자폭 무중단 승계] --seq-paste-daemon 단일 인스턴스 Windows Named Mutex
    # - 기존 살아있는 정상(PONG) 데몬이 있으면 중복 실행을 즉시 차단(os._exit(0))
    # - 반대로 직전 데몬이 Hang 자폭·교체 중(PONG 불응 또는 --replace)이면 즉시 자살하지 않고
    #   최대 2.5초 WaitForSingleObject로 뮤텍스 반납을 기다려 0초 공백으로 승계합니다.
    _seq_paste_mutex = None
    if os.name == "nt":
        try:
            import ctypes as _ct_sp
            import socket as _sock_sp

            _k32_sp = _ct_sp.windll.kernel32
            _k32_sp.CreateMutexW.argtypes = [_ct_sp.c_void_p, _ct_sp.c_int, _ct_sp.c_wchar_p]
            _k32_sp.CreateMutexW.restype = _ct_sp.c_void_p
            _k32_sp.WaitForSingleObject.argtypes = [_ct_sp.c_void_p, _ct_sp.c_uint32]
            _k32_sp.WaitForSingleObject.restype = _ct_sp.c_uint32
            _k32_sp.CloseHandle.argtypes = [_ct_sp.c_void_p]
            _k32_sp.CloseHandle.restype = _ct_sp.c_int
            _seq_paste_mutex = _k32_sp.CreateMutexW(None, 0, "Local\\Merlin_SeqPaste_SingleInstance")
            if _seq_paste_mutex:
                _w_res = _k32_sp.WaitForSingleObject(_seq_paste_mutex, 0)
                if _w_res not in (0, 0x80):  # WAIT_OBJECT_0, WAIT_ABANDONED
                    _want_rep = "--replace" in _early_argv
                    _alive_pong = False
                    if not _want_rep:
                        try:
                            with _sock_sp.create_connection(("127.0.0.1", 51988), timeout=0.45) as _sc_sp:
                                _sc_sp.settimeout(0.55)
                                _sc_sp.sendall(b"__PING__")
                                if b"PONG" in _sc_sp.recv(64):
                                    _alive_pong = True
                        except Exception:
                            _alive_pong = False
                    if _alive_pong:
                        try:
                            _k32_sp.CloseHandle(_seq_paste_mutex)
                        except Exception:
                            pass
                        os._exit(0)
                    # 직전 프로세스가 자폭/종료 중이면 최대 2.5초 대기 후 뮤텍스 승계
                    _w_res2 = _k32_sp.WaitForSingleObject(_seq_paste_mutex, 2500)
                    if _w_res2 not in (0, 0x80):
                        # 2.5초 후에도 여전히 정상 PONG 중이면 중복 진입 포기
                        try:
                            with _sock_sp.create_connection(("127.0.0.1", 51988), timeout=0.45) as _sc_sp2:
                                _sc_sp2.settimeout(0.55)
                                _sc_sp2.sendall(b"__PING__")
                                if b"PONG" in _sc_sp2.recv(64):
                                    _k32_sp.CloseHandle(_seq_paste_mutex)
                                    os._exit(0)
                        except Exception:
                            pass
        except Exception:
            pass
    sys.argv = [sys.argv[0]] + [a for a in _early_argv if a != "--seq-paste-daemon"]
    import seq_paste_daemon

    if _seq_paste_mutex and hasattr(seq_paste_daemon, "set_single_instance_mutex_handle"):
        try:
            seq_paste_daemon.set_single_instance_mutex_handle(int(_seq_paste_mutex))
        except Exception:
            pass
    seq_paste_daemon.main()
    sys.exit(0)

_early_care_flags = {
    "--smart-unzip",
    "--smart-zip",
    "--register-menu",
    "--unregister-menu",
    "--register-context-menu",
    "--unregister-context-menu",
    "--install-and-run-helper",
    "--run-elevated-helper",
}
if any(a in _early_care_flags or any(a.startswith(f + "=") for f in _early_care_flags) for a in _early_argv):
    import plugin_ghosti_archive

    if not plugin_ghosti_archive.handle_archive_cli_args(_early_argv):
        import plugin_ghosti_care_suite

        plugin_ghosti_care_suite.handle_care_cli_args(_early_argv)
    sys.exit(0)

if "--gui-task-runner" in _early_argv or "gui-task-runner" in _early_argv:
    import merlin_z_core_os

    merlin_z_core_os.run_gui_task_runner()
    sys.exit(0)

import core_win32 as w32  # noqa: E402
import plugin_ghosti_os  # noqa: E402
import plugin_senstalk  # noqa: E402
import plugin_aggrofilter  # noqa: E402
import ghosti_setup_parity  # noqa: E402
import plugin_ghosti_superpowers  # noqa: E402
from plugins import plugin_paid_work_sdrive  # noqa: E402
from plugins import plugin_paid_sync_ghostwin  # noqa: E402
from plugins import plugin_webrtc_p2p_bridge  # noqa: E402

CORE_VERSION = "2.17.67"
_CLUB_VIDEO_STREAM_LOCK = threading.Lock()
_ACTIVE_CLUB_VIDEO_STREAMS = 0

# [SSOT v5.3 / 4단계] 방장 PC 동영상 스트리밍 보호 안전핀
# - 원본 동시 스트림: (client_ip, file_path) 활성 시청 세션 기준 최대 3명 (브라우저 다중 Range 소켓 오탐 차단)
# - HEVC -> H.264 실시간 변환: 동시 1명 상한
_VIDEO_STREAM_SESSIONS_LOCK = threading.Lock()
_VIDEO_STREAM_SESSIONS: Dict[tuple[str, str], int] = {}
_VIDEO_STREAM_MAX_ORIGIN_SESSIONS = 3
_VIDEO_TRANSCODE_SEMAPHORE = threading.BoundedSemaphore(1)
STANDARD_PORT = 5199
_BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", str(THIS_DIR)))
TRAY_ICON_ICO = (_BUNDLE_DIR / "favicon.ico") if (_BUNDLE_DIR / "favicon.ico").exists() else (THIS_DIR / "favicon.ico")
TRAY_LOGO_PNG = (_BUNDLE_DIR / "logo-symbol.png") if (_BUNDLE_DIR / "logo-symbol.png").exists() else (THIS_DIR / "logo-symbol.png")


def get_unified_health() -> Dict[str, Any]:
    builtin_plugins: Dict[str, Any] = {
        "ghosti_os": plugin_ghosti_os.PLUGIN_METADATA,
        "paid_work_sdrive": plugin_paid_work_sdrive.PLUGIN_METADATA,
        "senstalk": plugin_senstalk.PLUGIN_METADATA,
        "aggrofilter": plugin_aggrofilter.PLUGIN_METADATA,
    }
    try:
        import plugin_ghosti_archive

        builtin_plugins["ghosti_archive"] = plugin_ghosti_archive.PLUGIN_METADATA
    except Exception:
        pass
    try:
        import plugin_ghosti_care_suite

        builtin_plugins["ghosti_care_suite"] = plugin_ghosti_care_suite.PLUGIN_METADATA
    except Exception:
        pass
    return {
        "ok": True,
        "coreName": "Merlin_Z_Core",
        "version": CORE_VERSION,
        "standardPort": STANDARD_PORT,
        "brandAssets": {
            "trayIconIco": str(TRAY_ICON_ICO),
            "logoSymbolPng": str(TRAY_LOGO_PNG),
            "webPublicLogo": "/logo-symbol.png",
            "webFavicon": "/favicon.ico",
        },
        "architecture": "ONE_CORE_BUILTIN_SOFTWARE_PLUGINS",
        "extraInstallRequired": False,
        "chromeExtensionRequired": False,
        "autostartEnabled": w32.is_autostart_enabled(),
        "isTesterManualUpdateMachine": _is_tester_manual_update_machine(),
        "stagedUpdateVersion": str(_get_staged_update_meta().get("version") or ""),
        "selfUpdateInProgress": bool(_SELF_UPDATE_IN_PROGRESS),
        "builtinPlugins": builtin_plugins,
    }


def dispatch_plugin_call(plugin_name: str, action: str, payload: Dict[str, Any] | None = None) -> Dict[str, Any]:
    p = (plugin_name or "ghosti").strip().lower()
    data = payload or {}
    if p in ("ghosti", "ghosti_os", "os", "monster"):
        return plugin_ghosti_os.handle_request(action, data)
    if p in ("archive", "ghosti_archive", "smart_archive"):
        import plugin_ghosti_archive

        return plugin_ghosti_archive.handle_archive_request(action, data)
    if p in ("care", "care_suite", "ghosti_care_suite"):
        import plugin_ghosti_care_suite

        return plugin_ghosti_care_suite.handle_care_suite_request(action, data)
    if p in ("senstalk", "sensebot", "messenger"):
        return plugin_senstalk.handle_request(action, data)
    if p in ("aggrofilter", "youtube", "caption"):
        return plugin_aggrofilter.handle_request(action, data)
    return {
        "ok": False,
        "error": f"UNKNOWN_BUILTIN_PLUGIN: {plugin_name}",
        "availablePlugins": ["ghosti_os", "ghosti_archive", "ghosti_care_suite", "senstalk", "aggrofilter"],
    }


_ALLOWED_ORIGIN_EXACT = {
    "https://sundreamer.app",
    "https://ghosti-app.netlify.app",
    "https://sensetalk.netlify.app",
    "capacitor://localhost",
    "ionic://localhost",
}

# 멀린 패밀리 공식 Netlify 사이트 이름 (정확히 일치하거나 `<branch>--<site>.netlify.app` 공식 브랜치 프리뷰만 허용)
# ⚠️ 구버전의 부분 문자열 매칭(`any(k in host ...)`)은 누구나 무료로 만들 수 있는 `evil-ghosti.netlify.app`에
# 로컬 PC 엔진(:5199) 전체 권한을 열어주므로 영구 금지합니다.
_ALLOWED_NETLIFY_SITES = {
    "ghosti",
    "ghosti-app",
    "ghostkey",
    "ghostkey-app",
    "sundreamer",
    "merlin",
    "senstalk",
    "sensetalk",
    "aggrofilter",
    "vaulter",
    "whateat",
    "luminote",
    "autonote",
}


def is_trusted_origin(origin: str | None) -> bool:
    """파일을 옮기거나 만드는 요청은 멀린 패밀리 공식 도메인·공식 Netlify 사이트·로컬 개발 화면(localhost)에서만 허용한다.
    (Origin 헤더가 없는 요청은 브라우저가 아닌 로컬 프로그램이므로 허용하되, 브라우저는 Sec-Fetch-Site로 교차 검증)"""
    if not origin:
        return True
    o = origin.strip().lower().rstrip("/")
    if o == "null":
        return False
    if o in _ALLOWED_ORIGIN_EXACT:
        return True
    try:
        u = urllib.parse.urlparse(o)
    except Exception:
        return False
    if u.scheme in ("capacitor", "ionic", "tauri", "file"):
        return True
    host = (u.hostname or "").lower()
    if not host:
        return False
    # 로컬 개발 루프백만 허용 (공용 Wi-Fi·카페 공유기에서 같은 대역 타인이 공격할 수 있는 192.168.*/10.*/172.16.* 은 허용하지 않음)
    if host in ("localhost", "127.0.0.1"):
        return True
    # 멀린 패밀리 공식 도메인 (sundreamer.app, merlincode.com) — 반드시 https
    if u.scheme == "https" and (host.endswith(".sundreamer.app") or host == "sundreamer.app"):
        return True
    if u.scheme == "https" and (host.endswith(".merlincode.com") or host == "merlincode.com"):
        return True
    # 멀린 패밀리 공식 Netlify 사이트 (exact 또는 `<deploy-id>--<site>.netlify.app`)
    if u.scheme == "https" and host.endswith(".netlify.app"):
        sub = host[: -len(".netlify.app")]
        site_name = sub.split("--")[-1] if "--" in sub else sub
        if site_name in _ALLOWED_NETLIFY_SITES:
            return True
    return False


_TRAY_HWND: int = 0
_ACTIVE_HTTP_SERVER: ThreadingHTTPServer | None = None
_LAST_USER_API_ACTIVITY_MONO: float = 0.0


_ACTIVE_GET_USER_PREFIXES = (
    "/__photos/ocr",
    "/__club/original-file",
    "/__work/download",
    "/__work/file",
    "/__photos/raw",
    "/__videos/stream",
    "/__docs/open",
    "/__photos/open",
    "/api/ghosti/os-open",
)

_PASSIVE_POST_EXACT_PATHS = (
    "/__merlin/account-owner",
    "/api/merlin/account-owner",
    "/__photos/thumbs-batch",
    "/api/ghosti/photos/thumbs-batch",
    "/api/superpower/telemetry",
    "/__sync/auth-context",
)

_PASSIVE_POLL_TOKENS = (
    "status",
    "poll",
    "heartbeat",
    "ping",
    "list",
    "manifest",
    "locks",
    "check",
    "tunnel",
    "watch-sig",
    "external-drives",
)


def _should_mark_user_api_activity(method: str, path: str, headers: Any = None) -> bool:
    """실제 유저의 능동 조작·대용량 파일 전송만 busy로 집계하고,
    백그라운드 폴링·상태조회·cloudflared 터널 핑은 제외하여 IDLE_WAIT 영구 데드락을 원천 차단합니다."""
    p = (path or "").strip().lower()
    m = (method or "GET").strip().upper()

    is_tunnel_req = False
    if headers is not None:
        try:
            host_hdr = str(headers.get("Host") or "").lower()
            if "trycloudflare.com" in host_hdr or headers.get("CF-Connecting-IP"):
                is_tunnel_req = True
        except Exception:
            pass

    if is_tunnel_req:
        return any(tok in p for tok in ("upload", "download", "original-file", "stream"))

    if m == "GET":
        return any(p.startswith(pref) for pref in _ACTIVE_GET_USER_PREFIXES)

    if p in _PASSIVE_POST_EXACT_PATHS:
        return False
    if p.startswith(("/__sync/", "/__work/", "/__club/", "/__webrtc/")):
        if any(tok in p for tok in _PASSIVE_POLL_TOKENS):
            return False
    return True


def _mark_user_api_activity(method: str = "POST", path: str = "", headers: Any = None) -> None:
    global _LAST_USER_API_ACTIVITY_MONO
    if path and not _should_mark_user_api_activity(method, path, headers):
        return
    _LAST_USER_API_ACTIVITY_MONO = time.monotonic()


def _get_user_idle_seconds() -> float:
    """Windows GetLastInputInfo로 마지막 키보드·마우스 입력 이후 유휴 경과 시간(초)을 반환합니다."""
    if sys.platform != "win32":
        return 9999.0
    try:
        import ctypes as _ct_idle
        from ctypes import wintypes as _wt_idle

        class _LASTINPUTINFO(_ct_idle.Structure):
            _fields_ = [("cbSize", _wt_idle.UINT), ("dwTime", _wt_idle.DWORD)]

        lii = _LASTINPUTINFO()
        lii.cbSize = _ct_idle.sizeof(_LASTINPUTINFO)
        if _ct_idle.windll.user32.GetLastInputInfo(_ct_idle.byref(lii)):
            tick_now = _ct_idle.windll.kernel32.GetTickCount() & 0xFFFFFFFF
            elapsed_ms = (tick_now - (lii.dwTime & 0xFFFFFFFF)) & 0xFFFFFFFF
            return float(elapsed_ms) / 1000.0
    except Exception:
        pass
    return 9999.0


def _is_zcore_busy_with_user_activity(quiet_window_sec: float = 30.0) -> bool:
    if _LAST_USER_API_ACTIVITY_MONO <= 0.0:
        return False
    return (time.monotonic() - _LAST_USER_API_ACTIVITY_MONO) < quiet_window_sec


def _self_update_diag_log(msg: str) -> None:
    """[자가 업데이트 블랙박스 로그]: %LOCALAPPDATA%\\Ghosti\\data\\self_update_diag.log에 단계별 실측 기록"""
    try:
        base = os.environ.get("LOCALAPPDATA") or tempfile.gettempdir()
        log_dir = Path(base) / "Ghosti" / "data"
        log_dir.mkdir(parents=True, exist_ok=True)
        log_path = log_dir / "self_update_diag.log"
        if log_path.exists() and log_path.stat().st_size > 524288:
            try:
                old_tail = log_path.read_text(encoding="utf-8", errors="replace")[-131072:]
                log_path.write_text(old_tail, encoding="utf-8")
            except Exception:
                pass
        ts = time.strftime("%Y-%m-%d %H:%M:%S")
        line = f"[{ts} pid={os.getpid()} v={CORE_VERSION}] {msg}\n"
        with log_path.open("a", encoding="utf-8") as fp:
            fp.write(line)
            fp.flush()
    except Exception:
        pass


def _release_active_http_server_socket() -> None:
    """[GoogleDriveFS / 커널 I/O 대기 중 좀비 포트 5199 점유 원천 차단]:
    프로세스가 종료(os._exit)되거나 자가 업데이트(--replace)로 핸드오프되기 직전에
    가장 먼저 HTTP 리스닝 소켓(5199)을 명시적으로 shutdown & close하여,
    설령 가상 드라이브(drivefs.sys) 커널 IRP가 프로세스 껍데기를 잡고 있더라도
    5199번 포트는 0.01초 만에 OS에 즉시 반납되도록 보장합니다."""
    global _ACTIVE_HTTP_SERVER
    srv = _ACTIVE_HTTP_SERVER
    _ACTIVE_HTTP_SERVER = None
    if srv is None:
        return
    try:
        sock = getattr(srv, "socket", None)
        if sock is not None:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except Exception:
                pass
            try:
                sock.close()
            except Exception:
                pass
    except Exception:
        pass
    try:
        srv.server_close()
    except Exception:
        pass


_TRAY_BALLOON_FN = None


def register_merlinzcore_url_protocol() -> None:
    """HKCU\\Software\\Classes\\merlinzcore 커스텀 프로토콜 자동 등록 (트레이 완전 종료 후 웹 '엔진 켜줘'로 재기동)."""
    if sys.platform != "win32":
        return
    try:
        import winreg

        installed_exe = Path(os.path.expandvars(r"%LOCALAPPDATA%\Programs\MerlinFamily\Merlin_Z_Core_Setup.exe"))
        if installed_exe.is_file():
            cmd = f'"{installed_exe}" --from-protocol "%1"'
        elif getattr(sys, "frozen", False):
            cmd = f'"{Path(sys.executable).resolve()}" --from-protocol "%1"'
        else:
            cmd = f'"{sys.executable}" "{Path(__file__).resolve()}" --from-protocol "%1"'

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\merlinzcore") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, "URL:Merlin Z-Core Protocol")
            winreg.SetValueEx(k, "URL Protocol", 0, winreg.REG_SZ, "")
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\merlinzcore\shell\open\command") as k2:
            winreg.SetValueEx(k2, "", 0, winreg.REG_SZ, cmd)
    except Exception:
        pass


def remove_win32_tray_icon() -> None:
    """우아한 종료(/__merlin/shutdown) 또는 프로세스 교체 시 유령(Ghost) 트레이 아이콘이 남지 않도록 즉시 삭제합니다."""
    global _TRAY_HWND
    if sys.platform != "win32" or not _TRAY_HWND:
        return
    try:
        import win32gui

        win32gui.Shell_NotifyIcon(win32gui.NIM_DELETE, (_TRAY_HWND, 0))
        _TRAY_HWND = 0
    except Exception:
        pass


class MerlinUnifiedHTTPHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    # [CloseWait 소켓 수백 개 누적 & 커널 좀비 원천 박멸]:
    # HTTP/1.1 Keep-Alive 무기한 블로킹을 차단해 요청 완료 즉시 소켓을 OS에 반납하고, 유휴 소켓도 15초 내 강제 회수!
    timeout = 15.0

    def setup(self) -> None:
        super().setup()
        self.close_connection = True
        try:
            self.request.settimeout(15.0)
        except Exception:
            pass

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _check_origin_and_fetch_site(self) -> tuple[bool, str | None]:
        """Origin 헤더 및 Sec-Fetch-Site 헤더를 동시에 검증하여 외부 악성 웹페이지의 CSRF(<img src>, <form>, fetch)를 원천 차단합니다."""
        origin = self.headers.get("Origin")
        sec_fetch_site = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
        if origin:
            return (is_trusted_origin(origin), origin)
        referer = (self.headers.get("Referer") or "").strip()
        if referer:
            try:
                p_ref = urllib.parse.urlparse(referer)
                ref_origin = f"{p_ref.scheme}://{p_ref.netloc}" if p_ref.scheme and p_ref.netloc else ""
                if ref_origin and is_trusted_origin(ref_origin):
                    return (True, ref_origin)
            except Exception:
                pass
        # 브라우저 <img>/<video>/<audio> 태그는 HTTPS->HTTP(127.0.0.1) 전환 시 Origin/Referer 없이
        # Sec-Fetch-Site: cross-site + Sec-Fetch-Dest: image/video/audio 만 전송하므로
        # 반드시 cross-site 차단보다 먼저 읽기 전용 로컬 미디어 서빙 경로를 허용해야 미리보기가 403으로 깨지지 않습니다.
        if getattr(self, "command", "") == "GET":
            req_path = urllib.parse.urlparse(getattr(self, "path", "") or "").path.rstrip("/")
            sec_dest = (self.headers.get("Sec-Fetch-Dest") or "").strip().lower()
            if (
                req_path in (
                    "/__work/download",
                    "/api/work/download",
                    "/__club/original-file",
                    "/api/ghosti/club/original-file",
                )
                and self._is_external_tunnel_request()
                and sec_dest in ("image", "document", "empty", "")
            ):
                # 외부 직통 터널 첨부파일 직접 다운로드(<a target="_blank"> / 시스템 DownloadManager)는
                # do_GET 최상단 _reject_if_unauthorized_tunnel(path, qp)에서 이미 256-bit workKey 검증을 통과한 요청에 한해 허용합니다.
                return (True, None)
            if (
                req_path in (
                    "/__work/download",
                    "/api/work/download",
                    "/__photos/file",
                    "/api/ghosti/photos/file",
                    "/__videos/thumb",
                    "/api/ghosti/videos/thumb",
                    "/__videos/stream",
                    "/api/ghosti/videos/stream",
                    "/__videos/frame",
                    "/api/ghosti/videos/frame",
                )
                or req_path.startswith("/__tts/audio/")
            ) and sec_dest in ("image", "video", "audio", "empty", ""):
                return (True, None)
        # Referer 도 신뢰 도메인이 아닌데 브라우저가 cross-site 요청으로 표시했다면 외부 악성 사이트 접근이므로 즉시 차단!
        if sec_fetch_site == "cross-site":
            return (False, "sec-fetch-site:cross-site")
        return (True, None)

    def _write_cors_headers(self, expose_range: bool = False) -> None:
        trusted, origin = self._check_origin_and_fetch_site()
        if not trusted:
            return
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        elif getattr(self, "command", "") in ("GET", "HEAD"):
            req_path = urllib.parse.urlparse(getattr(self, "path", "") or "").path.rstrip("/")
            if (
                req_path in (
                    "/__work/download",
                    "/api/work/download",
                    "/__photos/file",
                    "/api/ghosti/photos/file",
                    "/__videos/thumb",
                    "/api/ghosti/videos/thumb",
                    "/__videos/stream",
                    "/api/ghosti/videos/stream",
                    "/__videos/frame",
                    "/api/ghosti/videos/frame",
                )
                or req_path.startswith("/__tts/audio/")
                or req_path.startswith("/__models/")
            ):
                self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type, Authorization, X-Merlin-App, X-Ghosti-Work-Key, X-Ghosti-Photo-Key, X-Ghosti-Device-Key, Range",
        )
        if expose_range:
            self.send_header(
                "Access-Control-Expose-Headers",
                "Content-Range, Accept-Ranges, Content-Length, Content-Disposition",
            )
        else:
            self.send_header(
                "Access-Control-Expose-Headers",
                "Content-Length, Content-Disposition",
            )
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _is_external_tunnel_request(self) -> bool:
        """아웃바운드 터널(*.trycloudflare.com / os.sundreamer.app 무저장 RAM 파이프 / CF-Connecting-IP / X-Forwarded-For)을 통해 외부에서 들어온 요청인지 판별합니다."""
        host_hdr = (self.headers.get("Host") or "").strip().lower()
        if (
            ".trycloudflare.com" in host_hdr
            or "os.sundreamer.app" in host_hdr
            or "merlinfamilyos.onrender.com" in host_hdr
        ):
            return True
        if (
            self.headers.get("X-Merlin-P2P-Pipe")
            or self.headers.get("CF-Connecting-IP")
            or self.headers.get("X-Forwarded-For")
        ):
            return True
        return False

    _TUNNEL_ALLOWED_WORK_PATHS = {
        "/health",
        "/__merlin/health",
        "/__work/files",
        "/api/work/files",
        "/__work/locks",
        "/api/work/locks",
        "/__work/file-sync-payload",
        "/api/work/file-sync-payload",
        "/__work/download",
        "/api/work/download",
        "/__work/upload",
        "/api/work/upload",
        "/__work/upload-chunk",
        "/api/work/upload-chunk",
        "/__work/delete-file",
        "/api/work/delete-file",
        "/__work/restore-deleted",
        "/api/work/restore-deleted",
        "/__work/peer-locks",
        "/api/work/peer-locks",
    }

    _TUNNEL_ALLOWED_PHOTO_PATHS = {
        "/__club/original-file",
        "/api/ghosti/club/original-file",
        "/__club/upload-original",
        "/api/ghosti/club/upload-original",
    }

    _TUNNEL_ALLOWED_DEVICE_SYNC_PATHS = {
        "/__sync/catalog-exchange",
        "/api/sync/catalog-exchange",
        "/__sync/push-original",
        "/api/sync/push-original",
    }

    def _reject_if_unauthorized_tunnel(self, path: str, params_or_body: Dict[str, Any] | None = None) -> bool:
        """외부 터널 경유 요청일 때: ① 업무 공유·사진 공유·내 기기 통합 직통 엔드포인트 외 100% 차단,
        ② 전용 256-bit 비밀 접근 키(X-Ghosti-Work-Key / X-Ghosti-Photo-Key / X-Ghosti-Device-Key) 불일치 시 403 차단."""
        if not self._is_external_tunnel_request():
            return False
        if path in ("/__webrtc/offer", "/api/webrtc/offer"):
            provided_work = self.headers.get("X-Ghosti-Work-Key") or (params_or_body or {}).get("workKey") or ""
            provided_dev = self.headers.get("X-Ghosti-Device-Key") or (params_or_body or {}).get("deviceKey") or ""
            provided_photo = self.headers.get("X-Ghosti-Photo-Key") or (params_or_body or {}).get("photoKey") or ""
            if (
                plugin_paid_work_sdrive.verify_tunnel_access_key(str(provided_work), True)
                or plugin_paid_sync_ghostwin.verify_device_sync_tunnel_key(str(provided_dev))
                or plugin_ghosti_os.verify_photo_tunnel_access_key(str(provided_photo))
            ):
                return False
            self._send_json({"ok": False, "error": "WEBRTC_TUNNEL_KEY_INVALID"}, status=403)
            return True
        if path in self._TUNNEL_ALLOWED_DEVICE_SYNC_PATHS:
            provided_dev = (
                self.headers.get("X-Ghosti-Device-Key")
                or (params_or_body or {}).get("deviceKey")
                or ""
            )
            if not plugin_paid_sync_ghostwin.verify_device_sync_tunnel_key(str(provided_dev)):
                self._send_json({"ok": False, "error": "DEVICE_SYNC_TUNNEL_KEY_INVALID"}, status=403)
                return True
            return False
        if path in self._TUNNEL_ALLOWED_PHOTO_PATHS:
            provided_photo = (
                self.headers.get("X-Ghosti-Photo-Key")
                or (params_or_body or {}).get("photoKey")
                or ""
            )
            if not plugin_ghosti_os.verify_photo_tunnel_access_key(str(provided_photo)):
                self._send_json({"ok": False, "error": "PHOTO_TUNNEL_KEY_INVALID"}, status=403)
                return True
            return False
        if path not in self._TUNNEL_ALLOWED_WORK_PATHS:
            self._send_json({"ok": False, "error": "TUNNEL_PATH_FORBIDDEN", "path": path}, status=403)
            return True
        if path in ("/health", "/__merlin/health"):
            return False
        provided = (
            self.headers.get("X-Ghosti-Work-Key")
            or (params_or_body or {}).get("workKey")
            or ""
        )
        if not plugin_paid_work_sdrive.verify_tunnel_access_key(str(provided), True):
            self._send_json({"ok": False, "error": "WORK_TUNNEL_KEY_INVALID"}, status=403)
            return True
        return False

    def _reject_untrusted(self) -> bool:
        """신뢰할 수 없는 출처(Untrusted Origin 또는 Cross-Site Fetch)면 403 응답 후 True 반환"""
        trusted, origin = self._check_origin_and_fetch_site()
        if trusted:
            return False
        self._send_json({"ok": False, "error": "UNTRUSTED_ORIGIN", "origin": origin}, status=403)
        return True

    def _send_json(self, data: Dict[str, Any], status: int = 200) -> None:
        raw = getattr(data, "_raw_json_bytes", None)
        if not isinstance(raw, bytes):
            raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self._write_cors_headers(expose_range=False)
        self.end_headers()
        self.wfile.write(raw)

    def _send_bytes(self, data: bytes, content_type: str = "application/octet-stream", status: int = 200) -> None:
        total_len = len(data)
        range_header = self.headers.get("Range")
        if status == 200 and range_header and range_header.strip().lower().startswith("bytes="):
            try:
                spec = range_header.strip()[6:].split(",")[0].strip()
                start_s, end_s = spec.split("-", 1)
                start = int(start_s) if start_s else 0
                end = int(end_s) if end_s else total_len - 1
                start = max(0, min(start, total_len - 1))
                end = max(start, min(end, total_len - 1))
                chunk = data[start : end + 1]
                self.send_response(206)
                self.send_header("Content-Type", content_type)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {start}-{end}/{total_len}")
                self.send_header("Content-Length", str(len(chunk)))
                self._write_cors_headers(expose_range=True)
                self.end_headers()
                self.wfile.write(chunk)
                return
            except Exception:
                pass
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(total_len))
        self._write_cors_headers(expose_range=True)
        self.end_headers()
        self.wfile.write(data)

    def _send_file_stream(
        self,
        file_path: Path,
        content_type: str = "application/octet-stream",
        cache_max_age: int = 3600,
        extra_headers: Dict[str, str] | None = None,
    ) -> None:
        """대용량 동영상·이미지를 전체 RAM 로드 없이 디스크 seek + 256KB 청크(HTTP 206 Range)로 즉시 스트리밍합니다."""
        try:
            total_len = os.path.getsize(file_path)
        except Exception:
            self._send_json({"ok": False, "error": "FILE_NOT_FOUND"}, status=404)
            return

        start = 0
        end = max(0, total_len - 1)
        is_partial = False
        range_header = self.headers.get("Range")
        if total_len > 0 and range_header and range_header.strip().lower().startswith("bytes="):
            try:
                spec = range_header.strip()[6:].split(",")[0].strip()
                start_s, end_s = spec.split("-", 1)
                if start_s == "" and end_s != "":
                    suffix_len = int(end_s)
                    start = max(0, total_len - suffix_len)
                    end = total_len - 1
                else:
                    start = int(start_s) if start_s else 0
                    if end_s:
                        end = int(end_s)
                    elif content_type.startswith("video/") and total_len > 8 * 1024 * 1024:
                        # 오픈 레인지(bytes=0-) 시 400MB 전체를 한 번에 밀어 넣어 크롬 6소켓 풀을
                        # 점유하는 현상을 방지하되, 8MB 윈도우 단위로 206 반환하여 2MB 반복 재요청 버벅임을 해소합니다.
                        end = min(total_len - 1, start + 8 * 1024 * 1024 - 1)
                    else:
                        end = total_len - 1
                if start >= total_len:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{total_len}")
                    self.send_header("Content-Length", "0")
                    self._write_cors_headers(expose_range=True)
                    self.end_headers()
                    return
                start = max(0, start)
                end = max(start, min(end, total_len - 1))
                is_partial = True
            except Exception:
                start = 0
                end = max(0, total_len - 1)
                is_partial = False

        send_len = (end - start + 1) if total_len > 0 else 0
        try:
            self.send_response(206 if is_partial else 200)
            self.send_header("Content-Type", content_type)
            self.send_header("Accept-Ranges", "bytes")
            if is_partial:
                self.send_header("Content-Range", f"bytes {start}-{end}/{total_len}")
            self.send_header("Content-Length", str(send_len))
            if cache_max_age > 0:
                self.send_header("Cache-Control", f"public, max-age={cache_max_age}")
            if extra_headers:
                for hk, hv in extra_headers.items():
                    self.send_header(str(hk), str(hv))
            self._write_cors_headers(expose_range=True)
            self.end_headers()

            if send_len > 0:
                remaining = send_len
                with open(file_path, "rb") as fp:
                    if start > 0:
                        fp.seek(start)
                    while remaining > 0:
                        chunk = fp.read(min(262144, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass

    def _send_transcoded_video_stream(self, file_path: Path, seek_sec: float = 0.0) -> None:
        """Windows 크롬에서 코덱 미지원으로 화면이 멈추는 HEVC(hvc1)·WMV·AVI 영상을 0.2초 내 초고속 H.264 MP4로 변환·캐싱하여 Range 탐색이 가능한 완전한 영상으로 스트리밍합니다."""
        ff = plugin_ghosti_os.find_ffmpeg_exe()
        ext = file_path.suffix.lower()
        # FFmpeg 미설치 PC에서 브라우저가 네이티브 재생할 수 없는 대용량 레거시 포맷(.wmv/.avi 등 >30MB)은
        # 캐시가 없을 때 12~25초 WinRT 동기 블로킹 대신 0.005초 만에 415를 반환해 PC 기본 플레이어 즉시 실행을 안내합니다.
        if not ff and ext in (".wmv", ".avi", ".mkv", ".3gp", ".flv", ".mts"):
            try:
                st = file_path.stat()
                if st.st_size > 30 * 1024 * 1024:
                    cached_only = plugin_ghosti_os.get_or_create_faststart_video_cache(
                        file_path,
                        max_sync_sec=0.0,
                        interactive=False,
                    )
                    if cached_only is not None and cached_only.exists():
                        self._send_file_stream(cached_only, content_type="video/mp4", cache_max_age=3600)
                        return
                    self._send_json(
                        {
                            "ok": False,
                            "error": "LEGACY_VIDEO_OPEN_NATIVE",
                            "ext": ext,
                            "sizeMB": round(st.st_size / (1024 * 1024), 1),
                        },
                        status=415,
                    )
                    return
            except Exception:
                pass

        dur_hint = plugin_ghosti_os._get_fast_video_duration_sec(file_path)
        sync_budget = 0.25 if (ff and 0 < dur_hint <= 45.0) else (12.0 if not ff else 0.0)
        cached_mp4 = plugin_ghosti_os.get_or_create_faststart_video_cache(
            file_path,
            max_sync_sec=sync_budget,
            interactive=True,
        )
        if cached_mp4 is not None and cached_mp4.exists():
            self._send_file_stream(cached_mp4, content_type="video/mp4", cache_max_age=3600)
            return
        if not ff:
            self._send_file_stream(file_path, content_type="video/mp4")
            return

        # [SSOT v5.3] 방장 PC 스트리밍 보호 안전핀: HEVC -> H.264 실시간 변환 동시 1명 상한
        if not _VIDEO_TRANSCODE_SEMAPHORE.acquire(blocking=False):
            self._send_json(
                {
                    "ok": False,
                    "error": "TRANSCODE_BUSY",
                    "maxConcurrent": 1,
                    "fallback": "360p_proxy",
                    "message": "실시간 영상 변환(최대 1명)이 진행 중입니다. 잠시 후 다시 시도해 주세요.",
                },
                status=429,
            )
            return

        # 2) 대용량 장편 HEVC 영상(캐시 생성 중)은 0.2초 초고속 720p Fragmented 파이프로 즉시 첫 프레임을 송출하고 백그라운드 캐싱 병행
        creationflags = 0x08000000 if os.name == "nt" else 0
        cmd = [
            ff,
            "-hide_banner",
            "-loglevel",
            "error",
            "-probesize",
            "2M",
            "-analyzeduration",
            "1500000",
        ]
        if seek_sec > 0.2:
            cmd.extend(["-ss", f"{seek_sec:.2f}"])
        cmd.extend([
            "-i", str(file_path),
            "-c:v", "h264_mf",
            "-b:v", "2800k",
            "-maxrate", "2800k",
            "-bufsize", "5600k",
            "-r", "30",
            "-g", "15",
            "-pix_fmt", "yuv420p",
            "-vf", "scale='if(gt(iw,ih),min(960,iw),-2)':'if(gt(iw,ih),-2,min(960,ih))'",
            "-c:a", "aac",
            "-b:a", "96k",
            "-frag_duration", "200000",
            "-movflags", "frag_keyframe+empty_moov+default_base_moof",
            "-f", "mp4",
            "pipe:1",
        ])
        proc = None
        try:
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                creationflags=creationflags,
            )
            self.send_response(200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.close_connection = True
            self._write_cors_headers(expose_range=False)
            self.end_headers()
            if proc.stdout:
                while True:
                    chunk = proc.stdout.read(16384)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            try:
                _VIDEO_TRANSCODE_SEMAPHORE.release()
            except Exception:
                pass
            if proc is not None and proc.poll() is None:
                try:
                    proc.kill()
                except Exception:
                    pass

    _MAX_JSON_BODY_BYTES = 72 * 1024 * 1024  # 50MB 파일 Base64(~67MB) + 여유

    def _read_body(self) -> Dict[str, Any]:
        transfer_enc = (self.headers.get("Transfer-Encoding") or "").lower()
        if "chunked" in transfer_enc:
            chunks: list[bytes] = []
            total = 0
            try:
                while True:
                    size_line = self.rfile.readline(64)
                    if not size_line:
                        break
                    size_str = size_line.split(b";", 1)[0].strip()
                    if not size_str:
                        continue
                    chunk_size = int(size_str, 16)
                    if chunk_size == 0:
                        self.rfile.readline(64)
                        break
                    if total + chunk_size > self._MAX_JSON_BODY_BYTES:
                        return {}
                    data = self.rfile.read(chunk_size)
                    if not data:
                        break
                    chunks.append(data)
                    total += len(data)
                    self.rfile.read(2)  # trailing CRLF
                raw = b"".join(chunks).decode("utf-8", errors="replace")
                return json.loads(raw) if raw.strip() else {}
            except Exception:
                return {}

        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > self._MAX_JSON_BODY_BYTES:
            return {}
        try:
            raw = self.rfile.read(length).decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {}
        except Exception:
            return {}

    def _resolve_local_model_file(self, path: str) -> tuple[Path | None, str]:
        rel = path[len("/__models/") :].lstrip("/")
        prefix = "onnx-community/embeddinggemma-2-ONNX/resolve/main/"
        if rel.startswith(prefix):
            rel = rel[len(prefix) :]
        if not rel or ".." in Path(rel).parts or rel.startswith("/") or "\\" in rel and ":" in rel:
            return None, ""
        allowed_exts = {".json", ".onnx", ".onnx_data", ".txt", ".bin", ".model", ".vocab"}
        for candidate_root in (
            Path("D:/Merlin_AI_Models/embeddinggemma-2"),
            Path("E:/Merlin_AI_Models/embeddinggemma-2"),
            Path("C:/Merlin_AI_Models/embeddinggemma-2"),
            Path("F:/Merlin_AI_Models/embeddinggemma-2"),
            Path("G:/Merlin_AI_Models/embeddinggemma-2"),
        ):
            if not candidate_root.exists():
                continue
            try:
                root_res = candidate_root.resolve()
                target_file = (root_res / rel).resolve()
                if not target_file.is_file() and "_q8.onnx" in rel:
                    target_file = (root_res / rel.replace("_q8.onnx", "_quantized.onnx")).resolve()
                if (
                    target_file.is_relative_to(root_res)
                    and target_file.is_file()
                    and target_file.suffix.lower() in allowed_exts
                ):
                    mime = "application/json; charset=utf-8" if target_file.suffix.lower() == ".json" else "application/octet-stream"
                    return target_file, mime
            except Exception:
                continue
        return None, ""

    def _check_photo_ocr_quota_allowed(self, payload: Dict[str, Any] | None = None) -> Dict[str, Any] | None:
        if os.environ.get("GHOSTI_HEADLESS_TEST") == "1":
            return None
        try:
            res = plugin_ghosti_superpowers.consume_superpower_action({
                **(payload or {}),
                "actionType": "feat_6_screen_ocr",
            })
            if res and res.get("allowed") is False:
                return res
        except Exception:
            pass
        return None

    def do_HEAD(self) -> None:
        if self._reject_untrusted():
            return
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        if path.startswith("/__models/"):
            target_file, mime = self._resolve_local_model_file(path)
            if target_file is not None:
                try:
                    fsize = os.path.getsize(target_file)
                except Exception:
                    fsize = 0
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(fsize))
                self.send_header("Cache-Control", "public, max-age=86400")
                self._write_cors_headers(expose_range=True)
                self.end_headers()
                return
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self._write_cors_headers(expose_range=False)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self._write_cors_headers(expose_range=True)
        self.end_headers()

    def do_OPTIONS(self) -> None:
        trusted, _ = self._check_origin_and_fetch_site()
        if not trusted:
            self.send_response(403)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self._write_cors_headers(expose_range=True)
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        qp = {k: v[0] for k, v in urllib.parse.parse_qs(parsed.query).items()}

        if self._reject_if_unauthorized_tunnel(path, qp):
            return

        if path in ("/", "/health", "/__merlin/health"):
            if self._reject_untrusted():
                return
            self._send_json(get_unified_health())
            return

        _mark_user_api_activity("GET", path, self.headers)

        if path == "/__merlin/ping-toast":
            try:
                if callable(_TRAY_BALLOON_FN):
                    _TRAY_BALLOON_FN(
                        f"👻 귀신같이 엔진 v{CORE_VERSION} 실행 중",
                        "멀린 Z-코어가 이미 켜져 있습니다! (Ctrl+0으로 바로 검색)",
                    )
            except Exception:
                pass
            self._send_json({"ok": True, "version": CORE_VERSION})
            return

        if path in ("/__merlin/shutdown", "/__zcore/shutdown"):
            if self._reject_untrusted():
                return
            if qp.get("userPaused") == "1":
                w32.set_user_paused_flag(True)
            remove_win32_tray_icon()
            self._send_json({"ok": True, "message": "Merlin_Z_Core shutting down", "version": CORE_VERSION})
            def _graceful_exit_get() -> None:
                time.sleep(0.12)
                _release_active_http_server_socket()
                try:
                    plugin_ghosti_superpowers.shutdown_superpower_daemon_for_update()
                except Exception:
                    pass
                os._exit(0)
            threading.Thread(target=_graceful_exit_get, daemon=True).start()
            return

        # 외부 악성 사이트(<img src>, <video src>, <script>, cross-site fetch)가 내 PC 파일·사진·보안 API를 조회/조작하는 것을 일괄 차단
        if self._reject_untrusted():
            return

        if path in ("/__merlin/account-owner", "/api/merlin/account-owner"):
            self._send_json(plugin_paid_work_sdrive.handle_pc_account_owner({"action": "status", **qp}))
            return

        # [귀신같이 내 PC 전수 인덱싱 API: 사진 / 서류 / 동영상]
        if path in ("/__zcore/watch-sig", "/api/ghosti/watch-sig"):
            self._send_json(plugin_ghosti_os.get_local_watch_signature(qp))
            return

        if path in ("/__zcore/external-drives", "/api/ghosti/external-drives"):
            self._send_json(plugin_ghosti_os.get_external_drives_status())
            return

        if path in ("/__photos/list", "/api/ghosti/photos/list"):
            try:
                import ppocr_v5_worker

                ppocr_v5_worker.prewarm_ppocr_worker_async()
            except Exception:
                pass
            self._send_json(plugin_ghosti_os.list_local_photos(qp))
            return

        if path in ("/__photos/file", "/api/ghosti/photos/file"):
            f_path, mime, status = plugin_ghosti_os.resolve_local_media_file(qp)
            if f_path is not None and status == 200:
                is_thumb = str(qp.get("thumb") or "").strip() in ("1", "true", "yes")
                if is_thumb and mime.startswith("image/"):
                    thumb_path = plugin_ghosti_os.get_or_create_photo_thumb(f_path)
                    if thumb_path is not None:
                        t_mime = "image/jpeg" if thumb_path.suffix.lower() in (".jpg", ".jpeg") else mime
                        self._send_file_stream(thumb_path, content_type=t_mime, cache_max_age=86400)
                        return
                    # 클라우드 전용(G: DriveFS·온라인 전용) 사진은 셸 썸네일 실패 시 원본 전체 스트리밍(대량 다운로드)으로 폴백하지 않음
                    if plugin_ghosti_os._is_cloud_only_media_file(f_path):
                        self._send_json({"ok": False, "error": "CLOUD_UNPINNED_SKIP"}, status=404)
                        return
                self._send_file_stream(f_path, content_type=mime)
            else:
                self._send_json({"ok": False, "error": "FILE_NOT_FOUND"}, status=status)
            return

        if path in ("/__merlin/sync-recent-searches", "/api/ghosti/sync-recent-searches"):
            try:
                rc_file = Path(os.environ.get("LOCALAPPDATA") or str(Path.home())) / "Ghosti" / "data" / "ui2_recent_searches_v1.json"
                existing: list[str] = []
                if rc_file.exists():
                    try:
                        prev_d = json.loads(rc_file.read_text(encoding="utf-8"))
                        if isinstance(prev_d, list):
                            existing = [str(x or "").strip() for x in prev_d if str(x or "").strip()]
                    except Exception:
                        existing = []
                self._send_json({"ok": True, "queries": existing[:5], "savedPath": str(rc_file)})
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        if path in ("/__photos/ocr", "/api/ghosti/photos/ocr"):
            gate_err = self._check_photo_ocr_quota_allowed(qp)
            if gate_err is not None:
                self._send_json(gate_err, status=402)
                return
            self._send_json(plugin_ghosti_os.extract_photo_winrt_ocr(qp))
            return

        if path in ("/__videos/thumb", "/api/ghosti/videos/thumb"):
            t_path, status = plugin_ghosti_os.get_or_create_video_thumb(qp)
            if t_path is not None and status == 200:
                self._send_file_stream(t_path, content_type="image/jpeg", cache_max_age=86400)
            else:
                self._send_json({"ok": False, "error": "THUMB_NOT_FOUND"}, status=status)
            return

        if path in ("/__videos/stream", "/api/ghosti/videos/stream"):
            f_path, _, status = plugin_ghosti_os.resolve_local_media_file(qp)
            if f_path is None or status != 200:
                self._send_json({"ok": False, "error": "VIDEO_NOT_FOUND"}, status=status)
                return

            # [SSOT v5.3] ?quality=360p 폴백 요청은 원본 동시 세션 제한 없이 경량 360p 프록시 즉시 스트리밍
            if str(qp.get("quality") or "").strip().lower() == "360p":
                proxy_fn = getattr(plugin_ghosti_os, "get_or_create_shared_360p_video_proxy", None)
                if callable(proxy_fn):
                    try:
                        p360 = proxy_fn(f_path)
                        if p360 is not None and Path(p360).exists():
                            self._send_file_stream(Path(p360), content_type="video/mp4", cache_max_age=3600)
                            return
                    except Exception:
                        pass

            # [SSOT v5.3] (client_ip, file_path) 활성 시청 세션 기준 최대 3명 (동일 시청자의 다중 Range 소켓 허용)
            client_ip = str(self.headers.get("X-Forwarded-For") or (self.client_address[0] if self.client_address else "127.0.0.1")).split(",")[0].strip()
            sess_key = (client_ip, str(f_path).lower())
            with _VIDEO_STREAM_SESSIONS_LOCK:
                if sess_key in _VIDEO_STREAM_SESSIONS:
                    _VIDEO_STREAM_SESSIONS[sess_key] += 1
                elif len(_VIDEO_STREAM_SESSIONS) < _VIDEO_STREAM_MAX_ORIGIN_SESSIONS:
                    _VIDEO_STREAM_SESSIONS[sess_key] = 1
                else:
                    self._send_json(
                        {
                            "ok": False,
                            "error": "STREAM_LIMIT_REACHED",
                            "maxConcurrent": _VIDEO_STREAM_MAX_ORIGIN_SESSIONS,
                            "fallback": "360p_proxy",
                            "message": "원본 동시 스트림(최대 3명)이 사용 중입니다. 잠시 후 다시 시도하거나 360p 프록시로 재생해 주세요.",
                        },
                        status=429,
                    )
                    return
            try:
                try:
                    seek_t = max(0.0, float(qp.get("t") or 0.0))
                except Exception:
                    seek_t = 0.0
                self._send_transcoded_video_stream(f_path, seek_sec=seek_t)
            finally:
                with _VIDEO_STREAM_SESSIONS_LOCK:
                    rem = _VIDEO_STREAM_SESSIONS.get(sess_key, 0) - 1
                    if rem <= 0:
                        _VIDEO_STREAM_SESSIONS.pop(sess_key, None)
                    else:
                        _VIDEO_STREAM_SESSIONS[sess_key] = rem
            return

        if path in ("/__videos/frame", "/api/ghosti/videos/frame"):
            fn = str(qp.get("f") or qp.get("file") or "").strip()
            # public/poc/results/video_frames or poc/results/video_frames
            frame_cand = None
            if fn and not "/" in fn and not "\\" in fn and not ".." in fn:
                repo_root = Path(__file__).resolve().parents[2]
                for c in [
                    repo_root / "public" / "poc" / "results" / "video_frames" / fn,
                    repo_root / "poc" / "results" / "video_frames" / fn,
                    Path(__file__).resolve().parent / "video_frames" / fn,
                ]:
                    if c.exists() and c.is_file():
                        frame_cand = c
                        break
            if frame_cand:
                try:
                    self._send_bytes(frame_cand.read_bytes(), content_type="image/jpeg", status=200)
                    return
                except Exception:
                    pass
            self._send_json({"ok": False, "error": "FRAME_NOT_FOUND"}, status=404)
            return

        if path in ("/__docs/list", "/api/ghosti/docs/list"):
            self._send_json(plugin_ghosti_os.list_local_docs(qp))
            return

        if path in ("/__docs/full-text", "/api/ghosti/docs/full-text"):
            self._send_json(plugin_ghosti_os.get_local_doc_full_text(qp))
            return

        # [3귀신 업무 공유(S: 드라이브) 네이티브 마운트 · 실시간 파일/잠금(~$) 스캔 · 원본 다운로드 API]
        if path in ("/__work/s-drive", "/api/work/s-drive"):
            self._send_json(plugin_paid_work_sdrive.inspect_s_drive_status(str(qp.get("driveLetter") or "S:")))
            return

        if path in ("/__work/tunnel", "/api/work/tunnel"):
            self._send_json(plugin_paid_work_sdrive.get_outbound_work_tunnel_status())
            return

        if path in ("/__work/backup-servers", "/api/work/backup-servers"):
            self._send_json(plugin_paid_work_sdrive.manage_backup_server_nodes({"subAction": "get"}))
            return

        if path in ("/__work/files", "/api/work/files"):
            self._send_json(plugin_paid_work_sdrive.list_work_files(qp))
            return

        if path in ("/__work/locks", "/api/work/locks"):
            self._send_json(plugin_paid_work_sdrive.get_work_locks_fast(qp))
            return

        if path in ("/__work/file-sync-payload", "/api/work/file-sync-payload"):
            self._send_json(plugin_paid_work_sdrive.get_single_work_file_sync_payload(qp))
            return

        if path in ("/__club/original-file", "/api/ghosti/club/original-file"):
            f_path, mime, status = plugin_ghosti_os.resolve_shared_room_original_file(qp)
            if f_path is not None and status == 200:
                # [SSOT v5.3 4차] 공유 영상은 방장 로컬 HTTP 206 Range 스트리밍 + 저속망/다중접속 시 5분 이하 360p H.264 프록시 자동 폴백
                if mime.startswith("video/"):
                    global _ACTIVE_CLUB_VIDEO_STREAMS
                    quality_req = str(qp.get("quality") or "auto").strip().lower()
                    with _CLUB_VIDEO_STREAM_LOCK:
                        _ACTIVE_CLUB_VIDEO_STREAMS += 1
                        active_cnt = _ACTIVE_CLUB_VIDEO_STREAMS
                    try:
                        serve_path = f_path
                        serve_mime = mime
                        served_quality = "original"
                        want_360p = (quality_req == "360p") or (quality_req == "auto" and active_cnt >= 2)
                        if want_360p and quality_req != "original":
                            proxy_mp4 = plugin_ghosti_os.get_or_create_shared_360p_video_proxy(
                                f_path,
                                max_duration_sec=300.0,
                                max_sync_sec=4.0,
                            )
                            if proxy_mp4 is not None and proxy_mp4.exists():
                                serve_path = proxy_mp4
                                serve_mime = "video/mp4"
                                served_quality = "360p"
                        self._send_file_stream(
                            serve_path,
                            content_type=serve_mime,
                            cache_max_age=3600,
                            extra_headers={"X-Ghosti-Video-Quality": served_quality},
                        )
                    finally:
                        with _CLUB_VIDEO_STREAM_LOCK:
                            _ACTIVE_CLUB_VIDEO_STREAMS = max(0, _ACTIVE_CLUB_VIDEO_STREAMS - 1)
                    return
                try:
                    data_bytes = f_path.read_bytes()
                    encoded_name = urllib.parse.quote(f_path.name)
                    disp = "inline" if str(qp.get("inline") or "") in ("1", "true") else "attachment"
                    self.send_response(200)
                    self.send_header("Content-Type", mime)
                    self.send_header("Content-Length", str(len(data_bytes)))
                    self.send_header("Content-Disposition", f"{disp}; filename*=UTF-8''{encoded_name}")
                    self._write_cors_headers(expose_range=False)
                    self.end_headers()
                    self.wfile.write(data_bytes)
                except Exception:
                    self._send_json({"ok": False, "error": "ORIGINAL_READ_FAILED"}, status=500)
            else:
                self._send_json({"ok": False, "error": "ORIGINAL_PHOTO_NOT_FOUND"}, status=status)
            return

        if path in ("/__work/download", "/api/work/download"):
            f_path, mime, status = plugin_paid_work_sdrive.resolve_work_download_file(qp)
            if f_path is not None and status == 200:
                data_bytes = plugin_paid_work_sdrive.read_work_file_bytes_safe(f_path)
                encoded_name = urllib.parse.quote(f_path.name)
                disp = "inline" if str(qp.get("inline") or "") in ("1", "true") else "attachment"
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(data_bytes)))
                self.send_header("Content-Disposition", f"{disp}; filename*=UTF-8''{encoded_name}")
                self._write_cors_headers(expose_range=False)
                self.end_headers()
                self.wfile.write(data_bytes)
            else:
                self._send_json({"ok": False, "error": "WORK_FILE_NOT_FOUND"}, status=status)
            return

        if path in ("/__sync/clipboard", "/api/sync/clipboard"):
            self._send_json(plugin_paid_sync_ghostwin.get_os_clipboard_text(qp))
            return

        if path in ("/__sync/auth-context", "/api/sync/auth-context"):
            self._send_json(plugin_paid_sync_ghostwin.get_clipboard_e2ee_auth_status(qp))
            return

        if path in ("/__videos/list", "/__videos/index", "/api/ghosti/videos/list"):
            self._send_json(plugin_ghosti_os.list_local_videos(qp))
            return

        if path in ("/__videos/extract-ocr-text", "/api/ghosti/videos/extract-ocr-text"):
            self._send_json(plugin_ghosti_os.extract_full_video_ocr_text(qp))
            return

        if path in ("/__videos/ocr-cache", "/api/ghosti/videos/ocr-cache"):
            self._send_json(plugin_ghosti_os.get_video_ocr_cache_snapshot())
            return

        if path == "/api/teleport/ocr-vanguard":
            self._send_json(plugin_ghosti_os.get_teleport_ocr_vanguard(qp))
            return

        if path in ("/__faces/index", "/api/ghosti/faces/index"):
            self._send_json(ghosti_setup_parity.faces_index())
            return

        if path == "/api/license/status":
            if self._reject_untrusted():
                return
            try:
                import offline_ed25519_license

                self._send_json(offline_ed25519_license.get_offline_license_status(force_refresh=True))
            except Exception as e:
                self._send_json({"ok": False, "active": False, "error": str(e)}, status=500)
            return

        if path in ("/__merlin/open-ghost-search", "/api/superpower/open_search_window") or path.startswith("/api/superpower/"):
            if self._reject_untrusted():
                return
            try:
                if path == "/api/superpower/status":
                    self._send_json(plugin_ghosti_superpowers.get_superpower_status(qp))
                    return
                if path in ("/__merlin/open-ghost-search", "/api/superpower/open_search_window"):
                    self._send_json(plugin_ghosti_superpowers.open_ghost_search_window_api(qp))
                    return
                if path == "/api/superpower/snippets":
                    self._send_json({"ok": True, "snippets": plugin_ghosti_superpowers.get_snippets()})
                    return
                if path == "/api/superpower/telemetry":
                    self._send_json(plugin_ghosti_superpowers.get_telemetry())
                    return
                if path == "/api/superpower/settings":
                    self._send_json(plugin_ghosti_superpowers.get_superpower_settings_api())
                    return
                if path == "/api/superpower/mailbox-sync":
                    self._send_json(plugin_ghosti_superpowers.sync_e2ee_mailbox_api({}))
                    return
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
                return

        # [2귀신 스마트 압축 전용 직결 엔드포인트 GET (`/__archive/*`)]
        if path.startswith("/__archive/"):
            if self._reject_untrusted():
                return
            try:
                import plugin_ghosti_archive

                sub_arch = path[len("/__archive/") :].strip("/").lower()
                if sub_arch == "peek":
                    self._send_json(plugin_ghosti_archive.handle_archive_request("peek", qp))
                    return
                if sub_arch in ("explorer-selected", "explorer_selected"):
                    self._send_json(plugin_ghosti_archive.handle_archive_request("explorer-selected", qp))
                    return
                self._send_json(
                    {"ok": False, "error": "METHOD_NOT_ALLOWED_USE_POST", "action": sub_arch},
                    status=405,
                )
                return
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
                return

        # [방어 21·22] 구 3대장 척결 독립 격리 플러그인 (Try-Except Firewall + Lazy-Import + GET Read-Only 강제)
        if path.startswith("/api/care/"):
            try:
                import plugin_ghosti_care_suite  # Lazy-Import
                sub = path[len("/api/care/") :].strip("/").lower()
                if sub in ("archive/peek", "peek-archive"):
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request("peek-archive", qp))
                    return
                if sub not in plugin_ghosti_care_suite.READONLY_CARE_ACTIONS:
                    self._send_json(
                        {"ok": False, "error": "METHOD_NOT_ALLOWED_USE_POST", "action": sub},
                        status=405,
                    )
                    return
                if sub in ("security-services/status", "security-status", "status"):
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request("status", qp))
                    return
                if sub in ("defender/history", "guardian-history"):
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request("guardian-history", qp))
                    return
                self._send_json(plugin_ghosti_care_suite.handle_care_suite_request(sub, qp))
                return
            except Exception as e:
                self._send_json({"ok": False, "isolatedFirewall": True, "error": str(e)}, status=500)
                return

        if path.startswith("/api/senstalk"):
            sub = path[len("/api/senstalk") :].strip("/") or "health"
            self._send_json(plugin_senstalk.handle_get(sub))
            return

        if path.startswith("/api/aggrofilter") or path.startswith("/aggrofilter"):
            prefix = "/api/aggrofilter" if path.startswith("/api/aggrofilter") else "/aggrofilter"
            sub = path[len(prefix) :].strip("/") or "health"
            self._send_json(plugin_aggrofilter.handle_get(sub, qp))
            return

        if path.startswith("/__zcore/") or path.startswith("/api/ghosti/"):
            act = path.split("/")[-1]
            if act.lower() == "deep-uninstall-execute":
                self._send_json(
                    {"ok": False, "error": "METHOD_NOT_ALLOWED_USE_POST", "action": act.lower()},
                    status=405,
                )
                return
            if act.lower() == "deep-uninstall-scan":
                try:
                    import plugin_ghosti_care_suite  # Lazy-Import
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request("deep-uninstall-scan", qp))
                    return
                except Exception as exc:
                    self._send_json({"ok": False, "error": str(exc)}, status=500)
                    return
            mutating_set = getattr(plugin_ghosti_os, "MUTATING_ACTIONS", set())
            if act.lower() in mutating_set:
                self._send_json(
                    {"ok": False, "error": "METHOD_NOT_ALLOWED_USE_POST", "action": act.lower()},
                    status=405,
                )
                return
            try:
                self._send_json(plugin_ghosti_os.handle_request(act, qp))
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        # [고치기 보조 API — 개발서버 전용이던 기능 데몬 이관]
        if path == "/__setup-monster/tts-audio":
            audio, status = ghosti_setup_parity.tts_audio(qp.get("hash", ""))
            if audio is not None:
                self._send_bytes(audio, content_type="audio/mpeg", status=200)
            else:
                self._send_json({"ok": False, "error": "NOT_FOUND"}, status=status)
            return

        if path == "/__setup-monster/state":
            self._send_json(ghosti_setup_parity.handle_setup_monster("state", {}))
            return

        if path.startswith("/__models/"):
            target_file, mime = self._resolve_local_model_file(path)
            if target_file is not None:
                self._send_file_stream(target_file, content_type=mime, cache_max_age=86400)
                return
            rel = path[len("/__models/") :].lstrip("/")
            self._send_json({"ok": False, "error": f"LOCAL_MODEL_NOT_FOUND: {rel}"}, status=404)
            return

        self._send_json({"ok": False, "error": f"Not Found: {path}"}, status=404)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        body = self._read_body()

        if self._reject_untrusted():
            return
        if self._reject_if_unauthorized_tunnel(path, body):
            return

        # [귀신같이 윈도우 휴지통 / 격리 / 폴더열기]
        if path.startswith("/__quarantine/"):
            sub = path[len("/__quarantine/") :].strip("/")
            if sub.lower() in ("move", "restore") and self._reject_untrusted():
                return
            self._send_json(plugin_ghosti_os.handle_quarantine(sub, body))
            return

        if path in ("/__club/tunnel", "/api/ghosti/club/tunnel"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_ghosti_os.ensure_photo_room_outbound_tunnel(body))
            return

        if path in ("/__club/register-host-auth", "/api/ghosti/club/register-host-auth"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_ghosti_os.register_host_photo_tunnel_auth(body))
            return

        if path in ("/__club/upload-original", "/api/ghosti/club/upload-original"):
            if not self._is_external_tunnel_request() and self._reject_untrusted():
                return
            self._send_json(plugin_ghosti_os.receive_shared_room_uploaded_original(body))
            return

        if path in ("/__club/download-originals", "/api/ghosti/club/download-originals"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_ghosti_os.sync_and_open_shared_room_originals(body))
            return

        if path in ("/__club/pick-sync-folder", "/api/ghosti/club/pick-sync-folder"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_ghosti_os.pick_shared_room_sync_folder(body))
            return

        if path in ("/__club/mark-room-deleted", "/api/ghosti/club/mark-room-deleted"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_ghosti_os.mark_shared_room_deleted(body))
            return

        if path == "/__merlin/ping-toast":
            try:
                if callable(_TRAY_BALLOON_FN):
                    _TRAY_BALLOON_FN(
                        f"👻 귀신같이 엔진 v{CORE_VERSION} 실행 중",
                        "멀린 Z-코어가 이미 켜져 있습니다! (Ctrl+0으로 바로 검색)",
                    )
            except Exception:
                pass
            self._send_json({"ok": True, "version": CORE_VERSION})
            return

        if path in ("/__merlin/shutdown", "/__zcore/shutdown"):
            if self._reject_untrusted():
                return
            if not body.get("internal"):
                w32.set_user_paused_flag(True)
            remove_win32_tray_icon()
            self._send_json({"ok": True, "message": "Merlin_Z_Core shutting down", "version": CORE_VERSION})
            def _graceful_exit_get() -> None:
                time.sleep(0.12)
                _release_active_http_server_socket()
                try:
                    plugin_ghosti_superpowers.shutdown_superpower_daemon_for_update()
                except Exception:
                    pass
                os._exit(0)
            threading.Thread(target=_graceful_exit_get, daemon=True).start()
            return

        if path in ("/__merlin/ self-update", "/__merlin/self-update", "/__zcore/self-update"):
            if self._reject_untrusted():
                return
            self._send_json(trigger_silent_self_update(body))
            return

        _mark_user_api_activity("POST", path, self.headers)

        if path in ("/__photos/thumbs-batch", "/api/ghosti/photos/thumbs-batch"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_ghosti_os.get_photo_thumbs_batch(body))
            return

        if path in ("/__merlin/account-owner", "/api/merlin/account-owner"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_paid_work_sdrive.handle_pc_account_owner(body))
            return

        if path == "/__merlin/query":
            plugin_name = str(body.get("plugin") or body.get("callerAppId") or "ghosti")
            action = str(body.get("action") or body.get("targetResource") or "health")
            payload = body.get("payload") if isinstance(body.get("payload"), dict) else body
            if (
                plugin_name.strip().lower() in ("ghosti", "ghosti_os", "os", "monster")
                and action.strip().lower() in plugin_ghosti_os.MUTATING_ACTIONS
                and self._reject_untrusted()
            ):
                return
            self._send_json(dispatch_plugin_call(plugin_name, action, payload))
            return

        if path in ("/api/license/activate", "/api/license/deactivate"):
            if self._reject_untrusted():
                return
            try:
                import offline_ed25519_license

                body = self._read_json_body()
                if path == "/api/license/activate":
                    self._send_json(
                        offline_ed25519_license.activate_offline_license_key(str(body.get("licenseKey") or ""))
                    )
                else:
                    self._send_json(offline_ed25519_license.deactivate_offline_license())
            except Exception as e:
                self._send_json({"ok": False, "active": False, "error": str(e)}, status=500)
            return

        if path.startswith("/api/superpower/"):
            if self._reject_untrusted():
                return
            try:
                if path == "/api/superpower/start-trial":
                    self._send_json(plugin_ghosti_superpowers.start_superpower_trial(body))
                    return
                if path == "/api/superpower/consume-action":
                    self._send_json(plugin_ghosti_superpowers.consume_superpower_action(body))
                    return
                if path == "/api/superpower/snippets":
                    self._send_json(plugin_ghosti_superpowers.save_snippets(body))
                    return
                if path == "/api/superpower/simulate":
                    self._send_json(plugin_ghosti_superpowers.simulate_superpower(body))
                    return
                if path == "/api/superpower/telemetry":
                    self._send_json(plugin_ghosti_superpowers.update_telemetry(body))
                    return
                if path in ("/api/superpower/settings", "/api/superpower/clear-history"):
                    if path.endswith("/clear-history"):
                        body = {**(body or {}), "clear_history": True}
                    self._send_json(plugin_ghosti_superpowers.update_superpower_settings_api(body))
                    return
                if path == "/api/superpower/mailbox-sync":
                    self._send_json(plugin_ghosti_superpowers.sync_e2ee_mailbox_api(body))
                    return
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
                return

        # [2귀신 스마트 압축 전용 직결 엔드포인트 POST (`/__archive/extract`, `/__archive/create`, `/__archive/peek`)]
        if path.startswith("/__archive/"):
            if self._reject_untrusted():
                return
            try:
                import plugin_ghosti_archive

                sub_arch = path[len("/__archive/") :].strip("/").lower()
                self._send_json(plugin_ghosti_archive.handle_archive_request(sub_arch, body))
                return
            except Exception as exc:
                self._send_json({"ok": False, "isolatedFirewall": True, "error": str(exc)}, status=500)
                return

        # [방어 21·22] 구 3대장 척결 독립 격리 플러그인 POST (Try-Except Firewall + Lazy-Import)
        if path.startswith("/api/care/"):
            if self._reject_untrusted():
                return
            try:
                import plugin_ghosti_care_suite  # Lazy-Import
                sub = path[len("/api/care/") :].strip("/")
                if sub in ("security-services/sleep", "security-sleep", "sleep"):
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request("sleep", body))
                    return
                if sub in ("security-services/wake", "security-wake", "wake"):
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request("wake", body))
                    return
                if sub in ("archive/extract", "extract-archive", "smart-unzip"):
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request("extract-archive", body))
                    return
                if sub in ("archive/peek", "peek-archive"):
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request("peek-archive", body))
                    return
                if sub in ("defender/scan", "amsi-scan"):
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request("amsi-scan", body))
                    return
                self._send_json(plugin_ghosti_care_suite.handle_care_suite_request(sub, body))
                return
            except Exception as e:
                self._send_json({"ok": False, "isolatedFirewall": True, "error": str(e)}, status=500)
                return

        if path in ("/__merlin/open-ghost-search", "/api/superpower/open_search_window"):
            if self._reject_untrusted():
                return
            try:
                self._send_json(plugin_ghosti_superpowers.open_ghost_search_window_api(body))
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        if path in ("/__merlin/play-enter-giggle", "/api/superpower/play-enter-giggle"):
            if self._reject_untrusted():
                return
            try:
                self._send_json(plugin_ghosti_superpowers.play_web_enter_giggle_api(body))
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        if path in ("/__merlin/clipboard", "/api/ghosti/os/clipboard"):
            if self._reject_untrusted():
                return
            try:
                import seq_paste_daemon as spd

                txt_v = str((body or {}).get("text") or (body or {}).get("textFallback") or "")
                fp_v = str((body or {}).get("filePath") or (body or {}).get("p") or "").strip()
                if fp_v:
                    real_fp = plugin_ghosti_os.resolve_any_local_file_for_share(fp_v) or fp_v
                    # 🚨 카카오톡 RICHEDIT50W는 CF_UNICODETEXT와 CF_HDROP이 동시 존재하면 텍스트만 붙여넣고 파일을 무시하므로
                    #    실물 파일이 존재할 때는 탐색기 복사 포맷(CF_HDROP + Shell IDList Array + Preferred DropEffect + FileNameW)만 단독 장전하고,
                    #    실물 파일 경로를 찾지 못했을 때만 textFallback을 클립보드에 넣어 빈 클립보드 사고를 원천 차단합니다!
                    ok_cp = bool(spd.set_clipboard_hdrop_files([real_fp], label_text=None)) if Path(real_fp).is_file() else False
                    if ok_cp:
                        self._send_json({"ok": True, "mode": "file", "filePath": str(Path(real_fp).resolve())})
                        return
                    if txt_v:
                        spd.set_clipboard_text(txt_v)
                        self._send_json({"ok": True, "mode": "text_fallback", "length": len(txt_v)})
                        return
                    self._send_json({"ok": False, "mode": "missing_file", "filePath": real_fp})
                    return
                if txt_v:
                    spd.set_clipboard_text(txt_v)
                    self._send_json({"ok": True, "mode": "text", "length": len(txt_v)})
                    return
                self._send_json({"ok": False, "error": "EMPTY_CLIPBOARD_PAYLOAD"}, status=400)
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        if path in ("/__videos/ocr-frames", "/api/ghosti/videos/ocr-frames"):
            self._send_json(plugin_ghosti_os.ingest_browser_video_ocr_frames(body))
            return

        if path in ("/__photos/sync-people-tags", "/api/ghosti/photos/sync-people-tags"):
            try:
                raw_tags = body.get("tags") if isinstance(body, dict) else {}
                norm_tags: dict[str, list[str]] = {}
                if isinstance(raw_tags, dict):
                    for fk, nlist in raw_tags.items():
                        fk_s = str(fk or "").strip().lower()
                        if not fk_s:
                            continue
                        if isinstance(nlist, list):
                            cleaned = [str(x).strip() for x in nlist if str(x).strip()]
                            if cleaned:
                                norm_tags[fk_s] = list(dict.fromkeys(cleaned))[:16]
                pt_file = Path(os.environ.get("LOCALAPPDATA", str(Path.home() / "AppData" / "Local"))) / "Merlin" / "ghosti_people_tags.json"
                pt_file.parent.mkdir(parents=True, exist_ok=True)
                tmp_pt = pt_file.with_name(f"{pt_file.name}.tmp.{os.getpid()}")
                tmp_pt.write_text(json.dumps({"updatedAt": time.time(), "tags": norm_tags}, ensure_ascii=False), encoding="utf-8")
                os.replace(tmp_pt, pt_file)
                self._send_json({"ok": True, "count": len(norm_tags)})
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        if path in ("/__merlin/sync-recent-searches", "/api/ghosti/sync-recent-searches"):
            try:
                raw_qs = body.get("queries") if isinstance(body, dict) else []
                rc_file = Path(os.environ.get("LOCALAPPDATA") or str(Path.home())) / "Ghosti" / "data" / "ui2_recent_searches_v1.json"
                existing: list[str] = []
                if rc_file.exists():
                    try:
                        prev_d = json.loads(rc_file.read_text(encoding="utf-8"))
                        if isinstance(prev_d, list):
                            existing = [str(x or "").strip() for x in prev_d if str(x or "").strip()]
                    except Exception:
                        existing = []
                merged: list[str] = []
                seen_l: set[str] = set()
                for item in (list(raw_qs) if isinstance(raw_qs, list) else []) + existing:
                    s = str(item or "").strip()
                    if s and len(s) >= 2 and s.lower() not in seen_l:
                        seen_l.add(s.lower())
                        merged.append(s)
                merged = merged[:5]
                rc_file.parent.mkdir(parents=True, exist_ok=True)
                rc_file.write_text(json.dumps(merged, ensure_ascii=False), encoding="utf-8")
                self._send_json({"ok": True, "queries": merged, "savedPath": str(rc_file)})
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        if path in ("/__photos/ocr", "/api/ghosti/photos/ocr"):
            gate_err = self._check_photo_ocr_quota_allowed(body)
            if gate_err is not None:
                self._send_json(gate_err, status=402)
                return
            try:
                self._send_json(plugin_ghosti_os.extract_photo_winrt_ocr(body))
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        if path in ("/__videos/extract-ocr-text", "/api/ghosti/videos/extract-ocr-text"):
            self._send_json(plugin_ghosti_os.extract_full_video_ocr_text(body))
            return

        if path == "/api/teleport/ocr-vanguard":
            self._send_json(plugin_ghosti_os.store_teleport_ocr_vanguard(body))
            return

        if path.startswith("/api/senstalk"):
            sub = path[len("/api/senstalk") :].strip("/") or "health"
            self._send_json(plugin_senstalk.handle_post(sub, body))
            return

        if path.startswith("/api/aggrofilter") or path.startswith("/aggrofilter"):
            prefix = "/api/aggrofilter" if path.startswith("/api/aggrofilter") else "/aggrofilter"
            sub = path[len(prefix) :].strip("/") or "extract"
            self._send_json(plugin_aggrofilter.handle_post(sub, body))
            return

        if path in ("/__zcore/external-drives/decide", "/api/ghosti/external-drives/decide"):
            self._send_json(plugin_ghosti_os.decide_external_drive_web(body))
            return

        if path.startswith("/__zcore/") or path.startswith("/api/ghosti/"):
            act = path.split("/")[-1]
            if act.lower() in ("deep-uninstall-scan", "deep-uninstall-execute"):
                if self._reject_untrusted():
                    return
                try:
                    import plugin_ghosti_care_suite  # Lazy-Import
                    self._send_json(plugin_ghosti_care_suite.handle_care_suite_request(act.lower(), body))
                    return
                except Exception as exc:
                    self._send_json({"ok": False, "error": str(exc)}, status=500)
                    return
            mutating_set = getattr(plugin_ghosti_os, "MUTATING_ACTIONS", set())
            if act.lower() in mutating_set and self._reject_untrusted():
                return
            try:
                self._send_json(plugin_ghosti_os.handle_request(act, body))
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        if path in ("/__docs/search", "/api/ghosti/docs/search"):
            self._send_json(ghosti_setup_parity.docs_search(body))
            return

        # [3귀신 업무 공유(S: 드라이브) 마운트/해제 · 파일 업로드 · 방장↔팀원 실시간 동기화 · 숨기기 API]
        if path in ("/__work/s-drive", "/api/work/s-drive"):
            self._send_json(plugin_paid_work_sdrive.mount_or_unmount_s_drive(body))
            return

        if path in ("/__work/upload", "/api/work/upload"):
            self._send_json(plugin_paid_work_sdrive.write_uploaded_work_file(body))
            return

        if path in ("/__work/upload-chunk", "/api/work/upload-chunk"):
            self._send_json(plugin_paid_work_sdrive.write_uploaded_work_file_chunk(body))
            return

        if path in ("/__work/pull-sync", "/api/work/pull-sync"):
            self._send_json(plugin_paid_work_sdrive.pull_sync_work_files(body))
            return

        if path in ("/__work/push-blob", "/api/work/push-blob"):
            self._send_json(plugin_paid_work_sdrive.push_work_blob_to_signed_url(body))
            return

        if path in ("/__work/pull-blob", "/api/work/pull-blob"):
            self._send_json(plugin_paid_work_sdrive.pull_work_blob_from_signed_url(body))
            return

        if path in ("/__work/delete-file", "/api/work/delete-file"):
            self._send_json(plugin_paid_work_sdrive.delete_or_apply_tombstones(body))
            return

        if path in ("/__work/restore-deleted", "/api/work/restore-deleted"):
            self._send_json(plugin_paid_work_sdrive.restore_deleted_work_file(body))
            return

        if path in ("/__work/toggle-hide", "/api/work/toggle-hide"):
            self._send_json(plugin_paid_work_sdrive.toggle_hide_work_file(body))
            return

        if path in ("/__work/entitlement", "/api/work/entitlement"):
            self._send_json(plugin_paid_work_sdrive.sync_work_entitlement_state(body))
            return

        if path in ("/__webrtc/offer", "/api/webrtc/offer"):
            self._send_json(plugin_webrtc_p2p_bridge.handle_webrtc_offer(body))
            return

        if path in ("/__work/tunnel", "/api/work/tunnel"):
            sub_act = str(body.get("action") or "start").strip().lower()
            if sub_act == "rotate-key":
                if self._is_external_tunnel_request():
                    self._send_json({"ok": False, "error": "LOCAL_ONLY"}, status=403)
                    return
                self._send_json(plugin_paid_work_sdrive.rotate_work_access_key(body))
            elif sub_act == "stop":
                self._send_json(plugin_paid_work_sdrive.stop_outbound_work_tunnel())
            elif sub_act == "status":
                self._send_json(plugin_paid_work_sdrive.get_outbound_work_tunnel_status())
            else:
                self._send_json(plugin_paid_work_sdrive.ensure_outbound_work_tunnel(body))
            return

        if path in ("/__work/night-power-save", "/api/work/night-power-save"):
            self._send_json(plugin_paid_work_sdrive.set_night_power_save_mode(body))
            return

        if path in ("/__work/backup-servers", "/api/work/backup-servers"):
            self._send_json(plugin_paid_work_sdrive.manage_backup_server_nodes(body))
            return

        if path in ("/__work/peer-locks", "/api/work/peer-locks"):
            self._send_json(plugin_paid_work_sdrive.sync_peer_work_locks(body))
            return

        if path in ("/__work/check-open-conflict", "/api/work/check-open-conflict"):
            if self._is_external_tunnel_request():
                self._send_json({"ok": False, "error": "LOCAL_ONLY"}, status=403)
                return
            t_path = str(body.get("path") or body.get("targetPath") or "").strip()
            handled = plugin_paid_work_sdrive.check_and_handle_work_file_open_conflict(t_path)
            self._send_json({"ok": True, "conflictHandled": bool(handled)})
            return

        # [5. 내 기기 통합 네이티브 클립보드 주입 · 0.2초 직통 E2EE 컨텍스트 & 원본 미러링 저장 API]
        if path in ("/__sync/clipboard", "/api/sync/clipboard"):
            self._send_json(plugin_paid_sync_ghostwin.set_os_clipboard_text(body))
            return

        if path in ("/__sync/auth-context", "/api/sync/auth-context"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_paid_sync_ghostwin.set_clipboard_e2ee_auth_context(body))
            return

        if path in ("/__sync/mirror-pull", "/api/sync/mirror-pull"):
            self._send_json(plugin_paid_sync_ghostwin.save_mirrored_device_file(body))
            return

        if path in ("/__sync/tunnel", "/api/sync/tunnel"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_paid_sync_ghostwin.ensure_device_sync_outbound_tunnel(body))
            return

        if path in ("/__sync/catalog-exchange", "/api/sync/catalog-exchange"):
            self._send_json(plugin_paid_sync_ghostwin.exchange_device_sync_catalog_p2p(body))
            return

        if path in ("/__sync/push-original", "/api/sync/push-original"):
            self._send_json(plugin_paid_sync_ghostwin.receive_device_sync_original_p2p(body))
            return

        if path in ("/__sync/pick-backup-folder", "/api/sync/pick-backup-folder"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_paid_sync_ghostwin.pick_phone_backup_dir(body))
            return

        if path in ("/__sync/send-to-phone", "/api/sync/send-to-phone"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_paid_sync_ghostwin.send_clip_to_phone_push(body))
            return

        if path in ("/__sync/direct-photo-drop", "/api/sync/direct-photo-drop"):
            if self._reject_untrusted():
                return
            self._send_json(plugin_paid_sync_ghostwin.receive_direct_photo_drop(body))
            return

        if path in ("/__videos/search", "/api/ghosti/videos/search"):
            self._send_json(ghosti_setup_parity.videos_search(body))
            return

        if path in ("/__faces/register", "/api/ghosti/faces/register"):
            if self._reject_untrusted():
                return
            self._send_json(ghosti_setup_parity.faces_register(body))
            return

        # [고치기 보조 API — 개발서버 전용이던 기능 데몬 이관]
        if path.startswith("/__setup-monster/"):
            sub = path[len("/__setup-monster/") :].strip("/").lower()
            if sub == "tts":
                self._send_json(ghosti_setup_parity.tts_speak(body))
            elif sub == "tts-prewarm":
                self._send_json(ghosti_setup_parity.tts_prewarm(body))
            else:
                self._send_json(ghosti_setup_parity.handle_setup_monster(sub, body))
            return

        self._send_json({"ok": False, "error": f"Not Found: {path}"}, status=404)


def run_selftest(live: bool = False) -> Dict[str, Any]:
    """내장 플러그인 3종(ghosti_os, senstalk, aggrofilter) 및 [복원 기록] Pre-Check 통합 자가진단"""
    h = get_unified_health()
    st_sync = plugin_senstalk.handle_post(
        "sync",
        {
            "queue": [
                {"name": "테스트고객A", "channel": "kakao", "msg": "안녕하세요! 센스톡 5199 단일포트 통합 테스트입니다."},
                {"name": "테스트고객B", "channel": "line", "msg": "두 번째 발송 테스트 메시지입니다."},
            ]
        },
    )
    ag_vid = plugin_aggrofilter.extract_video_id("https://youtu.be/dQw4w9WgXcQ?si=test")
    srv3_sample = '<timedtext format="3"><body><p t="1000" d="2000"><s>안녕</s><s> 하세요</s></p><p t="3500" d="1000">둘째 줄</p></body></timedtext>'
    fmt1_sample = '<transcript><text start="0.5" dur="1.2">first &amp; line</text></transcript>'
    ag_srv3 = plugin_aggrofilter._parse_timedtext_xml(srv3_sample)
    ag_fmt1 = plugin_aggrofilter._parse_timedtext_xml(fmt1_sample)
    ag_invalid = plugin_aggrofilter.handle_post("v1/extract-subtitles", {"url": "not a youtube link"})
    ag_parser_ok = (
        len(ag_srv3) == 2 and ag_srv3[0]["text"] == "안녕 하세요" and ag_srv3[0]["startSec"] == 1.0
        and len(ag_fmt1) == 1 and ag_fmt1[0]["text"] == "first & line"
        and ag_invalid.get("ok") is False
    )
    ag_live: Dict[str, Any] = {"skipped": True, "hint": "--selftest-live 로 실제 유튜브 2종 실측"}
    if live:
        live_rows = []
        for v in ("dQw4w9WgXcQ", "jNQXAC9IVRw"):
            r = plugin_aggrofilter.fetch_youtube_captions_via_local_ip(v)
            live_rows.append({"videoId": v, "ok": r.get("ok"), "segmentCount": r.get("segmentCount"), "lang": r.get("selectedLanguage"), "reason": r.get("reason")})
        ag_live = {"skipped": False, "results": live_rows, "allOk": all(x["ok"] and (x["segmentCount"] or 0) > 0 for x in live_rows)}
    ghosti_status = plugin_ghosti_os.handle_request("health")
    restore_precheck = plugin_ghosti_os.handle_request("restore-points-list")
    # 자가진단에서는 실제 파일을 되돌리는 롤백을 실행하지 않는다 (유저 파일 보호)
    rollback_res = {"message": "자가진단에서는 실제 롤백을 실행하지 않습니다 (유저 파일 보호)"}
    tree_summary = plugin_ghosti_os.handle_request("folder-tree-summary")
    sp_telemetry = plugin_ghosti_superpowers.get_telemetry()
    ocr_guard = plugin_ghosti_os.extract_photo_winrt_ocr({})
    sp_ok = bool(sp_telemetry.get("ok") is True and ocr_guard.get("error") == "MISSING_IMAGE_TARGET")
    all_ok = bool(ag_vid == "dQw4w9WgXcQ" and ag_parser_ok and sp_ok and (ag_live.get("skipped") or ag_live.get("allOk")))
    return {
        "ok": all_ok,
        "selftest": "PASSED" if all_ok else "FAILED",
        "unifiedHealth": h,
        "ghostiPluginHealth": ghosti_status,
        "superpowerAndSearchCheck": {
            "ok": sp_ok,
            "telemetryOk": sp_telemetry.get("ok"),
            "photoOcrGuard": ocr_guard.get("error"),
        },
        "restorePointsPrecheck": {
            "officialTerm": restore_precheck.get("officialTerm"),
            "precheckElapsedMs": restore_precheck.get("precheckElapsedMs"),
            "sampleBadge": (restore_precheck.get("restorePoints") or [{}])[0].get("statusBadge"),
            "rollbackVerified": rollback_res.get("message"),
        },
        "zeroLlmTreeSummaryCheck": {
            "scannedCount": tree_summary.get("count"),
            "estimatedPromptTokens": None,
            "elapsedMs": tree_summary.get("elapsedMs"),
        },
        "senstalkPluginSyncCheck": {
            "ok": st_sync.get("ok"),
            "port": st_sync.get("port"),
            "queuedCount": st_sync.get("total"),
            "statusMsg": st_sync.get("status_msg"),
        },
        "aggrofilterPluginVideoIdCheck": {
            "sampleUrl": "https://youtu.be/dQw4w9WgXcQ?si=test",
            "extractedVideoId": ag_vid,
        },
        "aggrofilterCaptionParserCheck": {
            "ok": ag_parser_ok,
            "srv3Segments": len(ag_srv3),
            "format1Segments": len(ag_fmt1),
            "invalidUrlHonestFailure": ag_invalid.get("ok") is False,
        },
        "aggrofilterLiveCaptionCheck": ag_live,
    }




import tempfile
import zipfile

_SELF_UPDATE_IN_PROGRESS = False


def _normalize_self_update_download_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    if not url:
        return "https://ghosti.sundreamer.app/Merlin_Z_Core.zip"
    # window.location.origin + Z_CORE_ZIP_URL 이중 결합("https://...https://...") 자동 정화
    second_https = url.find("https://", 8)
    if second_https > 0:
        url = url[second_https:]
    return url


def _build_secure_ssl_context():
    """PyInstaller 패키징 환경에서 certifi 인증서 번들이 누락되어 SSL: CERTIFICATE_VERIFY_FAILED가
    발생하는 현상을 방지하기 위해 certifi.where() 기반 SSL 컨텍스트를 우선 생성합니다."""
    import ssl as _ssl_mod
    try:
        import certifi as _certifi_mod
        ca_path = _certifi_mod.where()
        if ca_path and os.path.isfile(ca_path):
            return _ssl_mod.create_default_context(cafile=ca_path)
    except Exception:
        pass
    return _ssl_mod.create_default_context()


def _download_with_win_curl_fallback(url: str, dest_path: Path, timeout_sec: int = 180) -> bool:
    """urllib SSL 검증 실패 시 Windows 내장 curl.exe(OS 네이티브 Schannel TLS)로 자동 폴백 다운로드합니다."""
    if sys.platform != "win32":
        return False
    curl_exe = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "curl.exe"
    if not curl_exe.exists():
        curl_exe = Path("curl.exe")
    try:
        res = subprocess.run(
            [str(curl_exe), "-fsSL", "-m", str(timeout_sec), "-o", str(dest_path), url],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout_sec + 15,
            creationflags=0x08000000,
        )
        if res.returncode == 0 and dest_path.exists() and dest_path.stat().st_size >= 1024:
            return True
        _self_update_diag_log(
            f"CURL_FALLBACK_NONZERO rc={res.returncode} stderr={(res.stderr or '')[:200]}"
        )
    except Exception as c_err:
        _self_update_diag_log(f"CURL_FALLBACK_EXC err={type(c_err).__name__}: {c_err}")
    return False


def _fetch_json_with_ssl_fallback(url: str, headers: Dict[str, str], timeout_sec: float = 8.0) -> Dict[str, Any]:
    """버전 JSON 조회 시 certifi SSL 우선 ➔ 실패 시 Windows 내장 curl.exe(Schannel TLS)로 폴백합니다."""
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec, context=_build_secure_ssl_context()) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception:
        if sys.platform == "win32":
            curl_exe = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "curl.exe"
            if curl_exe.exists():
                res = subprocess.run(
                    [str(curl_exe), "-fsSL", "-m", str(int(max(5, timeout_sec))), url],
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=int(max(8, timeout_sec + 4)),
                    creationflags=0x08000000,
                )
                if res.returncode == 0 and res.stdout:
                    return json.loads(res.stdout)
        raise


def _get_self_update_staging_dir() -> Path:
    return (
        Path(os.environ.get("LOCALAPPDATA") or tempfile.gettempdir())
        / "Ghosti"
        / "data"
        / "self_update_staging"
    )


def _get_staged_update_meta() -> Dict[str, Any]:
    """사전 다운로드·압축해제·--selftest 검증이 완료되어 즉시 1초 교체 가능한 스테이징 메타를 반환합니다."""
    try:
        meta_path = _get_self_update_staging_dir() / "staged_meta.json"
        if not meta_path.exists():
            return {}
        meta = json.loads(meta_path.read_text(encoding="utf-8", errors="replace"))
        if not isinstance(meta, dict):
            return {}
        staged_ver = str(meta.get("version") or "").strip()
        staged_exe = Path(str(meta.get("extractedExe") or ""))
        if not staged_ver or not _is_remote_version_newer(staged_ver, CORE_VERSION):
            return {}
        if not staged_exe.exists():
            return {}
        if bool(meta.get("isOnedir")) and not (staged_exe.parent / "_internal").is_dir():
            return {}
        return meta
    except Exception:
        return {}


_MANUAL_HANDOVER_REQUESTED = False


def trigger_silent_self_update(body: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """[화면 꺼짐 없는 무소음 업데이트 (Pre-stage + 1초 교체)]
    - 1~4호컴(사내 테스터 PC): 5분 주기 stageOnly=True 사전 다운로드·검증까지만 수행(절대 자동 재기동 금지),
      웹 헤더 [🔄 엔진 업데이트] 수동 클릭(manualClick=True) 시에만 1~2초 즉시 교체.
    - 5·6호컴 및 일반 외부 유저 PC: 1시간 주기 사전 다운로드 + 3분 유휴 시 1초 무소음 자동 교체."""
    global _SELF_UPDATE_IN_PROGRESS, _MANUAL_HANDOVER_REQUESTED
    data = body or {}
    target_version = str(data.get("targetVersion") or "").strip()
    download_url = _normalize_self_update_download_url(
        str(data.get("downloadUrl") or "https://ghosti.sundreamer.app/Merlin_Z_Core.zip")
    )

    # [핑퐁 다운그레이드 자살 루프 원천 차단]: targetVersion이 없거나 현재 실행 중인 CORE_VERSION보다 엄격히 높지 않으면 절대 종료·교체하지 않음!
    if not target_version or not _is_remote_version_newer(target_version, CORE_VERSION):
        return {
            "ok": True,
            "status": "ALREADY_UP_TO_DATE",
            "version": CORE_VERSION,
        }

    # [원격 스테이징 배포 중 상호 배제]: SSH 무중단 배포(staging.zip / staging.exe 존재 & 180초 이내) 중이면 자가업데이트 양보
    try:
        _exe_dir = Path(sys.executable).resolve().parent
        for _st_name in ("Merlin_Z_Core.staging.zip", "Merlin_Z_Core_Setup.staging.exe"):
            _staging_p = _exe_dir / _st_name
            if _staging_p.exists() and (time.time() - _staging_p.stat().st_mtime) < 180.0:
                return {
                    "ok": True,
                    "status": "SKIPPED_REMOTE_STAGING_ACTIVE",
                    "version": CORE_VERSION,
                }
    except Exception:
        pass

    manual_click = bool(data.get("manualClick") or data.get("forceImmediate"))
    if _SELF_UPDATE_IN_PROGRESS:
        if manual_click:
            _MANUAL_HANDOVER_REQUESTED = True
            _self_update_diag_log(f"PROMOTED_INFLIGHT_TO_MANUAL_HANDOVER target={target_version}")
            return {
                "ok": True,
                "status": "PROMOTED_TO_MANUAL_HANDOVER",
                "version": CORE_VERSION,
                "targetVersion": target_version,
            }
        return {
            "ok": True,
            "status": "UPDATE_ALREADY_IN_PROGRESS",
            "version": CORE_VERSION,
            "targetVersion": target_version,
        }

    # PyInstaller 단일 실행파일(.exe)로 실행 중일 때만 바이너리 자가 교체 수행
    # (개발용 Python 스크립트로 실행 중이더라도 영구 설치 경로 %LOCALAPPDATA%\Programs\MerlinFamily\Merlin_Z_Core_Setup.exe 가 존재하면
    #  실유저와 동일하게 해당 영구 설치 폴더를 GitHub Releases 패키지로 교체하고 .exe 모드로 재기동합니다!)
    is_frozen_exe = bool(getattr(sys, "frozen", False))
    fallback_installed_exe = Path(os.path.expandvars(r"%LOCALAPPDATA%\Programs\MerlinFamily\Merlin_Z_Core_Setup.exe"))
    if not is_frozen_exe and not fallback_installed_exe.exists():
        return {
            "ok": True,
            "status": "DEV_SCRIPT_MODE_SKIPPED",
            "version": CORE_VERSION,
            "message": "개발용 Python 스크립트 모드에서는 바이너리 자가 교체를 건너뜁니다.",
        }

    stage_only = bool(data.get("stageOnly") or data.get("prestageOnly"))
    # [1~4호컴 자동 재기동 100% 차단 가드]:
    # 테스터 PC(1~4호컴)에서는 manualClick=True(헤더 버튼 수동 클릭)가 아닌 모든 자동 호출을 stageOnly=True로 강제 격하합니다.
    if _is_tester_manual_update_machine() and not manual_click:
        stage_only = True
    _MANUAL_HANDOVER_REQUESTED = bool(manual_click)

    # 이미 target_version 이상이 사전 스테이징 완료되어 있고 stage_only 요청이면 중복 다운로드 없이 즉시 반환
    pre_meta = _get_staged_update_meta()
    pre_ver = str(pre_meta.get("version") or "").strip()
    if stage_only and pre_ver and not _is_remote_version_newer(target_version, pre_ver):
        return {
            "ok": True,
            "status": "ALREADY_STAGED",
            "version": CORE_VERSION,
            "stagedVersion": pre_ver,
            "targetVersion": target_version,
        }

    wait_for_idle = (
        False
        if (manual_click or stage_only)
        else bool(data.get("waitForIdle", True))
    )
    try:
        min_idle_sec = max(30.0, float(data.get("minIdleSec") or 180.0))
    except Exception:
        min_idle_sec = 180.0

    _SELF_UPDATE_IN_PROGRESS = True

    def _bg_swap_worker() -> None:
        global _SELF_UPDATE_IN_PROGRESS
        try:
            current_exe = Path(sys.executable).resolve() if is_frozen_exe else fallback_installed_exe.resolve()
            sess_id = -1
            if sys.platform == "win32":
                try:
                    import ctypes as _ct_s
                    _sid = _ct_s.c_ulong(0)
                    _ct_s.windll.kernel32.ProcessIdToSessionId(os.getpid(), _ct_s.byref(_sid))
                    sess_id = int(_sid.value)
                except Exception:
                    sess_id = -1
            _self_update_diag_log(
                f"START target={target_version} stage_only={stage_only} manual={manual_click} wait_idle={wait_for_idle} current_exe={current_exe} frozen={is_frozen_exe} session={sess_id} url={download_url}"
            )
            update_dir = _get_self_update_staging_dir()
            update_dir.mkdir(parents=True, exist_ok=True)
            meta_path = update_dir / "staged_meta.json"
            zip_path = update_dir / "Merlin_Z_Core_latest.zip"
            part_path = update_dir / "Merlin_Z_Core_latest.zip.part"

            import shutil as _shutil_u

            clean_child_env = {
                k: v for k, v in os.environ.items() if k not in ("_MEIPASS2", "_MEIPASS")
            }

            extracted_exe: Path | None = None
            extracted_internal: Path = update_dir / "extracted" / "_internal"
            is_onedir_update = False
            extracted_ver = ""

            # [사전 스테이징 재사용 (1~2초 즉시 교체)]:
            # 이미 다운로드·압축해제·--selftest까지 마친 최신 버전이 staging에 있으면 다운로드를 건너뜁니다.
            cached_meta = _get_staged_update_meta()
            cached_ver = str(cached_meta.get("version") or "").strip()
            if cached_ver and not _is_remote_version_newer(target_version, cached_ver):
                cand_staged_exe = Path(str(cached_meta.get("extractedExe") or ""))
                if cand_staged_exe.exists():
                    extracted_exe = cand_staged_exe.resolve()
                    extracted_internal = extracted_exe.parent / "_internal"
                    is_onedir_update = extracted_internal.is_dir()
                    extracted_ver = cached_ver
                    _self_update_diag_log(
                        f"REUSE_PRESTAGED_OK version={extracted_ver} onedir={is_onedir_update} exe={extracted_exe}"
                    )

            if not extracted_exe:
                sep = "&" if "?" in download_url else "?"
                downloaded_ok = False
                for dl_attempt in range(2):
                    if dl_attempt > 0:
                        time.sleep(2.5)
                    update_dir.mkdir(parents=True, exist_ok=True)
                    bust_url = f"{download_url}{sep}v={target_version}&ts={int(time.time())}"
                    req = urllib.request.Request(
                        bust_url,
                        headers={
                            "User-Agent": f"Merlin_Z_Core_Updater/{CORE_VERSION}",
                            "Cache-Control": "no-cache",
                        },
                    )
                    try:
                        if part_path.exists():
                            part_path.unlink(missing_ok=True)
                        dl_started_mono = time.monotonic()
                        bytes_written = 0
                        expected_len = 0
                        _self_update_diag_log(f"DOWNLOAD_BEGIN attempt={dl_attempt + 1} url={bust_url}")
                        try:
                            with urllib.request.urlopen(
                                req, timeout=180, context=_build_secure_ssl_context()
                            ) as resp:
                                try:
                                    expected_len = int(resp.headers.get("Content-Length") or 0)
                                except Exception:
                                    expected_len = 0
                                with part_path.open("wb") as out_fp:
                                    while True:
                                        if (time.monotonic() - dl_started_mono) > 180.0:
                                            raise TimeoutError("ZCORE_ZIP_STREAM_TIMEOUT_180S")
                                        chunk = resp.read(262144)  # 256KB 스트리밍 청크 기록 (RAM 71MB 피크 제거)
                                        if not chunk:
                                            break
                                        out_fp.write(chunk)
                                        bytes_written += len(chunk)
                        except Exception as urllib_err:
                            _self_update_diag_log(
                                f"URLLIB_FAIL_TRY_CURL attempt={dl_attempt + 1} err={type(urllib_err).__name__}: {urllib_err}"
                            )
                            try:
                                part_path.unlink(missing_ok=True)
                            except Exception:
                                pass
                            if not _download_with_win_curl_fallback(bust_url, part_path, timeout_sec=180):
                                raise urllib_err
                            bytes_written = part_path.stat().st_size
                            expected_len = bytes_written
                            _self_update_diag_log(
                                f"CURL_FALLBACK_OK attempt={dl_attempt + 1} bytes={bytes_written}"
                            )
                        if expected_len > 0 and bytes_written != expected_len:
                            raise IOError(f"INCOMPLETE_ZIP_DOWNLOAD:{bytes_written}/{expected_len}")
                        if bytes_written < 1024 or not zipfile.is_zipfile(part_path):
                            raise IOError("INVALID_ZIP_PAYLOAD")
                        os.replace(part_path, zip_path)
                        downloaded_ok = True
                        _self_update_diag_log(
                            f"DOWNLOAD_OK attempt={dl_attempt + 1} bytes={bytes_written} expected={expected_len} elapsed={time.monotonic() - dl_started_mono:.2f}s"
                        )
                        break
                    except Exception as dl_err:
                        _self_update_diag_log(f"DOWNLOAD_FAIL attempt={dl_attempt + 1} err={type(dl_err).__name__}: {dl_err}")
                        try:
                            part_path.unlink(missing_ok=True)
                        except Exception:
                            pass
                if not downloaded_ok:
                    _self_update_diag_log("ABORT_DOWNLOAD_FAILED")
                    _SELF_UPDATE_IN_PROGRESS = False
                    return

                try:
                    meta_path.unlink(missing_ok=True)
                except Exception:
                    pass
                extract_root = update_dir / "extracted"
                if extract_root.exists():
                    _shutil_u.rmtree(extract_root, ignore_errors=True)
                extract_root.mkdir(parents=True, exist_ok=True)
                with zipfile.ZipFile(zip_path, "r") as zf:
                    zf.extractall(extract_root)

                direct_cand = extract_root / "Merlin_Z_Core_Setup.exe"
                if direct_cand.exists():
                    extracted_exe = direct_cand.resolve()
                else:
                    for _cand in extract_root.rglob("*.exe"):
                        if _cand.name.lower() == "merlin_z_core_setup.exe":
                            extracted_exe = _cand.resolve()
                            break

                if not extracted_exe or not extracted_exe.exists():
                    _self_update_diag_log("ABORT_EXTRACTED_EXE_NOT_FOUND")
                    _SELF_UPDATE_IN_PROGRESS = False
                    return

                extracted_internal = extracted_exe.parent / "_internal"
                is_onedir_update = extracted_internal.is_dir()

                # [무한 자살 루프 방어 1]: 구형 단일 exe 모드일 때 동일 바이트면 즉시 중단
                if not is_onedir_update:
                    try:
                        import hashlib

                        if (
                            current_exe.exists()
                            and hashlib.sha256(extracted_exe.read_bytes()).hexdigest()
                            == hashlib.sha256(current_exe.read_bytes()).hexdigest()
                        ):
                            _self_update_diag_log("ABORT_IDENTICAL_EXE_SHA256")
                            _SELF_UPDATE_IN_PROGRESS = False
                            return
                    except Exception as hash_err:
                        _self_update_diag_log(f"HASH_CHECK_WARN err={type(hash_err).__name__}: {hash_err}")

                # [무한 자살 & 깨진 바이너리 방어 2]: 교체 전 extracted_exe --selftest를 실행하여
                # 1) NameError 등 크래시 없이 정상 실행되는지 확인하고,
                # 2) CDN 캐시로 구버전 ZIP이 내려왔을 때 다운그레이드되지 않도록 실제 내장 버전이 현재 버전보다 높을 때만 교체 허용!
                try:
                    st_res = subprocess.run(
                        [str(extracted_exe), "--selftest"],
                        cwd=str(extracted_exe.parent),
                        capture_output=True,
                        text=True,
                        encoding="utf-8",
                        errors="replace",
                        timeout=12,
                        env=clean_child_env,
                        creationflags=0x08000000 if sys.platform == "win32" else 0,
                    )
                    if st_res.returncode != 0:
                        _self_update_diag_log(
                            f"ABORT_SELFTEST_NONZERO rc={st_res.returncode} stderr={(st_res.stderr or '')[:240]}"
                        )
                        _SELF_UPDATE_IN_PROGRESS = False
                        return
                    st_json = json.loads(st_res.stdout or "{}")
                    extracted_ver = str((st_json.get("unifiedHealth") or {}).get("version") or "").strip()
                    _self_update_diag_log(f"SELFTEST_OK rc=0 extracted_ver={extracted_ver} onedir={is_onedir_update}")
                    if not extracted_ver or not _is_remote_version_newer(extracted_ver, CORE_VERSION):
                        _self_update_diag_log(f"ABORT_NOT_NEWER extracted={extracted_ver} current={CORE_VERSION}")
                        _SELF_UPDATE_IN_PROGRESS = False
                        return
                except Exception as st_err:
                    _self_update_diag_log(f"ABORT_SELFTEST_EXC err={type(st_err).__name__}: {st_err}")
                    _SELF_UPDATE_IN_PROGRESS = False
                    return

                # 사전 스테이징 메타 저장 (1~4호컴 수동 클릭 시 다운로드·검증 생략하고 1~2초 즉시 교체)
                try:
                    meta_path.write_text(
                        json.dumps(
                            {
                                "version": extracted_ver,
                                "extractedExe": str(extracted_exe),
                                "isOnedir": bool(is_onedir_update),
                                "stagedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
                            },
                            ensure_ascii=False,
                        ),
                        encoding="utf-8",
                    )
                except Exception as meta_err:
                    _self_update_diag_log(f"STAGED_META_WRITE_WARN err={type(meta_err).__name__}: {meta_err}")

            # [1~4호컴 사전 다운로드(Pre-stage) 전용 종료 지점]:
            # ZIP 다운로드·압축해제·--selftest 검증까지만 마치고 절대 스스로 재기동하지 않습니다.
            # 단, 다운로드 진행 중 사용자가 헤더 수동 업데이트 버튼을 눌러 _MANUAL_HANDOVER_REQUESTED가 승격되면 즉시 교체로 직행합니다.
            if stage_only and not _MANUAL_HANDOVER_REQUESTED:
                _self_update_diag_log(f"PRESTAGE_READY_WAIT_MANUAL version={extracted_ver}")
                _SELF_UPDATE_IN_PROGRESS = False
                return

            # [실유저 PC (5·6호컴 및 외부 유저) 유휴 감지 무소음 교체 게이트]:
            # 71MB 다운로드·검증을 백그라운드에서 미리 끝내둔 뒤 키보드·마우스 무입력(기본 3분) 및
            # 최근 30초 내 작업 없음이 확인된 유휴 시점에만 1초 무소음 교체를 실행합니다.
            if wait_for_idle and not _MANUAL_HANDOVER_REQUESTED:
                max_wait_sec = 3000.0  # 최대 50분 대기 후 미충족 시 해제 ➔ 다음 1시간 주기에 최신 버전으로 재시도(영구 데드락 차단)
                _self_update_diag_log(
                    f"IDLE_WAIT_BEGIN target={extracted_ver} min_idle_sec={min_idle_sec:.0f} max_wait_sec={max_wait_sec:.0f}"
                )
                idle_wait_started = time.monotonic()
                while True:
                    if _MANUAL_HANDOVER_REQUESTED:
                        _self_update_diag_log(
                            f"IDLE_WAIT_BREAK_MANUAL waited={time.monotonic() - idle_wait_started:.1f}s"
                        )
                        break
                    idle_s = _get_user_idle_seconds()
                    busy = _is_zcore_busy_with_user_activity(30.0)
                    waited_s = time.monotonic() - idle_wait_started
                    if idle_s >= min_idle_sec and not busy:
                        _self_update_diag_log(
                            f"IDLE_WAIT_READY idle_sec={idle_s:.1f} waited={waited_s:.1f}s"
                        )
                        break
                    if waited_s >= max_wait_sec:
                        _self_update_diag_log(
                            f"IDLE_WAIT_TIMEOUT_RELEASE target={extracted_ver} waited={waited_s:.1f}s idle_sec={idle_s:.1f} busy={busy}"
                        )
                        _SELF_UPDATE_IN_PROGRESS = False
                        return
                    time.sleep(1.0)

            try:
                meta_path.unlink(missing_ok=True)
            except Exception:
                pass

            # [Zero-Batch Direct Signed-Exe Handoff]:
            # 서명 없는 임시 배치파일(updater.bat / cmd.exe / taskkill)은 Windows Defender 오탐(0 Byte 비움)을 유발하므로 완전 폐지하고,
            # 파이썬 내부에서 직접 Rename-Aside(또는 교대 라이브 폴더 배치) 후 MS 공인 서명된 새 Merlin_Z_Core_Setup.exe --replace 를 직결 실행합니다.
            try:
                old_bat = update_dir / "updater.bat"
                if old_bat.exists():
                    old_bat.unlink(missing_ok=True)
            except Exception:
                pass

            ts_tag = int(time.time())
            cur_dir = current_exe.parent
            cur_internal = cur_dir / "_internal"
            launch_exe: Path | None = None

            # 1순위: 현재 폴더에서 원자적 Rename-Aside 즉시 교체 시도 (실패 시 100% 즉시 롤백하여 .exe 증발 원천 차단!)
            zombie_int: Path | None = None
            zombie_exe: Path | None = None
            try:
                if is_onedir_update and cur_internal.exists():
                    cand_z_int = cur_dir / f"_internal.zombie_{ts_tag}"
                    os.replace(cur_internal, cand_z_int)
                    zombie_int = cand_z_int
                if is_onedir_update and extracted_internal.is_dir():
                    try:
                        os.replace(extracted_internal, cur_internal)
                    except OSError:
                        _shutil_u.copytree(extracted_internal, cur_internal, dirs_exist_ok=True)
                if current_exe.exists():
                    cand_z_exe = cur_dir / f"{current_exe.name}.zombie_{ts_tag}.tmp"
                    os.replace(current_exe, cand_z_exe)
                    zombie_exe = cand_z_exe
                try:
                    os.replace(extracted_exe, current_exe)
                except OSError:
                    _shutil_u.copy2(extracted_exe, current_exe)
                if current_exe.exists() and (not is_onedir_update or cur_internal.is_dir()):
                    launch_exe = current_exe
                    _self_update_diag_log(f"SWAP_PRIMARY_OK launch_exe={launch_exe}")
                else:
                    raise OSError("Incomplete primary swap")
            except Exception as swap1_err:
                _self_update_diag_log(f"SWAP_PRIMARY_FAIL_ROLLBACK err={type(swap1_err).__name__}: {swap1_err}")
                launch_exe = None
                try:
                    if zombie_exe is not None and zombie_exe.exists() and not current_exe.exists():
                        os.replace(zombie_exe, current_exe)
                except Exception as rb1_err:
                    _self_update_diag_log(f"ROLLBACK_EXE_WARN err={type(rb1_err).__name__}: {rb1_err}")
                try:
                    if zombie_int is not None and zombie_int.exists():
                        if cur_internal.exists():
                            _shutil_u.rmtree(cur_internal, ignore_errors=True)
                        os.replace(zombie_int, cur_internal)
                except Exception as rb2_err:
                    _self_update_diag_log(f"ROLLBACK_INT_WARN err={type(rb2_err).__name__}: {rb2_err}")

            # 2순위: 실행 중인 프로세스가 _internal 폴더 핸들을 잡고 있어 폴더 rename이 거부된 경우,
            # 교대 정식 폴더(MerlinFamily <-> MerlinFamily_live)에 서명된 새 바이너리를 배치해 즉시 기동하고
            # 기동 직후 구 프로세스 종료 뒤 정식 폴더(MerlinFamily)로 무경합 동기화합니다.
            if launch_exe is None or not launch_exe.exists():
                programs_root = cur_dir.parent
                alt_dir_name = "MerlinFamily" if cur_dir.name.lower() != "merlinfamily" else "MerlinFamily_live"
                alt_dir = programs_root / alt_dir_name
                try:
                    if alt_dir.exists():
                        _shutil_u.rmtree(alt_dir, ignore_errors=True)
                    alt_dir.mkdir(parents=True, exist_ok=True)
                    if is_onedir_update and extracted_internal.is_dir():
                        try:
                            os.replace(extracted_internal, alt_dir / "_internal")
                        except OSError:
                            _shutil_u.copytree(extracted_internal, alt_dir / "_internal", dirs_exist_ok=True)
                    alt_exe = alt_dir / current_exe.name
                    try:
                        os.replace(extracted_exe, alt_exe)
                    except OSError:
                        _shutil_u.copy2(extracted_exe, alt_exe)
                    if alt_exe.exists():
                        launch_exe = alt_exe
                        _self_update_diag_log(f"SWAP_ALT_OK launch_exe={launch_exe}")
                except Exception as swap2_err:
                    _self_update_diag_log(f"SWAP_ALT_FAIL err={type(swap2_err).__name__}: {swap2_err}")
                    launch_exe = None

            if not launch_exe or not launch_exe.exists():
                _self_update_diag_log("ABORT_NO_LAUNCH_EXE")
                _SELF_UPDATE_IN_PROGRESS = False
                return

            try:
                plugin_ghosti_superpowers.shutdown_superpower_daemon_for_update()
            except Exception as sp_err:
                _self_update_diag_log(f"SUPERPOWER_SHUTDOWN_WARN err={type(sp_err).__name__}: {sp_err}")
            # 새 프로세스(--replace)를 띄우기 직전에 내 5199 포트 소켓부터 먼저 닫아 커널 좀비 포트 점유를 원천 차단!
            # (주의: 메인 스레드 serve_forever 루프가 _SELF_UPDATE_IN_PROGRESS=True를 보고 대기하므로 스레드가 조기 종료되지 않습니다.)
            _self_update_diag_log(f"RELEASE_SOCKET_AND_SPAWN launch_exe={launch_exe} expected_ver={extracted_ver}")
            _release_active_http_server_socket()
            remove_win32_tray_icon()
            handover_ok = _spawn_detached_zcore_replacement(
                launch_exe=launch_exe,
                child_env=clean_child_env,
                expected_ver=extracted_ver,
                port=STANDARD_PORT,
            )
            if handover_ok:
                _self_update_diag_log(f"HANDOVER_VERIFIED_EXIT old_ver={CORE_VERSION} new_ver={extracted_ver}")
                os._exit(0)
            # [무패 안전장치 — 핸드오버 실패 시 절대 자살 금지!]:
            # 새 프로세스가 :5199에 실제 안착하지 못했다면 구 프로세스가 os._exit(0)으로 자살하지 않고,
            # _SELF_UPDATE_IN_PROGRESS=False로 전환하여 메인 스레드가 :5199 HTTP 서버와 트레이를 즉시 재바인딩해 무중단 생존합니다!
            _self_update_diag_log("HANDOVER_FAILED_SELF_RECOVERING_NO_SUICIDE")
            try:
                plugin_ghosti_superpowers.ensure_superpower_daemon_running()
            except Exception as sp_rec_err:
                _self_update_diag_log(f"SUPERPOWER_RECOVER_WARN err={type(sp_rec_err).__name__}: {sp_rec_err}")
            _SELF_UPDATE_IN_PROGRESS = False
        except Exception as fatal_err:
            _self_update_diag_log(f"BG_SWAP_WORKER_FATAL err={type(fatal_err).__name__}: {fatal_err}")
            _SELF_UPDATE_IN_PROGRESS = False

    # daemon=False: 메인 스레드가 소켓 close 직후 종료하더라도 자가 업데이트 워커가 중간에 강제 절단되지 않도록 보장!
    threading.Thread(target=_bg_swap_worker, name="zcore-self-update-worker", daemon=False).start()
    return {
        "ok": True,
        "status": "PRESTAGE_STARTED" if stage_only else "SILENT_SELF_UPDATE_STARTED",
        "stageOnly": bool(stage_only),
        "currentVersion": CORE_VERSION,
        "targetVersion": target_version or "latest",
    }


def _spawn_detached_zcore_replacement(
    launch_exe: Path,
    child_env: Dict[str, str],
    expected_ver: str,
    port: int = STANDARD_PORT,
) -> bool:
    """
    [Job Object 완전 탈출 3중 무패 핸드오버 + 포트 5199 헬스 실측 검증]:
    1순위(Windows): explorer.exe 데스크톱 COM(IShellWindows -> Document.Application.ShellExecute)으로
        Task Scheduler(RunLevel Limited) Job Object 바깥 Session 1(Normal Priority)에 직접 기동합니다.
    2순위(Windows): CREATE_BREAKAWAY_FROM_JOB | DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
    3순위(Windows): schtasks 단발 실행(MerlinZCoreHandover, /IT 우선)으로 독립 세션 기동
    - 모든 단계의 명령어·rc·stdout/stderr·예외 원문을 self_update_diag.log에 기록하며,
      새 버전이 :5199/__merlin/health에 실제 응답할 때만 True를 반환합니다.
    """
    env_copy = dict(child_env)
    my_pid = os.getpid()
    env_copy["MERLIN_ZCORE_HANDOVER_FROM_PID"] = str(my_pid)

    proc: subprocess.Popen | None = None
    used_external_launcher = False
    used_schtasks = False
    _CREATE_NO_WINDOW = 0x08000000
    _DETACHED_PROCESS = 0x00000008
    _CREATE_NEW_PROCESS_GROUP = 0x00000200
    _CREATE_BREAKAWAY_FROM_JOB = 0x01000000

    def _try_explorer_com_launch() -> bool:
        if sys.platform != "win32":
            return False
        try:
            import pythoncom  # type: ignore
            import win32com.client  # type: ignore

            pythoncom.CoInitialize()
            try:
                shell_windows = win32com.client.Dispatch("{9BA05972-F6A8-11CF-A442-00A0C90A8F39}")
                # FindWindowSW(0, 0, SWC_DESKTOP=8, hwnd=0, SWFO_NEEDDISPATCH=1)
                desktop_disp = shell_windows.FindWindowSW(0, 0, 8, 0, 1)
                if desktop_disp is None:
                    _self_update_diag_log("SPAWN_1_EXPLORER_COM_FAIL desktop_disp=None")
                    return False
                desktop_disp.Document.Application.ShellExecute(
                    str(launch_exe),
                    "--replace",
                    str(launch_exe.parent),
                    "open",
                    0,
                )
                _self_update_diag_log(
                    f"SPAWN_1_EXPLORER_COM_OK exe={launch_exe} cwd={launch_exe.parent}"
                )
                return True
            finally:
                try:
                    pythoncom.CoUninitialize()
                except Exception:
                    pass
        except Exception as ex_err:
            _self_update_diag_log(f"SPAWN_1_EXPLORER_COM_EXC err={type(ex_err).__name__}: {ex_err}")
            return False

    def _try_schtasks_launch() -> bool:
        if sys.platform != "win32":
            return False
        try:
            task_tr = f'"{launch_exe}" --replace'
            base_create_cmd = [
                "schtasks",
                "/Create",
                "/TN",
                "MerlinZCoreHandover",
                "/TR",
                task_tr,
                "/SC",
                "ONCE",
                "/ST",
                "00:00",
            ]
            # 1순위: /IT(Interactive Session 1) 우선 적용으로 트레이 아이콘 가시성 100% 보장
            c_res = subprocess.run(
                [*base_create_cmd, "/IT", "/F"],
                capture_output=True,
                timeout=6,
                creationflags=_CREATE_NO_WINDOW,
            )
            c_out = (c_res.stdout or b"").decode("cp949", errors="replace").strip()
            c_err = (c_res.stderr or b"").decode("cp949", errors="replace").strip()
            _self_update_diag_log(f"SPAWN_3_SCHTASKS_CREATE_IT rc={c_res.returncode} out={c_out} err={c_err}")
            if c_res.returncode != 0:
                c_res = subprocess.run(
                    [*base_create_cmd, "/F"],
                    capture_output=True,
                    timeout=6,
                    creationflags=_CREATE_NO_WINDOW,
                )
                c_out = (c_res.stdout or b"").decode("cp949", errors="replace").strip()
                c_err = (c_res.stderr or b"").decode("cp949", errors="replace").strip()
                _self_update_diag_log(f"SPAWN_3_SCHTASKS_CREATE_FALLBACK rc={c_res.returncode} out={c_out} err={c_err}")
            if c_res.returncode == 0:
                r_res = subprocess.run(
                    ["schtasks", "/Run", "/TN", "MerlinZCoreHandover"],
                    capture_output=True,
                    timeout=6,
                    creationflags=_CREATE_NO_WINDOW,
                )
                r_out = (r_res.stdout or b"").decode("cp949", errors="replace").strip()
                r_err = (r_res.stderr or b"").decode("cp949", errors="replace").strip()
                _self_update_diag_log(f"SPAWN_3_SCHTASKS_RUN rc={r_res.returncode} out={r_out} err={r_err}")
                return r_res.returncode == 0
        except Exception as sch_err:
            _self_update_diag_log(f"SPAWN_3_SCHTASKS_EXC err={type(sch_err).__name__}: {sch_err}")
        return False

    def _cleanup_handover_task() -> None:
        if sys.platform != "win32" or not used_schtasks:
            return
        try:
            d_res = subprocess.run(
                ["schtasks", "/Delete", "/TN", "MerlinZCoreHandover", "/F"],
                capture_output=True,
                timeout=4,
                creationflags=_CREATE_NO_WINDOW,
            )
            _self_update_diag_log(f"SCHTASKS_CLEANUP rc={d_res.returncode}")
        except Exception as cl_err:
            _self_update_diag_log(f"SCHTASKS_CLEANUP_EXC err={type(cl_err).__name__}: {cl_err}")

    if sys.platform == "win32":
        # 1순위: explorer.exe COM ShellExecute (Job Object 완전 바깥, Session 1, Normal Priority, cwd 보장)
        if _try_explorer_com_launch():
            used_external_launcher = True
        else:
            # 2순위: CREATE_BREAKAWAY_FROM_JOB
            try:
                proc = subprocess.Popen(
                    [str(launch_exe), "--replace"],
                    cwd=str(launch_exe.parent),
                    env=env_copy,
                    creationflags=_CREATE_NO_WINDOW | _DETACHED_PROCESS | _CREATE_NEW_PROCESS_GROUP | _CREATE_BREAKAWAY_FROM_JOB,
                    close_fds=True,
                )
                _self_update_diag_log(f"SPAWN_2_BREAKAWAY_OK pid={proc.pid}")
            except OSError as brk_err:
                _self_update_diag_log(f"SPAWN_2_BREAKAWAY_FAIL err={type(brk_err).__name__}: {brk_err}")
                # 3순위: schtasks /IT 독립 세션 기동
                if _try_schtasks_launch():
                    used_schtasks = True
                    used_external_launcher = True
                else:
                    _self_update_diag_log("SPAWN_ALL_DETACHED_FAILED_NO_SAME_JOB_FALLBACK")
                    return False
    else:
        proc = subprocess.Popen(
            [str(launch_exe), "--replace"],
            cwd=str(launch_exe.parent),
            env=env_copy,
            close_fds=True,
            start_new_session=True,
        )

    poll_started = time.monotonic()
    last_health_err = ""
    for attempt in range(48):  # 최대 12초 대기 (PyInstaller onedir 언팩 + 모듈 로드 충분 보장)
        time.sleep(0.25)
        if proc is not None and proc.poll() is not None and not used_external_launcher:
            _self_update_diag_log(f"SPAWN_2_CHILD_EXITED_EARLY rc={proc.returncode} -> TRY_SCHTASKS")
            if _try_schtasks_launch():
                used_schtasks = True
                used_external_launcher = True
                proc = None
        if attempt == 16 and used_external_launcher and not used_schtasks:
            # explorer.exe COM 호출 후 4초 경과에도 :5199 응답이 없으면 schtasks /IT 백업 발사
            _self_update_diag_log("HEALTH_WAIT_4S_NO_RESPONSE_YET -> TRY_SCHTASKS_BACKUP")
            if _try_schtasks_launch():
                used_schtasks = True
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/__merlin/health", timeout=0.45) as resp:
                hdata = json.loads(resp.read().decode("utf-8", errors="replace"))
                hver = str(hdata.get("version") or "").strip()
                if hdata.get("ok") and (hver == expected_ver or _is_remote_version_newer(hver, CORE_VERSION)):
                    _self_update_diag_log(
                        f"HEALTH_HANDOVER_OK hver={hver} expected={expected_ver} elapsed={time.monotonic() - poll_started:.2f}s"
                    )
                    _cleanup_handover_task()
                    return True
                last_health_err = f"unexpected_ver={hver}"
        except Exception as h_err:
            last_health_err = f"{type(h_err).__name__}: {h_err}"

    _self_update_diag_log(
        f"HEALTH_HANDOVER_TIMEOUT elapsed={time.monotonic() - poll_started:.2f}s last_err={last_health_err}"
    )
    _cleanup_handover_task()
    return False


def _is_remote_version_newer(remote_ver: str, local_ver: str) -> bool:
    try:
        r_parts = [int(x) if x.isdigit() else 0 for x in (remote_ver or "").strip().split(".")]
        l_parts = [int(x) if x.isdigit() else 0 for x in (local_ver or "").strip().split(".")]
        for i in range(max(len(r_parts), len(l_parts))):
            rv = r_parts[i] if i < len(r_parts) else 0
            lv = l_parts[i] if i < len(l_parts) else 0
            if rv != lv:
                return rv > lv
    except Exception:
        pass
    return False


def _is_tester_manual_update_machine() -> bool:
    """사내 수동 업데이트 대상 PC(1~5호컴)인지 판별합니다. (멀린님 확정)
    - 1~5호컴: 5분 주기 사전 다운로드(stageOnly=True)만 수행, 자동 재기동 100% 금지 (웹 헤더 버튼 수동 클릭 시 1~2초 교체).
    - 6호컴(OFFICE-MERLINCO / merlincode) 및 일반 외부 실유저 PC: False (1시간 주기 사전 다운로드 + 3분 유휴 시 1초 무소음 교체).
    """
    try:
        comp = (os.environ.get("COMPUTERNAME") or "").strip().upper()
        user = (os.environ.get("USERNAME") or "").strip().lower()
        if comp in ("OFFICE-MERLINCO",) or user == "merlincode":
            return False
        if comp in (
            "DESKTOP-TRRSPRP",  # 1호컴
            "DESKTOP-F8LTVPR",  # 2호컴
            "DESKTOP-IEJJ5OL",  # 3호컴
            "DESKTOP-BPS5LKU",  # 4호컴
            "HOME-MERLIN",      # 5호컴 (집 멀린 PC)
        ):
            return True
        if user == "wd" and (Path(r"D:\Ghosti").is_dir() or Path(r"D:\Secretary").is_dir()):
            return True
    except Exception:
        pass
    return False


def _is_internal_dev_or_qa_machine() -> bool:
    """사내 개발·QA PC(1~6호컴) 판별 (하위 호환용)."""
    if _is_tester_manual_update_machine():
        return True
    try:
        comp = (os.environ.get("COMPUTERNAME") or "").strip().upper()
        user = (os.environ.get("USERNAME") or "").strip().lower()
        if comp in ("OFFICE-MERLINCO",) or user in ("merlincode", "chichi", "sun-multi", "chiuk", "wd", "user"):
            return True
        if Path(r"D:\Ghosti").is_dir() or Path(r"D:\Secretary").is_dir():
            return True
    except Exception:
        pass
    return False


def start_periodic_ram_watchdog() -> None:
    """[상시 60초 주기 메모리(RAM) 워치독 — 3호기 4.93GB 과점유 원천 방지]
    - WorkingSet / PrivateUsage가 600MB를 넘으면 즉시 대용량 인메모리 캐시(응답·스캔·OCR)를
      안전 해제하고 전 세대 gc.collect() + SetProcessWorkingSetSize(-1, -1)을 실행합니다.
    - 300MB 이상이면서 최근 3분간 API 비활성(유휴) 상태이면 경량 트림을 수행합니다."""
    if sys.platform != "win32":
        return

    def _ram_watchdog_loop() -> None:
        import ctypes as _ct_ram
        import gc as _gc_ram

        class _PMC_W(_ct_ram.Structure):
            _fields_ = [
                ("cb", _ct_ram.c_ulong),
                ("PageFaultCount", _ct_ram.c_ulong),
                ("PeakWorkingSetSize", _ct_ram.c_size_t),
                ("WorkingSetSize", _ct_ram.c_size_t),
                ("QuotaPeakPagedPoolUsage", _ct_ram.c_size_t),
                ("QuotaPagedPoolUsage", _ct_ram.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", _ct_ram.c_size_t),
                ("QuotaNonPagedPoolUsage", _ct_ram.c_size_t),
                ("PagefileUsage", _ct_ram.c_size_t),
                ("PeakPagefileUsage", _ct_ram.c_size_t),
            ]

        HARD_CAP_BYTES = 600 * 1024 * 1024
        SOFT_IDLE_CAP_BYTES = 300 * 1024 * 1024
        time.sleep(60.0)
        while True:
            try:
                if not _SELF_UPDATE_IN_PROGRESS:
                    pmc = _PMC_W()
                    pmc.cb = _ct_ram.sizeof(_PMC_W)
                    h_proc = _ct_ram.windll.kernel32.GetCurrentProcess()
                    if _ct_ram.windll.psapi.GetProcessMemoryInfo(h_proc, _ct_ram.byref(pmc), pmc.cb):
                        ws_bytes = int(pmc.WorkingSetSize)
                        pf_bytes = int(pmc.PagefileUsage)
                        peak_now = max(ws_bytes, pf_bytes)
                        if peak_now >= HARD_CAP_BYTES:
                            trim_fn = getattr(plugin_ghosti_os, "trim_in_memory_caches_for_ram_guard", None)
                            res = trim_fn(aggressive=True) if callable(trim_fn) else {"gcFreed": _gc_ram.collect()}
                            _self_update_diag_log(
                                f"RAM_WATCHDOG_HARD_TRIM ws_mb={ws_bytes / 1048576:.1f} pf_mb={pf_bytes / 1048576:.1f} cleared={res.get('cleared', [])}"
                            )
                        elif ws_bytes >= SOFT_IDLE_CAP_BYTES and not _is_zcore_busy_with_user_activity(180.0):
                            trim_fn = getattr(plugin_ghosti_os, "trim_in_memory_caches_for_ram_guard", None)
                            if callable(trim_fn):
                                trim_fn(aggressive=False)
            except Exception:
                pass
            time.sleep(60.0)

    threading.Thread(target=_ram_watchdog_loop, name="zcore-ram-watchdog", daemon=True).start()


def start_periodic_remote_version_watcher() -> None:
    """설치된 상주 Z-코어(.exe)가 원격 최신 버전을 주기 감지합니다.
    - 사내 테스터 PC (1~4호컴): 5분(300초) 주기 사전 다운로드·--selftest 검증까지만(stageOnly=True), 절대 자동 재기동 금지.
    - 5·6호컴 및 일반 외부 실유저 PC: 1시간(3600초) 주기 사전 다운로드 + 3분 유휴 시 1초 무소음 자동 교체.
    """
    if not getattr(sys, "frozen", False):
        return

    def _poll_loop() -> None:
        is_tester_manual = _is_tester_manual_update_machine()
        poll_interval_sec = 300.0 if is_tester_manual else 3600.0
        time.sleep(15.0)
        gh_zip_url = "https://ghosti.sundreamer.app/Merlin_Z_Core.zip"
        version_check_urls = (
            "https://raw.githubusercontent.com/Han-jinwook/Ghosti/main/public/z_core_version.json",
            "https://ghosti.sundreamer.app/z_core_version.json",
        )
        while True:
            try:
                if not _SELF_UPDATE_IN_PROGRESS:
                    remote_ver = ""
                    zip_url = gh_zip_url
                    for base_u in version_check_urls:
                        try:
                            url = f"{base_u}?ts={int(time.time())}"
                            info = _fetch_json_with_ssl_fallback(
                                url,
                                headers={
                                    "User-Agent": f"Merlin_Z_Core_AutoWatcher/{CORE_VERSION}",
                                    "Cache-Control": "no-cache",
                                },
                                timeout_sec=8.0,
                            )
                            cand_ver = str(info.get("version") or "").strip()
                            if cand_ver and _is_remote_version_newer(cand_ver, remote_ver or "0.0.0"):
                                remote_ver = cand_ver
                                cand_zip = str(info.get("zipUrl") or "").strip()
                                if cand_zip and "github.com" in cand_zip:
                                    zip_url = cand_zip
                        except Exception:
                            continue
                    if remote_ver and _is_remote_version_newer(remote_ver, CORE_VERSION):
                        if _is_tester_manual_update_machine():
                            trigger_silent_self_update(
                                {
                                    "targetVersion": remote_ver,
                                    "downloadUrl": zip_url,
                                    "stageOnly": True,
                                }
                            )
                        else:
                            trigger_silent_self_update(
                                {
                                    "targetVersion": remote_ver,
                                    "downloadUrl": zip_url,
                                    "stageOnly": False,
                                    "waitForIdle": True,
                                    "minIdleSec": 180,
                                }
                            )
            except Exception:
                pass
            time.sleep(poll_interval_sec)

    threading.Thread(target=_poll_loop, daemon=True).start()


def _collect_protected_self_pids() -> set[int]:
    """자기 자신 및 PyInstaller onefile 부모 부트스트래퍼 PID 체인을 보호 목록으로 수집합니다."""
    protected: set[int] = {os.getpid()}
    try:
        handover_ppid = int(os.environ.get("MERLIN_ZCORE_HANDOVER_FROM_PID") or 0)
        if handover_ppid > 4:
            protected.add(handover_ppid)
    except Exception:
        pass
    try:
        ppid = os.getppid()
        if ppid and ppid > 4:
            protected.add(int(ppid))
    except Exception:
        pass
    try:
        import psutil

        cur = psutil.Process(os.getpid())
        for anc in cur.parents():
            aname = (anc.name() or "").lower()
            if "merlin_z_core" in aname or aname in ("python.exe", "pythonw.exe"):
                protected.add(int(anc.pid))
    except Exception:
        pass
    return protected


def _kill_pids_tree_and_wait(target_pids: set[int], protected_pids: set[int], timeout_sec: float = 3.0) -> list[int]:
    """대상 PID와 그 모든 자식 프로세스 트리를 종료하고 완전히 사라질 때까지 최대 timeout_sec 대기합니다.
    (절대 원칙: SenseTalk_Engine.exe 는 별도 분리 운영이므로 절대 건드리지 않습니다.)
    """
    killed_pids: list[int] = []
    safe_targets: set[int] = set()
    procs_to_wait = []

    psutil_expanded = False
    try:
        import psutil

        for pid in list(target_pids):
            if pid <= 4 or pid in protected_pids:
                continue
            try:
                p = psutil.Process(pid)
                pname = (p.name() or "").lower()
                if "sensetalk_engine" in pname:
                    continue
                # 자식 프로세스 트리까지 모두 수집 (protected_pids에 속한 새 교체 프로세스는 엄격히 보호!)
                for child in p.children(recursive=True):
                    if child.pid > 4 and child.pid not in protected_pids:
                        cname = (child.name() or "").lower()
                        if "sensetalk_engine" not in cname:
                            safe_targets.add(int(child.pid))
                            procs_to_wait.append(child)
                safe_targets.add(int(pid))
                procs_to_wait.append(p)
            except Exception:
                safe_targets.add(int(pid))
        psutil_expanded = True
    except Exception:
        safe_targets = {p for p in target_pids if p > 4 and p not in protected_pids}

    for pid in sorted(safe_targets):
        if sys.platform == "win32":
            try:
                tk_cmd = ["taskkill", "/F", "/PID", str(pid)] if psutil_expanded else ["taskkill", "/F", "/T", "/PID", str(pid)]
                subprocess.run(
                    tk_cmd,
                    capture_output=True,
                    timeout=3,
                    creationflags=0x08000000,
                )
                killed_pids.append(pid)
            except Exception:
                pass
        else:
            try:
                import psutil

                psutil.Process(pid).kill()
                killed_pids.append(pid)
            except Exception:
                pass

    if procs_to_wait:
        try:
            import psutil

            _, alive = psutil.wait_procs(procs_to_wait, timeout=timeout_sec)
            for p in alive:
                try:
                    p.kill()
                except Exception:
                    pass
        except Exception:
            time.sleep(0.35)

    return killed_pids


def _self_purge_legacy_conflicts() -> None:
    """[기동 직후 백그라운드 1회 실행 — 일반화된 구버전·타 경로 Z-코어 잔재 자동 정리 SSOT (하드코딩 목록 0건)]
    1) 프로세스 단일화: 현재 실행 중인 정식 Z-코어(protected PID 트리 및 정식 경로)를 제외하고,
       다른 경로(Downloads 임시폴더, 구버전 폴더 등)에서 실행 중인 모든 이전 버전 Z-코어/보조 데몬 프로세스를 종료합니다.
       (단, 별도 분리 운영 중인 SenseTalk_Engine.exe는 보호)
    2) 설치·업데이트 폴더 구버전 백업·임시 잔재 자동 청소: 새 버전이 정상 기동된 직후이므로,
       정식 설치 폴더(%LOCALAPPDATA%\\Programs\\MerlinFamily)와 임시 업데이트 폴더(%TEMP%\\merlin_zcore_silent_update)에
       남아 있는 이전 버전 백업(_bak_dir), 스테이징(_staging_dir, *.staging.*), 교체된 구버전 파일(*.zombie_*, *.old.*, *.bak.*)을
       버전·이름 불문하고 일괄 정리합니다.
    3) 자동실행(HKCU Run · Startup 폴더) 단일 SSOT 유지: 정식 경로(%LOCALAPPDATA%\\Programs\\MerlinFamily\\Merlin_Z_Core_Setup.exe)가
       아닌 다른 경로의 Z-코어나 구형 스크립트를 가리키는 자동실행 항목을 일반화 규칙으로 정리합니다.
    """
    if sys.platform != "win32":
        return
    import shutil as _sh_clean

    protected = _collect_protected_self_pids()
    try:
        import psutil as _ps_chk
        for _ch_p in _ps_chk.Process(os.getpid()).children(recursive=True):
            protected.add(int(_ch_p.pid))
    except Exception:
        pass

    canonical_exe_norm = os.path.normcase(os.path.abspath(w32.get_persistent_zcore_exe_path()))
    canonical_dir = Path(canonical_exe_norm).parent
    active_exe_path = Path(sys.executable).resolve() if getattr(sys, "frozen", False) else (canonical_dir / "Merlin_Z_Core_Setup.exe")
    active_exe_norm = os.path.normcase(str(active_exe_path))
    legacy_pids: set[int] = set()
    try:
        import psutil

        for proc in psutil.process_iter(["pid", "name", "exe", "cmdline"]):
            try:
                pid = int(proc.info.get("pid") or 0)
                if pid <= 4 or pid in protected:
                    continue
                pname = str(proc.info.get("name") or "").lower()
                if "sensetalk_engine" in pname:
                    continue
                pexe = os.path.normcase(os.path.abspath(str(proc.info.get("exe") or ""))) if proc.info.get("exe") else ""
                cmdline = " ".join(str(x) for x in (proc.info.get("cmdline") or [])).lower()
                # 정식 설치 경로(또는 현재 활성 교대 폴더)가 아닌 타 경로에서 실행 중인 이전/중복 Merlin_Z_Core 또는 독립 seq_paste_daemon 정리
                if ("merlin_z_core" in pname or "merlin_z_core" in cmdline) and pexe not in (canonical_exe_norm, active_exe_norm):
                    legacy_pids.add(pid)
                elif "seq_paste_daemon" in cmdline and "merlin_z_core_setup" not in pname:
                    if not getattr(sys, "frozen", False) and str(THIS_DIR.parent).lower() in cmdline:
                        continue
                    legacy_pids.add(pid)
            except Exception:
                continue
    except Exception:
        pass

    if legacy_pids:
        _kill_pids_tree_and_wait(legacy_pids, protected, timeout_sec=2.5)

    # 2) 정식 설치 폴더 무결성 복구 및 이전 버전 잔재(_bak_dir, _staging_dir, _internal.staging, *.zombie_*, *.tmp) 무경합 청소
    try:
        try:
            subprocess.run(
                ["schtasks", "/Delete", "/TN", "MerlinZCoreHandover", "/F"],
                capture_output=True,
                timeout=3,
                creationflags=0x08000000,
            )
        except Exception:
            pass

        programs_parent = canonical_dir.parent
        active_exe_dir = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else canonical_dir
        active_dir_norm = os.path.normcase(str(active_exe_dir))
        canonical_dir_norm = os.path.normcase(str(canonical_dir.resolve())) if canonical_dir.exists() else os.path.normcase(str(canonical_dir))

        # 교대 폴더(MerlinFamily_live)에서 기동되었거나 정식 폴더(MerlinFamily)에 exe가 비어 있는 경우,
        # 구 프로세스 종료 직후 INSTALL_SYNC_LOCK 보호 하에 정식 폴더(MerlinFamily)를 먼저 완전 동기화·복구합니다!
        if getattr(sys, "frozen", False) and (
            active_dir_norm != canonical_dir_norm or not (canonical_dir / "Merlin_Z_Core_Setup.exe").exists()
        ):
            try:
                w32.set_autostart_enabled(True)
            except Exception:
                pass

        with w32.INSTALL_SYNC_LOCK:
            if canonical_dir.is_dir():
                canonical_main_exe = canonical_dir / "Merlin_Z_Core_Setup.exe"
                # 만일 이전 장애로 정식 exe가 비어 있고 .zombie_*.tmp만 남아 있다면 삭제 전 원복 시도
                if not canonical_main_exe.exists():
                    zombies = sorted(canonical_dir.glob("Merlin_Z_Core_Setup.exe.zombie_*"), reverse=True)
                    if zombies:
                        try:
                            os.replace(zombies[0], canonical_main_exe)
                        except Exception:
                            pass
                for item in canonical_dir.iterdir():
                    iname = item.name.lower()
                    if (
                        iname in ("_bak_dir", "_staging_dir", "_internal.staging")
                        or ".zombie_" in iname
                        or iname.endswith((".old.exe", ".bak.exe", ".staging.exe", ".staging.zip", ".tmp"))
                    ):
                        try:
                            if item.is_dir():
                                _sh_clean.rmtree(item, ignore_errors=True)
                            else:
                                item.unlink(missing_ok=True)
                        except Exception:
                            pass

        legacy_merlin_exe = Path(os.environ.get("LOCALAPPDATA", "")) / "Merlin" / "Merlin_Z_Core_Setup.exe"
        if legacy_merlin_exe.exists():
            legacy_merlin_exe.unlink(missing_ok=True)
        upd_tmp_dir = Path(tempfile.gettempdir()) / "merlin_zcore_silent_update"
        if upd_tmp_dir.is_dir():
            _sh_clean.rmtree(upd_tmp_dir, ignore_errors=True)

        # 2-A) %LOCALAPPDATA%\Programs 내 버려진 헌 집(MerlinFamily.old_*, MerlinFamily_v2, MerlinFamily_live 등) 자동 철거
        # 🚨 절대 원칙: 정식 영구 경로(canonical_dir = Programs\MerlinFamily)와 현재 실행 폴더(active_exe_dir)는 절대 철거 대상에 넣지 않음!
        if programs_parent.is_dir():
            for sib in programs_parent.iterdir():
                if not sib.is_dir():
                    continue
                sname_low = sib.name.lower()
                if not sname_low.startswith("merlinfamily"):
                    continue
                sib_norm = os.path.normcase(str(sib.resolve()))
                if sib_norm == active_dir_norm or sib_norm == canonical_dir_norm:
                    continue
                try:
                    for old_exe in sib.glob("*.exe"):
                        try:
                            old_exe.unlink(missing_ok=True)
                        except OSError:
                            try:
                                old_exe.rename(sib / f"{old_exe.name}.zombie_{int(time.time())}.tmp")
                            except Exception:
                                pass
                    _sh_clean.rmtree(sib, ignore_errors=True)
                except Exception:
                    pass

        # 2-B) %LOCALAPPDATA%\Merlin 데이터 폴더 현역 스키마 외 구버전 폐기 파일/임시 찌꺼기 자동 청소 (영구 누적 원천 차단)
        merlin_data_dir = Path(os.environ.get("LOCALAPPDATA", "")) / "Merlin"
        if merlin_data_dir.is_dir():
            _ACTIVE_MERLIN_DATA_NAMES = {
                "caresuite",
                "shadowvault",
                "systemgit",
                "external_cache",
                "photo_thumbs",
                "video_thumbs",
                "video_stream_cache",
                "zcore_rt",
                "업무공유폴더_s",
                "doc_text_cache_v1.json",
                "photo_ocr_cache_v1.json",
                "video_duration_fast_cache.json",
                "video_scene_ocr_cache_v2.json",
                "virtual_drive_listing_cache_v1.json",
                "gdrive_smart_index_v1.json",
                "restore_points.json",
                "ghosti_recycle_ledger.json",
                "ghosti_blackbox_audit.jsonl",
                "ghosti_custom_scan_roots.json",
                "ghosti_people_tags.json",
                "ghosti_face_clusters.json",
                "ui2_recent_searches_v1.json",
                "work_sdrive_config.json",
                "external_drive_policies.json",
                "external_drive_policy.json",
                "active_pc_account_owner.json",
                "last_cache_gc_ts.txt",
            }
            for m_item in merlin_data_dir.iterdir():
                m_low = m_item.name.lower()
                if m_low not in _ACTIVE_MERLIN_DATA_NAMES:
                    try:
                        if m_item.is_dir():
                            _sh_clean.rmtree(m_item, ignore_errors=True)
                        else:
                            m_item.unlink(missing_ok=True)
                    except Exception:
                        pass
    except Exception:
        pass

    # 3) 자동실행(HKCU Run 및 시작프로그램 폴더) 일반화 정리 — 정식 MerlinZCoreDaemon 외 구형/타 경로 항목 자동 제거
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, w32.AUTOSTART_REG_PATH, 0, winreg.KEY_READ | winreg.KEY_SET_VALUE) as key:
            idx = 0
            to_delete: list[str] = []
            while True:
                try:
                    vname, vdata, _ = winreg.EnumValue(key, idx)
                    idx += 1
                    vdata_low = str(vdata or "").lower()
                    if vname != w32.AUTOSTART_VALUE_NAME and (
                        "merlin_z_core" in vdata_low or "seq_paste" in vdata_low
                    ):
                        to_delete.append(vname)
                except OSError:
                    break
            for vname in to_delete:
                try:
                    winreg.DeleteValue(key, vname)
                except Exception:
                    pass
    except Exception:
        pass

    try:
        appdata_roam = os.environ.get("APPDATA", "")
        if appdata_roam:
            startup_dir = Path(appdata_roam) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"
            if startup_dir.is_dir():
                for sf in startup_dir.iterdir():
                    sf_low = sf.name.lower()
                    if "merlin_z_core" in sf_low or "seq_paste" in sf_low or "seqpaste" in sf_low:
                        try:
                            sf.unlink(missing_ok=True)
                        except Exception:
                            pass
    except Exception:
        pass


def ensure_port_free(port: int, force_replace: bool = False) -> list[int]:
    """포트(기본 5199)를 점유 중인 구버전 Z-코어 및 고아 자식 프로세스 트리를 100% 정리하고 포트를 인계받습니다."""
    killed_pids: list[int] = []
    my_pid = os.getpid()
    protected_pids = _collect_protected_self_pids()

    # Fast-path: 강제 교체(--replace)가 아니고 포트가 이미 비어 있다면 1ms 만에 즉시 반환!
    # (--replace 시에는 포트가 비어 있더라도 고아 자식(--seq-paste-daemon, --ppocr-worker) 전수 청소를 수행합니다.)
    if not force_replace:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                if sys.platform == "win32" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                    s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
                s.bind(("127.0.0.1", port))
            return []
        except OSError:
            pass

    # 0) 이미 동일 버전의 Z-코어가 정상 실행 중이고 강제 교체(--replace)가 아니라면 중복 실행 방지를 위해 즉시 종료!
    if not force_replace:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/__merlin/health", timeout=0.6) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
                if data.get("ok") and data.get("version") == CORE_VERSION and not _SELF_UPDATE_IN_PROGRESS:
                    os._exit(0)
        except Exception:
            pass

    # 1) 우아한 종료 요청 시도 (이전 프로세스가 스스로 Shell_NotifyIcon(NIM_DELETE)로 트레이 아이콘을 지우고 종료하도록 유도)
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/__merlin/shutdown", timeout=0.6) as _:
            pass
        time.sleep(0.35)
    except Exception:
        pass

    # 2) 포트 점유 PID + (--replace 시) 기존 Merlin_Z_Core_Setup.exe 및 고아 자식(--seq-paste-daemon, --ppocr-worker) 전수 수집
    target_pids: set[int] = set()
    try:
        import psutil
        for conn in psutil.net_connections(kind="inet"):
            if conn.laddr and conn.laddr.port == port and conn.pid and conn.pid not in protected_pids and conn.pid > 4:
                target_pids.add(int(conn.pid))
        if force_replace:
            for proc in psutil.process_iter(["pid", "name", "cmdline"]):
                try:
                    pid = int(proc.info.get("pid") or 0)
                    if pid <= 4 or pid in protected_pids:
                        continue
                    pname = str(proc.info.get("name") or "").lower()
                    if "sensetalk_engine" in pname:
                        continue
                    cmdline = " ".join(proc.info.get("cmdline") or []).lower()
                    is_zcore_exe = "merlin_z_core_setup" in pname
                    is_zcore_child = (
                        "--seq-paste-daemon" in cmdline
                        or "--ppocr-worker" in cmdline
                        or "merlin_z_core_daemon.py" in cmdline
                    )
                    if is_zcore_exe or is_zcore_child:
                        target_pids.add(pid)
                except Exception:
                    continue
    except Exception:
        pass

    if sys.platform == "win32":
        try:
            res = subprocess.run(
                ["netstat", "-ano"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=3,
                creationflags=0x08000000,
            )
            for line in (res.stdout or "").splitlines():
                if f":{port} " in line and "LISTENING" in line.upper():
                    parts = line.split()
                    if parts and parts[-1].isdigit():
                        pid_val = int(parts[-1])
                        if pid_val not in protected_pids and pid_val > 4:
                            target_pids.add(pid_val)
        except Exception:
            pass

    if target_pids:
        killed_pids = _kill_pids_tree_and_wait(target_pids, protected_pids, timeout_sec=3.0)

    # 3) 포트가 완전히 풀릴 때까지 최대 2.5초 대기
    for _ in range(16):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                if sys.platform == "win32" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                    s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
                s.bind(("127.0.0.1", port))
            break
        except OSError:
            time.sleep(0.15)

    return killed_pids


def start_win32_tray_icon(port: int, replaced_pids: list[int] | None = None) -> None:
    """윈도우 시계 옆 시스템 트레이에 귀신같이 아이콘을 표시하고 우클릭/클릭 [종료] 메뉴를 제공합니다."""
    if sys.platform != "win32":
        return

    def _tray_worker() -> None:
        try:
            w32.bind_interactive_desktop()
            import win32api
            import win32con
            import win32gui

            msg_tray = win32con.WM_USER + 20
            class_name = f"MerlinZCoreTrayWnd_{port}_{os.getpid()}"

            def _show_context_menu(hwnd: int) -> None:
                try:
                    menu = win32gui.CreatePopupMenu()
                    win32gui.AppendMenu(
                        menu,
                        win32con.MF_STRING | win32con.MF_GRAYED,
                        1001,
                        f"[실행 중] 귀신같이 멀린 Z-코어 v{CORE_VERSION} (포트 {port})",
                    )
                    win32gui.AppendMenu(menu, win32con.MF_SEPARATOR, 0, "")
                    win32gui.AppendMenu(
                        menu,
                        win32con.MF_STRING,
                        1003,
                        "🏦 은행·결제 보안프로그램 즉시 깨우기",
                    )
                    win32gui.AppendMenu(
                        menu,
                        win32con.MF_STRING,
                        1004,
                        "↩️ 은행·보안프로그램 전부 원래 설정으로 복구",
                    )
                    win32gui.AppendMenu(menu, win32con.MF_SEPARATOR, 0, "")
                    win32gui.AppendMenu(
                        menu,
                        win32con.MF_STRING,
                        1002,
                        "[종료] 멀린 Z-코어 끝내기 (Exit)",
                    )
                    pos = win32gui.GetCursorPos()
                    win32gui.SetForegroundWindow(hwnd)
                    cmd = win32gui.TrackPopupMenu(
                        menu,
                        win32con.TPM_LEFTALIGN | win32con.TPM_BOTTOMALIGN | win32con.TPM_RETURNCMD | win32con.TPM_NONOTIFY,
                        pos[0],
                        pos[1],
                        0,
                        hwnd,
                        None,
                    )
                    win32gui.PostMessage(hwnd, win32con.WM_NULL, 0, 0)
                    if cmd == 1003:
                        def _wake_from_tray() -> None:
                            try:
                                import plugin_ghosti_care_suite
                                wres = plugin_ghosti_care_suite.wake_security_services(reason="tray_manual_wake")
                                wcnt = int(
                                    wres.get("wokenCount")
                                    or (int(wres.get("wokenServicesCount") or 0) + int(wres.get("wokenBridgesCount") or 0))
                                )
                                msg_txt = (
                                    f"잠자던 보안 프로그램 {wcnt}개를 즉시 깨웠습니다! 화면에 설치 안내가 보이면 F5(새로고침)를 눌러주세요."
                                    if wcnt > 0
                                    else "현재 잠자고 있는 은행·결제 보안 서비스가 없습니다 (모두 정상 대기 중)."
                                )
                                _push_tray_balloon("👻 귀신같이 은행·결제 모드 기상 완료", msg_txt)
                            except Exception:
                                pass
                        threading.Thread(target=_wake_from_tray, daemon=True).start()
                    elif cmd == 1004:
                        def _restore_from_tray() -> None:
                            try:
                                import plugin_ghosti_care_suite
                                rres = plugin_ghosti_care_suite.restore_security_services_default(allow_uac_prompt=True)
                                msg_txt = str(
                                    rres.get("toastMessage") or rres.get("message")
                                    or "모든 은행·보안 서비스를 원래 자동실행 설정으로 복구했습니다."
                                )
                                _push_tray_balloon("↩️ 은행·보안프로그램 원상복구 완료", msg_txt)
                            except Exception:
                                pass
                        threading.Thread(target=_restore_from_tray, daemon=True).start()
                    elif cmd == 1002:
                        # [트레이 종료 시 5199 커널 좀비·CLOSE_WAIT 영구 점유 원천 차단]:
                        # 1) HTTP 리스닝 소켓(5199) 즉시 shutdown/close 반납
                        # 2) 단일 인스턴스 Mutex 핸들 즉시 해제
                        # 3) 자식 워커(--seq-paste-daemon, --ppocr-worker) 정리 후 트레이 아이콘 삭제·종료
                        try:
                            _release_active_http_server_socket()
                        except Exception:
                            pass
                        try:
                            global _SINGLE_INSTANCE_MUTEX_HANDLE
                            if _SINGLE_INSTANCE_MUTEX_HANDLE:
                                ctypes.windll.kernel32.CloseHandle(_SINGLE_INSTANCE_MUTEX_HANDLE)
                                _SINGLE_INSTANCE_MUTEX_HANDLE = None
                        except Exception:
                            pass
                        try:
                            my_pid_t = os.getpid()
                            for c_p in _collect_zcore_family_pids(exclude_pids={my_pid_t}):
                                try:
                                    subprocess.run(
                                        ["taskkill", "/F", "/T", "/PID", str(c_p)],
                                        capture_output=True,
                                        timeout=2,
                                        creationflags=0x08000000 if os.name == "nt" else 0,
                                    )
                                except Exception:
                                    pass
                        except Exception:
                            pass
                        try:
                            win32gui.Shell_NotifyIcon(win32gui.NIM_DELETE, (hwnd, 0))
                        except Exception:
                            pass
                        os._exit(0)
                except Exception:
                    pass

            def _wnd_proc(hwnd: int, msg: int, wparam: int, lparam: int) -> int:
                if msg == msg_tray:
                    if lparam in (win32con.WM_RBUTTONUP, win32con.WM_LBUTTONUP, win32con.WM_CONTEXTMENU):
                        _show_context_menu(hwnd)
                    return 0
                if msg == win32con.WM_DESTROY:
                    try:
                        win32gui.Shell_NotifyIcon(win32gui.NIM_DELETE, (hwnd, 0))
                    except Exception:
                        pass
                    win32gui.PostQuitMessage(0)
                    return 0
                return win32gui.DefWindowProc(hwnd, msg, wparam, lparam)

            wc = win32gui.WNDCLASS()
            wc.hInstance = win32api.GetModuleHandle(None)
            wc.lpszClassName = class_name
            wc.lpfnWndProc = _wnd_proc
            atom = win32gui.RegisterClass(wc)
            hwnd = win32gui.CreateWindow(atom, class_name, 0, 0, 0, 0, 0, 0, 0, wc.hInstance, None)
            global _TRAY_HWND
            _TRAY_HWND = hwnd

            hicon = None
            if TRAY_ICON_ICO.exists():
                try:
                    hicon = win32gui.LoadImage(
                        0,
                        str(TRAY_ICON_ICO),
                        win32con.IMAGE_ICON,
                        0,
                        0,
                        win32con.LR_LOADFROMFILE | win32con.LR_DEFAULTSIZE,
                    )
                except Exception:
                    hicon = None
            if not hicon:
                hicon = win32gui.LoadIcon(0, win32con.IDI_APPLICATION)

            tip = f"귀신같이 멀린 Z-코어 v{CORE_VERSION} (포트 {port} 실행 중 - 클릭 시 종료 메뉴)"

            def _push_tray_balloon(title_txt: str, body_txt: str) -> None:
                try:
                    nid_b = (
                        hwnd,
                        0,
                        win32gui.NIF_INFO,
                        msg_tray,
                        hicon,
                        tip,
                        str(body_txt or "")[:250],
                        4000,
                        str(title_txt or "👻 귀신같이 멀린 Z-코어")[:60],
                        win32gui.NIIF_INFO,
                    )
                    win32gui.Shell_NotifyIcon(win32gui.NIM_MODIFY, nid_b)
                except Exception:
                    pass

            global _TRAY_BALLOON_FN
            _TRAY_BALLOON_FN = _push_tray_balloon
            try:
                import plugin_ghosti_care_suite

                plugin_ghosti_care_suite.set_tray_balloon_callback(_push_tray_balloon)
            except Exception:
                pass

            if port == STANDARD_PORT:
                info_msg = (
                    f"구버전(PID {replaced_pids})을 자동 종료하고 최신 v{CORE_VERSION} 엔진으로 교체되었습니다."
                    if replaced_pids
                    else f"시계 옆 트레이 아이콘에서 언제든 종료할 수 있습니다. (포트 {port})"
                )
                nid = (
                    hwnd,
                    0,
                    win32gui.NIF_ICON | win32gui.NIF_MESSAGE | win32gui.NIF_TIP | win32gui.NIF_INFO,
                    msg_tray,
                    hicon,
                    tip,
                    info_msg,
                    4000,
                    f"귀신같이 멀린 Z-코어 v{CORE_VERSION} 실행 완료",
                    win32gui.NIIF_INFO,
                )
            else:
                nid = (
                    hwnd,
                    0,
                    win32gui.NIF_ICON | win32gui.NIF_MESSAGE | win32gui.NIF_TIP,
                    msg_tray,
                    hicon,
                    tip,
                )
            win32gui.Shell_NotifyIcon(win32gui.NIM_ADD, nid)
            win32gui.PumpMessages()
        except Exception:
            pass

    threading.Thread(target=_tray_worker, daemon=True).start()


def main() -> None:
    raw_argv = sys.argv[1:]
    # 0-A) 패키징된 단일 Z-코어(.exe)에서 초능력 귀신호출(Ctrl+0 / Ctrl+우클릭) 데몬 서브프로세스 직접 구동
    if "--seq-paste-daemon" in raw_argv:
        sys.argv = [sys.argv[0]] + [a for a in raw_argv if a != "--seq-paste-daemon"]
        import seq_paste_daemon

        seq_paste_daemon.main()
        return

    # 0-B) 더블클릭·탐색기 우클릭 압축 풀기/묶기 및 권한 헬퍼 단발성 CLI 고속 실행 (포트 바인딩·뮤텍스 간섭 0%)
    _care_cli_flags = {
        "--smart-unzip",
        "--smart-zip",
        "--register-menu",
        "--unregister-menu",
        "--install-and-run-helper",
        "--run-elevated-helper",
    }
    if any(a in _care_cli_flags or any(a.startswith(f + "=") for f in _care_cli_flags) for a in raw_argv):
        import plugin_ghosti_care_suite

        plugin_ghosti_care_suite.handle_care_cli_args(raw_argv)
        return

    # 0-C) 탐색기 폴더/파일 열기 및 👆 최상단 화살표 오버레이 전용 분리 워커 (Tcl/Tk 멀티스레드 충돌 0%, 뮤텍스 간섭 0%)
    if "--gui-task-runner" in raw_argv or "gui-task-runner" in raw_argv:
        import merlin_z_core_os

        merlin_z_core_os.run_gui_task_runner()
        return

    parser = argparse.ArgumentParser(description="Merlin_Z_Core Unified PC Daemon (Port 5199)")
    parser.add_argument("--selftest", action="store_true", help="내장 소프트웨어 플러그인 3종 통합 자가진단")
    parser.add_argument("--selftest-live", action="store_true", help="자가진단 + 실제 유튜브 4종 자막 실측(네트워크 필요)")
    parser.add_argument("--plugin", type=str, default="", help="단발 실행할 내장 플러그인명 (ghosti|senstalk|aggrofilter)")
    parser.add_argument("--action", type=str, default="health", help="플러그인 액션명")
    parser.add_argument("--payload", type=str, default="{}", help="JSON 페이로드 문자열")
    parser.add_argument("--port", type=int, default=STANDARD_PORT, help="단일 표준 포트 (기본 5199)")
    parser.add_argument("--enable-autostart", action="store_true", help="윈도우 시작 시 자동실행 등록")
    parser.add_argument("--replace", action="store_true", help="자가 업데이트 등 기존 프로세스를 강제 교체할 때 사용")
    parser.add_argument("--auto-heal", action="store_true", help="15분 주기 자가복구 예약작업 무소음 기동")
    parser.add_argument("--from-protocol", type=str, default="", help="merlinzcore:// 커스텀 프로토콜 기동 인자")
    args, _unknown = parser.parse_known_args()

    # 15분 주기 자가복구(--auto-heal): 유저가 직접 끈 상태(user_paused_zcore.flag)면 존중하고 즉시 종료
    if getattr(args, "auto_heal", False):
        if w32.is_user_paused_flag_set():
            os._exit(0)
    else:
        # 유저 직접 실행·부팅 자동실행·--replace 교체 시 일시정지 플래그 해제
        w32.set_user_paused_flag(False)

    if args.enable_autostart:
        w32.set_autostart_enabled(True)

    if args.selftest or args.selftest_live:
        result = run_selftest(live=args.selftest_live)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        sys.exit(0 if result.get("ok") else 1)

    if args.plugin:
        try:
            payload_obj = json.loads(args.payload) if args.payload else {}
        except Exception:
            payload_obj = {}
        res = dispatch_plugin_call(args.plugin, args.action, payload_obj)
        print(json.dumps(res, ensure_ascii=False))
        return

    # Windows Named Mutex 기반 단일 인스턴스 보장
    # 1) 일반 기동(not --replace): 이미 실행 중인 인스턴스가 있으면 즉시 종료
    _single_mutex = None
    _mutex_name = f"Local\\Merlin_Z_Core_{args.port}_SingleInstance"
    if os.name == "nt" and not args.replace:
        try:
            import ctypes as _ct

            _k32 = _ct.windll.kernel32
            _single_mutex = _k32.CreateMutexW(None, True, _mutex_name)
            if _k32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
                if getattr(args, "auto_heal", False):
                    # 15분 주기 자가복구는 이미 실행 중일 때 풍선 알림 없이 0.05초 만에 조용히 종료
                    os._exit(0)
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{args.port}/__merlin/health", timeout=1.5) as resp:
                        hdata = json.loads(resp.read().decode("utf-8", errors="replace"))
                        if hdata.get("ok") and hdata.get("version") == CORE_VERSION:
                            try:
                                urllib.request.urlopen(
                                    f"http://127.0.0.1:{args.port}/__merlin/ping-toast", timeout=1.2
                                ).close()
                            except Exception:
                                pass
                            os._exit(0)
                except Exception:
                    os._exit(0)
        except Exception:
            pass

    replaced_pids = ensure_port_free(args.port, force_replace=bool(getattr(args, "replace", False)))
    register_merlinzcore_url_protocol()

    # 2) --replace 기동 시에도 기존 트리 종료 직후 단일 인스턴스 Mutex를 반드시 확보하여 후속 이중 기동 원천 차단
    if os.name == "nt" and _single_mutex is None:
        try:
            import ctypes as _ct

            _k32 = _ct.windll.kernel32
            _single_mutex = _k32.CreateMutexW(None, True, _mutex_name)
        except Exception:
            pass

    if os.name == "nt":
        try:
            import ctypes as _ct
            from ctypes import wintypes as _wt

            # [64비트 ctypes 핸들 절단 버그 근본 수정 — Task Scheduler prio=7(BelowNormal+LowMem+LowIO) 완전 탈출]:
            # argtypes/restype 미지정 시 GetCurrentProcess()(-1)가 32비트 int로 잘려 SetPriorityClass가 ERROR_INVALID_HANDLE(6)로
            # 100% 실패하고 BelowNormal + Low Memory(WorkingSet 0~6MB 스왑아웃) + Low I/O 상태로 기아되던 원인을 근본 제거합니다.
            _k32 = _ct.WinDLL("kernel32", use_last_error=True)
            _k32.GetCurrentProcess.restype = _wt.HANDLE
            _k32.SetPriorityClass.argtypes = [_wt.HANDLE, _wt.DWORD]
            _k32.SetPriorityClass.restype = _wt.BOOL
            _k32.SetProcessAffinityMask.argtypes = [_wt.HANDLE, _ct.c_size_t]
            _k32.SetProcessAffinityMask.restype = _wt.BOOL
            _hproc = _k32.GetCurrentProcess()
            _k32.SetPriorityClass(_hproc, 0x00008000)  # ABOVE_NORMAL_PRIORITY_CLASS
            _all_mask = (1 << max(1, os.cpu_count() or 4)) - 1
            _k32.SetProcessAffinityMask(_hproc, _ct.c_size_t(_all_mask))
            try:
                _k32.SetProcessInformation.argtypes = [_wt.HANDLE, _ct.c_int, _ct.c_void_p, _wt.DWORD]
                _k32.SetProcessInformation.restype = _wt.BOOL
                _mem_prio = _wt.ULONG(5)  # MEMORY_PRIORITY_NORMAL
                _k32.SetProcessInformation(_hproc, 0, _ct.byref(_mem_prio), _ct.sizeof(_mem_prio))
            except Exception:
                pass
            try:
                _nt = _ct.WinDLL("ntdll")
                _nt.NtSetInformationProcess.argtypes = [_wt.HANDLE, _ct.c_int, _ct.c_void_p, _wt.ULONG]
                _nt.NtSetInformationProcess.restype = _ct.c_long
                _io_prio = _wt.ULONG(2)  # IoPriorityNormal
                _nt.NtSetInformationProcess(_hproc, 33, _ct.byref(_io_prio), _ct.sizeof(_io_prio))
            except Exception:
                pass
        except Exception:
            pass

    class ReusableThreadingHTTPServer(ThreadingHTTPServer):
        allow_reuse_address = (sys.platform != "win32")
        daemon_threads = True
        request_queue_size = 128

        def server_bind(self) -> None:
            if sys.platform == "win32" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                try:
                    self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
                except Exception:
                    pass
            super().server_bind()
            if sys.platform == "win32":
                try:
                    os.set_inheritable(self.socket.fileno(), False)
                except Exception:
                    pass
                try:
                    import ctypes as _ct_inh
                    _ct_inh.windll.kernel32.SetHandleInformation(int(self.socket.fileno()), 1, 0)
                except Exception:
                    pass

    # [5199 CLOSE_WAIT 적체·/health 먹통 근본 처방 — 4호기 py-spy 실측]:
    # 디스크 스캔 스레드 여러 개가 GIL을 5ms씩 번갈아 점유하면(GIL Convoy) accept 스레드가 연결 1건 수락에 수백 ms를 기다려
    # 백로그(128)가 가득 차고 크롬이 포기한 연결이 CLOSE_WAIT로 쌓입니다. 스위치 간격을 1ms로 낮춰 I/O 응답 스레드 대기를 1/5로 단축합니다.
    try:
        sys.setswitchinterval(0.001)
    except Exception:
        pass

    # 1) 포트 5199 HTTP 서버를 가장 먼저 즉시 바인딩하여 웹앱의 '실행했어요 (즉시 확인)' 헬스체크가 0.1초 만에 성공하게 보장
    global _ACTIVE_HTTP_SERVER
    srv = ReusableThreadingHTTPServer(("127.0.0.1", args.port), MerlinUnifiedHTTPHandler)
    _ACTIVE_HTTP_SERVER = srv

    # 2) 트레이 아이콘 및 부가 데몬(Ctrl+0 초능력, 바탕화면 타임머신)은 백그라운드 스레드에서 비동기로 기동 (HTTP 바인딩 블로킹 원천 차단)
    start_win32_tray_icon(args.port, replaced_pids=replaced_pids)

    def _start_auxiliary_watchers() -> None:
        # [진짜 0순위 0.1초 즉시 기동]: 귀신창 데몬(51988, In-Process)을 _self_purge_legacy_conflicts(10초 WMI 스캔)보다
        # 가장 먼저 0.1초 만에 기동하여 Z-코어 실행 직후 첫 Ctrl+0 / Ctrl+우클릭 대기시간을 0초대로 단축!
        try:
            plugin_ghosti_superpowers.ensure_superpower_daemon_running()
            plugin_ghosti_superpowers.start_superpower_daemon_watchdog(lambda: _SELF_UPDATE_IN_PROGRESS)
        except Exception:
            pass
        # 웹 브라우저를 열지 않고 Ctrl+0만 눌러도 G: 가상 드라이브 공유 바로가기 폴더까지 자동 수집·디스크 공유되도록 기동 직후 예약
        try:
            plugin_ghosti_os._start_bg_full_drive_scan_once()
        except Exception:
            pass
        if getattr(sys, "frozen", False):
            try:
                w32.ensure_persistent_frozen_install()
            except Exception:
                pass
        # [구형 찌꺼기 자동 숙청]: 구형 seq_paste_daemon.py 및 중복 작업 스케줄러 정리 (SenseTalk_Engine.exe 제외)
        try:
            _self_purge_legacy_conflicts()
        except Exception:
            pass
        if getattr(sys, "frozen", False):
            try:
                w32.set_autostart_enabled(True)
                start_periodic_remote_version_watcher()
            except Exception:
                pass
        try:
            cleanup_stale_mei_runtime_dirs()
        except Exception:
            pass
        try:
            plugin_ghosti_superpowers.start_ghosti_browser_entry_sound_watcher()
        except Exception:
            pass
        try:
            import ghosti_safe_ops

            ghosti_safe_ops.start_desktop_timemachine_watcher()
        except Exception:
            pass
        try:
            import plugin_ghosti_care_suite

            plugin_ghosti_care_suite.start_care_suite_background_watchers()
        except Exception:
            pass
        try:
            plugin_ghosti_os.start_local_media_list_prewarmer()
        except Exception:
            pass
        try:
            start_periodic_ram_watchdog()
        except Exception:
            pass
        try:
            plugin_paid_sync_ghostwin.start_native_clipboard_e2ee_daemon()
        except Exception:
            pass
        try:
            plugin_ghosti_os.start_host_photo_tunnel_keepalive_daemon()
        except Exception:
            pass

    if args.port == STANDARD_PORT:
        threading.Thread(target=_start_auxiliary_watchers, daemon=True).start()
    print(
        json.dumps(
            {
                "ok": True,
                "version": CORE_VERSION,
                "status": "LISTENING",
                "endpoint": f"http://127.0.0.1:{args.port}",
                "replacedOldPids": replaced_pids,
                "plugins": ["ghosti_os", "ghosti_care_suite", "senstalk", "aggrofilter"],
            },
            ensure_ascii=False,
        ),
        flush=True,
    )
    threading.Thread(
        target=plugin_paid_work_sdrive.auto_mount_s_drive_if_unlocked,
        name="sdrive-boot-automount",
        daemon=True,
    ).start()
    while True:
        try:
            srv.serve_forever()
        except Exception as _srv_err:
            if not _SELF_UPDATE_IN_PROGRESS:
                _self_update_diag_log(f"HTTP_SERVE_EXITED_UNEXPECTED err={type(_srv_err).__name__}: {_srv_err}")
                break
            _self_update_diag_log(f"HTTP_SERVE_PAUSED_FOR_HANDOVER err={type(_srv_err).__name__}: {_srv_err}")
        if not _SELF_UPDATE_IN_PROGRESS:
            break
        # 자가 업데이트 핸드오버 진행 중에는 메인 스레드가 절대 먼저 종료하지 않고 대기합니다!
        while _SELF_UPDATE_IN_PROGRESS:
            time.sleep(0.2)
        # 핸드오버가 실패해 구 프로세스가 생존 복구하기로 결정된 경우 :5199 소켓·트레이 즉시 재바인딩!
        if _ACTIVE_HTTP_SERVER is None:
            try:
                srv = ReusableThreadingHTTPServer(("127.0.0.1", args.port), MerlinUnifiedHTTPHandler)
                _ACTIVE_HTTP_SERVER = srv
                start_win32_tray_icon(args.port)
                _self_update_diag_log(f"HTTP_SERVER_REBOUND_OK port={args.port}")
            except Exception as _rebind_err:
                _self_update_diag_log(f"HTTP_SERVER_REBIND_FAILED err={type(_rebind_err).__name__}: {_rebind_err}")
                break
        else:
            srv = _ACTIVE_HTTP_SERVER


if __name__ == "__main__":
    main()
