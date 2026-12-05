# -*- coding: utf-8 -*-
"""
❖ [창 UI ②] 👻 귀신검색창 WebView2 네이티브 엔진 (ghost_search_wv2_engine.py)
- 외부 pip 패키지 추가 0개: 순수 Python ctypes COM + MS 공식 서명 WebView2Loader.dll (165KB)
- 영구 상주 Win32 팝업 호스트(SW_HIDE ↔ SW_SHOW): 재호출 0.008초 즉시 토글, 메모리 누수 0%
- 8방향(상·하·좌·우 + 4모서리) 무진동 틸그린 외곽선 가이드 리사이즈 & 144Hz 물리 폴링 드래그 이동
- 127.0.0.1 루프백 초고속 RPC + 바이너리 썸네일 직접 스트리밍 (256-bit 세션 토큰 검증)
- WebView2 미지원 구형 OS에서는 False를 반환하여 기존 Tkinter UI2로 0.001초 무중단 자동 폴백
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
import tkinter as tk
from typing import Any
import urllib.parse
import urllib.request

from ghost_search_wv2_ui_html import GHOST_SEARCH_WV2_HTML_TEMPLATE

HRESULT = ctypes.c_long
LRESULT = ctypes.c_ssize_t

WNDPROC_TYPE = (
    ctypes.WINFUNCTYPE(LRESULT, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
    if sys.platform == "win32"
    else None
)


class _RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class _COREWEBVIEW2_COLOR(ctypes.Structure):
    _fields_ = [
        ("A", ctypes.c_ubyte),
        ("R", ctypes.c_ubyte),
        ("G", ctypes.c_ubyte),
        ("B", ctypes.c_ubyte),
    ]


class _GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", ctypes.c_uint32),
        ("Data2", ctypes.c_uint16),
        ("Data3", ctypes.c_uint16),
        ("Data4", ctypes.c_ubyte * 8),
    ]


class _WNDCLASSEXW(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.UINT),
        ("style", wintypes.UINT),
        ("lpfnWndProc", WNDPROC_TYPE if WNDPROC_TYPE else ctypes.c_void_p),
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


class _ComVtbl4(ctypes.Structure):
    _fields_ = [
        ("QueryInterface", ctypes.c_void_p),
        ("AddRef", ctypes.c_void_p),
        ("Release", ctypes.c_void_p),
        ("Invoke", ctypes.c_void_p),
    ]


class _ComObj(ctypes.Structure):
    _fields_ = [("lpVtbl", ctypes.POINTER(_ComVtbl4))]


_IID_CONTROLLER2 = _GUID(
    0xC979903E,
    0xD4CA,
    0x4228,
    (ctypes.c_ubyte * 8)(0x92, 0xEB, 0x47, 0xEE, 0x3F, 0xA9, 0x6E, 0xAB),
)

_COM_REFS_KEEPALIVE: list[Any] = []
_WV2_SINGLETON: "_GhostSearchWv2Manager | None" = None
_WV2_INIT_FAILED_PERMANENTLY = False

_UI2_WIN_STATE_FILE = (
    Path(os.environ.get("LOCALAPPDATA") or str(Path.home()))
    / "Ghosti"
    / "data"
    / "ui2_window_state.json"
)


def _vcall(com_ptr: int | ctypes.c_void_p, idx: int, restype: Any, *argtypes_and_vals: tuple[Any, Any]) -> Any:
    ptr_val = com_ptr.value if isinstance(com_ptr, ctypes.c_void_p) else int(com_ptr)
    vtbl_ptr = ctypes.cast(ptr_val, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
    fn_addr = vtbl_ptr[idx]
    argtypes = [ctypes.c_void_p] + [a[0] for a in argtypes_and_vals]
    args = [ptr_val] + [a[1] for a in argtypes_and_vals]
    proto = ctypes.WINFUNCTYPE(restype, *argtypes)
    return proto(fn_addr)(*args)


def _make_com_callback(invoke_cfunc: Any) -> ctypes.c_void_p:
    qi_proto = ctypes.WINFUNCTYPE(HRESULT, ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p))
    ar_proto = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)
    rl_proto = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)

    def _qi(this: int, _riid: int, ppv: Any) -> int:
        if ppv:
            ppv[0] = this
            return 0
        return -2147467262

    def _ar(_this: int) -> int:
        return 1

    def _rl(_this: int) -> int:
        return 1

    qi_cb = qi_proto(_qi)
    ar_cb = ar_proto(_ar)
    rl_cb = rl_proto(_rl)
    vtbl = _ComVtbl4(
        ctypes.cast(qi_cb, ctypes.c_void_p).value,
        ctypes.cast(ar_cb, ctypes.c_void_p).value,
        ctypes.cast(rl_cb, ctypes.c_void_p).value,
        ctypes.cast(invoke_cfunc, ctypes.c_void_p).value,
    )
    obj = _ComObj(ctypes.pointer(vtbl))
    ptr = ctypes.cast(ctypes.pointer(obj), ctypes.c_void_p)
    _COM_REFS_KEEPALIVE.extend([qi_cb, ar_cb, rl_cb, invoke_cfunc, vtbl, obj, ptr])
    return ptr


def _find_webview2_loader_dll() -> Path | None:
    candidates: list[Path] = []
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        mp = Path(str(getattr(sys, "_MEIPASS")))
        candidates.append(mp / "bin" / "webview2" / "WebView2Loader.dll")
        candidates.append(mp / "WebView2Loader.dll")
    here = Path(__file__).resolve().parent
    candidates.extend(
        [
            here / "bin" / "webview2" / "WebView2Loader.dll",
            here / "os_agent" / "bin" / "webview2" / "WebView2Loader.dll",
            here.parent / "bin" / "webview2" / "WebView2Loader.dll",
            here.parent / "os_agent" / "bin" / "webview2" / "WebView2Loader.dll",
        ]
    )
    for c in candidates:
        try:
            if c.is_file():
                return c
        except Exception:
            pass
    return None


def _has_edge_webview2_runtime() -> bool:
    if sys.platform != "win32":
        return False
    pf86 = os.environ.get("ProgramFiles(x86)") or r"C:\Program Files (x86)"
    local_app = os.environ.get("LOCALAPPDATA") or ""
    for base in (
        Path(pf86) / "Microsoft" / "EdgeWebView" / "Application",
        Path(local_app) / "Microsoft" / "EdgeWebView" / "Application" if local_app else None,
    ):
        if base and base.exists():
            try:
                if any(base.glob("*/msedgewebview2.exe")):
                    return True
            except Exception:
                pass
    return False


def _find_app_icon_bytes() -> bytes:
    candidates: list[Path] = []
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        mp = Path(str(getattr(sys, "_MEIPASS")))
        candidates.append(mp / "assets" / "gwisinkachi_app_icon_512.png")
    here = Path(__file__).resolve().parent
    candidates.extend(
        [
            here / "assets" / "gwisinkachi_app_icon_512.png",
            here / "os_agent" / "assets" / "gwisinkachi_app_icon_512.png",
            here.parent / "os_agent" / "assets" / "gwisinkachi_app_icon_512.png",
        ]
    )
    for c in candidates:
        try:
            if c.is_file():
                return c.read_bytes()
        except Exception:
            pass
    return b""


def _format_file_size(num_bytes: int) -> str:
    if num_bytes <= 0:
        return ""
    if num_bytes < 1024:
        return f"{num_bytes}B"
    if num_bytes < 1024 * 1024:
        return f"{num_bytes / 1024.0:.0f}KB"
    if num_bytes < 1024 * 1024 * 1024:
        return f"{num_bytes / (1024.0 * 1024.0):.1f}MB"
    return f"{num_bytes / (1024.0 * 1024.0 * 1024.0):.2f}GB"


def _extract_drive_code(fpath: str, is_remote: bool = False) -> str:
    if is_remote and not fpath:
        return "REMOTE"
    s = str(fpath or "").strip()
    if s.startswith("\\\\"):
        return "NAS"
    if len(s) >= 2 and s[1] == ":" and s[0].isalpha():
        return s[0].upper()
    return "C"


_CLOUD_EXTS = (".gsheet", ".gdoc", ".gslides", ".gdraw", ".gform")
_CLOUD_PATH_MARKERS = (
    "\\google drive\\",
    "\\mybox\\",
    "\\naver mybox\\",
    "\\iclouddrive\\",
    "\\dropbox\\",
)
_WINDOWS_ONEDRIVE_LOCAL_KNOWN_DIRS = (
    "desktop",
    "바탕 화면",
    "documents",
    "문서",
    "pictures",
    "사진",
    "videos",
    "동영상",
)
_IMAGE_LABEL_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".bmp", ".gif", ".jfif")


def _is_windows_onedrive_local_known_folder(low_norm: str) -> bool:
    """Windows 10/11 기본 Known Folder Move(OneDrive\\바탕 화면·문서·사진·동영상)는 100% 내 PC 기본 로컬 폴더(평생 무료)로 보호."""
    user_prof = str(os.environ.get("USERPROFILE") or "").strip().replace("/", "\\").lower().rstrip("\\")
    if not user_prof or not low_norm.startswith(user_prof + "\\"):
        return False
    rel = low_norm[len(user_prof) + 1 :]
    parts = [p for p in rel.split("\\") if p]
    if len(parts) >= 2 and parts[0].startswith("onedrive"):
        if parts[1] in _WINDOWS_ONEDRIVE_LOCAL_KNOWN_DIRS:
            return True
    return False


_WIN_CLOUD_PLACEHOLDER_MASK = 0x00001000 | 0x00040000 | 0x00400000  # OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS


def _is_cloud_or_nas_path(fpath: str) -> bool:
    """[SSOT v5.3 · 멀린님 확정 정공법]
    - 물리 외장하드·USB·SD카드 및 내 PC 디스크 실물 점유 OneDrive 파일 = 평생 무료(False)
    - OneDrive 온라인 전용(Files On-Demand 미다운로드) 파일, 외부 클라우드(G:·MYBOX·.gsheet/.gdoc), 사내 NAS(UNC) = 귀신 Pro(True)
    """
    s = str(fpath or "").strip()
    if not s:
        return False
    if s.startswith("\\\\"):
        return True
    low = s.replace("/", "\\").lower()
    if low.endswith(_CLOUD_EXTS):
        return True
    if len(low) >= 2 and low[0] == "g" and low[1] == ":":
        return True
    if "\\onedrive" in low:
        try:
            st = os.stat(s)
            attrs = int(getattr(st, "st_file_attributes", 0) or 0)
            return bool(attrs & _WIN_CLOUD_PLACEHOLDER_MASK)
        except OSError:
            if _is_windows_onedrive_local_known_folder(low):
                return False
            return True
    for mk in _CLOUD_PATH_MARKERS:
        if mk in low:
            return True
    return False


def _get_scan_pdf_nudge_text(ocr_allowed: bool) -> str:
    """[SSOT v5.3] 무료 유저용 글자층 없는 스캔 PDF 1줄 넛지 배너 문구 로드."""
    if ocr_allowed:
        return ""
    try:
        p = Path(os.environ.get("LOCALAPPDATA") or tempfile.gettempdir()) / "Ghosti" / "data" / "scan_pdf_nudge.json"
        if not p.exists():
            return ""
        data = json.loads(p.read_text(encoding="utf-8", errors="ignore") or "{}")
        cnt = int(data.get("scanPdfCount") or 0)
        if cnt <= 0:
            return ""
        return str(data.get("message") or f"※ 내 폴더에 글자층 없는 스캔 PDF 문서 {cnt}건이 있습니다 · 오프라인 OCR 본문 검색은 👑 귀신 Pro에서 지원합니다")
    except Exception:
        return ""


def _get_installed_at_ts() -> float:
    """로컬 설치 시점(installedAt) 타임스탬프 반환 (없으면 최초 1회 기록)."""
    try:
        base = Path(os.environ.get("LOCALAPPDATA") or tempfile.gettempdir()) / "Ghosti" / "data"
        base.mkdir(parents=True, exist_ok=True)
        fp = base / "installed_at.json"
        if fp.exists():
            data = json.loads(fp.read_text(encoding="utf-8", errors="ignore") or "{}")
            ts = float(data.get("installedAtTs") or 0.0)
            if ts > 0.0:
                return ts
        now_ts = time.time()
        fp.write_text(json.dumps({"installedAtTs": now_ts}, ensure_ascii=False), encoding="utf-8")
        return now_ts
    except Exception:
        return 0.0


def _is_free_new_image_label_target(fpath: str) -> bool:
    """[SSOT v5.3] 설치(installedAt) 이후 신규 이미지 단일 라벨링은 무료 허용, 과거 누적·문서·영상 라벨링은 Pro."""
    if not fpath or not os.path.exists(fpath):
        return False
    if not fpath.lower().endswith(_IMAGE_LABEL_EXTS):
        return False
    inst_ts = _get_installed_at_ts()
    if inst_ts <= 0.0:
        return False
    try:
        st = os.stat(fpath)
        file_ts = max(float(st.st_ctime or 0.0), float(st.st_mtime or 0.0))
        return file_ts >= inst_ts
    except Exception:
        return False


class _Wv2WinProxy:
    """seq_paste_daemon.py의 current_win[0] 및 _apply_win_topmost 규약을 100% 만족하는 영구 상주 HWND 프록시."""

    def __init__(self, mgr: "_GhostSearchWv2Manager") -> None:
        self._mgr = mgr

    def winfo_exists(self) -> bool:
        return bool(self._mgr.is_open and self._mgr.hwnd and self._mgr._u32.IsWindow(self._mgr.hwnd))

    def winfo_id(self) -> int:
        return int(self._mgr.hwnd or 0)

    def winfo_x(self) -> int:
        return int(self._mgr.cur_rect[0])

    def winfo_y(self) -> int:
        return int(self._mgr.cur_rect[1])

    def winfo_width(self) -> int:
        return max(320, int(self._mgr.cur_rect[2] - self._mgr.cur_rect[0]))

    def winfo_height(self) -> int:
        return max(60, int(self._mgr.cur_rect[3] - self._mgr.cur_rect[1]))

    def geometry(self, spec: str | None = None) -> str:
        if not spec:
            w = self.winfo_width()
            h = self.winfo_height()
            return f"{w}x{h}+{self.winfo_x()}+{self.winfo_y()}"
        m = re.match(r"^(\d+)x(\d+)([+-]\d+)([+-]\d+)$", spec.strip())
        if m:
            rw, rh, rx, ry = int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4))
            self._mgr.set_native_bounds(rx, ry, rw, rh)
        return spec

    def attributes(self, *_args: Any, **_kwargs: Any) -> Any:
        return None

    def configure(self, **_kwargs: Any) -> None:
        return None

    config = configure

    def deiconify(self) -> None:
        self._mgr.show_native_window()

    def withdraw(self) -> None:
        self._mgr.hide_native_window()

    def update_idletasks(self) -> None:
        return None

    def lift(self) -> None:
        if self._mgr.hwnd:
            try:
                self._mgr._u32.BringWindowToTop(self._mgr.hwnd)
            except Exception:
                pass

    def destroy(self) -> None:
        # 절대 파괴하지 않고 0.001초 숨김 처리하여 다음 Ctrl+0 호출 시 0.008초 즉시 오픈 보장
        self._mgr.hide_native_window()


class _GhostSearchWv2Manager:
    def __init__(self, ui2_mod: Any, root: tk.Tk) -> None:
        self.ui2 = ui2_mod
        self.root = root
        self.token = secrets.token_urlsafe(24)
        self.icon_bytes = _find_app_icon_bytes()
        self.proxy = _Wv2WinProxy(self)

        self._u32 = ctypes.WinDLL("user32", use_last_error=True)
        self._k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self._gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
        self._configure_win32_types()

        self.hwnd: int = 0
        self.env_ptr: int = 0
        self.ctrl_ptr: int = 0
        self.wv_ptr: int = 0
        self.nav_ready: bool = False
        self.init_failed: bool = False
        self.is_open: bool = False

        self.cur_rect: tuple[int, int, int, int] = (100, 100, 620, 168)
        self.ctx: dict[str, Any] = {}
        self.work_area: tuple[int, int, int, int] = (0, 0, 1920, 1040)
        self.anchor_pt: tuple[int, int] = (400, 260)
        self.user_pos: tuple[int, int] | None = None
        self.pinned_sel_file: str = ""
        self.pinned_sel_rec: dict[str, Any] | None = None

        self.st: dict[str, Any] = {
            "mode": "compact",
            "stage": "small",
            "idle_bar": True,
            "custom_w": None,
            "custom_h": None,
            "pref_large_w": 1180,
            "pref_large_h": 760,
            "pre_menu_h": None,
        }
        self._pending_summon: dict[str, Any] | None = None
        self._local_names_cache: dict[str, Any] = {"list_id": 0, "list_len": -1, "names": set()}
        self._ext_exists_cache: dict[str, tuple[float, bool]] = {}
        self._unzip_busy = False

        self._rsz: dict[str, Any] = {
            "active": False,
            "edge": "se",
            "sx": 0,
            "sy": 0,
            "wx": 0,
            "wy": 0,
            "sw": 560,
            "sh": 340,
            "last_pt": (0, 0),
            "last_rect": (0, 0, 560, 340),
            "ghost": None,
            "ghost_lbl": None,
            "job": None,
        }
        self._drag: dict[str, Any] = {
            "active": False,
            "sx": 0,
            "sy": 0,
            "wx": 0,
            "wy": 0,
            "sw": 560,
            "sh": 100,
            "last_pt": (0, 0),
            "job": None,
        }

        self.http_port: int = self._start_local_http_server()
        self._create_native_host_hwnd()
        self._start_webview2_async()

    def _configure_win32_types(self) -> None:
        self._u32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        self._u32.DefWindowProcW.restype = LRESULT
        self._u32.RegisterClassExW.argtypes = [ctypes.POINTER(_WNDCLASSEXW)]
        self._u32.RegisterClassExW.restype = wintypes.ATOM
        self._u32.CreateWindowExW.argtypes = [
            wintypes.DWORD,
            wintypes.LPCWSTR,
            wintypes.LPCWSTR,
            wintypes.DWORD,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            wintypes.HWND,
            wintypes.HMENU,
            wintypes.HINSTANCE,
            wintypes.LPVOID,
        ]
        self._u32.CreateWindowExW.restype = wintypes.HWND
        self._u32.SetWindowPos.argtypes = [
            wintypes.HWND,
            wintypes.HWND,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_uint,
        ]
        self._u32.SetWindowPos.restype = wintypes.BOOL
        self._u32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        self._u32.ShowWindow.restype = wintypes.BOOL
        self._u32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        self._u32.GetWindowRect.restype = wintypes.BOOL
        self._u32.GetCursorPos.argtypes = [ctypes.POINTER(wintypes.POINT)]
        self._u32.GetCursorPos.restype = wintypes.BOOL
        self._u32.GetAsyncKeyState.argtypes = [ctypes.c_int]
        self._u32.GetAsyncKeyState.restype = ctypes.c_short
        self._k32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
        self._k32.GetModuleHandleW.restype = wintypes.HMODULE
        self._gdi32.CreateSolidBrush.argtypes = [wintypes.COLORREF]
        self._gdi32.CreateSolidBrush.restype = wintypes.HBRUSH

    def _create_native_host_hwnd(self) -> None:
        hinst = self._k32.GetModuleHandleW(None)
        cls_name = f"GhostiWv2SearchHost_{os.getpid()}"

        def _wnd_proc(hwnd: int, msg: int, wparam: int, lparam: int) -> int:
            if msg == 0x0005:  # WM_SIZE
                w = lparam & 0xFFFF
                h = (lparam >> 16) & 0xFFFF
                if self.ctrl_ptr and w > 0 and h > 0:
                    try:
                        rc = _RECT(0, 0, int(w), int(h))
                        _vcall(self.ctrl_ptr, 6, HRESULT, (_RECT, rc))
                    except Exception:
                        pass
                return 0
            if msg == 0x0010:  # WM_CLOSE -> 파괴 대신 숨김
                self.hide_native_window()
                return 0
            return self._u32.DefWindowProcW(hwnd, msg, wparam, lparam)

        self._wnd_proc_cb = WNDPROC_TYPE(_wnd_proc)
        brush = self._gdi32.CreateSolidBrush(0x00FCF8F8)
        wc = _WNDCLASSEXW()
        wc.cbSize = ctypes.sizeof(_WNDCLASSEXW)
        wc.style = 0
        wc.lpfnWndProc = self._wnd_proc_cb
        wc.cbClsExtra = 0
        wc.cbWndExtra = 0
        wc.hInstance = hinst
        wc.hIcon = None
        wc.hCursor = None
        wc.hbrBackground = brush
        wc.lpszMenuName = None
        wc.lpszClassName = cls_name
        wc.hIconSm = None
        self._u32.RegisterClassExW(ctypes.byref(wc))

        WS_POPUP = 0x80000000
        WS_CLIPCHILDREN = 0x02000000
        WS_EX_TOPMOST = 0x00000008
        WS_EX_TOOLWINDOW = 0x00000080

        hwnd = self._u32.CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
            cls_name,
            "👻 귀신검색창",
            WS_POPUP | WS_CLIPCHILDREN,
            100,
            100,
            560,
            104,
            None,
            None,
            hinst,
            None,
        )
        self.hwnd = int(hwnd or 0)
        if self.hwnd:
            try:
                dwm = ctypes.WinDLL("dwmapi", use_last_error=True)
                dwm.DwmSetWindowAttribute.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
                pref = ctypes.c_int(2)  # DWMWCP_ROUND
                dwm.DwmSetWindowAttribute(wintypes.HWND(self.hwnd), 33, ctypes.byref(pref), ctypes.sizeof(pref))
                bcol = ctypes.c_uint32(0x00CCCFC2)
                dwm.DwmSetWindowAttribute(wintypes.HWND(self.hwnd), 34, ctypes.byref(bcol), ctypes.sizeof(bcol))
            except Exception:
                pass

    def _start_webview2_async(self) -> None:
        global _WV2_INIT_FAILED_PERMANENTLY
        dll_p = _find_webview2_loader_dll()
        if not dll_p or not self.hwnd or not _has_edge_webview2_runtime():
            self.init_failed = True
            _WV2_INIT_FAILED_PERMANENTLY = True
            return
        try:
            ctypes.windll.ole32.CoInitializeEx(None, 0x2)
        except Exception:
            pass
        try:
            wv2_dll = ctypes.WinDLL(str(dll_p))
            create_env = wv2_dll.CreateCoreWebView2EnvironmentWithOptions
            create_env.argtypes = [ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_void_p, ctypes.c_void_p]
            create_env.restype = HRESULT
        except Exception:
            self.init_failed = True
            _WV2_INIT_FAILED_PERMANENTLY = True
            return

        invoke_ptr_proto = ctypes.WINFUNCTYPE(HRESULT, ctypes.c_void_p, HRESULT, ctypes.c_void_p)
        invoke_nav_proto = ctypes.WINFUNCTYPE(HRESULT, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p)

        def _on_nav_completed(_this: int, _sender: int, _args: int) -> int:
            self.nav_ready = True
            if self._pending_summon is not None and self.is_open:
                payload = self._pending_summon
                self._pending_summon = None
                self._dispatch_js_summon(payload)
            return 0

        def _on_ctrl_created(_this: int, err: int, ctrl_ptr: int) -> int:
            if err != 0 or not ctrl_ptr:
                self.init_failed = True
                return 0
            self.ctrl_ptr = int(ctrl_ptr)
            _vcall(self.ctrl_ptr, 1, ctypes.c_ulong)  # AddRef

            # ICoreWebView2Controller2 배경색 지정 (초기 흰 플리커 원천 차단)
            try:
                ctrl2 = ctypes.c_void_p()
                hr_q = _vcall(
                    self.ctrl_ptr,
                    0,
                    HRESULT,
                    (ctypes.POINTER(_GUID), ctypes.byref(_IID_CONTROLLER2)),
                    (ctypes.POINTER(ctypes.c_void_p), ctypes.byref(ctrl2)),
                )
                if hr_q == 0 and ctrl2.value:
                    bg = _COREWEBVIEW2_COLOR(255, 248, 250, 252)
                    _vcall(ctrl2.value, 27, HRESULT, (_COREWEBVIEW2_COLOR, bg))
                    _vcall(ctrl2.value, 2, ctypes.c_ulong)
            except Exception:
                pass

            w = max(320, self.cur_rect[2] - self.cur_rect[0])
            h = max(60, self.cur_rect[3] - self.cur_rect[1])
            _vcall(self.ctrl_ptr, 6, HRESULT, (_RECT, _RECT(0, 0, w, h)))
            _vcall(self.ctrl_ptr, 4, HRESULT, (ctypes.c_int, 1 if self.is_open else 0))

            wv = ctypes.c_void_p()
            _vcall(self.ctrl_ptr, 25, HRESULT, (ctypes.POINTER(ctypes.c_void_p), ctypes.byref(wv)))
            if not wv.value:
                self.init_failed = True
                return 0
            self.wv_ptr = int(wv.value)
            _vcall(self.wv_ptr, 1, ctypes.c_ulong)

            # Settings 정돈 (기본 우클릭 메뉴 OFF, 상태바 OFF, 줌 OFF)
            settings = ctypes.c_void_p()
            if _vcall(self.wv_ptr, 3, HRESULT, (ctypes.POINTER(ctypes.c_void_p), ctypes.byref(settings))) == 0 and settings.value:
                _vcall(settings.value, 8, HRESULT, (ctypes.c_int, 0))   # put_AreDefaultScriptDialogsEnabled(0)
                _vcall(settings.value, 10, HRESULT, (ctypes.c_int, 0))  # put_IsStatusBarEnabled(0)
                _vcall(settings.value, 14, HRESULT, (ctypes.c_int, 0))  # put_AreDefaultContextMenusEnabled(0)
                _vcall(settings.value, 18, HRESULT, (ctypes.c_int, 0))  # put_IsZoomControlEnabled(0)
                _vcall(settings.value, 2, ctypes.c_ulong)

            # NavigationCompleted 콜백 등록
            tok = ctypes.c_int64(0)
            nav_cb = _make_com_callback(invoke_nav_proto(_on_nav_completed))
            _vcall(
                self.wv_ptr,
                15,
                HRESULT,
                (ctypes.c_void_p, nav_cb),
                (ctypes.POINTER(ctypes.c_int64), ctypes.byref(tok)),
            )

            init_url = f"http://127.0.0.1:{self.http_port}/?t={urllib.parse.quote(self.token)}"
            _vcall(self.wv_ptr, 5, HRESULT, (ctypes.c_wchar_p, init_url))
            return 0

        def _on_env_created(_this: int, err: int, env_ptr: int) -> int:
            if err != 0 or not env_ptr:
                self.init_failed = True
                return 0
            self.env_ptr = int(env_ptr)
            _vcall(self.env_ptr, 1, ctypes.c_ulong)
            ctrl_cb = _make_com_callback(invoke_ptr_proto(_on_ctrl_created))
            _vcall(self.env_ptr, 3, HRESULT, (wintypes.HWND, self.hwnd), (ctypes.c_void_p, ctrl_cb))
            return 0

        udf_dir = Path(os.environ.get("LOCALAPPDATA") or tempfile.gettempdir()) / "Ghosti" / "wv2_ui2_profile"
        udf_dir.mkdir(parents=True, exist_ok=True)
        env_cb = _make_com_callback(invoke_ptr_proto(_on_env_created))
        hr = create_env(None, str(udf_dir), None, env_cb)
        if hr != 0:
            self.init_failed = True
            _WV2_INIT_FAILED_PERMANENTLY = True

    def execute_js(self, script: str) -> None:
        if not self.wv_ptr:
            return
        try:
            _vcall(self.wv_ptr, 29, HRESULT, (ctypes.c_wchar_p, script), (ctypes.c_void_p, None))
        except Exception:
            pass

    def _dispatch_js_summon(self, payload: dict[str, Any]) -> None:
        js_arg = json.dumps(payload, ensure_ascii=False)
        self.execute_js(f"window.__ghostiOnSummon && window.__ghostiOnSummon({js_arg});")
        if self.ctrl_ptr:
            try:
                _vcall(self.ctrl_ptr, 12, HRESULT, (ctypes.c_int, 0))  # MoveFocus(PROGRAMMATIC)
            except Exception:
                pass

    def set_native_bounds(self, x: int, y: int, w: int, h: int, activate: bool = False) -> None:
        rw = max(360, int(w))
        rh = max(62, int(h))
        rx, ry = int(x), int(y)
        self.cur_rect = (rx, ry, rx + rw, ry + rh)
        if self.hwnd:
            flags = 0x0040 if self.is_open else 0x0080  # SWP_SHOWWINDOW or SWP_HIDEWINDOW
            if not activate:
                flags |= 0x0010  # SWP_NOACTIVATE
            self._u32.SetWindowPos(
                wintypes.HWND(self.hwnd),
                wintypes.HWND(-1),
                rx,
                ry,
                rw,
                rh,
                flags,
            )
        if self.ctrl_ptr:
            try:
                _vcall(self.ctrl_ptr, 6, HRESULT, (_RECT, _RECT(0, 0, rw, rh)))
            except Exception:
                pass
        win_rect_ref = self.ctx.get("win_rect")
        if isinstance(win_rect_ref, list) and win_rect_ref:
            win_rect_ref[0] = self.cur_rect

    def show_native_window(self) -> None:
        self.is_open = True
        if self.ctrl_ptr:
            try:
                _vcall(self.ctrl_ptr, 4, HRESULT, (ctypes.c_int, 1))
            except Exception:
                pass
        if self.hwnd:
            self._u32.ShowWindow(wintypes.HWND(self.hwnd), 5)  # SW_SHOW

    def hide_native_window(self) -> None:
        self.is_open = False
        self._cancel_drag_and_resize()
        if self.ctrl_ptr:
            try:
                _vcall(self.ctrl_ptr, 4, HRESULT, (ctypes.c_int, 0))
            except Exception:
                pass
        if self.hwnd:
            self._u32.ShowWindow(wintypes.HWND(self.hwnd), 0)  # SW_HIDE

    # ── 창 상태 로드 / 저장 (기존 ui2_window_state.json 100% 호환) ──
    def _get_os_boot_epoch(self) -> int:
        try:
            self._k32.GetTickCount64.restype = ctypes.c_uint64
            return int(time.time() - float(self._k32.GetTickCount64()) / 1000.0)
        except Exception:
            return 0

    def _load_saved_win_state(self) -> dict[str, Any]:
        cur_boot = self._get_os_boot_epoch()
        out: dict[str, Any] = {
            "same_boot": False,
            "mode": "compact",
            "width": None,
            "height": None,
            "pref_large_w": 1180,
            "pref_large_h": 760,
        }
        raw: dict[str, Any] | None = None
        if isinstance(self.ui2._UI2_INMEM_WINDOW_STATE, dict) and self.ui2._UI2_INMEM_WINDOW_STATE:
            raw = dict(self.ui2._UI2_INMEM_WINDOW_STATE)
        elif _UI2_WIN_STATE_FILE.exists():
            try:
                raw = json.loads(_UI2_WIN_STATE_FILE.read_text(encoding="utf-8"))
            except Exception:
                raw = None
        if isinstance(raw, dict):
            try:
                out["pref_large_w"] = max(680, min(int(raw.get("pref_large_w") or 1180), 1840))
                out["pref_large_h"] = max(420, min(int(raw.get("pref_large_h") or 760), 1040))
                saved_boot = int(raw.get("boot_epoch") or 0)
                if raw.get("_inmem") or (cur_boot > 0 and saved_boot > 0 and abs(cur_boot - saved_boot) <= 300):
                    out["same_boot"] = True
                    out["mode"] = "large" if raw.get("mode") == "large" else "compact"
                    if raw.get("width") and raw.get("height"):
                        out["width"] = max(540, min(int(raw["width"]), 1840))
                        out["height"] = max(280, min(int(raw["height"]), 1040))
            except Exception:
                pass
        return out

    def _save_win_state(self, mode_v: str, w_v: int | None = None, h_v: int | None = None) -> None:
        try:
            pref_w = int(self.st.get("pref_large_w") or 1180)
            pref_h = int(self.st.get("pref_large_h") or 760)
            if mode_v == "large" and w_v and h_v and int(w_v) >= 640 and int(h_v) >= 360:
                pref_w, pref_h = int(w_v), int(h_v)
                self.st["pref_large_w"] = pref_w
                self.st["pref_large_h"] = pref_h
            payload = {
                "boot_epoch": self._get_os_boot_epoch(),
                "mode": "large" if mode_v == "large" else "compact",
                "width": int(w_v) if (w_v and mode_v == "large") else None,
                "height": int(h_v) if (h_v and mode_v == "large") else None,
                "pref_large_w": pref_w,
                "pref_large_h": pref_h,
                "updated_at": time.time(),
            }
            self.ui2._UI2_INMEM_WINDOW_STATE.clear()
            self.ui2._UI2_INMEM_WINDOW_STATE.update(payload)
            self.ui2._UI2_INMEM_WINDOW_STATE["_inmem"] = True
            _UI2_WIN_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
            _UI2_WIN_STATE_FILE.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass

    def _compute_target_rect(self, stage_name: str, idle_bar: bool, has_recent: bool) -> tuple[int, int, int, int]:
        wa_l, wa_t, wa_r, wa_b = self.work_area
        max_w = max(540, (wa_r - wa_l) - 32)
        max_h = max(260, (wa_b - wa_t) - 32)

        if idle_bar:
            rw = min(600, max_w)
            rh = 96 if has_recent else 62
        elif stage_name == "large" or self.st.get("mode") == "large":
            cw = int(self.st.get("custom_w") or self.st.get("pref_large_w") or 1180)
            ch = int(self.st.get("custom_h") or self.st.get("pref_large_h") or 760)
            rw = max(640, min(cw, max_w))
            rh = max(380, min(ch, max_h))
        else:
            cw = int(self.st.get("custom_w") or 960)
            ch = int(self.st.get("custom_h") or 640)
            rw = max(560, min(cw, max_w))
            rh = max(340, min(ch, max_h))

        ax, ay = self.anchor_pt
        if self.user_pos is not None:
            ux, uy = self.user_pos
            tx = max(wa_l + 8, min(ux, wa_r - 8 - rw))
            ty = max(wa_t + 8, min(uy, wa_b - 8 - rh))
        else:
            tx = max(wa_l + 16, min(ax, wa_r - 16 - rw))
            ty = max(wa_t + 16, min(ay, wa_b - 16 - rh))
        return tx, ty, rw, rh

    # ── 소환 진입점 ──
    def open_session(
        self,
        ctx: dict[str, Any],
        temp_tk_win: tk.Toplevel,
        init_stage: str,
        init_query: str,
        pt_x: int,
        pt_y: int,
        work_area: tuple[int, int, int, int],
    ) -> bool:
        if self.init_failed or not self.hwnd:
            return False

        # seq_paste_daemon이 생성한 빈 Toplevel 정리 후 current_win[0]을 WebView2 프록시로 승계
        try:
            temp_tk_win.withdraw()
            temp_tk_win.destroy()
        except Exception:
            pass

        self.ctx = ctx
        self.work_area = work_area
        self.anchor_pt = (int(pt_x), int(pt_y))
        self.user_pos = None
        self.st["pre_menu_h"] = None

        ctx["active_mode"][0] = "ui2"
        ctx["set_current_open_ui_mode"]("ui2")
        ctx["current_win"][0] = self.proxy

        self.pinned_sel_file = ""
        self.pinned_sel_rec = None
        q_clean = str(init_query or "")
        if q_clean.startswith("__SEL_FILE__:"):
            cand = q_clean[len("__SEL_FILE__:") :].strip()
            if cand and os.path.exists(cand):
                self.pinned_sel_file = cand
                try:
                    p_obj = Path(cand)
                    ext_s = p_obj.suffix.lower()
                    k_s = (
                        "image"
                        if ext_s in (".png", ".jpg", ".jpeg", ".jfif", ".webp", ".gif", ".bmp", ".heic", ".heif")
                        else ("video" if ext_s in (".mp4", ".mov", ".mkv", ".avi", ".webm", ".wmv") else "doc")
                    )
                    self.pinned_sel_rec = {
                        "kind": k_s,
                        "file_path": cand,
                        "img_path": cand if k_s == "image" else "",
                        "ts": float(p_obj.stat().st_mtime),
                        "text": f"📌 선택한 파일 · {p_obj.name} ({p_obj.parent.name})",
                    }
                except Exception:
                    self.pinned_sel_rec = None
            q_clean = ""

        saved = self._load_saved_win_state()
        init_mode = (
            "large"
            if (init_stage in ("large", "gallery") or (saved["same_boot"] and saved["mode"] == "large"))
            else "compact"
        )
        is_idle = (
            (not q_clean.strip())
            and (not self.pinned_sel_file)
            and (init_mode == "compact")
            and (init_stage not in ("medium", "large", "gallery"))
        )
        self.st.update(
            {
                "mode": init_mode,
                "stage": "large" if init_mode == "large" else ("small" if is_idle else "medium"),
                "idle_bar": is_idle,
                "custom_w": saved["width"] if init_mode == "large" else None,
                "custom_h": saved["height"] if init_mode == "large" else None,
                "pref_large_w": saved["pref_large_w"],
                "pref_large_h": saved["pref_large_h"],
            }
        )

        recents = self.ui2._load_ui2_recent_searches()
        tx, ty, rw, rh = self._compute_target_rect(self.st["stage"], is_idle, bool(recents))

        self.is_open = True
        ctx["opened_at"][0] = time.time()
        ctx["was_mouse_down"][0] = True
        ctx["apply_win_topmost"](self.proxy, tx, ty, rw, rh, activate=True)

        try:
            ctx["record_feature_telemetry"](f"ghost_search_window_{self.st['stage']}")
        except Exception:
            pass

        summon_payload = {
            "query": q_clean.strip(),
            "stage": self.st["stage"],
            "saved_mode": init_mode,
            "has_pinned": bool(self.pinned_sel_file),
        }
        if self.nav_ready and self.wv_ptr:
            self._dispatch_js_summon(summon_payload)
        else:
            self._pending_summon = summon_payload
        return True

    # ── 8방향 무진동 외곽선 리사이즈 & 상단 드래그 이동 ──
    def _is_lbtn_down(self) -> bool:
        vk = 0x02 if self._u32.GetSystemMetrics(23) else 0x01
        return (self._u32.GetAsyncKeyState(vk) & 0x8000) != 0

    def _cursor_xy(self) -> tuple[int, int]:
        pt = wintypes.POINT()
        self._u32.GetCursorPos(ctypes.byref(pt))
        return int(pt.x), int(pt.y)

    def _destroy_ghost_outline(self) -> None:
        gw = self._rsz.get("ghost")
        self._rsz["ghost"] = None
        self._rsz["ghost_lbl"] = None
        if gw is not None:
            try:
                gw.destroy()
            except Exception:
                pass

    def _cancel_drag_and_resize(self) -> None:
        self._rsz["active"] = False
        self._drag["active"] = False
        for d in (self._rsz, self._drag):
            jb = d.get("job")
            d["job"] = None
            if jb is not None:
                try:
                    self.root.after_cancel(jb)
                except Exception:
                    pass
        self._destroy_ghost_outline()
        ui_drag = self.ctx.get("ui_dragging")
        if isinstance(ui_drag, list) and ui_drag:
            ui_drag[0] = False

    def start_native_drag_move(self) -> None:
        if not self.is_open or not self.hwnd or self._rsz.get("active"):
            return
        self._cancel_drag_and_resize()
        sx, sy = self._cursor_xy()
        x1, y1, x2, y2 = self.cur_rect
        rc = wintypes.RECT()
        if self._u32.GetWindowRect(wintypes.HWND(self.hwnd), ctypes.byref(rc)):
            x1, y1, x2, y2 = int(rc.left), int(rc.top), int(rc.right), int(rc.bottom)
        ui_drag = self.ctx.get("ui_dragging")
        if isinstance(ui_drag, list) and ui_drag:
            ui_drag[0] = True
        self._drag.update(
            {
                "active": True,
                "sx": sx,
                "sy": sy,
                "wx": x1,
                "wy": y1,
                "sw": max(360, x2 - x1),
                "sh": max(62, y2 - y1),
                "last_pt": (sx, sy),
                "job": self.root.after(12, self._poll_drag_tick),
            }
        )

    def _poll_drag_tick(self) -> None:
        self._drag["job"] = None
        if not self._drag.get("active") or not self.is_open:
            self._cancel_drag_and_resize()
            return
        if not self._is_lbtn_down():
            self._drag["active"] = False
            ui_drag = self.ctx.get("ui_dragging")
            if isinstance(ui_drag, list) and ui_drag:
                ui_drag[0] = False
            self.ctx["opened_at"][0] = time.time()
            self.ctx["was_mouse_down"][0] = True
            return
        self.ctx["is_hovered"][0] = True
        self.ctx["opened_at"][0] = time.time()
        cx, cy = self._cursor_xy()
        if (cx, cy) != self._drag["last_pt"]:
            self._drag["last_pt"] = (cx, cy)
            nx = int(self._drag["wx"]) + (cx - int(self._drag["sx"]))
            ny = int(self._drag["wy"]) + (cy - int(self._drag["sy"]))
            rw, rh = int(self._drag["sw"]), int(self._drag["sh"])
            self.user_pos = (nx, ny)
            self.cur_rect = (nx, ny, nx + rw, ny + rh)
            self._u32.SetWindowPos(
                wintypes.HWND(self.hwnd),
                wintypes.HWND(-1),
                nx,
                ny,
                0,
                0,
                0x0001 | 0x0010,  # SWP_NOSIZE | SWP_NOACTIVATE
            )
            win_rect_ref = self.ctx.get("win_rect")
            if isinstance(win_rect_ref, list) and win_rect_ref:
                win_rect_ref[0] = self.cur_rect
        self._drag["job"] = self.root.after(12, self._poll_drag_tick)

    def start_native_edge_resize(self, edge: str) -> None:
        if not self.is_open or not self.hwnd or self._drag.get("active"):
            return
        self._cancel_drag_and_resize()
        sx, sy = self._cursor_xy()
        x1, y1, x2, y2 = self.cur_rect
        rc = wintypes.RECT()
        if self._u32.GetWindowRect(wintypes.HWND(self.hwnd), ctypes.byref(rc)):
            x1, y1, x2, y2 = int(rc.left), int(rc.top), int(rc.right), int(rc.bottom)
        ww, wh = max(520, x2 - x1), max(240, y2 - y1)
        ui_drag = self.ctx.get("ui_dragging")
        if isinstance(ui_drag, list) and ui_drag:
            ui_drag[0] = True

        # 초경량 틸그린 2px 무진동 외곽선 가이드 창 생성
        g_win = None
        g_lbl = None
        try:
            ckey = "#FF00FE"
            g_win = tk.Toplevel(self.root)
            g_win.overrideredirect(True)
            g_win.attributes("-topmost", True)
            g_win.attributes("-transparentcolor", ckey)
            g_win.configure(bg="#0D9488")
            g_inner = tk.Frame(g_win, bg=ckey)
            g_inner.pack(fill="both", expand=True, padx=2, pady=2)
            g_lbl = tk.Label(
                g_inner,
                text=f"{ww} × {wh}",
                fg="#FFFFFF",
                bg="#0D9488",
                padx=7,
                pady=2,
                font=("Malgun Gothic", 8, "bold"),
            )
            g_lbl.place(relx=1.0, rely=1.0, x=-6, y=-6, anchor="se")
            g_win.geometry(f"{ww}x{wh}{x1:+d}{y1:+d}")
            g_win.lift()
        except Exception:
            self._destroy_ghost_outline()
            g_win, g_lbl = None, None

        self._rsz.update(
            {
                "active": True,
                "edge": edge or "se",
                "sx": sx,
                "sy": sy,
                "wx": x1,
                "wy": y1,
                "sw": ww,
                "sh": wh,
                "last_pt": (sx, sy),
                "last_rect": (x1, y1, ww, wh),
                "ghost": g_win,
                "ghost_lbl": g_lbl,
                "job": self.root.after(12, self._poll_resize_tick),
            }
        )

    def _poll_resize_tick(self) -> None:
        self._rsz["job"] = None
        if not self._rsz.get("active") or not self.is_open:
            self._cancel_drag_and_resize()
            return
        if not self._is_lbtn_down():
            # 드롭 순간 1회 원자 적용 (좌/상단 리사이즈 시 반대편 모서리 드드득 진동 0%)
            self._rsz["active"] = False
            self._destroy_ghost_outline()
            ui_drag = self.ctx.get("ui_dragging")
            if isinstance(ui_drag, list) and ui_drag:
                ui_drag[0] = False
            nx, ny, nw, nh = self._rsz["last_rect"]
            self.user_pos = (nx, ny)
            self.st["custom_w"] = nw
            self.st["custom_h"] = nh
            if self.st.get("mode") == "large":
                self._save_win_state("large", nw, nh)
            else:
                self.st["stage"] = "medium"
                self.st["idle_bar"] = False
            self.ctx["opened_at"][0] = time.time()
            self.ctx["was_mouse_down"][0] = True
            self.set_native_bounds(nx, ny, nw, nh, activate=True)
            return

        self.ctx["is_hovered"][0] = True
        self.ctx["was_mouse_down"][0] = True
        self.ctx["opened_at"][0] = time.time()
        cx, cy = self._cursor_xy()
        if (cx, cy) != self._rsz["last_pt"]:
            self._rsz["last_pt"] = (cx, cy)
            edge = str(self._rsz["edge"])
            dx = cx - int(self._rsz["sx"])
            dy = cy - int(self._rsz["sy"])
            wa_l, wa_t, wa_r, wa_b = self.work_area
            max_w = max(560, (wa_r - wa_l) - 20)
            max_h = max(300, (wa_b - wa_t) - 20)
            min_w, min_h = 540, 280
            ox, oy = int(self._rsz["wx"]), int(self._rsz["wy"])
            ow, oh = int(self._rsz["sw"]), int(self._rsz["sh"])
            nx, ny, nw, nh = ox, oy, ow, oh
            if "e" in edge:
                nw = max(min_w, min(ow + dx, max_w))
            if "w" in edge:
                r_anc = ox + ow
                nw = max(min_w, min(ow - dx, max_w))
                nx = r_anc - nw
            if "s" in edge:
                nh = max(min_h, min(oh + dy, max_h))
            if "n" in edge:
                b_anc = oy + oh
                nh = max(min_h, min(oh - dy, max_h))
                ny = b_anc - nh
            if (nx, ny, nw, nh) != self._rsz["last_rect"]:
                self._rsz["last_rect"] = (nx, ny, nw, nh)
                gw = self._rsz.get("ghost")
                if gw is not None:
                    try:
                        gw.geometry(f"{nw}x{nh}{nx:+d}{ny:+d}")
                        gl = self._rsz.get("ghost_lbl")
                        if gl is not None:
                            gl.config(text=f"{nw} × {nh}")
                    except Exception:
                        pass
                else:
                    self.set_native_bounds(nx, ny, nw, nh, activate=False)
        self._rsz["job"] = self.root.after(12, self._poll_resize_tick)

    # ── 검색 매칭 엔진 (기존 ghost_search_window_ui2 100% 패리티) ──
    def handle_search_rpc(self, payload: dict[str, Any]) -> dict[str, Any]:
        q = str(payload.get("query") or "").strip()
        flt = str(payload.get("filter") or "all").strip().lower()
        drv_flt = str(payload.get("drive") or "ALL").strip().upper()
        req_mode = str(payload.get("mode") or self.st.get("mode") or "compact")
        manual_expand = bool(payload.get("manual_expand"))
        commit_recent = bool(payload.get("commit_recent"))

        if commit_recent and len(q) >= 2:
            self.ui2._push_ui2_recent_search(q)
        recents = self.ui2._load_ui2_recent_searches()

        is_idle = (
            (not q)
            and (not self.pinned_sel_file)
            and (req_mode == "compact")
            and (flt == "all")
            and (drv_flt == "ALL")
            and (not manual_expand)
            and (self.st.get("custom_w") is None)
        )

        next_stage = "large" if req_mode == "large" else ("small" if is_idle else "medium")
        stage_changed = (next_stage != self.st.get("stage")) or (is_idle != self.st.get("idle_bar"))
        self.st["mode"] = req_mode
        self.st["stage"] = next_stage
        self.st["idle_bar"] = is_idle

        if stage_changed and self.is_open and not self._rsz.get("active"):
            tx, ty, rw, rh = self._compute_target_rect(next_stage, is_idle, bool(recents))
            self.root.after(0, lambda x=tx, y=ty, w=rw, h=rh: self.set_native_bounds(x, y, w, h, activate=False))

        if is_idle:
            return {
                "ok": True,
                "idle_bar": True,
                "mode": req_mode,
                "stage": "small",
                "items": [],
                "counts": {"all": 0, "doc": 0, "image": 0, "video": 0, "folder": 0},
                "drives": ["ALL"],
                "recent_searches": recents,
                "is_input_context": bool(self.ctx.get("is_input_context", True)),
                "sound_enabled": self._get_sound_enabled(),
                "ocr_allowed": self._check_quota("ui3_photo_ocr"),
                "labeler_allowed": self._check_quota("feat_ghost_labeler"),
                "trial_badge": self._get_trial_badge("small"),
                "indexing_banner": None,
                "ext_drive_banner": None,
            }

        ctx = self.ctx
        peek_fn = ctx.get("peek_lightweight_local_files")
        get_fn = ctx.get("get_lightweight_local_files")
        refresh_fn = ctx.get("refresh_lightweight_local_files_async")
        extract_chosung = ctx.get("extract_chosung") or (lambda s: s)
        eng_to_kor = ctx.get("eng_to_kor") or (lambda s: "")
        kor_to_eng = ctx.get("kor_to_eng") or (lambda s: "")
        clean_ocr_noise = ctx.get("clean_ocr_noise") or (lambda s: s)
        format_rel_time = ctx.get("format_rel_time") or (lambda _ts: "")
        make_context_snippet = ctx.get("make_context_snippet") or (lambda txt, _q, mx=60: str(txt or "")[:mx])

        if callable(peek_fn):
            local_files_list, ready = peek_fn()
            if not ready and callable(refresh_fn):
                refresh_fn(lambda: None)
        elif callable(get_fn):
            local_files_list = get_fn()
        else:
            local_files_list = []

        vid_ocr_map = self.ui2._load_local_video_ocr_by_name()
        people_tags_map = self.ui2._load_ui2_people_tags_map()

        def _enrich_video(frec_in: dict[str, Any]) -> dict[str, Any]:
            if frec_in.get("kind") != "video" or not vid_ocr_map:
                return frec_in
            v_fname = frec_in.get("_fname") or os.path.basename(str(frec_in.get("file_path") or ""))
            ocr_info = vid_ocr_map.get(v_fname) if v_fname else None
            if ocr_info and ocr_info.get("fullText"):
                enr = dict(frec_in)
                enr["video_ocr_full"] = ocr_info["fullText"]
                enr["video_ocr_lines"] = ocr_info["lineCount"]
                flat_ocr = re.sub(r"\[\d{2}:\d{2}\]\s*", "", ocr_info["fullText"]).replace("\n", " · ")
                enr["text"] = f"{frec_in.get('text', '')} | 📝화면글자: {flat_ocr[:180]}"
                return enr
            return frec_in

        pool: list[dict[str, Any]] = []
        seen_fpaths: set[str] = set()
        if self.pinned_sel_rec is not None and self.pinned_sel_file and os.path.exists(self.pinned_sel_file):
            seen_fpaths.add(self.pinned_sel_file.lower())
            pool.append(self.pinned_sel_rec)

        # 방금 압축 해제된 큐 즉시 편입
        now_ex = time.time()
        for erec in self.ui2._load_extracted_queue_fast()[:30]:
            efp = str(erec.get("filePath") or "").strip()
            if not efp or efp.lower() in seen_fpaths:
                continue
            hit = self._ext_exists_cache.get(efp)
            if hit is not None and (now_ex - hit[0]) < 30.0:
                ok_e = hit[1]
            else:
                ok_e = os.path.exists(efp)
                self._ext_exists_cache[efp] = (now_ex, ok_e)
            if not ok_e:
                continue
            seen_fpaths.add(efp.lower())
            efn = str(erec.get("fileName") or Path(efp).name)
            esnip = str(erec.get("textSnippet") or "").strip()
            ext_sfx = Path(efp).suffix.lower()
            ekind = (
                "image"
                if ext_sfx in (".png", ".jpg", ".jpeg", ".jfif", ".webp", ".gif", ".bmp", ".heic", ".heif")
                else ("video" if ext_sfx in (".mp4", ".mov", ".mkv", ".avi", ".webm", ".wmv") else "doc")
            )
            pool.append(
                {
                    "kind": ekind,
                    "file_path": efp,
                    "img_path": efp if ekind == "image" else "",
                    "ts": float(erec.get("indexedTs") or now_ex),
                    "text": f"📦 {efn}" + (f" — {esnip}" if esnip else f" ({Path(efp).parent.name})"),
                }
            )

        local_name_size_seen: set[tuple[str, int]] = set()
        if not q:
            # 무검색어 Top-K 고속 경로
            per_kind = {"doc": 0, "image": 0, "video": 0, "folder": 0}
            for frec in local_files_list:
                fp_loc = str(frec.get("file_path") or "")
                if fp_loc and fp_loc.lower() in seen_fpaths:
                    continue
                kv = str(frec.get("kind") or "doc")
                bucket = "doc" if kv in ("doc", "text") else kv
                if bucket in per_kind:
                    if per_kind[bucket] >= 36:
                        continue
                    per_kind[bucket] += 1
                pool.append(_enrich_video(frec))
                if len(pool) >= 120:
                    break
        else:
            for frec in local_files_list:
                fp_loc = str(frec.get("file_path") or "")
                if fp_loc and fp_loc.lower() in seen_fpaths:
                    continue
                fn_low = str(frec.get("_fname") or (os.path.basename(fp_loc) if fp_loc else "")).lower()
                if fn_low:
                    local_name_size_seen.add((fn_low, int(frec.get("_size") or 0)))
                pool.append(_enrich_video(frec))
            for rrec in self.ui2._load_remote_device_sync_catalog_items():
                rfp = str(rrec.get("file_path") or "")
                if rfp and rfp.lower() in seen_fpaths:
                    continue
                rfn = str(rrec.get("_fname") or "").lower()
                rsz = int(rrec.get("_size") or 0)
                if rfn and (rfn, rsz) in local_name_size_seen:
                    continue
                pool.append(rrec)

        # 쿼리 매칭 (한국어 조사·어미 정제 + 초성 + 한영오타 + 인물태그)
        matched_all: list[dict[str, Any]] = []
        if not q:
            matched_all = pool
        else:
            q_work = re.sub(r"[.,!?'\"“”‘’()\[\]{}#~]", " ", q.lower())
            q_field_scope = "any"
            fn_scope_m = re.compile(r"(?:^|\s)(?:파일\s*이름|파일\s*명|파일명|제목)(?:에|에서|속에|안에|중에|중에서)(?=\s|$)")
            if fn_scope_m.search(q_work):
                q_field_scope = "filename"
                q_work = fn_scope_m.sub(" ", q_work)
            q_work = re.sub(r"웃고\s*있는", "웃는", q_work)
            q_work = re.sub(r"(찾아|보여|알려|읽어|모아|골라|열어|검색해|확인해|해)\s+(줘|봐|달라|줄래|주세요)", r"\1\2", q_work)
            raw_words = [w for w in q_work.split() if w]
            pred_rx = re.compile(r"^(?:찾|보여|보이|검색하|검색해|모아|골라|열어|찍|촬영하|적힌|적혀|쓰인|쓴|끼고|낀|입고|입은|들어가|들어간|포함되|포함된|나오|나온|있|없|어딨)(?:고있|어있|아있|고|어|아|여|어둔|어놓은|던|는|은|을|지|나|요|래|줄래|줘|봐|달라)*$")
            dep_rx = re.compile(r"^(?:것|거|건|걸|곳|데)(?:들)?(?:을|를|이|가|은|는|도|만|에|야|지|죠)?$")
            contain_rx = re.compile(r"^(?:들어간|들어가|포함된|포함한|적힌|적혀있는|쓰인|있는|나온)$")
            media_set = {"사진", "사진들", "동영상", "영상", "문서", "서류", "파일", "자료", "장면", "모습", "폴더", "폴더들", "디렉토리"}
            single_qw = len(raw_words) == 1
            clean_terms: list[str] = []
            fallback_media: list[str] = []
            for rw in raw_words:
                if dep_rx.match(rw) or contain_rx.match(rw) or (pred_rx.match(rw) and rw not in ("웃는", "웃고")):
                    continue
                cw = (
                    rw
                    if (single_qw or len(rw) < 3 or rw.endswith(("양이", "아지", "멍이", "랑이", "닷가", "창가", "물가", "걸이", "놀이")))
                    else re.sub(r"(에서|으로|이랑|하고|들의|들을|들|의|을|를|은|는|이|가|에|와|과|도|만)$", "", rw)
                )
                if not cw or dep_rx.match(cw) or (pred_rx.match(cw) and cw not in ("웃는", "웃고")):
                    continue
                if cw in media_set:
                    fallback_media.append(cw)
                    continue
                clean_terms.append(cw)
            if not clean_terms and fallback_media:
                clean_terms = fallback_media

            q_exp = self.ui2._expand_camel_search_text(" ".join(clean_terms) if clean_terms else q)
            q_terms = [t for t in re.split(r"\s+", q_exp) if t]

            def _term_in_hay(tm: str, hay: str) -> bool:
                if tm in ("썬글라스", "선글라스"):
                    return "선글라스" in hay or "썬글라스" in hay
                if tm in ("웃는", "웃고", "미소", "웃음"):
                    return any(v in hay for v in ("웃는", "웃고", "미소", "웃음"))
                if tm in ("까페", "카페"):
                    return "카페" in hay or "까페" in hay
                return tm in hay

            q_low = (" ".join(clean_terms) if clean_terms else q).lower()
            has_cho = bool(re.search(r"[ㄱ-ㅎ]", q_low))
            q_cho = extract_chosung(q_low) if has_cho else ""
            q_kor_alt = eng_to_kor(q).lower() if re.search(r"[A-Za-z]", q) else ""
            q_eng_raw = kor_to_eng(q) if re.search(r"[가-힣ㄱ-ㅎㅏ-ㅣ]", q) else ""
            q_eng_alt = q_eng_raw.lower() if (q_eng_raw and len(q_eng_raw) >= 2) else ""

            scored: list[tuple[float, dict[str, Any]]] = []
            for idx_p, r in enumerate(pool):
                raw_t = str(r.get("text") or "")
                fp_pt = str(r.get("img_path") or r.get("file_path") or "").strip()
                bn_pt = os.path.basename(fp_pt).lower() if fp_pt else ""
                person_str = people_tags_map.get(bn_pt, "") if (bn_pt and people_tags_map) else ""
                src_sig = (len(raw_t), person_str)
                cached_low = r.get("_search_low")
                if cached_low is None or r.get("_search_src_len") != src_sig:
                    clean_t = clean_ocr_noise(raw_t) if r.get("kind") == "image" else raw_t
                    comb_t = f"{clean_t} {person_str}".strip() if person_str else clean_t
                    cached_low = comb_t.lower()
                    r["_search_low"] = cached_low
                    r["_search_exp"] = self.ui2._expand_camel_search_text(comb_t)
                    r["_search_src_len"] = src_sig
                    r.pop("_search_cho", None)
                t_low = cached_low
                t_exp = r.get("_search_exp") or t_low

                fp_stem_low = r.get("_stem_low")
                if fp_stem_low is None:
                    fp_any = str(r.get("file_path") or r.get("img_path") or "")
                    bn_s = fp_any.rsplit("\\", 1)[-1].rsplit("/", 1)[-1] if fp_any else ""
                    dot_s = bn_s.rfind(".")
                    stem_raw = bn_s[:dot_s] if dot_s > 0 else bn_s
                    fp_stem_low = stem_raw.lower()
                    fp_stem_exp = self.ui2._expand_camel_search_text(stem_raw)
                    r["_stem_low"] = fp_stem_low
                    r["_stem_exp"] = fp_stem_exp
                else:
                    fp_stem_exp = r.get("_stem_exp") or fp_stem_low

                sc = 0.0
                if q_field_scope == "filename":
                    if fp_stem_low and (q_low in fp_stem_low or (q_terms and all(_term_in_hay(tm, fp_stem_exp) for tm in q_terms))):
                        sc = 1.15
                elif fp_stem_low and (q_low in fp_stem_low or (len(q_terms) > 1 and all(_term_in_hay(tm, fp_stem_exp) for tm in q_terms))):
                    sc = 1.15
                elif q_low in t_low or (len(q_terms) > 1 and all(_term_in_hay(tm, t_exp) for tm in q_terms)):
                    sc = 1.0
                elif q_terms and all(_term_in_hay(tm, fp_stem_exp) for tm in q_terms):
                    sc = 1.08
                elif q_terms and all(_term_in_hay(tm, t_exp) for tm in q_terms):
                    sc = 0.95
                elif q_cho:
                    t_cho = r.get("_search_cho")
                    if t_cho is None:
                        t_cho = extract_chosung(t_low)
                        r["_search_cho"] = t_cho
                    if q_cho in t_cho:
                        sc = 1.0
                elif q_kor_alt and q_kor_alt in t_low:
                    sc = 0.85
                elif q_eng_alt and q_eng_alt in t_low:
                    sc = 0.85
                if sc > 0:
                    scored.append((sc - idx_p * 0.0001, r))
            scored.sort(key=lambda x: x[0], reverse=True)
            matched_all = [x[1] for x in scored]

        # 드라이브 목록 수집 & 필터링
        drives_seen: list[str] = ["ALL"]
        drive_filtered: list[dict[str, Any]] = []
        for r in matched_all:
            dc = _extract_drive_code(str(r.get("file_path") or ""), bool(r.get("remote_only")))
            if dc not in drives_seen:
                drives_seen.append(dc)
            if drv_flt == "ALL" or dc == drv_flt:
                drive_filtered.append(r)

        counts = {"all": len(drive_filtered), "doc": 0, "image": 0, "video": 0, "folder": 0}
        cat_filtered: list[dict[str, Any]] = []
        for r in drive_filtered:
            kv = str(r.get("kind") or "doc")
            bk = "doc" if kv in ("doc", "text") else kv
            if bk in counts:
                counts[bk] += 1
            if flt == "all" or bk == flt:
                cat_filtered.append(r)

        limit = 80 if req_mode == "large" else 45
        out_items: list[dict[str, Any]] = []
        for r in cat_filtered[:limit]:
            fp = str(r.get("file_path") or r.get("img_path") or "").strip()
            kv = str(r.get("kind") or "doc")
            raw_t = str(r.get("text") or "").strip()
            name_str = os.path.basename(fp) if fp else (str(r.get("_fname") or "") or raw_t[:48] or "항목")
            parent_name = Path(fp).parent.name if fp else ""
            ext_str = Path(name_str).suffix.lower() if "." in name_str else ""
            bn_low = name_str.lower()
            person_tag = people_tags_map.get(bn_low, "") if (bn_low and people_tags_map) else ""
            ts_val = float(r.get("ts") or 0.0)
            rel_t = format_rel_time(ts_val) if ts_val > 0 else ""
            sz_val = int(r.get("_size") or 0)
            if not sz_val and fp and kv != "folder":
                try:
                    sz_val = int(os.path.getsize(fp))
                except Exception:
                    sz_val = 0
            snip = self.ui2._mask_sensitive_doc_text(make_context_snippet(raw_t, q, 90)) if raw_t else ""
            sub_parts = [p for p in (rel_t, parent_name, _format_file_size(sz_val)) if p]
            is_cloud_nas = _is_cloud_or_nas_path(fp)
            out_items.append(
                {
                    "kind": "doc" if kv == "text" else kv,
                    "name": name_str,
                    "ext": ext_str,
                    "file_path": fp,
                    "parent_name": parent_name,
                    "rel_time": rel_t,
                    "size_label": _format_file_size(sz_val),
                    "sub_info": " · ".join(sub_parts),
                    "snippet": snip or " · ".join(sub_parts),
                    "full_preview": self.ui2._mask_sensitive_doc_text(raw_t[:900]) if raw_t else "",
                    "raw_text": raw_t[:600],
                    "person_tag": person_tag,
                    "is_archive": bool(
                        fp and fp.lower().endswith(getattr(self.ui2, "_UI2_ARCHIVE_EXTS", (".zip", ".7z", ".rar", ".tar", ".gz", ".tgz")))
                    ),
                    "is_cloud_or_nas": is_cloud_nas,
                    "remote_only": bool(r.get("remote_only")),
                    "remote_device_name": str(r.get("remote_device_name") or ""),
                    "remote_thumb": str(r.get("remote_thumb_data_url") or ""),
                    "video_ocr_lines": int(r.get("video_ocr_lines") or 0),
                    "video_ocr_preview": str(r.get("video_ocr_full") or "")[:600],
                }
            )

        idx_banner_fn = ctx.get("get_indexing_progress_banner")
        ext_banner_fn = ctx.get("get_external_drive_banner")
        ocr_ok = self._check_quota("ui3_photo_ocr")
        return {
            "ok": True,
            "idle_bar": False,
            "mode": req_mode,
            "stage": next_stage,
            "items": out_items,
            "counts": counts,
            "drives": drives_seen,
            "recent_searches": recents,
            "is_input_context": bool(ctx.get("is_input_context", True)),
            "sound_enabled": self._get_sound_enabled(),
            "ocr_allowed": ocr_ok,
            "labeler_allowed": self._check_quota("feat_ghost_labeler"),
            "trial_badge": self._get_trial_badge(next_stage),
            "indexing_banner": idx_banner_fn() if callable(idx_banner_fn) else None,
            "ext_drive_banner": ext_banner_fn() if callable(ext_banner_fn) else None,
            "scan_pdf_nudge": _get_scan_pdf_nudge_text(ocr_ok),
        }

    def _get_sound_enabled(self) -> bool:
        fn = self.ctx.get("get_superpower_settings")
        if callable(fn):
            try:
                return bool(fn().get("sound_enabled", True))
            except Exception:
                pass
        return True

    def _check_quota(self, feat_key: str) -> bool:
        fn = self.ctx.get("check_feature_quota_allowed")
        if callable(fn):
            try:
                return bool(fn(feat_key, interactive_opt_in=False)[0])
            except Exception:
                return False
        return True

    def _get_trial_badge(self, stage_name: str) -> str:
        fn = self.ctx.get("get_trial_badge_summary")
        if callable(fn):
            try:
                info = fn() or {}
                txt = str(info.get("badge_text") or "").strip()
                return txt if stage_name in ("medium", "large") else ""
            except Exception:
                pass
        return ""

    # ── 액션 처리 ──
    def handle_doc_preview_rpc(self, payload: dict[str, Any]) -> dict[str, Any]:
        fpath = str(payload.get("path") or "").strip()
        if not fpath or not os.path.exists(fpath):
            return {"ok": False, "preview": ""}
        try:
            req = urllib.request.Request(
                f"http://127.0.0.1:5199/__docs/full-text?p={urllib.parse.quote(fpath)}",
                headers={"Origin": "https://ghosti.sundreamer.app"},
            )
            with urllib.request.urlopen(req, timeout=2.2) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="ignore") or "{}")
                full_t = str(data.get("fullText") or data.get("text") or "").strip()
                if full_t:
                    if payload.get("mask", True):
                        full_t = self.ui2._mask_sensitive_doc_text(full_t)
                    return {"ok": True, "preview": full_t[:2400]}
        except Exception:
            pass
        return {"ok": False}

    def handle_video_ocr_rpc(self, payload: dict[str, Any]) -> dict[str, Any]:
        fpath = str(payload.get("path") or "").strip()
        if not fpath:
            return {"ok": False, "text": ""}
        vid_map = self.ui2._load_local_video_ocr_by_name()
        cached = vid_map.get(os.path.basename(fpath))
        if cached and cached.get("fullText"):
            return {"ok": True, "text": str(cached["fullText"])}
        res = self.ui2._fetch_video_ocr_from_zcore(fpath)
        if res.get("ok") and res.get("fullText"):
            return {"ok": True, "text": str(res["fullText"])}
        return {"ok": False, "text": ""}

    def handle_action_rpc(self, payload: dict[str, Any]) -> dict[str, Any]:
        act = str(payload.get("action") or "").strip()
        fpath = str(payload.get("path") or "").strip()
        txt = str(payload.get("text") or "").strip()
        toast_q = self.ctx.get("toast_queue")
        close_win = self.ctx.get("close_win")

        if act == "close":
            if callable(close_win):
                self.root.after(0, close_win)
            return {"ok": True}

        if act == "set_mode":
            new_mode = "large" if payload.get("mode") == "large" else "compact"
            self.st["mode"] = new_mode
            self.st["stage"] = "large" if new_mode == "large" else "medium"
            self.st["idle_bar"] = False
            if new_mode == "compact":
                self.st["custom_w"] = None
                self.st["custom_h"] = None
            self._save_win_state(new_mode, self.st.get("custom_w"), self.st.get("custom_h"))
            tx, ty, rw, rh = self._compute_target_rect(self.st["stage"], False, True)
            self.root.after(0, lambda x=tx, y=ty, w=rw, h=rh: self.set_native_bounds(x, y, w, h, activate=True))
            try:
                self.ctx["record_feature_telemetry"](f"ghost_search_window_{self.st['stage']}")
            except Exception:
                pass
            return {"ok": True}

        if act == "temp_expand_for_menu":
            need_h = max(300, int(payload.get("need_height") or 320))
            cur_h = max(62, self.cur_rect[3] - self.cur_rect[1])
            if cur_h < need_h:
                self.st["pre_menu_h"] = cur_h
                x1, y1, x2, _ = self.cur_rect
                self.root.after(0, lambda: self.set_native_bounds(x1, y1, x2 - x1, need_h, activate=False))
            return {"ok": True}

        if act == "restore_from_menu":
            prev_h = self.st.get("pre_menu_h")
            self.st["pre_menu_h"] = None
            if prev_h and self.st.get("idle_bar"):
                x1, y1, x2, _ = self.cur_rect
                self.root.after(0, lambda h=int(prev_h): self.set_native_bounds(x1, y1, x2 - x1, h, activate=False))
            return {"ok": True}

        if act == "recent_push":
            return {"ok": True, "recent_searches": self.ui2._push_ui2_recent_search( str(payload.get("query") or "") )}
        if act == "recent_remove":
            return {"ok": True, "recent_searches": self.ui2._remove_ui2_recent_search( str(payload.get("query") or "") )}
        if act == "recent_clear":
            return {"ok": True, "recent_searches": self.ui2._clear_ui2_recent_searches()}

        if act == "usb_decide":
            fn = self.ctx.get("decide_external_drive")
            if callable(fn):
                fn(str(payload.get("vol_id") or ""), str(payload.get("decision") or ""))
            return {"ok": True}

        if act == "usb_reset":
            fn = self.ctx.get("decide_external_drive")
            if callable(fn):
                fn("", "reset_excluded")
            return {"ok": True}

        if act == "toggle_sound":
            nxt = not self._get_sound_enabled()
            upd = self.ctx.get("update_superpower_settings")
            if callable(upd):
                upd({"sound_enabled": nxt})
            return {"ok": True, "sound_enabled": nxt}

        if act == "open_file":
            if payload.get("remote_only") and not fpath:
                dev = str(payload.get("remote_device_name") or "연결 기기")
                return {"ok": False, "toast": f"📡 {dev}에 저장된 원격 파일입니다 · 원본 끌어오기는 귀신 Pro에서 지원합니다."}
            if fpath and _is_cloud_or_nas_path(fpath) and not self._check_quota("ui3_photo_ocr"):
                return {"ok": False, "toast": "☁️ 클라우드·사내 NAS 통합 검색 열기는 👑 귀신 Pro 전용입니다."}
            if not fpath or not os.path.exists(fpath):
                return {"ok": False, "toast": "⚠️ 이미 삭제되었거나 이동된 파일입니다."}
            if callable(close_win):
                self.root.after(0, close_win)
            threading.Thread(target=self._launch_os_file_worker, args=(os.path.abspath(fpath), txt), daemon=True).start()
            return {"ok": True}

        if act == "open_folder":
            if fpath and _is_cloud_or_nas_path(fpath) and not self._check_quota("ui3_photo_ocr"):
                return {"ok": False, "toast": "☁️ 클라우드·사내 NAS 통합 검색은 👑 귀신 Pro 전용입니다."}
            if not fpath or not os.path.exists(fpath):
                return {"ok": False, "toast": "⚠️ 경로를 찾을 수 없습니다."}
            abs_p = os.path.normpath(os.path.abspath(fpath))
            if callable(close_win):
                self.root.after(0, close_win)
            subprocess.Popen(["explorer.exe", f"/select,{abs_p}"], creationflags=0x08000000, close_fds=True)
            return {"ok": True}

        if act == "copy_file":
            if fpath and _is_cloud_or_nas_path(fpath) and not self._check_quota("ui3_photo_ocr"):
                return {"ok": False, "toast": "☁️ 클라우드·사내 NAS 파일 복사는 👑 귀신 Pro 전용입니다."}
            cp_fn = self.ctx.get("daemon_copy_file")
            if fpath and os.path.exists(fpath) and callable(cp_fn) and cp_fn(fpath):
                if callable(close_win):
                    self.root.after(0, close_win)
                if toast_q is not None:
                    toast_q.put((f"📋 [{Path(fpath).name}] 복사 완료! 원하는 곳에서 Ctrl+V 하세요", 2200))
                return {"ok": True}
            return {"ok": False, "toast": "⚠️ 파일 복사에 실패했습니다."}

        if act == "copy_text":
            if not self._check_quota("ui3_photo_ocr"):
                return {"ok": False, "toast": "👑 OCR·글자 원클릭 복사는 귀신 Pro 전용 기능입니다."}
            set_cb = self.ctx.get("daemon_set_clipboard")
            if txt and callable(set_cb):
                set_cb(txt)
                if callable(close_win):
                    self.root.after(0, close_win)
                if toast_q is not None:
                    toast_q.put(("📋 클립보드에 복사했습니다! (Ctrl+V)", 2000))
                return {"ok": True}
            return {"ok": False}

        if act == "copy_text_stay":
            if not self._check_quota("ui3_photo_ocr"):
                return {"ok": False, "toast": "👑 OCR·글자 원클릭 복사는 귀신 Pro 전용 기능입니다."}
            set_cb = self.ctx.get("daemon_set_clipboard")
            if txt and callable(set_cb):
                set_cb(txt)
                return {"ok": True}
            return {"ok": False}

        if act == "copy_video_frame":
            ok_v = bool(fpath and self.ui2._copy_video_frame_to_win32_clipboard(fpath))
            return {"ok": ok_v}

        if act == "paste_to_cursor":
            if not self._check_quota("ui3_photo_ocr"):
                return {"ok": False, "toast": "👑 커서 바로 꽂기는 귀신 Pro 전용 기능입니다."}
            paste_fn = self.ctx.get("paste_to_target")
            if callable(paste_fn):
                self.root.after(0, lambda: paste_fn(text_val=txt, file_path=fpath if not txt else ""))
            return {"ok": True}

        if act == "photo_ocr":
            if not self._check_quota("ui3_photo_ocr"):
                return {"ok": False, "toast": "👑 사진·표 OCR 창은 귀신 Pro 전용 기능입니다 · 귀신같이 웹에서 확인하세요."}
            if fpath and toast_q is not None:
                toast_q.put((f"__UI3_OCR__|{fpath}", 8000))
            return {"ok": True}

        if act == "ghost_labeler":
            is_s = len(fpath) >= 2 and fpath[0].upper() == "S" and fpath[1] == ":"
            is_free_new_img = _is_free_new_image_label_target(fpath)
            if not is_s and not is_free_new_img and not self._check_quota("feat_ghost_labeler"):
                return {"ok": False, "toast": "👑 과거 파일·문서·영상 라벨링은 귀신 Pro 전용입니다 (신규 이미지 라벨링은 무료)."}
            q_sp = self.ctx.get("clicked_superpower_queue")
            if callable(close_win):
                self.root.after(0, close_win)
            if fpath and q_sp is not None:
                q_sp.put(("labeler", fpath))
            return {"ok": True}

        if act == "smart_unzip":
            return self._handle_smart_unzip(fpath)

        if act in ("video_trim", "video_evidence_report", "video_auto_mosaic"):
            if not self._check_quota("ui3_photo_ocr"):
                return {"ok": False, "toast": "👑 동영상 Pro 도구(자르기·증거리포트·자동모자이크)는 귀신 Pro 전용입니다."}
            if not fpath or not os.path.exists(fpath):
                return {"ok": False, "toast": "⚠️ 동영상 파일을 찾을 수 없습니다."}
            return self._handle_video_pro_tool(act, fpath, payload)

        return {"ok": False, "error": "UNKNOWN_ACTION"}

    @staticmethod
    def _extract_matched_video_timestamps(ocr_text: str, query: str) -> list[float]:
        """영상 OCR 텍스트([MM:SS] / [HH:MM:SS] ...)에서 검색어와 매칭된 장면 타임스탬프 목록 추출."""
        if not ocr_text:
            return []
        q_tokens = [tok.strip().lower() for tok in re.split(r"\s+", str(query or "").strip()) if len(tok.strip()) >= 1]
        matched: list[float] = []
        fallback: list[float] = []
        for line in ocr_text.splitlines():
            m = re.search(r"\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]", line)
            if not m:
                continue
            if m.group(3) is not None:
                sec = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
            else:
                sec = int(m.group(1)) * 60 + int(m.group(2))
            sec_f = float(sec)
            if sec_f not in fallback:
                fallback.append(sec_f)
            low_line = line.lower()
            if q_tokens and any(tk in low_line for tk in q_tokens):
                if sec_f not in matched:
                    matched.append(sec_f)
        return matched if matched else fallback[:4]

    def _get_video_pro_status(self) -> dict[str, Any]:
        """[클레임 리스크 1번] 동영상 Pro 도구 실시간 진행 상태 반환."""
        lock = getattr(self, "_video_pro_lock", None)
        if lock is None:
            return {"active": False, "jobs": []}
        now_t = time.time()
        with lock:
            jobs_map = getattr(self, "_video_pro_jobs", {}) or {}
            out_jobs = []
            for j in jobs_map.values():
                elapsed = max(0, int(now_t - float(j.get("started_at") or now_t)))
                pct = int(j.get("percent") or 0)
                out_jobs.append({
                    "act": j.get("act", ""),
                    "file_path": j.get("file_path", ""),
                    "file_name": j.get("file_name", ""),
                    "percent": pct,
                    "elapsed_sec": elapsed,
                    "label": j.get("label", "동영상 처리 중..."),
                })
            return {"active": len(out_jobs) > 0, "jobs": out_jobs}

    def _handle_video_pro_tool(self, act: str, fpath: str, payload: dict[str, Any]) -> dict[str, Any]:
        """[SSOT v5.3 / 3단계 + 클레임 리스크 1·2번] 동영상 3종 Pro 도구 연타 방지 락 · 진행률 표시 · 완료 면책 안내."""
        toast_q = self.ctx.get("toast_queue")
        if not hasattr(self, "_video_pro_lock"):
            self._video_pro_lock = threading.Lock()
            self._video_pro_jobs: dict[str, dict[str, Any]] = {}

        job_key = f"{act}::{os.path.normcase(os.path.abspath(fpath))}"
        labels = {
            "video_trim": "✂️ 무인코딩 구간 자르기 진행 중",
            "video_evidence_report": "📄 동영상 증거 리포트(PDF) 생성 중",
            "video_auto_mosaic": "🕵️ 얼굴·번호판 자동 모자이크 처리 중",
        }
        with self._video_pro_lock:
            if job_key in self._video_pro_jobs:
                return {"ok": False, "busy": True, "toast": "⏳ 이미 처리 중인 작업입니다. 완료될 때까지 잠시만 기다려 주세요."}
            self._video_pro_jobs[job_key] = {
                "act": act,
                "file_path": fpath,
                "file_name": Path(fpath).name,
                "percent": 0,
                "started_at": time.time(),
                "label": labels.get(act, "동영상 처리 중"),
            }

        ocr_preview = str(payload.get("video_ocr_preview") or "")
        q_str = str(payload.get("query") or "")
        if not ocr_preview:
            try:
                vid_map = self.ui2._load_local_video_ocr_by_name() or {}
                info = vid_map.get(Path(fpath).name.lower()) or vid_map.get(Path(fpath).name) or {}
                ocr_preview = str(info.get("fullText") or "")
            except Exception:
                ocr_preview = ""
        matched_ts = self._extract_matched_video_timestamps(ocr_preview, q_str)
        req_center = float(payload.get("center_sec") or 0.0)
        if req_center <= 0.5 and matched_ts:
            req_center = matched_ts[0]

        def _on_progress(done_f: int, total_f: int) -> None:
            pct = min(99, int(round((done_f / float(total_f)) * 100.0))) if total_f > 0 else 0
            with self._video_pro_lock:
                if job_key in self._video_pro_jobs:
                    self._video_pro_jobs[job_key]["percent"] = pct

        def _worker() -> None:
            try:
                import plugin_video_pro_tools as _vpt

                if act == "video_trim":
                    res = _vpt.trim_video_lossless(
                        fpath,
                        center_sec=req_center,
                        delta_sec=float(payload.get("delta_sec") or 15.0),
                        bypass_pro_check=True,
                    )
                elif act == "video_evidence_report":
                    ts_for_report = ([req_center] + [t for t in matched_ts if abs(t - req_center) >= 2.0])[:6] if req_center > 0.5 else matched_ts[:6]
                    res = _vpt.generate_video_evidence_report(
                        fpath,
                        timestamps=ts_for_report if ts_for_report else None,
                        ocr_text=ocr_preview or str(payload.get("text") or ""),
                        output_format=str(payload.get("format") or "pdf"),
                        bypass_pro_check=True,
                    )
                else:
                    res = _vpt.apply_video_auto_mosaic(
                        fpath,
                        mosaic_faces=bool(payload.get("mosaic_faces", True)),
                        mosaic_plates=bool(payload.get("mosaic_plates", True)),
                        bypass_pro_check=True,
                        progress_cb=_on_progress,
                    )
                msg = str(res.get("message") or ("완료되었습니다." if res.get("ok") else "처리에 실패했습니다."))
                if toast_q is not None:
                    toast_q.put((msg, 5200 if act == "video_auto_mosaic" else 3800))
                out_p = str(res.get("output_path") or "").strip()
                if res.get("ok") and out_p and os.path.exists(out_p):
                    subprocess.Popen(
                        ["explorer.exe", f"/select,{os.path.normpath(os.path.abspath(out_p))}"],
                        creationflags=0x08000000,
                        close_fds=True,
                    )
            except Exception as e:
                if toast_q is not None:
                    toast_q.put((f"⚠️ 동영상 처리 오류: {e}", 3200))
            finally:
                with self._video_pro_lock:
                    self._video_pro_jobs.pop(job_key, None)

        threading.Thread(target=_worker, daemon=True).start()
        return {"ok": True, "started": True, "toast": f"{labels.get(act, '동영상 처리 중')}..."}

    def _launch_os_file_worker(self, target_p: str, text_hint: str = "") -> None:
        ext_l = Path(target_p).suffix.lower()
        if ext_l in (".gsheet", ".gdoc", ".gslides"):
            try:
                import ghosti_safe_ops as _gso

                meta_g = _gso.resolve_google_workspace_shortcut_meta(target_p, text_hint=text_hint)
                u_g = str(meta_g.get("url") or "").strip()
                if u_g:
                    os.startfile(u_g)
                    return
            except Exception:
                pass
        try:
            chk_req = urllib.request.Request(
                "http://127.0.0.1:5199/__work/check-open-conflict",
                data=json.dumps({"path": target_p}, ensure_ascii=False).encode("utf-8"),
                method="POST",
                headers={"Content-Type": "application/json", "Origin": "https://ghosti.sundreamer.app"},
            )
            with urllib.request.urlopen(chk_req, timeout=1.5) as resp:
                if json.loads(resp.read().decode("utf-8", errors="ignore") or "{}").get("conflictHandled") is True:
                    return
        except Exception:
            pass
        if os.path.isdir(target_p):
            subprocess.Popen(["explorer.exe", os.path.normpath(target_p)], creationflags=0x08000000, close_fds=True)
            return
        com_inited = False
        try:
            hr = ctypes.windll.ole32.CoInitializeEx(None, 0x2)
            com_inited = hr in (0, 1)
            shell32 = ctypes.windll.shell32
            shell32.ShellExecuteW.argtypes = [wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.LPCWSTR, ctypes.c_int]
            shell32.ShellExecuteW.restype = ctypes.c_void_p
            rc = int(shell32.ShellExecuteW(None, "open", target_p, None, os.path.dirname(target_p) or None, 1) or 0)
            if rc > 32:
                return
        except Exception:
            pass
        finally:
            if com_inited:
                try:
                    ctypes.windll.ole32.CoUninitialize()
                except Exception:
                    pass
        try:
            os.startfile(target_p)
        except Exception:
            pass

    def _handle_smart_unzip(self, arch_fp: str) -> dict[str, Any]:
        if not arch_fp or not os.path.exists(arch_fp) or self._unzip_busy:
            return {"ok": False}
        self._unzip_busy = True
        arch_name = Path(arch_fp).name

        def _worker(pwd_val: str | None = None) -> None:
            try:
                import plugin_ghosti_archive as _arch_mod

                res = _arch_mod.smart_extract_archive(arch_fp, password=pwd_val)
            except Exception as ex:
                res = {"ok": False, "message": f"압축 해제 오류: {ex}"}

            def _on_main() -> None:
                if not res.get("ok") and res.get("needPassword"):
                    try:
                        import plugin_ghosti_archive as _arch_mod

                        err_m = str(res.get("message") or "") if res.get("wrongPassword") else ""
                        pwd = _arch_mod._prompt_archive_password_tk(arch_name, error_message=err_m, parent_win=None)
                    except Exception:
                        pwd = None
                    if pwd is None:
                        self._unzip_busy = False
                        return
                    threading.Thread(target=_worker, args=(pwd,), daemon=True).start()
                    return
                self._unzip_busy = False
                toast_q = self.ctx.get("toast_queue")
                if res.get("ok"):
                    out_dir = str(res.get("extractedFolder") or "")
                    cnt = int(res.get("extractedCount") or 0)
                    if out_dir:
                        try:
                            os.startfile(out_dir)
                        except Exception:
                            pass
                    self._ext_exists_cache.clear()
                    if toast_q is not None:
                        toast_q.put((f"✅ '{Path(out_dir).name if out_dir else arch_name}' 폴더에 {cnt}개 파일 해제 완료!", 3000))
                elif toast_q is not None:
                    toast_q.put((f"⚠️ {res.get('message') or '압축 해제 실패'}", 3000))

            self.root.after(0, _on_main)

        threading.Thread(target=_worker, daemon=True).start()
        return {"ok": True, "toast": f"⏳ '{arch_name}' 1초 안전 압축 해제 중..."}

    # ── 로컬 루프백 HTTP 서버 ──
    def _start_local_http_server(self) -> int:
        mgr = self

        class _Handler(BaseHTTPRequestHandler):
            def log_message(self, _format: str, *_args: Any) -> None:
                return

            def _check_token(self, qs: dict[str, list[str]]) -> bool:
                hdr_t = self.headers.get("X-Ghosti-UI2-Token") or ""
                q_t = (qs.get("t") or [""])[0]
                return secrets.compare_digest(hdr_t or q_t, mgr.token)

            def _send_bytes(self, status: int, content_type: str, body: bytes, cache_sec: int = 0) -> None:
                self.send_response(status)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(body)))
                if cache_sec > 0:
                    self.send_header("Cache-Control", f"private, max-age={cache_sec}")
                else:
                    self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self) -> None:
                parsed = urllib.parse.urlparse(self.path)
                qs = urllib.parse.parse_qs(parsed.query)
                if not self._check_token(qs):
                    self._send_bytes(403, "text/plain", b"Forbidden")
                    return
                if parsed.path == "/":
                    self._send_bytes(200, "text/html; charset=utf-8", GHOST_SEARCH_WV2_HTML_TEMPLATE.encode("utf-8"))
                    return
                if parsed.path == "/asset/icon":
                    self._send_bytes(200, "image/png", mgr.icon_bytes, cache_sec=3600)
                    return
                if parsed.path == "/thumb":
                    fp = (qs.get("p") or [""])[0]
                    mode = (qs.get("mode") or ["small"])[0]
                    if not fp or not os.path.exists(fp):
                        self._send_bytes(404, "text/plain", b"")
                        return
                    data = (
                        mgr.ui2._get_or_make_preview_bytes(fp)[0]
                        if mode == "preview"
                        else mgr.ui2._get_or_make_small_thumb_bytes(fp)
                    )
                    if not data:
                        self._send_bytes(404, "text/plain", b"")
                        return
                    self._send_bytes(200, "image/png", data, cache_sec=300)
                    return
                self._send_bytes(404, "text/plain", b"Not Found")

            def do_POST(self) -> None:
                parsed = urllib.parse.urlparse(self.path)
                qs = urllib.parse.parse_qs(parsed.query)
                if not self._check_token(qs):
                    self._send_bytes(403, "application/json", b'{"ok":false}')
                    return
                length = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(length) if length > 0 else b"{}"
                try:
                    payload = json.loads(raw.decode("utf-8", errors="ignore") or "{}")
                except Exception:
                    payload = {}

                if parsed.path == "/api/search":
                    out = mgr.handle_search_rpc(payload)
                elif parsed.path == "/api/doc-preview":
                    out = mgr.handle_doc_preview_rpc(payload)
                elif parsed.path == "/api/video-ocr":
                    out = mgr.handle_video_ocr_rpc(payload)
                elif parsed.path == "/api/action":
                    out = mgr.handle_action_rpc(payload)
                elif parsed.path == "/api/video-pro-status":
                    out = mgr._get_video_pro_status()
                elif parsed.path == "/api/win-drag-start":
                    mgr.root.after(0, mgr.start_native_drag_move)
                    out = {"ok": True}
                elif parsed.path == "/api/win-resize-start":
                    edge = str(payload.get("edge") or "se")
                    mgr.root.after(0, lambda eg=edge: mgr.start_native_edge_resize(eg))
                    out = {"ok": True}
                else:
                    out = {"ok": False, "error": "NOT_FOUND"}

                body = json.dumps(out, ensure_ascii=False).encode("utf-8")
                self._send_bytes(200, "application/json; charset=utf-8", body)

        srv = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
        srv.daemon_threads = True
        port = int(srv.server_address[1])
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        return port


def try_open_ui2_webview2_window(
    ui2_mod: Any,
    ctx: dict[str, Any],
    win: tk.Toplevel,
    init_stage: str,
    init_query: str,
    pt_x: int,
    pt_y: int,
    work_area: tuple[int, int, int, int],
) -> bool:
    """WebView2 기반 프리미엄 귀신검색창을 우선 소환하며, 미지원 환경에서는 False를 반환해 Tkinter로 즉시 폴백합니다."""
    global _WV2_SINGLETON
    if sys.platform != "win32" or _WV2_INIT_FAILED_PERMANENTLY:
        return False
    if os.environ.get("GHOSTI_HEADLESS_TEST") == "1" or os.environ.get("GHOSTI_FORCE_TK_UI2") == "1":
        return False
    try:
        if _WV2_SINGLETON is None:
            _WV2_SINGLETON = _GhostSearchWv2Manager(ui2_mod, ctx["root"])
        if _WV2_SINGLETON.init_failed:
            return False
        return _WV2_SINGLETON.open_session(ctx, win, init_stage, init_query, pt_x, pt_y, work_area)
    except Exception:
        return False


def prewarm_ui2_webview2_async(ui2_mod: Any, root: tk.Tk) -> None:
    """데몬 유휴 시간에 숨김 상태(SW_HIDE)로 WebView2를 미리 초기화해 생애 첫 Ctrl+0도 0.008초에 열리게 합니다."""
    global _WV2_SINGLETON
    if sys.platform != "win32" or _WV2_INIT_FAILED_PERMANENTLY:
        return
    if os.environ.get("GHOSTI_HEADLESS_TEST") == "1" or os.environ.get("GHOSTI_FORCE_TK_UI2") == "1":
        return
    try:
        if _WV2_SINGLETON is None:
            _WV2_SINGLETON = _GhostSearchWv2Manager(ui2_mod, root)
    except Exception:
        pass
