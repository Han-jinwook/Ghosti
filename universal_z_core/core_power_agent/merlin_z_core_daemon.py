#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
??Merlin_Z_Core Unified PC Daemon (merlin_z_core_daemon.py)
- 硫由??⑤?由?16媛??뱀빋(洹?좉컳?는?紐ъ뒪?걔룹꽱?ㅽ넚쨌?닿렇濡쒗븘?걔룹뜫?쒕━癒??????⑥씪 ?쒖? ?ы듃(127.0.0.1:5199)?
  '?댁옣 ?뚰봽?몄썾???뚮윭洹몄씤(Built-in Software Plugins)' ?꾪궎?띿쿂濡??듯빀 援щ룞?섎뒗 留덉뒪??PC ?곸＜ ?곕が?낅땲??
- ?좎????ㅼ쭅 [Merlin_Z_Core_Setup.exe] ??1媛쒕쭔 ?ㅼ튂?섎㈃ ?섎ŉ, 異붽? ?ㅼ튂?뚯씪(0媛??대굹 ?щ＼ ?뺤옣??0媛????꾩슂 ?놁뒿?덈떎.
- ?쒓났 湲곕뒫:
  1. ?쒓퀎 ???쒖뒪???몃젅???곸＜ (pystray 吏?????먮룞 ?쒖꽦?? 誘몄꽕移???諛깃렇?쇱슫???곕が ?숈옉)
  2. ?덈룄???쒖옉 ???먮룞 ?ㅽ뻾 (HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\Merlin_Z_Core)
  3. ?⑥씪 ?쒖? ?ы듃 127.0.0.1:5199 HTTP/JSON 釉뚮┸吏:
     - GET  /__merlin/health        : 肄붿뼱 踰꾩쟾, ?먮룞?ㅽ뻾 ?곹깭, ?댁옣 ?뚮윭洹몄씤 3醫?ghosti_os, senstalk, aggrofilter) ?곹깭 諛섑솚
     - POST /__merlin/query         : ?⑥씪 ?쒖? 寃뚯씠?몄썾??(plugin: "ghosti" | "senstalk" | "aggrofilter")
     - GET/POST /__zcore/*          : 洹?좉컳??& 3紐ъ뒪??OS ?쒖뼱/?щ젋???ㅻ쾭?덉씠 ?뚮윭洹몄씤 吏곴껐
     - GET/POST /api/senstalk/*     : ?쇱뒪??6? 硫붿떊? 由대젅??諛쒖넚 ?뚮윭洹몄씤 吏곴껐 (援?28888 ?ы듃 ?꾩쟾 ?먭린 ??5199 ?⑥씪??
     - GET/POST /api/aggrofilter/*  : ?닿렇濡쒗븘??濡쒖뺄 IP ?좏뒠釉??먮쭑 異붿텧 ?뚮윭洹몄씤 吏곴껐 (?щ＼ ?뺤옣??遺덊븘??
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

# [PyInstaller C-Bootloader ?곸냽 ?ㅼ뿼 ?먯쿇 李⑤떒]:
# 遺紐?.exe 醫낅즺 ????젣??_MEIxxxx\python312.dll 李몄“ ?앹뾽 ?щ옒??諛?醫낅즺 ??_MEI ??젣 ?ㅽ뙣 Warning ?앹뾽??留됯린 ?꾪빐
# 湲곕룞 利됱떆 ?섍꼍蹂?섏뿉??_MEIPASS2 / _MEIPASS ?뚭굅 + PYINSTALLER_RESET_ENVIRONMENT=1 媛뺤젣 ?ㅼ젙
for _pyi_env_key in ("_MEIPASS2", "_MEIPASS"):
    os.environ.pop(_pyi_env_key, None)
os.environ["PYINSTALLER_RESET_ENVIRONMENT"] = "1"


def _is_mei_dir_in_use(mei_dir: Path) -> bool:
    """
    ?뺤젣 ?꾨줈?몄뒪(--seq-paste-daemon ??媛 ?대떦 _MEI ?대뜑??DLL/PYD瑜?硫붾え由ъ뿉 留ㅽ븨???ㅽ뻾 以묒씤吏 ?먮퀎?⑸땲??
    ??1媛쒕씪???좉꺼 ?덉쑝硫??대뜑 ?대???鍮꾩옞湲??뚯씪(.tcl/.tk/.py/.png/.wav)???덈? ??젣?섏? ?딅룄濡?蹂댄샇?⑸땲??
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
    湲곕룞 ?쒖젏(startup)??%LOCALAPPDATA%\\Merlin\\zcore_rt\\ ???꾩옱 ?ㅽ뻾 以묒씤 ?꾨줈?몄뒪?ㅼ쓽 _MEI ?대뜑瑜??쒖쇅??
    怨쇨굅 怨좎븘 _MEI* ?꾩떆 ?대뜑?ㅻ쭔 ?덉쟾?섍쾶 泥?냼?⑸땲??(?ㅽ뻾 以묒씤 ?뺤젣 ?꾨줈?몄뒪 ?대뜑??100% ?먰삎 蹂댁〈).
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

# [珥덇퀬???쒕툕?곕が 吏곹뻾 遺꾧린]: --seq-paste-daemon / ?뺤텞 CLI / GUI ?щ꼫 ?ㅽ뻾 ??
# 臾닿굅???쒕쾭 ?뚮윭洹몄씤 8醫?plugin_ghosti_os, plugin_senstalk, plugin_aggrofilter ?? import瑜?100% ?앸왂?섏뿬 珥덇린 湲곕룞 吏?곗쓣 ?먯쿇 李⑤떒!
_early_argv = sys.argv[1:]
if "--seq-paste-daemon" in _early_argv:
    # [?곴뎄 異⑸룎 諛⑹? + Hang ?먰룺 臾댁쨷???밴퀎] --seq-paste-daemon ?⑥씪 ?몄뒪?댁뒪 Windows Named Mutex
    # - 湲곗〈 ?댁븘?덈뒗 ?뺤긽(PONG) ?곕が???덉쑝硫?以묐났 ?ㅽ뻾??利됱떆 李⑤떒(os._exit(0))
    # - 諛섎?濡?吏곸쟾 ?곕が??Hang ?먰룺쨌援먯껜 以?PONG 遺덉쓳 ?먮뒗 --replace)?대㈃ 利됱떆 ?먯궡?섏? ?딄퀬
    #   理쒕? 2.5珥?WaitForSingleObject濡?裕ㅽ뀓??諛섎궔??湲곕떎??0珥?怨듬갚?쇰줈 ?밴퀎?⑸땲??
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
                    # 吏곸쟾 ?꾨줈?몄뒪媛 ?먰룺/醫낅즺 以묒씠硫?理쒕? 2.5珥??湲???裕ㅽ뀓???밴퀎
                    _w_res2 = _k32_sp.WaitForSingleObject(_seq_paste_mutex, 2500)
                    if _w_res2 not in (0, 0x80):
                        # 2.5珥??꾩뿉???ъ쟾???뺤긽 PONG 以묒씠硫?以묐났 吏꾩엯 ?ш린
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

CORE_VERSION = "2.16.70"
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

# 硫由??⑤?由?怨듭떇 Netlify ?ъ씠???대쫫 (?뺥솗???쇱튂?섍굅??`<branch>--<site>.netlify.app` 怨듭떇 釉뚮옖移??꾨━酉곕쭔 ?덉슜)
# ?좑툘 援щ쾭?꾩쓽 遺遺?臾몄옄??留ㅼ묶(`any(k in host ...)`)? ?꾧뎄??臾대즺濡?留뚮뱾 ???덈뒗 `evil-ghosti.netlify.app`??
# 濡쒖뺄 PC ?붿쭊(:5199) ?꾩껜 沅뚰븳???댁뼱二쇰?濡??곴뎄 湲덉??⑸땲??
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
    """?뚯씪????린嫄곕굹 留뚮뱶???붿껌? 硫由??⑤?由?怨듭떇 ?꾨찓?맞룰났??Netlify ?ъ씠?맞룸줈而?媛쒕컻 ?붾㈃(localhost)?먯꽌留??덉슜?쒕떎.
    (Origin ?ㅻ뜑媛 ?녿뒗 ?붿껌? 釉뚮씪?곗?媛 ?꾨땶 濡쒖뺄 ?꾨줈洹몃옩?대?濡??덉슜?섎릺, 釉뚮씪?곗???Sec-Fetch-Site濡?援먯감 寃利?"""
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
    # 濡쒖뺄 媛쒕컻 猷⑦봽諛깅쭔 ?덉슜 (怨듭슜 Wi-Fi쨌移댄럹 怨듭쑀湲곗뿉??媛숈? ?????몄씠 怨듦꺽?????덈뒗 192.168.*/10.*/172.16.* ? ?덉슜?섏? ?딆쓬)
    if host in ("localhost", "127.0.0.1"):
        return True
    # 硫由??⑤?由?怨듭떇 ?꾨찓??(sundreamer.app, merlincode.com) ??諛섎뱶??https
    if u.scheme == "https" and (host.endswith(".sundreamer.app") or host == "sundreamer.app"):
        return True
    if u.scheme == "https" and (host.endswith(".merlincode.com") or host == "merlincode.com"):
        return True
    # 硫由??⑤?由?怨듭떇 Netlify ?ъ씠??(exact ?먮뒗 `<deploy-id>--<site>.netlify.app`)
    if u.scheme == "https" and host.endswith(".netlify.app"):
        sub = host[: -len(".netlify.app")]
        site_name = sub.split("--")[-1] if "--" in sub else sub
        if site_name in _ALLOWED_NETLIFY_SITES:
            return True
    return False


_TRAY_HWND: int = 0
_ACTIVE_HTTP_SERVER: ThreadingHTTPServer | None = None
_LAST_USER_API_ACTIVITY_MONO: float = 0.0


def _mark_user_api_activity() -> None:
    global _LAST_USER_API_ACTIVITY_MONO
    _LAST_USER_API_ACTIVITY_MONO = time.monotonic()


def _get_user_idle_seconds() -> float:
    """Windows GetLastInputInfo濡?留덉?留??ㅻ낫?쑣룸쭏?곗뒪 ?낅젰 ?댄썑 ?좏쑕 寃쎄낵 ?쒓컙(珥???諛섑솚?⑸땲??"""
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
    """[?먭? ?낅뜲?댄듃 釉붾옓諛뺤뒪 濡쒓렇]: %LOCALAPPDATA%\\Ghosti\\data\\self_update_diag.log???④퀎蹂??ㅼ륫 湲곕줉"""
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
    """[GoogleDriveFS / 而ㅻ꼸 I/O ?湲?以?醫鍮??ы듃 5199 ?먯쑀 ?먯쿇 李⑤떒]:
    ?꾨줈?몄뒪媛 醫낅즺(os._exit)?섍굅???먭? ?낅뜲?댄듃(--replace)濡??몃뱶?ㅽ봽?섍린 吏곸쟾??
    媛??癒쇱? HTTP 由ъ뒪???뚯폆(5199)??紐낆떆?곸쑝濡?shutdown & close?섏뿬,
    ?ㅻ졊 媛???쒕씪?대툕(drivefs.sys) 而ㅻ꼸 IRP媛 ?꾨줈?몄뒪 猿띾뜲湲곕? ?↔퀬 ?덈뜑?쇰룄
    5199踰??ы듃??0.01珥?留뚯뿉 OS??利됱떆 諛섎궔?섎룄濡?蹂댁옣?⑸땲??"""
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
    """HKCU\\Software\\Classes\\merlinzcore 而ㅼ뒪? ?꾨줈?좎퐳 ?먮룞 ?깅줉 (?몃젅???꾩쟾 醫낅즺 ????'?붿쭊 耳쒖쨾'濡??ш린??."""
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
    """?곗븘??醫낅즺(/__merlin/shutdown) ?먮뒗 ?꾨줈?몄뒪 援먯껜 ???좊졊(Ghost) ?몃젅???꾩씠肄섏씠 ?⑥? ?딅룄濡?利됱떆 ??젣?⑸땲??"""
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
    # [CloseWait ?뚯폆 ?섎갚 媛??꾩쟻 & 而ㅻ꼸 醫鍮??먯쿇 諛뺣㈇]:
    # HTTP/1.1 Keep-Alive 臾닿린??釉붾줈?뱀쓣 李⑤떒???붿껌 ?꾨즺 利됱떆 ?뚯폆??OS??諛섎궔?섍퀬, ?좏쑕 ?뚯폆??15珥???媛뺤젣 ?뚯닔!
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
        """Origin ?ㅻ뜑 諛?Sec-Fetch-Site ?ㅻ뜑瑜??숈떆??寃利앺븯???몃? ?낆꽦 ?뱁럹?댁???CSRF(<img src>, <form>, fetch)瑜??먯쿇 李⑤떒?⑸땲??"""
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
        # 釉뚮씪?곗? <img>/<video>/<audio> ?쒓렇??HTTPS->HTTP(127.0.0.1) ?꾪솚 ??Origin/Referer ?놁씠
        # Sec-Fetch-Site: cross-site + Sec-Fetch-Dest: image/video/audio 留??꾩넚?섎?濡?
        # 諛섎뱶??cross-site 李⑤떒蹂대떎 癒쇱? ?쎄린 ?꾩슜 濡쒖뺄 誘몃뵒???쒕튃 寃쎈줈瑜??덉슜?댁빞 誘몃━蹂닿린媛 403?쇰줈 源⑥?吏 ?딆뒿?덈떎.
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
                # ?몃? 吏곹넻 ?곕꼸 泥⑤??뚯씪 吏곸젒 ?ㅼ슫濡쒕뱶(<a target="_blank"> / ?쒖뒪??DownloadManager)??
                # do_GET 理쒖긽??_reject_if_unauthorized_tunnel(path, qp)?먯꽌 ?대? 256-bit workKey 寃利앹쓣 ?듦낵???붿껌???쒗빐 ?덉슜?⑸땲??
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
        # Referer ???좊ː ?꾨찓?몄씠 ?꾨땶??釉뚮씪?곗?媛 cross-site ?붿껌?쇰줈 ?쒖떆?덈떎硫??몃? ?낆꽦 ?ъ씠???묎렐?대?濡?利됱떆 李⑤떒!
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
        """?꾩썐諛붿슫???곕꼸(*.trycloudflare.com / os.sundreamer.app 臾댁???RAM ?뚯씠??/ CF-Connecting-IP / X-Forwarded-For)???듯빐 ?몃??먯꽌 ?ㅼ뼱???붿껌?몄? ?먮퀎?⑸땲??"""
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
        """?몃? ?곕꼸 寃쎌쑀 ?붿껌???? ???낅Т 怨듭쑀쨌?ъ쭊 怨듭쑀쨌??湲곌린 ?듯빀 吏곹넻 ?붾뱶?ъ씤????100% 李⑤떒,
        ???꾩슜 256-bit 鍮꾨? ?묎렐 ??X-Ghosti-Work-Key / X-Ghosti-Photo-Key / X-Ghosti-Device-Key) 遺덉씪移???403 李⑤떒."""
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
        """?좊ː?????녿뒗 異쒖쿂(Untrusted Origin ?먮뒗 Cross-Site Fetch)硫?403 ?묐떟 ??True 諛섑솚"""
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

    def _send_file_stream(self, file_path: Path, content_type: str = "application/octet-stream", cache_max_age: int = 3600) -> None:
        """??⑸웾 ?숈쁺?겶룹씠誘몄?瑜??꾩껜 RAM 濡쒕뱶 ?놁씠 ?붿뒪??seek + 256KB 泥?겕(HTTP 206 Range)濡?利됱떆 ?ㅽ듃由щ컢?⑸땲??"""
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
                        # ?ㅽ뵂 ?덉씤吏(bytes=0-) ??400MB ?꾩껜瑜???踰덉뿉 諛???ｌ뼱 ?щ＼ 6?뚯폆 ???
                        # ?먯쑀?섎뒗 ?꾩긽??諛⑹??섎릺, 8MB ?덈룄???⑥쐞濡?206 諛섑솚?섏뿬 2MB 諛섎났 ?ъ슂泥?踰꾨쾮?꾩쓣 ?댁냼?⑸땲??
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
        """Windows ?щ＼?먯꽌 肄붾뜳 誘몄??먯쑝濡??붾㈃??硫덉텛??HEVC(hvc1)쨌WMV쨌AVI ?곸긽??0.2珥???珥덇퀬??H.264 MP4濡?蹂?샕룹틦?깊븯??Range ?먯깋??媛?ν븳 ?꾩쟾???곸긽?쇰줈 ?ㅽ듃由щ컢?⑸땲??"""
        ff = plugin_ghosti_os.find_ffmpeg_exe()
        ext = file_path.suffix.lower()
        # FFmpeg 誘몄꽕移?PC?먯꽌 釉뚮씪?곗?媛 ?ㅼ씠?곕툕 ?ъ깮?????녿뒗 ??⑸웾 ?덇굅???щ㎎(.wmv/.avi ??>30MB)?
        # 罹먯떆媛 ?놁쓣 ??12~25珥?WinRT ?숆린 釉붾줈?????0.005珥?留뚯뿉 415瑜?諛섑솚??PC 湲곕낯 ?뚮젅?댁뼱 利됱떆 ?ㅽ뻾???덈궡?⑸땲??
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

        # 2) ??⑸웾 ?ν렪 HEVC ?곸긽(罹먯떆 ?앹꽦 以?? 0.2珥?珥덇퀬??720p Fragmented ?뚯씠?꾨줈 利됱떆 泥??꾨젅?꾩쓣 ?≪텧?섍퀬 諛깃렇?쇱슫??罹먯떛 蹂묓뻾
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
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-tune", "zerolatency",
            "-threads", "0",
            "-crf", "27",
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
            if proc is not None and proc.poll() is None:
                try:
                    proc.kill()
                except Exception:
                    pass

    _MAX_JSON_BODY_BYTES = 72 * 1024 * 1024  # 50MB ?뚯씪 Base64(~67MB) + ?ъ쑀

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

        _mark_user_api_activity()

        if path == "/__merlin/ping-toast":
            try:
                if callable(_TRAY_BALLOON_FN):
                    _TRAY_BALLOON_FN(
                        f"?뫛 洹?좉컳???붿쭊 v{CORE_VERSION} ?ㅽ뻾 以?,
                        "硫由?Z-肄붿뼱媛 ?대? 耳쒖졇 ?덉뒿?덈떎! (Ctrl+0?쇰줈 諛붾줈 寃??",
                    )
            except Exception:
                pass
            self._send_json({"ok": True, "version": CORE_VERSION})
            return

        if path in ("/__merlin/shutdown", "/__zcore/shutdown"):
            if self._reject_untrusted():
                return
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

        # ?몃? ?낆꽦 ?ъ씠??<img src>, <video src>, <script>, cross-site fetch)媛 ??PC ?뚯씪쨌?ъ쭊쨌蹂댁븞 API瑜?議고쉶/議곗옉?섎뒗 寃껋쓣 ?쇨큵 李⑤떒
        if self._reject_untrusted():
            return

        if path in ("/__merlin/account-owner", "/api/merlin/account-owner"):
            self._send_json(plugin_paid_work_sdrive.handle_pc_account_owner({"action": "status", **qp}))
            return

        # [洹?좉컳????PC ?꾩닔 ?몃뜳??API: ?ъ쭊 / ?쒕쪟 / ?숈쁺??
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
                    # ?대씪?곕뱶 ?꾩슜(G: DriveFS쨌?⑤씪???꾩슜) ?ъ쭊? ???몃꽕???ㅽ뙣 ???먮낯 ?꾩껜 ?ㅽ듃由щ컢(????ㅼ슫濡쒕뱶)?쇰줈 ?대갚?섏? ?딆쓬
                    if plugin_ghosti_os._is_cloud_only_media_file(f_path):
                        self._send_json({"ok": False, "error": "CLOUD_UNPINNED_SKIP"}, status=404)
                        return
                self._send_file_stream(f_path, content_type=mime)
            else:
                self._send_json({"ok": False, "error": "FILE_NOT_FOUND"}, status=status)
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
            if f_path is not None and status == 200:
                try:
                    seek_t = max(0.0, float(qp.get("t") or 0.0))
                except Exception:
                    seek_t = 0.0
                self._send_transcoded_video_stream(f_path, seek_sec=seek_t)
            else:
                self._send_json({"ok": False, "error": "VIDEO_NOT_FOUND"}, status=status)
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

        # [3洹???낅Т 怨듭쑀(S: ?쒕씪?대툕) ?ㅼ씠?곕툕 留덉슫??쨌 ?ㅼ떆媛??뚯씪/?좉툑(~$) ?ㅼ틪 쨌 ?먮낯 ?ㅼ슫濡쒕뱶 API]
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

        # [2洹???ㅻ쭏???뺤텞 ?꾩슜 吏곴껐 ?붾뱶?ъ씤??GET (`/__archive/*`)]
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

        # [諛⑹뼱 21쨌22] 援?3???泥숆껐 ?낅┰ 寃⑸━ ?뚮윭洹몄씤 (Try-Except Firewall + Lazy-Import + GET Read-Only 媛뺤젣)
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

        # [怨좎튂湲?蹂댁“ API ??媛쒕컻?쒕쾭 ?꾩슜?대뜕 湲곕뒫 ?곕が ?닿?]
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

        # [洹?좉컳???덈룄???댁???/ 寃⑸━ / ?대뜑?닿린]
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

        if path == "/__merlin/ping-toast":
            try:
                if callable(_TRAY_BALLOON_FN):
                    _TRAY_BALLOON_FN(
                        f"?뫛 洹?좉컳???붿쭊 v{CORE_VERSION} ?ㅽ뻾 以?,
                        "硫由?Z-肄붿뼱媛 ?대? 耳쒖졇 ?덉뒿?덈떎! (Ctrl+0?쇰줈 諛붾줈 寃??",
                    )
            except Exception:
                pass
            self._send_json({"ok": True, "version": CORE_VERSION})
            return

        if path in ("/__merlin/shutdown", "/__zcore/shutdown"):
            if self._reject_untrusted():
                return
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

        _mark_user_api_activity()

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

        # [2洹???ㅻ쭏???뺤텞 ?꾩슜 吏곴껐 ?붾뱶?ъ씤??POST (`/__archive/extract`, `/__archive/create`, `/__archive/peek`)]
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

        # [諛⑹뼱 21쨌22] 援?3???泥숆껐 ?낅┰ 寃⑸━ ?뚮윭洹몄씤 POST (Try-Except Firewall + Lazy-Import)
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
                    # ?슚 移댁뭅?ㅽ넚 RICHEDIT50W??CF_UNICODETEXT? CF_HDROP???숈떆 議댁옱?섎㈃ ?띿뒪?몃쭔 遺숈뿬?ｊ퀬 ?뚯씪??臾댁떆?섎?濡?
                    #    ?ㅻЪ ?뚯씪??議댁옱???뚮뒗 ?먯깋湲?蹂듭궗 ?щ㎎(CF_HDROP + Shell IDList Array + Preferred DropEffect + FileNameW)留??⑤룆 ?μ쟾?섍퀬,
                    #    ?ㅻЪ ?뚯씪 寃쎈줈瑜?李얠? 紐삵뻽???뚮쭔 textFallback???대┰蹂대뱶???ｌ뼱 鍮??대┰蹂대뱶 ?ш퀬瑜??먯쿇 李⑤떒?⑸땲??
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

        # [3洹???낅Т 怨듭쑀(S: ?쒕씪?대툕) 留덉슫???댁젣 쨌 ?뚯씪 ?낅줈??쨌 諛⑹옣?뷀????ㅼ떆媛??숆린??쨌 ?④린湲?API]
        if path in ("/__work/s-drive", "/api/work/s-drive"):
            self._send_json(plugin_paid_work_sdrive.mount_or_unmount_s_drive(body))
            return

        if path in ("/__work/upload", "/api/work/upload"):
            self._send_json(plugin_paid_work_sdrive.write_uploaded_work_file(body))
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
            if sub_act == "stop":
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

        # [5. ??湲곌린 ?듯빀 ?ㅼ씠?곕툕 ?대┰蹂대뱶 二쇱엯 쨌 0.2珥?吏곹넻 E2EE 而⑦뀓?ㅽ듃 & ?먮낯 誘몃윭留????API]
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

        # [怨좎튂湲?蹂댁“ API ??媛쒕컻?쒕쾭 ?꾩슜?대뜕 湲곕뒫 ?곕が ?닿?]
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
    """?댁옣 ?뚮윭洹몄씤 3醫?ghosti_os, senstalk, aggrofilter) 諛?[蹂듭썝 湲곕줉] Pre-Check ?듯빀 ?먭?吏꾨떒"""
    h = get_unified_health()
    st_sync = plugin_senstalk.handle_post(
        "sync",
        {
            "queue": [
                {"name": "?뚯뒪?멸퀬媛쒪", "channel": "kakao", "msg": "?덈뀞?섏꽭?? ?쇱뒪??5199 ?⑥씪?ы듃 ?듯빀 ?뚯뒪?몄엯?덈떎."},
                {"name": "?뚯뒪?멸퀬媛쒫", "channel": "line", "msg": "??踰덉㎏ 諛쒖넚 ?뚯뒪??硫붿떆吏?낅땲??"},
            ]
        },
    )
    ag_vid = plugin_aggrofilter.extract_video_id("https://youtu.be/dQw4w9WgXcQ?si=test")
    srv3_sample = '<timedtext format="3"><body><p t="1000" d="2000"><s>?덈뀞</s><s> ?섏꽭??/s></p><p t="3500" d="1000">?섏㎏ 以?/p></body></timedtext>'
    fmt1_sample = '<transcript><text start="0.5" dur="1.2">first &amp; line</text></transcript>'
    ag_srv3 = plugin_aggrofilter._parse_timedtext_xml(srv3_sample)
    ag_fmt1 = plugin_aggrofilter._parse_timedtext_xml(fmt1_sample)
    ag_invalid = plugin_aggrofilter.handle_post("v1/extract-subtitles", {"url": "not a youtube link"})
    ag_parser_ok = (
        len(ag_srv3) == 2 and ag_srv3[0]["text"] == "?덈뀞 ?섏꽭?? and ag_srv3[0]["startSec"] == 1.0
        and len(ag_fmt1) == 1 and ag_fmt1[0]["text"] == "first & line"
        and ag_invalid.get("ok") is False
    )
    ag_live: Dict[str, Any] = {"skipped": True, "hint": "--selftest-live 濡??ㅼ젣 ?좏뒠釉?2醫??ㅼ륫"}
    if live:
        live_rows = []
        for v in ("dQw4w9WgXcQ", "jNQXAC9IVRw"):
            r = plugin_aggrofilter.fetch_youtube_captions_via_local_ip(v)
            live_rows.append({"videoId": v, "ok": r.get("ok"), "segmentCount": r.get("segmentCount"), "lang": r.get("selectedLanguage"), "reason": r.get("reason")})
        ag_live = {"skipped": False, "results": live_rows, "allOk": all(x["ok"] and (x["segmentCount"] or 0) > 0 for x in live_rows)}
    ghosti_status = plugin_ghosti_os.handle_request("health")
    restore_precheck = plugin_ghosti_os.handle_request("restore-points-list")
    # ?먭?吏꾨떒?먯꽌???ㅼ젣 ?뚯씪???섎룎由щ뒗 濡ㅻ갚???ㅽ뻾?섏? ?딅뒗??(?좎? ?뚯씪 蹂댄샇)
    rollback_res = {"message": "?먭?吏꾨떒?먯꽌???ㅼ젣 濡ㅻ갚???ㅽ뻾?섏? ?딆뒿?덈떎 (?좎? ?뚯씪 蹂댄샇)"}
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
        return "https://github.com/Han-jinwook/Ghosti/releases/download/z-core-latest/Merlin_Z_Core.zip"
    # window.location.origin + Z_CORE_ZIP_URL ?댁쨷 寃고빀("https://...https://...") ?먮룞 ?뺥솕
    second_https = url.find("https://", 8)
    if second_https > 0:
        url = url[second_https:]
    return url


def _build_secure_ssl_context():
    """PyInstaller ?⑦궎吏??섍꼍?먯꽌 certifi ?몄쬆??踰덈뱾???꾨씫?섏뼱 SSL: CERTIFICATE_VERIFY_FAILED媛
    諛쒖깮?섎뒗 ?꾩긽??諛⑹??섍린 ?꾪빐 certifi.where() 湲곕컲 SSL 而⑦뀓?ㅽ듃瑜??곗꽑 ?앹꽦?⑸땲??"""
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
    """urllib SSL 寃利??ㅽ뙣 ??Windows ?댁옣 curl.exe(OS ?ㅼ씠?곕툕 Schannel TLS)濡??먮룞 ?대갚 ?ㅼ슫濡쒕뱶?⑸땲??"""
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
    """踰꾩쟾 JSON 議고쉶 ??certifi SSL ?곗꽑 ???ㅽ뙣 ??Windows ?댁옣 curl.exe(Schannel TLS)濡??대갚?⑸땲??"""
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
    """?ъ쟾 ?ㅼ슫濡쒕뱶쨌?뺤텞?댁젣쨌--selftest 寃利앹씠 ?꾨즺?섏뼱 利됱떆 1珥?援먯껜 媛?ν븳 ?ㅽ뀒?댁쭠 硫뷀?瑜?諛섑솚?⑸땲??"""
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
    """[?붾㈃ 爰쇱쭚 ?녿뒗 臾댁냼???낅뜲?댄듃 (Pre-stage + 1珥?援먯껜)]
    - 1~4?몄뺨(?щ궡 ?뚯뒪??PC): 5遺?二쇨린 stageOnly=True ?ъ쟾 ?ㅼ슫濡쒕뱶쨌寃利앷퉴吏留??섑뻾(?덈? ?먮룞 ?ш린??湲덉?),
      ???ㅻ뜑 [?봽 ?붿쭊 ?낅뜲?댄듃] ?섎룞 ?대┃(manualClick=True) ?쒖뿉留?1~2珥?利됱떆 援먯껜.
    - 5쨌6?몄뺨 諛??쇰컲 ?몃? ?좎? PC: 1?쒓컙 二쇨린 ?ъ쟾 ?ㅼ슫濡쒕뱶 + 3遺??좏쑕 ??1珥?臾댁냼???먮룞 援먯껜."""
    global _SELF_UPDATE_IN_PROGRESS, _MANUAL_HANDOVER_REQUESTED
    data = body or {}
    target_version = str(data.get("targetVersion") or "").strip()
    download_url = _normalize_self_update_download_url(
        str(data.get("downloadUrl") or "https://github.com/Han-jinwook/Ghosti/releases/download/z-core-latest/Merlin_Z_Core.zip")
    )

    # [?묓릟 ?ㅼ슫洹몃젅?대뱶 ?먯궡 猷⑦봽 ?먯쿇 李⑤떒]: targetVersion???녾굅???꾩옱 ?ㅽ뻾 以묒씤 CORE_VERSION蹂대떎 ?꾧꺽???믪? ?딆쑝硫??덈? 醫낅즺쨌援먯껜?섏? ?딆쓬!
    if not target_version or not _is_remote_version_newer(target_version, CORE_VERSION):
        return {
            "ok": True,
            "status": "ALREADY_UP_TO_DATE",
            "version": CORE_VERSION,
        }

    # [?먭꺽 ?ㅽ뀒?댁쭠 諛고룷 以??곹샇 諛곗젣]: SSH 臾댁쨷??諛고룷(staging.zip / staging.exe 議댁옱 & 180珥??대궡) 以묒씠硫??먭??낅뜲?댄듃 ?묐낫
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

    # PyInstaller ?⑥씪 ?ㅽ뻾?뚯씪(.exe)濡??ㅽ뻾 以묒씪 ?뚮쭔 諛붿씠?덈━ ?먭? 援먯껜 ?섑뻾
    # (媛쒕컻??Python ?ㅽ겕由쏀듃濡??ㅽ뻾 以묒씠?붾씪???곴뎄 ?ㅼ튂 寃쎈줈 %LOCALAPPDATA%\Programs\MerlinFamily\Merlin_Z_Core_Setup.exe 媛 議댁옱?섎㈃
    #  ?ㅼ쑀?? ?숈씪?섍쾶 ?대떦 ?곴뎄 ?ㅼ튂 ?대뜑瑜?GitHub Releases ?⑦궎吏濡?援먯껜?섍퀬 .exe 紐⑤뱶濡??ш린?숉빀?덈떎!)
    is_frozen_exe = bool(getattr(sys, "frozen", False))
    fallback_installed_exe = Path(os.path.expandvars(r"%LOCALAPPDATA%\Programs\MerlinFamily\Merlin_Z_Core_Setup.exe"))
    if not is_frozen_exe and not fallback_installed_exe.exists():
        return {
            "ok": True,
            "status": "DEV_SCRIPT_MODE_SKIPPED",
            "version": CORE_VERSION,
            "message": "媛쒕컻??Python ?ㅽ겕由쏀듃 紐⑤뱶?먯꽌??諛붿씠?덈━ ?먭? 援먯껜瑜?嫄대꼫?곷땲??",
        }

    stage_only = bool(data.get("stageOnly") or data.get("prestageOnly"))
    # [1~4?몄뺨 ?먮룞 ?ш린??100% 李⑤떒 媛??:
    # ?뚯뒪??PC(1~4?몄뺨)?먯꽌??manualClick=True(?ㅻ뜑 踰꾪듉 ?섎룞 ?대┃)媛 ?꾨땶 紐⑤뱺 ?먮룞 ?몄텧??stageOnly=True濡?媛뺤젣 寃⑺븯?⑸땲??
    if _is_tester_manual_update_machine() and not manual_click:
        stage_only = True
    _MANUAL_HANDOVER_REQUESTED = bool(manual_click)

    # ?대? target_version ?댁긽???ъ쟾 ?ㅽ뀒?댁쭠 ?꾨즺?섏뼱 ?덇퀬 stage_only ?붿껌?대㈃ 以묐났 ?ㅼ슫濡쒕뱶 ?놁씠 利됱떆 諛섑솚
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

            # [?ъ쟾 ?ㅽ뀒?댁쭠 ?ъ궗??(1~2珥?利됱떆 援먯껜)]:
            # ?대? ?ㅼ슫濡쒕뱶쨌?뺤텞?댁젣쨌--selftest源뚯? 留덉튇 理쒖떊 踰꾩쟾??staging???덉쑝硫??ㅼ슫濡쒕뱶瑜?嫄대꼫?곷땲??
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
                                        chunk = resp.read(262144)  # 256KB ?ㅽ듃由щ컢 泥?겕 湲곕줉 (RAM 71MB ?쇳겕 ?쒓굅)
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

                # [臾댄븳 ?먯궡 猷⑦봽 諛⑹뼱 1]: 援ы삎 ?⑥씪 exe 紐⑤뱶?????숈씪 諛붿씠?몃㈃ 利됱떆 以묐떒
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

                # [臾댄븳 ?먯궡 & 源⑥쭊 諛붿씠?덈━ 諛⑹뼱 2]: 援먯껜 ??extracted_exe --selftest瑜??ㅽ뻾?섏뿬
                # 1) NameError ???щ옒???놁씠 ?뺤긽 ?ㅽ뻾?섎뒗吏 ?뺤씤?섍퀬,
                # 2) CDN 罹먯떆濡?援щ쾭??ZIP???대젮?붿쓣 ???ㅼ슫洹몃젅?대뱶?섏? ?딅룄濡??ㅼ젣 ?댁옣 踰꾩쟾???꾩옱 踰꾩쟾蹂대떎 ?믪쓣 ?뚮쭔 援먯껜 ?덉슜!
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

                # ?ъ쟾 ?ㅽ뀒?댁쭠 硫뷀? ???(1~4?몄뺨 ?섎룞 ?대┃ ???ㅼ슫濡쒕뱶쨌寃利??앸왂?섍퀬 1~2珥?利됱떆 援먯껜)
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

            # [1~4?몄뺨 ?ъ쟾 ?ㅼ슫濡쒕뱶(Pre-stage) ?꾩슜 醫낅즺 吏??:
            # ZIP ?ㅼ슫濡쒕뱶쨌?뺤텞?댁젣쨌--selftest 寃利앷퉴吏留?留덉튂怨??덈? ?ㅼ뒪濡??ш린?숉븯吏 ?딆뒿?덈떎.
            # ?? ?ㅼ슫濡쒕뱶 吏꾪뻾 以??ъ슜?먭? ?ㅻ뜑 ?섎룞 ?낅뜲?댄듃 踰꾪듉???뚮윭 _MANUAL_HANDOVER_REQUESTED媛 ?밴꺽?섎㈃ 利됱떆 援먯껜濡?吏곹뻾?⑸땲??
            if stage_only and not _MANUAL_HANDOVER_REQUESTED:
                _self_update_diag_log(f"PRESTAGE_READY_WAIT_MANUAL version={extracted_ver}")
                _SELF_UPDATE_IN_PROGRESS = False
                return

            # [?ㅼ쑀? PC (5쨌6?몄뺨 諛??몃? ?좎?) ?좏쑕 媛먯? 臾댁냼??援먯껜 寃뚯씠??:
            # 71MB ?ㅼ슫濡쒕뱶쨌寃利앹쓣 諛깃렇?쇱슫?쒖뿉??誘몃━ ?앸궡?????ㅻ낫?쑣룸쭏?곗뒪 臾댁엯??湲곕낯 3遺? 諛?
            # 理쒓렐 30珥????묒뾽 ?놁쓬???뺤씤???좏쑕 ?쒖젏?먮쭔 1珥?臾댁냼??援먯껜瑜??ㅽ뻾?⑸땲??
            if wait_for_idle and not _MANUAL_HANDOVER_REQUESTED:
                _self_update_diag_log(
                    f"IDLE_WAIT_BEGIN target={extracted_ver} min_idle_sec={min_idle_sec:.0f}"
                )
                idle_wait_started = time.monotonic()
                while True:
                    idle_s = _get_user_idle_seconds()
                    busy = _is_zcore_busy_with_user_activity(30.0)
                    if idle_s >= min_idle_sec and not busy:
                        _self_update_diag_log(
                            f"IDLE_WAIT_READY idle_sec={idle_s:.1f} waited={time.monotonic() - idle_wait_started:.1f}s"
                        )
                        break
                    time.sleep(5.0)

            try:
                meta_path.unlink(missing_ok=True)
            except Exception:
                pass

            # [Zero-Batch Direct Signed-Exe Handoff]:
            # ?쒕챸 ?녿뒗 ?꾩떆 諛곗튂?뚯씪(updater.bat / cmd.exe / taskkill)? Windows Defender ?ㅽ깘(0 Byte 鍮꾩?)???좊컻?섎?濡??꾩쟾 ?먯??섍퀬,
            # ?뚯씠???대??먯꽌 吏곸젒 Rename-Aside(?먮뒗 援먮? ?쇱씠釉??대뜑 諛곗튂) ??MS 怨듭씤 ?쒕챸????Merlin_Z_Core_Setup.exe --replace 瑜?吏곴껐 ?ㅽ뻾?⑸땲??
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

            # 1?쒖쐞: ?꾩옱 ?대뜑?먯꽌 ?먯옄??Rename-Aside 利됱떆 援먯껜 ?쒕룄 (?ㅽ뙣 ??100% 利됱떆 濡ㅻ갚?섏뿬 .exe 利앸컻 ?먯쿇 李⑤떒!)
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

            # 2?쒖쐞: ?ㅽ뻾 以묒씤 ?꾨줈?몄뒪媛 _internal ?대뜑 ?몃뱾???↔퀬 ?덉뼱 ?대뜑 rename??嫄곕???寃쎌슦,
            # 援먮? ?뺤떇 ?대뜑(MerlinFamily <-> MerlinFamily_live)???쒕챸????諛붿씠?덈━瑜?諛곗튂??利됱떆 湲곕룞?섍퀬
            # 湲곕룞 吏곹썑 援??꾨줈?몄뒪 醫낅즺 ???뺤떇 ?대뜑(MerlinFamily)濡?臾닿꼍???숆린?뷀빀?덈떎.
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
            # ???꾨줈?몄뒪(--replace)瑜??꾩슦湲?吏곸쟾????5199 ?ы듃 ?뚯폆遺??癒쇱? ?レ븘 而ㅻ꼸 醫鍮??ы듃 ?먯쑀瑜??먯쿇 李⑤떒!
            # (二쇱쓽: 硫붿씤 ?ㅻ젅??serve_forever 猷⑦봽媛 _SELF_UPDATE_IN_PROGRESS=True瑜?蹂닿퀬 ?湲고븯誘濡??ㅻ젅?쒓? 議곌린 醫낅즺?섏? ?딆뒿?덈떎.)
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
            # [臾댄뙣 ?덉쟾?μ튂 ???몃뱶?ㅻ쾭 ?ㅽ뙣 ???덈? ?먯궡 湲덉?!]:
            # ???꾨줈?몄뒪媛 :5199???ㅼ젣 ?덉갑?섏? 紐삵뻽?ㅻ㈃ 援??꾨줈?몄뒪媛 os._exit(0)?쇰줈 ?먯궡?섏? ?딄퀬,
            # _SELF_UPDATE_IN_PROGRESS=False濡??꾪솚?섏뿬 硫붿씤 ?ㅻ젅?쒓? :5199 HTTP ?쒕쾭? ?몃젅?대? 利됱떆 ?щ컮?몃뵫??臾댁쨷???앹〈?⑸땲??
            _self_update_diag_log("HANDOVER_FAILED_SELF_RECOVERING_NO_SUICIDE")
            try:
                plugin_ghosti_superpowers.ensure_superpower_daemon_running()
            except Exception as sp_rec_err:
                _self_update_diag_log(f"SUPERPOWER_RECOVER_WARN err={type(sp_rec_err).__name__}: {sp_rec_err}")
            _SELF_UPDATE_IN_PROGRESS = False
        except Exception as fatal_err:
            _self_update_diag_log(f"BG_SWAP_WORKER_FATAL err={type(fatal_err).__name__}: {fatal_err}")
            _SELF_UPDATE_IN_PROGRESS = False

    # daemon=False: 硫붿씤 ?ㅻ젅?쒓? ?뚯폆 close 吏곹썑 醫낅즺?섎뜑?쇰룄 ?먭? ?낅뜲?댄듃 ?뚯빱媛 以묎컙??媛뺤젣 ?덈떒?섏? ?딅룄濡?蹂댁옣!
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
    [Job Object ?꾩쟾 ?덉텧 3以?臾댄뙣 ?몃뱶?ㅻ쾭 + ?ы듃 5199 ?ъ뒪 ?ㅼ륫 寃利?:
    1?쒖쐞(Windows): explorer.exe ?곗뒪?ы넲 COM(IShellWindows -> Document.Application.ShellExecute)?쇰줈
        Task Scheduler(RunLevel Limited) Job Object 諛붽묑 Session 1(Normal Priority)??吏곸젒 湲곕룞?⑸땲??
    2?쒖쐞(Windows): CREATE_BREAKAWAY_FROM_JOB | DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
    3?쒖쐞(Windows): schtasks ?⑤컻 ?ㅽ뻾(MerlinZCoreHandover, /IT ?곗꽑)?쇰줈 ?낅┰ ?몄뀡 湲곕룞
    - 紐⑤뱺 ?④퀎??紐낅졊?는톜c쨌stdout/stderr쨌?덉쇅 ?먮Ц??self_update_diag.log??湲곕줉?섎ŉ,
      ??踰꾩쟾??:5199/__merlin/health???ㅼ젣 ?묐떟???뚮쭔 True瑜?諛섑솚?⑸땲??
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
            # 1?쒖쐞: /IT(Interactive Session 1) ?곗꽑 ?곸슜?쇰줈 ?몃젅???꾩씠肄?媛?쒖꽦 100% 蹂댁옣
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
        # 1?쒖쐞: explorer.exe COM ShellExecute (Job Object ?꾩쟾 諛붽묑, Session 1, Normal Priority, cwd 蹂댁옣)
        if _try_explorer_com_launch():
            used_external_launcher = True
        else:
            # 2?쒖쐞: CREATE_BREAKAWAY_FROM_JOB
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
                # 3?쒖쐞: schtasks /IT ?낅┰ ?몄뀡 湲곕룞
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
    for attempt in range(48):  # 理쒕? 12珥??湲?(PyInstaller onedir ?명뙥 + 紐⑤뱢 濡쒕뱶 異⑸텇 蹂댁옣)
        time.sleep(0.25)
        if proc is not None and proc.poll() is not None and not used_external_launcher:
            _self_update_diag_log(f"SPAWN_2_CHILD_EXITED_EARLY rc={proc.returncode} -> TRY_SCHTASKS")
            if _try_schtasks_launch():
                used_schtasks = True
                used_external_launcher = True
                proc = None
        if attempt == 16 and used_external_launcher and not used_schtasks:
            # explorer.exe COM ?몄텧 ??4珥?寃쎄낵?먮룄 :5199 ?묐떟???놁쑝硫?schtasks /IT 諛깆뾽 諛쒖궗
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
    """?щ궡 ?섎룞 ?낅뜲?댄듃 ???PC(1~5?몄뺨)?몄? ?먮퀎?⑸땲?? (硫由곕떂 ?뺤젙)
    - 1~5?몄뺨: 5遺?二쇨린 ?ъ쟾 ?ㅼ슫濡쒕뱶(stageOnly=True)留??섑뻾, ?먮룞 ?ш린??100% 湲덉? (???ㅻ뜑 踰꾪듉 ?섎룞 ?대┃ ??1~2珥?援먯껜).
    - 6?몄뺨(OFFICE-MERLINCO / merlincode) 諛??쇰컲 ?몃? ?ㅼ쑀? PC: False (1?쒓컙 二쇨린 ?ъ쟾 ?ㅼ슫濡쒕뱶 + 3遺??좏쑕 ??1珥?臾댁냼??援먯껜).
    """
    try:
        comp = (os.environ.get("COMPUTERNAME") or "").strip().upper()
        user = (os.environ.get("USERNAME") or "").strip().lower()
        if comp in ("OFFICE-MERLINCO",) or user == "merlincode":
            return False
        if comp in (
            "DESKTOP-TRRSPRP",  # 1?몄뺨
            "DESKTOP-F8LTVPR",  # 2?몄뺨
            "DESKTOP-IEJJ5OL",  # 3?몄뺨
            "DESKTOP-BPS5LKU",  # 4?몄뺨
            "HOME-MERLIN",      # 5?몄뺨 (吏?硫由?PC)
        ):
            return True
        if user == "wd" and (Path(r"D:\Ghosti").is_dir() or Path(r"D:\Secretary").is_dir()):
            return True
    except Exception:
        pass
    return False


def _is_internal_dev_or_qa_machine() -> bool:
    """?щ궡 媛쒕컻쨌QA PC(1~6?몄뺨) ?먮퀎 (?섏쐞 ?명솚??."""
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
    """[?곸떆 60珥?二쇨린 硫붾え由?RAM) ?뚯튂????3?멸린 4.93GB 怨쇱젏???먯쿇 諛⑹?]
    - WorkingSet / PrivateUsage媛 600MB瑜??섏쑝硫?利됱떆 ??⑸웾 ?몃찓紐⑤━ 罹먯떆(?묐떟쨌?ㅼ틪쨌OCR)瑜?
      ?덉쟾 ?댁젣?섍퀬 ???몃? gc.collect() + SetProcessWorkingSetSize(-1, -1)???ㅽ뻾?⑸땲??
    - 300MB ?댁긽?대㈃??理쒓렐 3遺꾧컙 API 鍮꾪솢???좏쑕) ?곹깭?대㈃ 寃쎈웾 ?몃┝???섑뻾?⑸땲??"""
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
    """?ㅼ튂???곸＜ Z-肄붿뼱(.exe)媛 ?먭꺽 理쒖떊 踰꾩쟾??二쇨린 媛먯??⑸땲??
    - ?щ궡 ?뚯뒪??PC (1~4?몄뺨): 5遺?300珥? 二쇨린 ?ъ쟾 ?ㅼ슫濡쒕뱶쨌--selftest 寃利앷퉴吏留?stageOnly=True), ?덈? ?먮룞 ?ш린??湲덉?.
    - 5쨌6?몄뺨 諛??쇰컲 ?몃? ?ㅼ쑀? PC: 1?쒓컙(3600珥? 二쇨린 ?ъ쟾 ?ㅼ슫濡쒕뱶 + 3遺??좏쑕 ??1珥?臾댁냼???먮룞 援먯껜.
    """
    if not getattr(sys, "frozen", False):
        return

    def _poll_loop() -> None:
        is_tester_manual = _is_tester_manual_update_machine()
        poll_interval_sec = 300.0 if is_tester_manual else 3600.0
        time.sleep(15.0)
        gh_zip_url = "https://github.com/Han-jinwook/Ghosti/releases/download/z-core-latest/Merlin_Z_Core.zip"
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
    """?먭린 ?먯떊 諛?PyInstaller onefile 遺紐?遺?몄뒪?몃옒??PID 泥댁씤??蹂댄샇 紐⑸줉?쇰줈 ?섏쭛?⑸땲??"""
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
    """???PID? 洹?紐⑤뱺 ?먯떇 ?꾨줈?몄뒪 ?몃━瑜?醫낅즺?섍퀬 ?꾩쟾???щ씪吏??뚭퉴吏 理쒕? timeout_sec ?湲고빀?덈떎.
    (?덈? ?먯튃: SenseTalk_Engine.exe ??蹂꾨룄 遺꾨━ ?댁쁺?대?濡??덈? 嫄대뱶由ъ? ?딆뒿?덈떎.)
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
                # ?먯떇 ?꾨줈?몄뒪 ?몃━源뚯? 紐⑤몢 ?섏쭛 (protected_pids???랁븳 ??援먯껜 ?꾨줈?몄뒪???꾧꺽??蹂댄샇!)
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
    """[湲곕룞 吏곹썑 諛깃렇?쇱슫??1???ㅽ뻾 ???쇰컲?붾맂 援щ쾭?꽷룻? 寃쎈줈 Z-肄붿뼱 ?붿옱 ?먮룞 ?뺣━ SSOT (?섎뱶肄붾뵫 紐⑸줉 0嫄?]
    1) ?꾨줈?몄뒪 ?⑥씪?? ?꾩옱 ?ㅽ뻾 以묒씤 ?뺤떇 Z-肄붿뼱(protected PID ?몃━ 諛??뺤떇 寃쎈줈)瑜??쒖쇅?섍퀬,
       ?ㅻⅨ 寃쎈줈(Downloads ?꾩떆?대뜑, 援щ쾭???대뜑 ???먯꽌 ?ㅽ뻾 以묒씤 紐⑤뱺 ?댁쟾 踰꾩쟾 Z-肄붿뼱/蹂댁“ ?곕が ?꾨줈?몄뒪瑜?醫낅즺?⑸땲??
       (?? 蹂꾨룄 遺꾨━ ?댁쁺 以묒씤 SenseTalk_Engine.exe??蹂댄샇)
    2) ?ㅼ튂쨌?낅뜲?댄듃 ?대뜑 援щ쾭??諛깆뾽쨌?꾩떆 ?붿옱 ?먮룞 泥?냼: ??踰꾩쟾???뺤긽 湲곕룞??吏곹썑?대?濡?
       ?뺤떇 ?ㅼ튂 ?대뜑(%LOCALAPPDATA%\\Programs\\MerlinFamily)? ?꾩떆 ?낅뜲?댄듃 ?대뜑(%TEMP%\\merlin_zcore_silent_update)??
       ?⑥븘 ?덈뒗 ?댁쟾 踰꾩쟾 諛깆뾽(_bak_dir), ?ㅽ뀒?댁쭠(_staging_dir, *.staging.*), 援먯껜??援щ쾭???뚯씪(*.zombie_*, *.old.*, *.bak.*)??
       踰꾩쟾쨌?대쫫 遺덈Ц?섍퀬 ?쇨큵 ?뺣━?⑸땲??
    3) ?먮룞?ㅽ뻾(HKCU Run 쨌 Startup ?대뜑) ?⑥씪 SSOT ?좎?: ?뺤떇 寃쎈줈(%LOCALAPPDATA%\\Programs\\MerlinFamily\\Merlin_Z_Core_Setup.exe)媛
       ?꾨땶 ?ㅻⅨ 寃쎈줈??Z-肄붿뼱??援ы삎 ?ㅽ겕由쏀듃瑜?媛由ы궎???먮룞?ㅽ뻾 ??ぉ???쇰컲??洹쒖튃?쇰줈 ?뺣━?⑸땲??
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
                # ?뺤떇 ?ㅼ튂 寃쎈줈(?먮뒗 ?꾩옱 ?쒖꽦 援먮? ?대뜑)媛 ?꾨땶 ? 寃쎈줈?먯꽌 ?ㅽ뻾 以묒씤 ?댁쟾/以묐났 Merlin_Z_Core ?먮뒗 ?낅┰ seq_paste_daemon ?뺣━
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

    # 2) ?뺤떇 ?ㅼ튂 ?대뜑 臾닿껐??蹂듦뎄 諛??댁쟾 踰꾩쟾 ?붿옱(_bak_dir, _staging_dir, _internal.staging, *.zombie_*, *.tmp) 臾닿꼍??泥?냼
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

        # 援먮? ?대뜑(MerlinFamily_live)?먯꽌 湲곕룞?섏뿀嫄곕굹 ?뺤떇 ?대뜑(MerlinFamily)??exe媛 鍮꾩뼱 ?덈뒗 寃쎌슦,
        # 援??꾨줈?몄뒪 醫낅즺 吏곹썑 INSTALL_SYNC_LOCK 蹂댄샇 ?섏뿉 ?뺤떇 ?대뜑(MerlinFamily)瑜?癒쇱? ?꾩쟾 ?숆린?붋룸났援ы빀?덈떎!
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
                # 留뚯씪 ?댁쟾 ?μ븷濡??뺤떇 exe媛 鍮꾩뼱 ?덇퀬 .zombie_*.tmp留??⑥븘 ?덈떎硫???젣 ???먮났 ?쒕룄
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

        # 2-A) %LOCALAPPDATA%\Programs ??踰꾨젮吏???吏?MerlinFamily.old_*, MerlinFamily_v2, MerlinFamily_live ?? ?먮룞 泥좉굅
        # ?슚 ?덈? ?먯튃: ?뺤떇 ?곴뎄 寃쎈줈(canonical_dir = Programs\MerlinFamily)? ?꾩옱 ?ㅽ뻾 ?대뜑(active_exe_dir)???덈? 泥좉굅 ??곸뿉 ?ｌ? ?딆쓬!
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

        # 2-B) %LOCALAPPDATA%\Merlin ?곗씠???대뜑 ?꾩뿭 ?ㅽ궎留???援щ쾭???먭린 ?뚯씪/?꾩떆 李뚭볼湲??먮룞 泥?냼 (?곴뎄 ?꾩쟻 ?먯쿇 李⑤떒)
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
                "?낅Т怨듭쑀?대뜑_s",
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
                "work_sdrive_config.json",
                "external_drive_policies.json",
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

    # 3) ?먮룞?ㅽ뻾(HKCU Run 諛??쒖옉?꾨줈洹몃옩 ?대뜑) ?쇰컲???뺣━ ???뺤떇 MerlinZCoreDaemon ??援ы삎/? 寃쎈줈 ??ぉ ?먮룞 ?쒓굅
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
    """?ы듃(湲곕낯 5199)瑜??먯쑀 以묒씤 援щ쾭??Z-肄붿뼱 諛?怨좎븘 ?먯떇 ?꾨줈?몄뒪 ?몃━瑜?100% ?뺣━?섍퀬 ?ы듃瑜??멸퀎諛쏆뒿?덈떎."""
    killed_pids: list[int] = []
    my_pid = os.getpid()
    protected_pids = _collect_protected_self_pids()

    # Fast-path: 媛뺤젣 援먯껜(--replace)媛 ?꾨땲怨??ы듃媛 ?대? 鍮꾩뼱 ?덈떎硫?1ms 留뚯뿉 利됱떆 諛섑솚!
    # (--replace ?쒖뿉???ы듃媛 鍮꾩뼱 ?덈뜑?쇰룄 怨좎븘 ?먯떇(--seq-paste-daemon, --ppocr-worker) ?꾩닔 泥?냼瑜??섑뻾?⑸땲??)
    if not force_replace:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                if sys.platform == "win32" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                    s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
                s.bind(("127.0.0.1", port))
            return []
        except OSError:
            pass

    # 0) ?대? ?숈씪 踰꾩쟾??Z-肄붿뼱媛 ?뺤긽 ?ㅽ뻾 以묒씠怨?媛뺤젣 援먯껜(--replace)媛 ?꾨땲?쇰㈃ 以묐났 ?ㅽ뻾 諛⑹?瑜??꾪빐 利됱떆 醫낅즺!
    if not force_replace:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/__merlin/health", timeout=0.6) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
                if data.get("ok") and data.get("version") == CORE_VERSION and not _SELF_UPDATE_IN_PROGRESS:
                    os._exit(0)
        except Exception:
            pass

    # 1) ?곗븘??醫낅즺 ?붿껌 ?쒕룄 (?댁쟾 ?꾨줈?몄뒪媛 ?ㅼ뒪濡?Shell_NotifyIcon(NIM_DELETE)濡??몃젅???꾩씠肄섏쓣 吏?곌퀬 醫낅즺?섎룄濡??좊룄)
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/__merlin/shutdown", timeout=0.6) as _:
            pass
        time.sleep(0.35)
    except Exception:
        pass

    # 2) ?ы듃 ?먯쑀 PID + (--replace ?? 湲곗〈 Merlin_Z_Core_Setup.exe 諛?怨좎븘 ?먯떇(--seq-paste-daemon, --ppocr-worker) ?꾩닔 ?섏쭛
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

    # 3) ?ы듃媛 ?꾩쟾???由??뚭퉴吏 理쒕? 2.5珥??湲?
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
    """?덈룄???쒓퀎 ???쒖뒪???몃젅?댁뿉 洹?좉컳???꾩씠肄섏쓣 ?쒖떆?섍퀬 ?고겢由??대┃ [醫낅즺] 硫붾돱瑜??쒓났?⑸땲??"""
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
                        f"[?ㅽ뻾 以? 洹?좉컳??硫由?Z-肄붿뼱 v{CORE_VERSION} (?ы듃 {port})",
                    )
                    win32gui.AppendMenu(menu, win32con.MF_SEPARATOR, 0, "")
                    win32gui.AppendMenu(
                        menu,
                        win32con.MF_STRING,
                        1003,
                        "?룱 ??됀룰껐??蹂댁븞?꾨줈洹몃옩 利됱떆 源⑥슦湲?,
                    )
                    win32gui.AppendMenu(
                        menu,
                        win32con.MF_STRING,
                        1004,
                        "?⑼툘 ??됀룸낫?덊봽濡쒓렇???꾨? ?먮옒 ?ㅼ젙?쇰줈 蹂듦뎄",
                    )
                    win32gui.AppendMenu(menu, win32con.MF_SEPARATOR, 0, "")
                    win32gui.AppendMenu(
                        menu,
                        win32con.MF_STRING,
                        1002,
                        "[醫낅즺] 硫由?Z-肄붿뼱 ?앸궡湲?(Exit)",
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
                                    f"?좎옄??蹂댁븞 ?꾨줈洹몃옩 {wcnt}媛쒕? 利됱떆 源⑥썱?듬땲?? ?붾㈃???ㅼ튂 ?덈궡媛 蹂댁씠硫?F5(?덈줈怨좎묠)瑜??뚮윭二쇱꽭??"
                                    if wcnt > 0
                                    else "?꾩옱 ?좎옄怨??덈뒗 ??됀룰껐??蹂댁븞 ?쒕퉬?ㅺ? ?놁뒿?덈떎 (紐⑤몢 ?뺤긽 ?湲?以?."
                                )
                                _push_tray_balloon("?뫛 洹?좉컳????됀룰껐??紐⑤뱶 湲곗긽 ?꾨즺", msg_txt)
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
                                    or "紐⑤뱺 ??됀룸낫???쒕퉬?ㅻ? ?먮옒 ?먮룞?ㅽ뻾 ?ㅼ젙?쇰줈 蹂듦뎄?덉뒿?덈떎."
                                )
                                _push_tray_balloon("?⑼툘 ??됀룸낫?덊봽濡쒓렇???먯긽蹂듦뎄 ?꾨즺", msg_txt)
                            except Exception:
                                pass
                        threading.Thread(target=_restore_from_tray, daemon=True).start()
                    elif cmd == 1002:
                        # [?몃젅??醫낅즺 ??5199 而ㅻ꼸 醫鍮꽷텰LOSE_WAIT ?곴뎄 ?먯쑀 ?먯쿇 李⑤떒]:
                        # 1) HTTP 由ъ뒪???뚯폆(5199) 利됱떆 shutdown/close 諛섎궔
                        # 2) ?⑥씪 ?몄뒪?댁뒪 Mutex ?몃뱾 利됱떆 ?댁젣
                        # 3) ?먯떇 ?뚯빱(--seq-paste-daemon, --ppocr-worker) ?뺣━ ???몃젅???꾩씠肄???젣쨌醫낅즺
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

            tip = f"洹?좉컳??硫由?Z-肄붿뼱 v{CORE_VERSION} (?ы듃 {port} ?ㅽ뻾 以?- ?대┃ ??醫낅즺 硫붾돱)"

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
                        str(title_txt or "?뫛 洹?좉컳??硫由?Z-肄붿뼱")[:60],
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
                    f"援щ쾭??PID {replaced_pids})???먮룞 醫낅즺?섍퀬 理쒖떊 v{CORE_VERSION} ?붿쭊?쇰줈 援먯껜?섏뿀?듬땲??"
                    if replaced_pids
                    else f"?쒓퀎 ???몃젅???꾩씠肄섏뿉???몄젣??醫낅즺?????덉뒿?덈떎. (?ы듃 {port})"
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
                    f"洹?좉컳??硫由?Z-肄붿뼱 v{CORE_VERSION} ?ㅽ뻾 ?꾨즺",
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
    # 0-A) ?⑦궎吏뺣맂 ?⑥씪 Z-肄붿뼱(.exe)?먯꽌 珥덈뒫??洹?좏샇異?Ctrl+0 / Ctrl+?고겢由? ?곕が ?쒕툕?꾨줈?몄뒪 吏곸젒 援щ룞
    if "--seq-paste-daemon" in raw_argv:
        sys.argv = [sys.argv[0]] + [a for a in raw_argv if a != "--seq-paste-daemon"]
        import seq_paste_daemon

        seq_paste_daemon.main()
        return

    # 0-B) ?붾툝?대┃쨌?먯깋湲??고겢由??뺤텞 ?湲?臾띔린 諛?沅뚰븳 ?ы띁 ?⑤컻??CLI 怨좎냽 ?ㅽ뻾 (?ы듃 諛붿씤?㈑룸??띿뒪 媛꾩꽠 0%)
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

    # 0-C) ?먯깋湲??대뜑/?뚯씪 ?닿린 諛??몘 理쒖긽???붿궡???ㅻ쾭?덉씠 ?꾩슜 遺꾨━ ?뚯빱 (Tcl/Tk 硫?곗뒪?덈뱶 異⑸룎 0%, 裕ㅽ뀓??媛꾩꽠 0%)
    if "--gui-task-runner" in raw_argv or "gui-task-runner" in raw_argv:
        import merlin_z_core_os

        merlin_z_core_os.run_gui_task_runner()
        return

    parser = argparse.ArgumentParser(description="Merlin_Z_Core Unified PC Daemon (Port 5199)")
    parser.add_argument("--selftest", action="store_true", help="?댁옣 ?뚰봽?몄썾???뚮윭洹몄씤 3醫??듯빀 ?먭?吏꾨떒")
    parser.add_argument("--selftest-live", action="store_true", help="?먭?吏꾨떒 + ?ㅼ젣 ?좏뒠釉?4醫??먮쭑 ?ㅼ륫(?ㅽ듃?뚰겕 ?꾩슂)")
    parser.add_argument("--plugin", type=str, default="", help="?⑤컻 ?ㅽ뻾???댁옣 ?뚮윭洹몄씤紐?(ghosti|senstalk|aggrofilter)")
    parser.add_argument("--action", type=str, default="health", help="?뚮윭洹몄씤 ?≪뀡紐?)
    parser.add_argument("--payload", type=str, default="{}", help="JSON ?섏씠濡쒕뱶 臾몄옄??)
    parser.add_argument("--port", type=int, default=STANDARD_PORT, help="?⑥씪 ?쒖? ?ы듃 (湲곕낯 5199)")
    parser.add_argument("--enable-autostart", action="store_true", help="?덈룄???쒖옉 ???먮룞?ㅽ뻾 ?깅줉")
    parser.add_argument("--replace", action="store_true", help="?먭? ?낅뜲?댄듃 ??湲곗〈 ?꾨줈?몄뒪瑜?媛뺤젣 援먯껜?????ъ슜")
    parser.add_argument("--from-protocol", type=str, default="", help="merlinzcore:// 而ㅼ뒪? ?꾨줈?좎퐳 湲곕룞 ?몄옄")
    args, _unknown = parser.parse_known_args()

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

    # Windows Named Mutex 湲곕컲 ?⑥씪 ?몄뒪?댁뒪 蹂댁옣
    # 1) ?쇰컲 湲곕룞(not --replace): ?대? ?ㅽ뻾 以묒씤 ?몄뒪?댁뒪媛 ?덉쑝硫?利됱떆 醫낅즺
    _single_mutex = None
    _mutex_name = f"Local\\Merlin_Z_Core_{args.port}_SingleInstance"
    if os.name == "nt" and not args.replace:
        try:
            import ctypes as _ct

            _k32 = _ct.windll.kernel32
            _single_mutex = _k32.CreateMutexW(None, True, _mutex_name)
            if _k32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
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

    # 2) --replace 湲곕룞 ?쒖뿉??湲곗〈 ?몃━ 醫낅즺 吏곹썑 ?⑥씪 ?몄뒪?댁뒪 Mutex瑜?諛섎뱶???뺣낫?섏뿬 ?꾩냽 ?댁쨷 湲곕룞 ?먯쿇 李⑤떒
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

            # [64鍮꾪듃 ctypes ?몃뱾 ?덈떒 踰꾧렇 洹쇰낯 ?섏젙 ??Task Scheduler prio=7(BelowNormal+LowMem+LowIO) ?꾩쟾 ?덉텧]:
            # argtypes/restype 誘몄?????GetCurrentProcess()(-1)媛 32鍮꾪듃 int濡??섎젮 SetPriorityClass媛 ERROR_INVALID_HANDLE(6)濡?
            # 100% ?ㅽ뙣?섍퀬 BelowNormal + Low Memory(WorkingSet 0~6MB ?ㅼ솑?꾩썐) + Low I/O ?곹깭濡?湲곗븘?섎뜕 ?먯씤??洹쇰낯 ?쒓굅?⑸땲??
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

    # [5199 CLOSE_WAIT ?곸껜쨌/health 癒뱁넻 洹쇰낯 泥섎갑 ??4?멸린 py-spy ?ㅼ륫]:
    # ?붿뒪???ㅼ틪 ?ㅻ젅???щ윭 媛쒓? GIL??5ms??踰덇컝???먯쑀?섎㈃(GIL Convoy) accept ?ㅻ젅?쒓? ?곌껐 1嫄??섎씫???섎갚 ms瑜?湲곕떎??
    # 諛깅줈洹?128)媛 媛??李④퀬 ?щ＼???ш린???곌껐??CLOSE_WAIT濡??볦엯?덈떎. ?ㅼ쐞移?媛꾧꺽??1ms濡???떠 I/O ?묐떟 ?ㅻ젅???湲곕? 1/5濡??⑥텞?⑸땲??
    try:
        sys.setswitchinterval(0.001)
    except Exception:
        pass

    # 1) ?ы듃 5199 HTTP ?쒕쾭瑜?媛??癒쇱? 利됱떆 諛붿씤?⑺븯???뱀빋??'?ㅽ뻾?덉뼱??(利됱떆 ?뺤씤)' ?ъ뒪泥댄겕媛 0.1珥?留뚯뿉 ?깃났?섍쾶 蹂댁옣
    global _ACTIVE_HTTP_SERVER
    srv = ReusableThreadingHTTPServer(("127.0.0.1", args.port), MerlinUnifiedHTTPHandler)
    _ACTIVE_HTTP_SERVER = srv

    # 2) ?몃젅???꾩씠肄?諛?遺媛 ?곕が(Ctrl+0 珥덈뒫?? 諛뷀깢?붾㈃ ??꾨㉧??? 諛깃렇?쇱슫???ㅻ젅?쒖뿉??鍮꾨룞湲곕줈 湲곕룞 (HTTP 諛붿씤??釉붾줈???먯쿇 李⑤떒)
    start_win32_tray_icon(args.port, replaced_pids=replaced_pids)

    def _start_auxiliary_watchers() -> None:
        # [吏꾩쭨 0?쒖쐞 0.1珥?利됱떆 湲곕룞]: 洹?좎갹 ?곕が(51988, In-Process)??_self_purge_legacy_conflicts(10珥?WMI ?ㅼ틪)蹂대떎
        # 媛??癒쇱? 0.1珥?留뚯뿉 湲곕룞?섏뿬 Z-肄붿뼱 ?ㅽ뻾 吏곹썑 泥?Ctrl+0 / Ctrl+?고겢由??湲곗떆媛꾩쓣 0珥덈?濡??⑥텞!
        try:
            plugin_ghosti_superpowers.ensure_superpower_daemon_running()
            plugin_ghosti_superpowers.start_superpower_daemon_watchdog(lambda: _SELF_UPDATE_IN_PROGRESS)
        except Exception:
            pass
        # ??釉뚮씪?곗?瑜??댁? ?딄퀬 Ctrl+0留??뚮윭??G: 媛???쒕씪?대툕 怨듭쑀 諛붾줈媛湲??대뜑源뚯? ?먮룞 ?섏쭛쨌?붿뒪??怨듭쑀?섎룄濡?湲곕룞 吏곹썑 ?덉빟
        try:
            plugin_ghosti_os._start_bg_full_drive_scan_once()
        except Exception:
            pass
        if getattr(sys, "frozen", False):
            try:
                w32.ensure_persistent_frozen_install()
            except Exception:
                pass
        # [援ы삎 李뚭볼湲??먮룞 ?숈껌]: 援ы삎 seq_paste_daemon.py 諛?以묐났 ?묒뾽 ?ㅼ?以꾨윭 ?뺣━ (SenseTalk_Engine.exe ?쒖쇅)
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
        # ?먭? ?낅뜲?댄듃 ?몃뱶?ㅻ쾭 吏꾪뻾 以묒뿉??硫붿씤 ?ㅻ젅?쒓? ?덈? 癒쇱? 醫낅즺?섏? ?딄퀬 ?湲고빀?덈떎!
        while _SELF_UPDATE_IN_PROGRESS:
            time.sleep(0.2)
        # ?몃뱶?ㅻ쾭媛 ?ㅽ뙣??援??꾨줈?몄뒪媛 ?앹〈 蹂듦뎄?섍린濡?寃곗젙??寃쎌슦 :5199 ?뚯폆쨌?몃젅??利됱떆 ?щ컮?몃뵫!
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
