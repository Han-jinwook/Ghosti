# -*- coding: utf-8 -*-
"""
Merlin Z-Core (범용 만능 멀린 Z-코어) — 공통 Win32 네이티브 제어 코어 (core_win32.py)
========================================================================================
- 역할:
  귀신같이(plugin_ghosti_os), 센스톡(plugin_senstalk), 루미노트(plugin_lumisender) 등
  모든 내장 소프트웨어 플러그인이 공통으로 사용하는 순수 Win32 ctypes 제어 모듈입니다.
- 주요 기능:
  1. WinSta0\\Default 대화형 데스크톱 강제 바인딩 (백그라운드/트레이 스레드 키보드·창 제어 보장)
  2. AttachThreadInput 기반 무결점 창 포커스 전환 (force_foreground_window)
  3. 유니코드 텍스트 및 CF_DIB 비트맵 이미지 클립보드 주입
  4. SendInput 기반 단축키(Ctrl+V, Ctrl+F, Enter, ESC) 및 유니코드 문자열 물리 타건
  5. HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run 윈도우 시작 시 자동실행 관리
"""

import base64
import ctypes
import io
import os
import sys
import threading
import time
from ctypes import wintypes
from typing import Optional

if sys.platform == "win32":
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    gdi32 = ctypes.windll.gdi32
else:
    user32 = None
    kernel32 = None
    gdi32 = None

VK_RETURN = 0x0D
VK_ESCAPE = 0x1B
VK_CONTROL = 0x11
VK_MENU = 0x12
VK_F3 = 0x72
VK_F8 = 0x77
VK_F9 = 0x78
VK_V = 0x56
VK_F = 0x46
VK_A = 0x41
VK_BACK = 0x08

KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
SW_RESTORE = 9
SW_SHOW = 5
CF_UNICODETEXT = 13
CF_DIB = 8
GMEM_MOVEABLE = 0x0002

AUTOSTART_REG_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"
AUTOSTART_VALUE_NAME = "MerlinZCoreDaemon"
INSTALL_SYNC_LOCK = threading.Lock()


def get_persistent_zcore_exe_path() -> str:
    """포터블 Z-코어 영구 보관 표준 경로 (%LOCALAPPDATA%\\Programs\\MerlinFamily\\Merlin_Z_Core_Setup.exe)."""
    local_app = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
    return os.path.join(local_app, "Programs", "MerlinFamily", "Merlin_Z_Core_Setup.exe")


def ensure_persistent_frozen_install() -> str:
    """
    PyInstaller 패키징 실행파일(.exe + --onedir _internal/)로 실행된 경우(예: Downloads 폴더에서 실행),
    유저가 나중에 Downloads 폴더를 비우더라도 자동실행·더블클릭 압축·권한 헬퍼가 영구 작동하도록
    표준 경로(%LOCALAPPDATA%\\Programs\\MerlinFamily\\Merlin_Z_Core_Setup.exe 및 _internal\\)와
    보조 에셋(%LOCALAPPDATA%\\Ghosti\\bin\\)에 최신 바이너리를 무소음 동기화합니다.
    """
    if not getattr(sys, "frozen", False):
        return os.path.abspath(sys.executable)
    cur_exe = os.path.abspath(sys.executable)
    target_exe = get_persistent_zcore_exe_path()
    try:
        target_dir = os.path.dirname(target_exe)
        cur_dir = os.path.dirname(cur_exe)
        os.makedirs(target_dir, exist_ok=True)
        if os.path.normcase(cur_exe) != os.path.normcase(target_exe):
            import hashlib
            import shutil

            cur_internal = os.path.join(cur_dir, "_internal")
            dst_internal = os.path.join(target_dir, "_internal")
            has_onedir_internal = os.path.isdir(cur_internal)

            need_copy = not os.path.exists(target_exe) or (has_onedir_internal and not os.path.isdir(dst_internal))
            if not need_copy:
                try:
                    if os.path.getsize(cur_exe) != os.path.getsize(target_exe):
                        need_copy = True
                    else:
                        with open(cur_exe, "rb") as f1, open(target_exe, "rb") as f2:
                            need_copy = hashlib.sha256(f1.read(262144)).digest() != hashlib.sha256(f2.read(262144)).digest()
                except Exception:
                    need_copy = True
            if need_copy:
                with INSTALL_SYNC_LOCK:
                    staging_internal = os.path.join(target_dir, "_internal.staging")
                    tmp_exe = target_exe + ".tmp"
                    zombie_int: Optional[str] = None
                    zombie_exe: Optional[str] = None
                    try:
                        if has_onedir_internal:
                            if os.path.exists(staging_internal):
                                shutil.rmtree(staging_internal, ignore_errors=True)
                            shutil.copytree(cur_internal, staging_internal, dirs_exist_ok=True)
                            if os.path.exists(dst_internal):
                                cand_z_int = os.path.join(target_dir, f"_internal.zombie_{int(time.time())}")
                                try:
                                    os.replace(dst_internal, cand_z_int)
                                    zombie_int = cand_z_int
                                except OSError:
                                    pass
                            try:
                                if not os.path.exists(dst_internal):
                                    os.replace(staging_internal, dst_internal)
                                else:
                                    shutil.copytree(staging_internal, dst_internal, dirs_exist_ok=True)
                            except OSError:
                                if zombie_int and os.path.exists(zombie_int) and not os.path.exists(dst_internal):
                                    try:
                                        os.replace(zombie_int, dst_internal)
                                    except OSError:
                                        pass
                                raise
                        shutil.copy2(cur_exe, tmp_exe)
                        try:
                            os.replace(tmp_exe, target_exe)
                        except OSError:
                            try:
                                cand_z_exe = f"{target_exe}.zombie_{int(time.time())}.tmp"
                                if os.path.exists(target_exe):
                                    os.replace(target_exe, cand_z_exe)
                                    zombie_exe = cand_z_exe
                                os.replace(tmp_exe, target_exe)
                            except OSError:
                                if zombie_exe and os.path.exists(zombie_exe) and not os.path.exists(target_exe):
                                    try:
                                        os.replace(zombie_exe, target_exe)
                                    except OSError:
                                        pass
                                raise
                        if zombie_int and os.path.exists(zombie_int):
                            shutil.rmtree(zombie_int, ignore_errors=True)
                        if zombie_exe and os.path.exists(zombie_exe):
                            try:
                                os.remove(zombie_exe)
                            except OSError:
                                pass
                    finally:
                        if os.path.exists(staging_internal):
                            shutil.rmtree(staging_internal, ignore_errors=True)
                        if os.path.exists(tmp_exe):
                            try:
                                os.remove(tmp_exe)
                            except OSError:
                                pass
    except Exception:
        pass

    # target_exe가 실제로 cur_exe와 동일한 최신 바이너리로 동기화되었는지 검증
    target_synced_ok = False
    try:
        if os.path.normcase(cur_exe) == os.path.normcase(target_exe):
            target_synced_ok = True
        elif os.path.exists(target_exe) and os.path.getsize(cur_exe) == os.path.getsize(target_exe):
            import hashlib

            with open(cur_exe, "rb") as f1, open(target_exe, "rb") as f2:
                target_synced_ok = (
                    hashlib.sha256(f1.read(262144)).digest() == hashlib.sha256(f2.read(262144)).digest()
                )
    except Exception:
        target_synced_ok = False

    if not target_synced_ok and os.path.normcase(cur_exe) != os.path.normcase(target_exe):
        # 헌 집(target_exe)이 잠겨 구버전이 남아 있다면 재부팅 시 구버전이 실행되지 않도록 구버전 exe 무력화
        try:
            if os.path.exists(target_exe):
                os.replace(target_exe, f"{target_exe}.zombie_{int(time.time())}.tmp")
        except Exception:
            pass

    # 보조 에셋(아이콘 및 LGPL 7z 해제기)을 영구 경로(%LOCALAPPDATA%\Ghosti\bin)에 동기화
    try:
        import shutil

        bundle_dir = getattr(sys, "_MEIPASS", os.path.dirname(cur_exe))
        local_app = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
        ghosti_bin = os.path.join(local_app, "Ghosti", "bin")
        os.makedirs(ghosti_bin, exist_ok=True)
        ico_src = os.path.join(bundle_dir, "favicon.ico")
        ico_dst = os.path.join(ghosti_bin, "favicon.ico")
        if os.path.exists(ico_src) and (not os.path.exists(ico_dst) or os.path.getsize(ico_src) != os.path.getsize(ico_dst)):
            shutil.copy2(ico_src, ico_dst)
        z7_src_dir = os.path.join(bundle_dir, "bin", "7z")
        if os.path.isdir(z7_src_dir):
            z7_dst_dir = os.path.join(ghosti_bin, "7z")
            os.makedirs(z7_dst_dir, exist_ok=True)
            for fn in ("7z.exe", "7z.dll", "7z-LICENSE.txt"):
                s = os.path.join(z7_src_dir, fn)
                d = os.path.join(z7_dst_dir, fn)
                if os.path.exists(s) and (not os.path.exists(d) or os.path.getsize(s) != os.path.getsize(d)):
                    shutil.copy2(s, d)
    except Exception:
        pass

    final_exe = target_exe if target_synced_ok else cur_exe
    ensure_start_menu_shortcut(final_exe)
    ensure_auto_heal_scheduled_task(final_exe)
    return final_exe


def get_user_paused_flag_path() -> str:
    local_app = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
    return os.path.join(local_app, "Ghosti", "data", "user_paused_zcore.flag")


def is_user_paused_flag_set() -> bool:
    try:
        return os.path.exists(get_user_paused_flag_path())
    except Exception:
        return False


def set_user_paused_flag(paused: bool) -> None:
    try:
        p = get_user_paused_flag_path()
        if paused:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "w", encoding="utf-8") as f:
                f.write(str(int(time.time())))
        else:
            if os.path.exists(p):
                os.remove(p)
    except Exception:
        pass


def ensure_auto_heal_scheduled_task(target_exe: Optional[str] = None) -> bool:
    """
    일반 유저 PC 전원(관리자 권한 불필요, /RL LIMITED)에게 15분 주기 무소음 자가복구 예약작업
    (MerlinZCoreAutoHeal)을 자동 등록·갱신합니다.
    - 엔진이 크래시·보안앱 종료·자동 업데이트 핸드오버 실패 등으로 꺼져도 최대 15분 이내 자동 복구되어
      1시간 주기 자동 업데이트 및 로컬 브릿지가 영구 중단되는 사고를 원천 차단합니다.
    - 이미 실행 중이면 --auto-heal 인자가 풍선 알림 없이 0.05초 만에 즉시 종료합니다.
    """
    if sys.platform != "win32":
        return False
    try:
        import subprocess

        exe_path = os.path.abspath(target_exe or get_persistent_zcore_exe_path())
        if not os.path.exists(exe_path):
            return False
        task_name = "MerlinZCoreAutoHeal"
        expected_tr = f'"{exe_path}" --auto-heal'
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)

        # 이미 동일한 15분 주기 --auto-heal 예약작업이 등록되어 있으면 불필요한 재등록 생략
        try:
            q = subprocess.run(
                ["schtasks", "/Query", "/TN", task_name, "/V", "/FO", "LIST"],
                capture_output=True,
                timeout=5,
                creationflags=creation_flags,
            )
            q_out = (q.stdout or b"").decode("cp949", errors="replace")
            if q.returncode == 0 and "--auto-heal" in q_out and exe_path.lower() in q_out.lower():
                return True
        except Exception:
            pass

        res = subprocess.run(
            [
                "schtasks",
                "/Create",
                "/F",
                "/TN",
                task_name,
                "/SC",
                "MINUTE",
                "/MO",
                "15",
                "/TR",
                expected_tr,
            ],
            capture_output=True,
            timeout=10,
            creationflags=creation_flags,
        )
        return res.returncode == 0
    except Exception:
        return False


def ensure_start_menu_shortcut(target_exe: Optional[str] = None) -> bool:
    """
    Windows 시작 메뉴(%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\MerlinFamily)에
    '귀신같이 엔진 (Merlin Z-Core).lnk' 바로가기를 자동 생성·갱신합니다.
    사용자가 트레이에서 엔진을 종료했더라도 시작 메뉴에서 '귀신같이' 또는 'Merlin' 검색으로 즉시 재실행할 수 있게 합니다.
    """
    if sys.platform != "win32":
        return False
    try:
        import subprocess

        exe_path = os.path.abspath(target_exe or get_persistent_zcore_exe_path())
        if not os.path.exists(exe_path):
            return False

        appdata_roam = os.environ.get("APPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Roaming")
        programs_dir = os.path.join(appdata_roam, "Microsoft", "Windows", "Start Menu", "Programs", "MerlinFamily")
        os.makedirs(programs_dir, exist_ok=True)
        lnk_path = os.path.join(programs_dir, "귀신같이 엔진 (Merlin Z-Core).lnk")

        local_app = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
        ico_candidates = [
            os.path.join(local_app, "Ghosti", "bin", "favicon.ico"),
            os.path.join(os.path.dirname(exe_path), "_internal", "favicon.ico"),
        ]
        icon_loc = next((f"{p},0" for p in ico_candidates if os.path.exists(p)), f"{exe_path},0")

        # 1순위: pywin32 COM(WScript.Shell) — 외부 프로세스 없이 즉시 생성/검증
        try:
            import pythoncom
            import win32com.client

            pythoncom.CoInitialize()
            shell = None
            shortcut = None
            try:
                shell = win32com.client.Dispatch("WScript.Shell")
                shortcut = shell.CreateShortcut(lnk_path)
                same_target = os.path.normcase(str(shortcut.TargetPath or "")) == os.path.normcase(exe_path)
                same_icon = os.path.normcase(str(shortcut.IconLocation or "")) == os.path.normcase(icon_loc)
                if os.path.exists(lnk_path) and same_target and same_icon:
                    return True
                shortcut.TargetPath = exe_path
                shortcut.WorkingDirectory = os.path.dirname(exe_path)
                shortcut.Description = "귀신같이 엔진 (Merlin Z-Core) 실행"
                shortcut.IconLocation = icon_loc
                shortcut.Save()
                return True
            finally:
                shortcut = None
                shell = None
                pythoncom.CoUninitialize()
        except Exception:
            pass

        # 2순위 폴백: PowerShell WScript.Shell 무창 생성
        import subprocess

        def _ps_esc(s: str) -> str:
            return s.replace("'", "''")

        ps_cmd = (
            "$w = New-Object -ComObject WScript.Shell; "
            f"$s = $w.CreateShortcut('{_ps_esc(lnk_path)}'); "
            f"$s.TargetPath = '{_ps_esc(exe_path)}'; "
            f"$s.WorkingDirectory = '{_ps_esc(os.path.dirname(exe_path))}'; "
            "$s.Description = '귀신같이 엔진 (Merlin Z-Core) 실행'; "
            f"$s.IconLocation = '{_ps_esc(icon_loc)}'; "
            "$s.Save()"
        )
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        res = subprocess.run(
            ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_cmd],
            capture_output=True,
            timeout=10,
            creationflags=creation_flags,
        )
        return res.returncode == 0 and os.path.exists(lnk_path)
    except Exception:
        return False


def bind_interactive_desktop() -> bool:
    """현재 스레드를 사용자의 활성 대화형 데스크톱(WinSta0\\Default)에 직결합니다."""
    if sys.platform != "win32" or not user32:
        return False
    try:
        hdesk = user32.OpenInputDesktop(0, False, 0x01FF)
        if not hdesk:
            hdesk = user32.OpenDesktopW("Default", 0, False, 0x01FF)
        if hdesk:
            user32.SetThreadDesktop(hdesk)
            user32.CloseDesktop(hdesk)
            return True
    except Exception:
        pass
    return False


def force_foreground_window(hwnd: int) -> bool:
    """AttachThreadInput + Alt 더미 해제로 백그라운드에서도 타겟 창을 최상단 포커스로 전환합니다."""
    if sys.platform != "win32" or not user32 or not hwnd:
        return False
    try:
        bind_interactive_desktop()
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, SW_RESTORE)
        else:
            user32.ShowWindow(hwnd, SW_SHOW)

        fg_hwnd = user32.GetForegroundWindow()
        fg_tid = user32.GetWindowThreadProcessId(fg_hwnd, None) if fg_hwnd else 0
        cur_tid = kernel32.GetCurrentThreadId()
        target_tid = user32.GetWindowThreadProcessId(hwnd, None)

        attached_fg = False
        attached_target = False
        if fg_tid and fg_tid != cur_tid:
            attached_fg = bool(user32.AttachThreadInput(cur_tid, fg_tid, True))
        if target_tid and target_tid != cur_tid:
            attached_target = bool(user32.AttachThreadInput(cur_tid, target_tid, True))

        user32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)
        user32.BringWindowToTop(hwnd)
        user32.SetForegroundWindow(hwnd)
        user32.SetFocus(hwnd)

        if attached_target:
            user32.AttachThreadInput(cur_tid, target_tid, False)
        if attached_fg:
            user32.AttachThreadInput(cur_tid, fg_tid, False)
        return True
    except Exception:
        return False


def set_clipboard_unicode(text: str) -> bool:
    """Windows 클립보드에 유니코드 텍스트를 설정합니다."""
    if sys.platform != "win32":
        return False
    try:
        import win32clipboard
        import win32con

        for _ in range(5):
            try:
                win32clipboard.OpenClipboard()
                win32clipboard.EmptyClipboard()
                win32clipboard.SetClipboardData(win32con.CF_UNICODETEXT, text)
                win32clipboard.CloseClipboard()
                return True
            except Exception:
                time.sleep(0.03)
    except ImportError:
        pass

    try:
        encoded = (text + "\0").encode("utf-16-le")
        for _ in range(5):
            if user32.OpenClipboard(None):
                user32.EmptyClipboard()
                h_mem = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(encoded))
                if h_mem:
                    ptr = kernel32.GlobalLock(h_mem)
                    if ptr:
                        ctypes.memmove(ptr, encoded, len(encoded))
                        kernel32.GlobalUnlock(h_mem)
                        user32.SetClipboardData(CF_UNICODETEXT, h_mem)
                user32.CloseClipboard()
                return True
            time.sleep(0.03)
    except Exception:
        pass
    return False


def set_clipboard_image_dataurl(data_url: str) -> bool:
    """Base64 DataURL 이미지를 디코딩하여 Windows CF_DIB 비트맵 클립보드에 주입합니다."""
    if sys.platform != "win32" or not data_url:
        return False
    try:
        from PIL import Image
        import win32clipboard

        raw_b64 = data_url.split(",", 1)[1] if "," in data_url else data_url
        img_bytes = base64.b64decode(raw_b64)
        image = Image.open(io.BytesIO(img_bytes))
        if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
            bg = Image.new("RGB", image.size, (255, 255, 255))
            bg.paste(image, mask=image.convert("RGBA").split()[3])
            image = bg
        else:
            image = image.convert("RGB")

        output = io.BytesIO()
        image.save(output, "BMP")
        dib_data = output.getvalue()[14:]
        output.close()

        for _ in range(5):
            try:
                win32clipboard.OpenClipboard()
                win32clipboard.EmptyClipboard()
                win32clipboard.SetClipboardData(win32clipboard.CF_DIB, dib_data)
                win32clipboard.CloseClipboard()
                return True
            except Exception:
                time.sleep(0.04)
    except Exception:
        pass
    return False


def is_autostart_enabled(app_name: str = AUTOSTART_VALUE_NAME) -> bool:
    """윈도우 시작프로그램(HKCU\\...\\Run)에 통합 Z-코어 데몬이 등록되어 있는지 확인합니다."""
    if sys.platform != "win32":
        return False
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, AUTOSTART_REG_PATH, 0, winreg.KEY_READ) as key:
            val, _ = winreg.QueryValueEx(key, app_name)
            return bool(val and str(val).strip())
    except Exception:
        return False


def set_autostart_enabled(enable: bool, daemon_script_path: Optional[str] = None, app_name: str = AUTOSTART_VALUE_NAME) -> bool:
    """윈도우 시작 시 통합 Z-코어 트레이 데몬이 자동 실행되도록 등록 또는 해제합니다."""
    if sys.platform != "win32":
        return False
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, AUTOSTART_REG_PATH, 0, winreg.KEY_SET_VALUE) as key:
            if enable:
                is_frozen = bool(getattr(sys, "frozen", False))
                if is_frozen:
                    # PyInstaller 단일 실행파일(.exe) 환경: 영구 경로(%LOCALAPPDATA%\Programs\MerlinFamily\Merlin_Z_Core_Setup.exe) 등록!
                    # 만약 이전 폴더 잠금으로 인해 교대 폴더(MerlinFamily_live 등)에서 실행 중이고 영구 경로 exe가 비어있다면 현재 실행 중인 exe를 등록하여 부팅 누락 방지!
                    persistent_exe = ensure_persistent_frozen_install()
                    active_exe = persistent_exe if os.path.exists(persistent_exe) else os.path.abspath(sys.executable)
                    cmd = f'"{active_exe}"'
                else:
                    target_script = daemon_script_path or os.path.abspath(
                        os.path.join(os.path.dirname(__file__), "merlin_z_core_daemon.py")
                    )
                    python_exe = sys.executable
                    pythonw_exe = os.path.join(os.path.dirname(python_exe), "pythonw.exe")
                    runner = pythonw_exe if os.path.exists(pythonw_exe) else python_exe
                    cmd = f'"{runner}" "{target_script}"'
                winreg.SetValueEx(key, app_name, 0, winreg.REG_SZ, cmd)
            else:
                try:
                    winreg.DeleteValue(key, app_name)
                except FileNotFoundError:
                    pass
        return True
    except Exception:
        return False
