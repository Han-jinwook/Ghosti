#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
❖ [창 UI ②] 👻 귀신검색창 (Ghosti 본진 전담 모듈 — ghost_search_window_ui2.py)
- 관할 분담:
  * [창 UI ① 기본 귀신창] & [창 UI ③ 사진·OCR 창]: Secretary(전속비서) 전담
  * [창 UI ② 👻 귀신검색창]: Ghosti(귀신같이 본진) 전담
- 핵심 기능:
  1) 단일 51988 프로세스 내 동일 Tkinter 메인루프(ctx 주입) 위에서 0.05초 즉시 렌더링 (프로세스/포트 추가 0)
  2) [⤢ 크게(갤러리) / ⤡ 작게] 2모드 단일 토글 + 작게 모드 내 검색량·미리보기 반응형 자율 크기 조절 (520px ↔ 960×640, 120ms 디바운스)
  3) 로컬 Z-코어(5199) 동영상 화면 글자(WinRT OCR) 캐시 연동:
     - 글자 많은 영상 감지 시 👻 아기귀신 1줄 안내 메시지 자동 점등
     - 영상 카드 우측 [📝글자뽑기] 원클릭 텍스트 통째 추출 · 클립보드 복사 · 현재 커서 즉시 주입
  4) 사진 결과 [📝OCR] 클릭 시 __UI3_OCR__ 큐 규약으로 비서 전담 사진·OCR 창(창 UI ③) 즉시 연동
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
import time
import tkinter as tk
from typing import Any
import urllib.parse
import urllib.request

try:
    from PIL import Image, ImageTk
except Exception:
    Image = None
    ImageTk = None


_UI2_RECENT_SEARCH_PATH = (
    Path(os.environ.get("LOCALAPPDATA") or str(Path.home()))
    / "Ghosti"
    / "data"
    / "ui2_recent_searches_v1.json"
)
_UI2_PEOPLE_TAGS_PATH = (
    Path(os.environ.get("LOCALAPPDATA") or tempfile.gettempdir())
    / "Merlin"
    / "ghosti_people_tags.json"
)
_UI2_FACE_CLUSTERS_PATH = (
    Path(os.environ.get("LOCALAPPDATA") or tempfile.gettempdir())
    / "Merlin"
    / "ghosti_face_clusters.json"
)
_UI2_PEOPLE_TAGS_CACHE: dict[str, Any] = {"mtime": (-1, -1), "map": {}}
_UI2_INMEM_WINDOW_STATE: dict[str, Any] = {}


def _load_ui2_people_tags_map() -> dict[str, str]:
    """웹 얼굴 인식키에서 동기화된 사진별 인물 이름(실명·별명·관계호칭) 맵을 0.1ms 내 mtime 캐싱으로 로드."""
    try:
        m1 = _UI2_PEOPLE_TAGS_PATH.stat().st_mtime_ns if _UI2_PEOPLE_TAGS_PATH.exists() else 0
        m2 = _UI2_FACE_CLUSTERS_PATH.stat().st_mtime_ns if _UI2_FACE_CLUSTERS_PATH.exists() else 0
        sig = (m1, m2)
        if _UI2_PEOPLE_TAGS_CACHE["mtime"] == sig:
            return _UI2_PEOPLE_TAGS_CACHE["map"]
        merged: dict[str, list[str]] = {}
        _strip_hash_re = re.compile(r"__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$|$)", re.IGNORECASE)

        def _add_people_key(raw_fk: str, names_iter: list[str]) -> None:
            fk_l = str(raw_fk or "").strip().lower()
            if not fk_l:
                return
            fk_stripped = _strip_hash_re.sub("", fk_l).strip()
            for tk in (fk_l, fk_stripped) if (fk_stripped and fk_stripped != fk_l) else (fk_l,):
                bucket = merged.setdefault(tk, [])
                for nm in names_iter:
                    s = str(nm or "").strip()
                    if s and s not in bucket:
                        bucket.append(s)

        if m1:
            raw1 = json.loads(_UI2_PEOPLE_TAGS_PATH.read_text(encoding="utf-8"))
            tags1 = raw1.get("tags") if isinstance(raw1, dict) else None
            if isinstance(tags1, dict):
                for fk, nlist in tags1.items():
                    if isinstance(nlist, list):
                        _add_people_key(str(fk or ""), nlist)
        if m2:
            raw2 = json.loads(_UI2_FACE_CLUSTERS_PATH.read_text(encoding="utf-8"))
            clusters = raw2.get("clusters") if isinstance(raw2, dict) else None
            if isinstance(clusters, list):
                for cl in clusters:
                    if not isinstance(cl, dict) or cl.get("excludedAsPasserby"):
                        continue
                    names_c: list[str] = []
                    for k_nm in ("registeredName", "relationshipTag"):
                        v_nm = str(cl.get(k_nm) or "").strip()
                        if v_nm and v_nm not in names_c:
                            names_c.append(v_nm)
                    rp = cl.get("roomPersonas")
                    if isinstance(rp, dict):
                        for v_rp in rp.values():
                            s_rp = str(v_rp or "").strip()
                            if s_rp and s_rp not in names_c:
                                names_c.append(s_rp)
                    if not names_c:
                        continue
                    for fn_raw in (cl.get("fileNames") or []):
                        _add_people_key(str(fn_raw or ""), names_c)
        out_map = {k: " ".join(v) for k, v in merged.items() if v}
        _UI2_PEOPLE_TAGS_CACHE["mtime"] = sig
        _UI2_PEOPLE_TAGS_CACHE["map"] = out_map
        return out_map
    except Exception:
        return _UI2_PEOPLE_TAGS_CACHE.get("map") or {}


_LEGACY_RECENT_SEARCH_QUERIES_FILE = (
    Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    / "Merlin"
    / "ghosti_recent_search_queries_v1.json"
)
_UI2_RECENT_MIGRATED = False


def _load_ui2_recent_searches() -> list[str]:
    """[단일 SSOT] %LOCALAPPDATA%\\Ghosti\\data\\ui2_recent_searches_v1.json에서 최근 검색어 최대 5개 로드.
    구 파일(Merlin/ghosti_recent_search_queries_v1.json)만 존재할 경우 1회 자동 이관 + 대소문자 중복 제거."""
    global _UI2_RECENT_MIGRATED
    try:
        if not _UI2_RECENT_SEARCH_PATH.exists() and not _UI2_RECENT_MIGRATED:
            _UI2_RECENT_MIGRATED = True
            if _LEGACY_RECENT_SEARCH_QUERIES_FILE.exists():
                legacy_data = json.loads(_LEGACY_RECENT_SEARCH_QUERIES_FILE.read_text(encoding="utf-8"))
                if isinstance(legacy_data, list):
                    dedup: list[str] = []
                    seen: set[str] = set()
                    for item in legacy_data:
                        s = str(item or "").strip()
                        if s and s.lower() not in seen:
                            seen.add(s.lower())
                            dedup.append(s)
                    dedup = dedup[:5]
                    if dedup:
                        _UI2_RECENT_SEARCH_PATH.parent.mkdir(parents=True, exist_ok=True)
                        _UI2_RECENT_SEARCH_PATH.write_text(json.dumps(dedup, ensure_ascii=False), encoding="utf-8")
                        return dedup
        if not _UI2_RECENT_SEARCH_PATH.exists():
            return []
        data = json.loads(_UI2_RECENT_SEARCH_PATH.read_text(encoding="utf-8"))
        if not isinstance(data, list):
            return []
        out: list[str] = []
        seen_low: set[str] = set()
        for x in data:
            s = str(x or "").strip()
            if s and s.lower() not in seen_low:
                seen_low.add(s.lower())
                out.append(s)
        return out[:5]
    except Exception:
        return []


def _push_ui2_recent_search(query: str) -> list[str]:
    clean = str(query or "").strip()
    if not clean:
        return _load_ui2_recent_searches()
    prev = _load_ui2_recent_searches()
    nxt = [clean] + [x for x in prev if x.lower() != clean.lower()]
    nxt = nxt[:5]
    try:
        _UI2_RECENT_SEARCH_PATH.parent.mkdir(parents=True, exist_ok=True)
        _UI2_RECENT_SEARCH_PATH.write_text(json.dumps(nxt, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass
    return nxt


def _remove_ui2_recent_search(query: str) -> list[str]:
    clean = str(query or "").strip().lower()
    nxt = [x for x in _load_ui2_recent_searches() if x.lower() != clean]
    try:
        _UI2_RECENT_SEARCH_PATH.parent.mkdir(parents=True, exist_ok=True)
        _UI2_RECENT_SEARCH_PATH.write_text(json.dumps(nxt, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass
    return nxt


def _clear_ui2_recent_searches() -> list[str]:
    try:
        _UI2_RECENT_SEARCH_PATH.parent.mkdir(parents=True, exist_ok=True)
        _UI2_RECENT_SEARCH_PATH.write_text("[]", encoding="utf-8")
    except Exception:
        pass
    return []


def _copy_video_frame_to_win32_clipboard(video_path: str) -> bool:
    """동영상 대표 장면 프레임을 Windows CF_DIB 비트맵으로 클립보드에 복사."""
    if sys.platform != "win32" or not video_path or not os.path.exists(video_path):
        return False
    try:
        if Image is None:
            return False
        img_pil = None
        try:
            from os_agent.plugin_ghosti_os import _win32_shell_extract_media_thumb

            raw_jpg = _win32_shell_extract_media_thumb(video_path, max_size=960)
            if raw_jpg:
                img_pil = Image.open(io.BytesIO(raw_jpg)).convert("RGB")
        except Exception:
            img_pil = None
        if img_pil is None:
            return False

        bmp_buf = io.BytesIO()
        img_pil.save(bmp_buf, "BMP")
        dib_bytes = bmp_buf.getvalue()[14:]  # BITMAPFILEHEADER(14B) 제거 -> 순수 CF_DIB

        k32 = ctypes.windll.kernel32
        u32 = ctypes.windll.user32
        k32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
        k32.GlobalAlloc.restype = wintypes.HGLOBAL
        k32.GlobalLock.argtypes = [wintypes.HGLOBAL]
        k32.GlobalLock.restype = ctypes.c_void_p
        k32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
        k32.GlobalUnlock.restype = wintypes.BOOL
        u32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
        u32.SetClipboardData.restype = wintypes.HANDLE

        if not u32.OpenClipboard(None):
            return False
        try:
            u32.EmptyClipboard()
            h_mem = k32.GlobalAlloc(0x0002, len(dib_bytes))  # GMEM_MOVEABLE
            if not h_mem:
                return False
            ptr = k32.GlobalLock(h_mem)
            if not ptr:
                return False
            ctypes.memmove(ptr, dib_bytes, len(dib_bytes))
            k32.GlobalUnlock(h_mem)
            u32.SetClipboardData(8, h_mem)  # CF_DIB = 8
            return True
        finally:
            u32.CloseClipboard()
    except Exception:
        return False


class _UI2_GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", wintypes.DWORD),
        ("Data2", wintypes.WORD),
        ("Data3", wintypes.WORD),
        ("Data4", ctypes.c_ubyte * 8),
    ]


class _UI2_SIZE(ctypes.Structure):
    _fields_ = [("cx", ctypes.c_long), ("cy", ctypes.c_long)]


class _UI2_BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [
        ("biSize", wintypes.DWORD),
        ("biWidth", ctypes.c_long),
        ("biHeight", ctypes.c_long),
        ("biPlanes", wintypes.WORD),
        ("biBitCount", wintypes.WORD),
        ("biCompression", wintypes.DWORD),
        ("biSizeImage", wintypes.DWORD),
        ("biXPelsPerMeter", ctypes.c_long),
        ("biYPelsPerMeter", ctypes.c_long),
        ("biClrUsed", wintypes.DWORD),
        ("biClrImportant", wintypes.DWORD),
    ]


class _UI2_BITMAP(ctypes.Structure):
    _fields_ = [
        ("bmType", ctypes.c_long),
        ("bmWidth", ctypes.c_long),
        ("bmHeight", ctypes.c_long),
        ("bmWidthBytes", ctypes.c_long),
        ("bmPlanes", wintypes.WORD),
        ("bmBitsPixel", wintypes.WORD),
        ("bmBits", ctypes.c_void_p),
    ]


_IID_UI2_ShellItemImageFactory = _UI2_GUID(
    0xBCC18B79,
    0xBA16,
    0x442F,
    (ctypes.c_ubyte * 8)(0x80, 0xC4, 0x8A, 0x59, 0xC3, 0x0C, 0x46, 0x3B),
)

# [단일 SSOT 위임] 상단 바·빈 화면 바 모두 _UI2_RECENT_SEARCH_PATH 단일 저장소 & .lower() 대소문자 무시 비교로 통일
def _load_recent_search_queries() -> list[str]:
    return _load_ui2_recent_searches()


def _push_recent_search_query(q: str) -> None:
    clean = str(q or "").strip()
    if not clean or len(clean) < 2:
        return
    _push_ui2_recent_search(clean)


def _remove_recent_search_query(q: str) -> None:
    _remove_ui2_recent_search(q)


def _clear_recent_search_queries() -> None:
    _clear_ui2_recent_searches()



def _extract_video_frame_pil_image(file_path_str: str, max_px: int = 360) -> Any:
    """OpenCV(FFmpeg)로 동영상의 실제 영상 프레임을 직접 추출해 PIL.Image로 반환합니다 (HEVC/H.265 포함)."""
    if Image is None or not file_path_str or not os.path.isfile(file_path_str):
        return None
    try:
        import cv2  # type: ignore
    except Exception:
        return None
    cap = None
    try:
        cap = cv2.VideoCapture(file_path_str)
        if not cap or not cap.isOpened():
            return None
        # 첫 프레임이 완전 검정(페이드인)인 경우가 많아 0.5초 지점 우선 시도 후 실패 시 첫 프레임 폴백
        frame = None
        try:
            cap.set(cv2.CAP_PROP_POS_MSEC, 500.0)
            ok, f1 = cap.read()
            if ok and f1 is not None and f1.size > 0:
                frame = f1
        except Exception:
            frame = None
        if frame is None:
            try:
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                ok, f0 = cap.read()
                if ok and f0 is not None and f0.size > 0:
                    frame = f0
            except Exception:
                frame = None
        if frame is None:
            return None
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        im = Image.fromarray(rgb)
        if max_px > 0:
            resamp = getattr(getattr(Image, "Resampling", Image), "BILINEAR", Image.NEAREST)
            im.thumbnail((max_px, max_px), resamp)
        return im
    except Exception:
        return None
    finally:
        if cap is not None:
            try:
                cap.release()
            except Exception:
                pass


def _extract_win32_shell_pil_image(file_path_str: str, max_px: int = 360) -> Any:
    """Windows IShellItemImageFactory로 동영상·이미지 썸네일 PIL.Image를 0-Subprocess로 고속 추출합니다."""
    if os.name != "nt" or Image is None or not file_path_str or not os.path.isfile(file_path_str):
        return None
    try:
        ole32 = ctypes.windll.ole32
        shell32 = ctypes.windll.shell32
        gdi32 = ctypes.windll.gdi32
        user32 = ctypes.windll.user32
        try:
            ole32.CoInitialize(None)
        except Exception:
            pass
        shell32.SHCreateItemFromParsingName.argtypes = [
            wintypes.LPCWSTR,
            ctypes.c_void_p,
            ctypes.POINTER(_UI2_GUID),
            ctypes.POINTER(ctypes.c_void_p),
        ]
        shell32.SHCreateItemFromParsingName.restype = ctypes.c_long
        ppv = ctypes.c_void_p()
        hr = shell32.SHCreateItemFromParsingName(
            os.path.abspath(file_path_str),
            None,
            ctypes.byref(_IID_UI2_ShellItemImageFactory),
            ctypes.byref(ppv),
        )
        if hr != 0 or not ppv.value:
            return None
        try:
            vtbl = ctypes.cast(
                ctypes.cast(ppv, ctypes.POINTER(ctypes.c_void_p))[0],
                ctypes.POINTER(ctypes.c_void_p),
            )
            GetImageProto = ctypes.WINFUNCTYPE(
                ctypes.c_long,
                ctypes.c_void_p,
                _UI2_SIZE,
                ctypes.c_int,
                ctypes.POINTER(wintypes.HBITMAP),
            )
            get_image = GetImageProto(vtbl[3])
            hbm = wintypes.HBITMAP()
            # SIIGBF_THUMBNAILONLY(0x08)만 사용하여 Windows 기본 빈 문서 아이콘(검은 배경+흰 아이콘) 오염을 원천 차단
            hr_img = get_image(ppv, _UI2_SIZE(max_px, max_px), 0x08, ctypes.byref(hbm))
            if hr_img != 0 or not hbm.value:
                return None
            try:
                bm = _UI2_BITMAP()
                gdi32.GetObjectW(hbm, ctypes.sizeof(_UI2_BITMAP), ctypes.byref(bm))
                w, h = int(bm.bmWidth), int(bm.bmHeight)
                if w <= 0 or h <= 0:
                    return None
                bmi = _UI2_BITMAPINFOHEADER()
                bmi.biSize = ctypes.sizeof(_UI2_BITMAPINFOHEADER)
                bmi.biWidth = w
                bmi.biHeight = -h
                bmi.biPlanes = 1
                bmi.biBitCount = 32
                bmi.biCompression = 0
                buf = ctypes.create_string_buffer(w * h * 4)
                hdc = user32.GetDC(None)
                try:
                    gdi32.GetDIBits(hdc, hbm, 0, h, buf, ctypes.byref(bmi), 0)
                finally:
                    user32.ReleaseDC(None, hdc)
                return Image.frombuffer("RGBA", (w, h), buf, "raw", "BGRA", 0, 1).convert("RGB")
            finally:
                gdi32.DeleteObject(hbm)
        finally:
            ReleaseProto = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)
            ReleaseProto(vtbl[2])(ppv)
    except Exception:
        return None

_VIDEO_OCR_UI_CACHE: dict[str, Any] = {"ts": 0.0, "mtime_sig": "", "loading": False, "by_name": {}}
_VIDEO_OCR_LOCK = threading.Lock()
_UI2_CACHE_LOCK = threading.Lock()
_UI2_SMALL_THUMB_CACHE: dict[str, bytes] = {}
_UI2_SMALL_THUMB_BY_PATH: dict[str, bytes] = {}
_UI2_THUMB_INFLIGHT: set[str] = set()
_UI2_PREVIEW_BYTES_CACHE: dict[str, tuple[bytes, str]] = {}
_UI2_PREVIEW_INFLIGHT: set[str] = set()
_EXTRACTED_QUEUE_UI_CACHE: dict[str, Any] = {"mtime_ns": -1, "size": -1, "items": []}
_REMOTE_CATALOG_UI_CACHE: dict[str, Any] = {"path": "", "mtime_ns": -1, "size": -1, "items": []}


def _sanitize_remote_acct_folder(email_or_id: str) -> str:
    raw = str(email_or_id or "").strip().lower()
    if not raw:
        return ""
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "_", raw).strip("._-")
    return cleaned[:80]


def _resolve_active_remote_catalog_file() -> tuple[Path | None, str]:
    """현재 PC 단독 점유 계정의 device_sync_p2p_catalog_<safe_acct>.json 경로와 safe_acct 반환."""
    try:
        local_app = Path(os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local"))
        cat_dir = local_app / "Merlin_Z_Core"
        if not cat_dir.is_dir():
            return None, ""
        safe_acct = ""
        owner_file = local_app / "Merlin" / "active_pc_account_owner.json"
        if owner_file.is_file():
            try:
                od = json.loads(owner_file.read_text(encoding="utf-8"))
                if isinstance(od, dict):
                    em = str(od.get("email") or od.get("accountEmail") or od.get("userEmail") or "").strip()
                    safe_acct = _sanitize_remote_acct_folder(em)
            except Exception:
                safe_acct = ""
        if safe_acct:
            target = cat_dir / f"device_sync_p2p_catalog_{safe_acct}.json"
            if target.is_file():
                return target, safe_acct
        # 폴백: 가장 최근 수정된 카탈로그 파일
        cands = list(cat_dir.glob("device_sync_p2p_catalog_*.json"))
        if not cands:
            return None, safe_acct
        cands.sort(key=lambda p: p.stat().st_mtime if p.exists() else 0.0, reverse=True)
        best = cands[0]
        if not safe_acct:
            stem = best.stem
            if stem.startswith("device_sync_p2p_catalog_"):
                safe_acct = stem[len("device_sync_p2p_catalog_"):]
        return best, safe_acct
    except Exception:
        return None, ""


def _parse_iso_or_date_ts(val: str) -> float:
    s = str(val or "").strip()
    if not s:
        return 0.0
    try:
        from datetime import datetime
        if "T" in s:
            return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
        if len(s) >= 10:
            return datetime.strptime(s[:10], "%Y-%m-%d").timestamp()
    except Exception:
        pass
    return 0.0


def _load_remote_device_sync_catalog_items() -> list[dict[str, Any]]:
    """[3귀신 연동 · mtime 캐시] 4. 내 기기 통합 원격(타 PC·모바일) 카탈로그를 0.1ms 캐시로 로드합니다."""
    try:
        cat_path, safe_acct = _resolve_active_remote_catalog_file()
        if cat_path is None or not cat_path.is_file():
            return []
        st = cat_path.stat()
        p_str = str(cat_path)
        if (
            _REMOTE_CATALOG_UI_CACHE.get("path") == p_str
            and _REMOTE_CATALOG_UI_CACHE.get("mtime_ns") == st.st_mtime_ns
            and _REMOTE_CATALOG_UI_CACHE.get("size") == st.st_size
        ):
            return list(_REMOTE_CATALOG_UI_CACHE.get("items") or [])

        raw_data = json.loads(cat_path.read_text(encoding="utf-8", errors="ignore") or "{}")
        raw_items = raw_data.get("items") if isinstance(raw_data, dict) else []
        if not isinstance(raw_items, list):
            raw_items = []

        # 스마트폰 백업 로컬 폴더(사진/문서/영상) 실파일 존재 시 바로 열기 지원
        backup_roots: list[Path] = []
        if safe_acct:
            pic_base = Path.home() / "Pictures" / "Ghosti_Phone_Backup" / safe_acct
            if pic_base.is_dir():
                backup_roots.extend([pic_base, pic_base / "사진", pic_base / "문서", pic_base / "영상"])

        import base64 as _b64

        parsed: list[dict[str, Any]] = []
        for it in raw_items[:2500]:
            if not isinstance(it, dict):
                continue
            item_id = str(it.get("id") or "").strip()
            title = str(it.get("title") or "").strip()
            if not title:
                continue
            # 시스템 내부 원장 제외
            if title == "__GHOSTI_PHOTO_CLEANUP_LEDGER_V1__" or item_id.startswith("__ghosti_cleanup_ledger__"):
                continue
            raw_kind = str(it.get("kind") or "photo").strip().lower()
            ui_kind = "doc" if raw_kind == "doc" else ("video" if raw_kind == "video" else "image")
            dev_name = str(it.get("sourceDeviceName") or "연결 기기").strip()
            dev_id = str(it.get("sourceDeviceId") or "").strip()
            is_mob = dev_id.startswith("mob_") or ("폰" in dev_name) or ("모바일" in dev_name) or ("Android" in dev_name) or ("iPhone" in dev_name)
            dev_icon = "📱" if is_mob else "💻"
            ocr_snip = str(it.get("ocrSnippet") or "").strip()
            kws = [str(k).strip() for k in (it.get("keywords") or []) if str(k).strip()]
            shot_date = str(it.get("shotDate") or "").strip()
            synced_at = str(it.get("syncedAt") or "").strip()
            ts_val = _parse_iso_or_date_ts(shot_date) or _parse_iso_or_date_ts(synced_at) or float(st.st_mtime)
            byte_sz = int(it.get("byteSize") or 0)

            # 로컬 백업 실파일 매칭
            local_fp = ""
            if bool(it.get("hasMirrorBlob")) and backup_roots:
                for br in backup_roots:
                    cand_p = br / title
                    if cand_p.is_file():
                        local_fp = str(cand_p)
                        break

            # thumbWebp base64 디코딩
            tb_bytes = b""
            thumb_raw = str(it.get("thumbWebp") or "").strip()
            if thumb_raw.startswith("data:image/") and "," in thumb_raw:
                try:
                    tb_bytes = _b64.b64decode(thumb_raw.split(",", 1)[1])
                except Exception:
                    tb_bytes = b""

            kw_str = (" " + " ".join(f"#{k}" for k in kws[:8])) if kws else ""
            snip_part = f" — {ocr_snip[:160]}" if ocr_snip else ""
            disp_text = f"[{dev_icon} {dev_name}] {title}{snip_part}{kw_str}"

            rec_out: dict[str, Any] = {
                "kind": ui_kind,
                "file_path": local_fp,
                "img_path": local_fp if (local_fp and ui_kind == "image") else "",
                "text": disp_text,
                "ts": ts_val,
                "_fname": title,
                "_size": byte_sz,
                "_name": title[:120],
                "remote_only": not bool(local_fp),
                "remote_device_name": dev_name,
                "remote_device_id": dev_id,
                "remote_item_id": item_id,
            }
            if tb_bytes:
                rec_out["thumb_bytes"] = tb_bytes
            parsed.append(rec_out)

        _REMOTE_CATALOG_UI_CACHE["path"] = p_str
        _REMOTE_CATALOG_UI_CACHE["mtime_ns"] = st.st_mtime_ns
        _REMOTE_CATALOG_UI_CACHE["size"] = st.st_size
        _REMOTE_CATALOG_UI_CACHE["items"] = parsed
        return list(parsed)
    except Exception:
        return []
_UI2_LIVE_EXISTS_CACHE: dict[str, tuple[float, bool]] = {}
_UI2_LOCAL_NAMES_CACHE: dict[str, Any] = {"list_id": 0, "list_len": -1, "names": set()}
_UI2_THUMB_BG_PENDING: list[str] = []
_UI2_THUMB_BG_NOTIFY_CBS: list[Any] = []
_UI2_THUMB_BG_EVENT = threading.Event()
_UI2_THUMB_BG_STARTED = False


def _enqueue_ui2_thumbs_bg(paths_to_load: list[str], on_any_decoded: Any) -> None:
    """단일 백그라운드 워커 스레드에서 최신 노출 썸네일부터 순차 디코딩해 필터·갤러리 고속 전환 시 스레드 폭주와 GIL 경합을 0%로 차단합니다."""
    global _UI2_THUMB_BG_STARTED
    with _UI2_CACHE_LOCK:
        for p_it in paths_to_load:
            if p_it not in _UI2_THUMB_INFLIGHT:
                _UI2_THUMB_INFLIGHT.add(p_it)
                _UI2_THUMB_BG_PENDING.append(p_it)
        if callable(on_any_decoded) and on_any_decoded not in _UI2_THUMB_BG_NOTIFY_CBS:
            _UI2_THUMB_BG_NOTIFY_CBS.append(on_any_decoded)
        need_start = not _UI2_THUMB_BG_STARTED
        if need_start:
            _UI2_THUMB_BG_STARTED = True
    _UI2_THUMB_BG_EVENT.set()
    if need_start:
        def _thumb_worker_loop() -> None:
            while True:
                _UI2_THUMB_BG_EVENT.wait(timeout=5.0)
                _UI2_THUMB_BG_EVENT.clear()
                batch_ok = 0
                last_notify_t = time.monotonic()
                while True:
                    with _UI2_CACHE_LOCK:
                        if not _UI2_THUMB_BG_PENDING:
                            break
                        # 가장 최근 화면에 필요한 항목부터(LIFO 묶음) 처리하고 오래된 대기열은 최대 24개로 제한
                        if len(_UI2_THUMB_BG_PENDING) > 24:
                            dropped = _UI2_THUMB_BG_PENDING[:-24]
                            del _UI2_THUMB_BG_PENDING[:-24]
                            for dp in dropped:
                                _UI2_THUMB_INFLIGHT.discard(dp)
                        cur_p = _UI2_THUMB_BG_PENDING.pop(0)
                    try:
                        if _get_or_make_small_thumb_bytes(cur_p):
                            batch_ok += 1
                    except Exception:
                        pass
                    finally:
                        with _UI2_CACHE_LOCK:
                            _UI2_THUMB_INFLIGHT.discard(cur_p)
                    # 24장 전부 끝날 때까지 기다리지 않고 4장마다(또는 120ms마다) 점진적으로 UI 즉시 갱신!
                    now_t = time.monotonic()
                    if batch_ok >= 4 or (batch_ok > 0 and (now_t - last_notify_t) >= 0.12):
                        batch_ok = 0
                        last_notify_t = now_t
                        with _UI2_CACHE_LOCK:
                            cbs = list(_UI2_THUMB_BG_NOTIFY_CBS)
                        for cb in cbs:
                            try:
                                cb()
                            except Exception:
                                pass
                    time.sleep(0.001)
                if batch_ok > 0:
                    with _UI2_CACHE_LOCK:
                        cbs = list(_UI2_THUMB_BG_NOTIFY_CBS)
                        _UI2_THUMB_BG_NOTIFY_CBS.clear()
                    for cb in cbs:
                        try:
                            cb()
                        except Exception:
                            pass

        threading.Thread(target=_thumb_worker_loop, daemon=True).start()


def _expand_camel_search_text(src: str) -> str:
    if not src:
        return ""
    s = re.sub(r"([a-z])([A-Z])", r"\1 \2", src)
    s = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1 \2", s)
    s = re.sub(r"([a-zA-Z])([0-9])", r"\1 \2", s)
    s = re.sub(r"([0-9])([a-zA-Z])", r"\1 \2", s)
    return s.lower()


def _mask_sensitive_doc_text(text: str) -> str:
    """[멀린님 확정 정책] 내 PC 로컬 파일 검색 시 비밀번호·주민번호·계좌번호를 별표로 가리지 않고 원본 그대로 즉시 표시합니다."""
    if not text:
        return ""
    return str(text)


def _peek_cached_small_thumb_bytes(img_path_str: str) -> bytes | None:
    """디스크 I/O(stat/open) 0회로 이미 메모리에 캐싱된 소형 썸네일(42x28) 바이트만 0.001ms 내에 조회합니다."""
    if not img_path_str or Image is None:
        return b""
    norm_p = os.path.normcase(os.path.abspath(img_path_str))
    with _UI2_CACHE_LOCK:
        return _UI2_SMALL_THUMB_BY_PATH.get(norm_p)


def _get_or_make_small_thumb_bytes(img_path_str: str) -> bytes:
    if not img_path_str or Image is None:
        return b""
    try:
        norm_p = os.path.normcase(os.path.abspath(img_path_str))
        if not os.path.isfile(img_path_str):
            return b""
        st = os.stat(img_path_str)
        ext_low = os.path.splitext(norm_p)[1].lower()
        is_vid = ext_low in (".mp4", ".mov", ".wmv", ".avi", ".mkv", ".webm", ".m4v", ".3gp", ".ts", ".mts", ".flv")
        max_sz = (800 * 1024 * 1024) if is_vid else (35 * 1024 * 1024)
        if st.st_size <= 0 or st.st_size > max_sz:
            return b""
        sig = f"{norm_p}|{st.st_size}|{int(st.st_mtime)}"
        with _UI2_CACHE_LOCK:
            cached = _UI2_SMALL_THUMB_CACHE.get(sig)
            if cached is not None:
                _UI2_SMALL_THUMB_BY_PATH[norm_p] = cached
                return cached
        tb = b""
        if is_vid or ext_low == ".heic":
            sh_im = _extract_win32_shell_pil_image(img_path_str, max_px=220)
            if sh_im is None and is_vid:
                sh_im = _extract_video_frame_pil_image(img_path_str, max_px=220)
            if sh_im is not None:
                resamp = getattr(getattr(Image, "Resampling", Image), "BILINEAR", Image.NEAREST)
                sh_im.thumbnail((196, 114), resamp)
                bio = io.BytesIO()
                sh_im.convert("RGB").save(bio, "JPEG", quality=82)
                tb = bio.getvalue()
        else:
            try:
                with Image.open(img_path_str) as raw_im:
                    im_c = raw_im.convert("RGB")
                    resamp = getattr(getattr(Image, "Resampling", Image), "BILINEAR", Image.NEAREST)
                    im_c.thumbnail((196, 114), resamp)
                    bio = io.BytesIO()
                    im_c.save(bio, "JPEG", quality=82)
                    tb = bio.getvalue()
            except Exception:
                sh_im = _extract_win32_shell_pil_image(img_path_str, max_px=220)
                if sh_im is not None:
                    resamp = getattr(getattr(Image, "Resampling", Image), "BILINEAR", Image.NEAREST)
                    sh_im.thumbnail((196, 114), resamp)
                    bio = io.BytesIO()
                    sh_im.convert("RGB").save(bio, "JPEG", quality=82)
                    tb = bio.getvalue()
        if not tb:
            with _UI2_CACHE_LOCK:
                _UI2_SMALL_THUMB_CACHE[sig] = b""
                _UI2_SMALL_THUMB_BY_PATH[norm_p] = b""
            return b""
        with _UI2_CACHE_LOCK:
            if len(_UI2_SMALL_THUMB_CACHE) > 360:
                _UI2_SMALL_THUMB_CACHE.clear()
                _UI2_SMALL_THUMB_BY_PATH.clear()
            _UI2_SMALL_THUMB_CACHE[sig] = tb
            _UI2_SMALL_THUMB_BY_PATH[norm_p] = tb
        return tb
    except Exception:
        return b""


def _get_or_make_preview_bytes(img_path_str: str) -> tuple[bytes, str]:
    """중형(960x640) 우측 미리보기 이미지(352x220)를 백그라운드 스레드에서 디코딩해 LRU 캐싱합니다 (동영상·HEIC 포함)."""
    if not img_path_str or Image is None:
        return b"", ""
    try:
        norm_p = os.path.normcase(os.path.abspath(img_path_str))
        with _UI2_CACHE_LOCK:
            cached = _UI2_PREVIEW_BYTES_CACHE.get(norm_p)
            if cached is not None:
                return cached
        if not os.path.isfile(img_path_str):
            return b"", ""
        ext_low = os.path.splitext(norm_p)[1].lower()
        is_vid = ext_low in (".mp4", ".mov", ".wmv", ".avi", ".mkv", ".webm", ".m4v", ".3gp", ".ts", ".mts", ".flv")
        out = (b"", "")
        if is_vid or ext_low == ".heic":
            sh_im = _extract_win32_shell_pil_image(img_path_str, max_px=380)
            if sh_im is None and is_vid:
                sh_im = _extract_video_frame_pil_image(img_path_str, max_px=380)
            if sh_im is not None:
                dim_str = "동영상 미리보기" if is_vid else f"{sh_im.width}×{sh_im.height}px"
                resamp = getattr(getattr(Image, "Resampling", Image), "BILINEAR", Image.NEAREST)
                sh_im.thumbnail((352, 220), resamp)
                bio = io.BytesIO()
                sh_im.save(bio, "JPEG", quality=84)
                out = (bio.getvalue(), dim_str)
        else:
            try:
                from PIL import ImageFile as _ImgFile, ImageOps as _ImgOps
                _ImgFile.LOAD_TRUNCATED_IMAGES = True
            except Exception:
                _ImgOps = None
            try:
                with Image.open(img_path_str) as raw_im:
                    try:
                        if _ImgOps is not None:
                            raw_im = _ImgOps.exif_transpose(raw_im)
                    except Exception:
                        pass
                    dim_str = f"{raw_im.width}×{raw_im.height}px"
                    im_copy = raw_im.convert("RGB")
                    resamp = getattr(getattr(Image, "Resampling", Image), "BILINEAR", Image.NEAREST)
                    im_copy.thumbnail((352, 220), resamp)
                    bio = io.BytesIO()
                    im_copy.save(bio, "JPEG", quality=84)
                    out = (bio.getvalue(), dim_str)
            except Exception:
                sh_im = _extract_win32_shell_pil_image(img_path_str, max_px=380)
                if sh_im is not None:
                    dim_str = f"{sh_im.width}×{sh_im.height}px"
                    resamp = getattr(getattr(Image, "Resampling", Image), "BILINEAR", Image.NEAREST)
                    sh_im.thumbnail((352, 220), resamp)
                    bio = io.BytesIO()
                    sh_im.save(bio, "JPEG", quality=84)
                    out = (bio.getvalue(), dim_str)
        if not out[0]:
            return b"", ""
        with _UI2_CACHE_LOCK:
            if len(_UI2_PREVIEW_BYTES_CACHE) > 80:
                _UI2_PREVIEW_BYTES_CACHE.clear()
            _UI2_PREVIEW_BYTES_CACHE[norm_p] = out
        return out
    except Exception:
        return b"", ""


def _load_extracted_queue_fast() -> list[dict[str, Any]]:
    """압축 해제 직후 등록된 파일 큐(extracted_files_index_queue.json)를 mtime 캐시로 무부하 조회합니다."""
    try:
        ext_q_file = (
            Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
            / "Ghosti"
            / "data"
            / "extracted_files_index_queue.json"
        )
        if not ext_q_file.exists():
            return []
        st_q = ext_q_file.stat()
        if (
            _EXTRACTED_QUEUE_UI_CACHE["mtime_ns"] == int(st_q.st_mtime_ns)
            and _EXTRACTED_QUEUE_UI_CACHE["size"] == int(st_q.st_size)
        ):
            return _EXTRACTED_QUEUE_UI_CACHE["items"]
        ext_q_data = json.loads(ext_q_file.read_text(encoding="utf-8", errors="ignore"))
        parsed_items: list[dict[str, Any]] = []
        for erec in (ext_q_data.get("indexedFiles") or [])[:120]:
            if isinstance(erec, dict):
                parsed_items.append(erec)
        _EXTRACTED_QUEUE_UI_CACHE["mtime_ns"] = int(st_q.st_mtime_ns)
        _EXTRACTED_QUEUE_UI_CACHE["size"] = int(st_q.st_size)
        _EXTRACTED_QUEUE_UI_CACHE["items"] = parsed_items
        return parsed_items
    except Exception:
        return []


_WV2_PREWARM_SCHEDULED = False


def _schedule_wv2_prewarm_if_ready() -> None:
    global _WV2_PREWARM_SCHEDULED
    if _WV2_PREWARM_SCHEDULED or os.environ.get("GHOSTI_HEADLESS_TEST") == "1":
        return
    def_root = getattr(tk, "_default_root", None)
    if def_root is None:
        return
    _WV2_PREWARM_SCHEDULED = True
    try:
        def _run_prewarm() -> None:
            try:
                import ghost_search_wv2_engine as _wv2_eng

                _wv2_eng.prewarm_ui2_webview2_async(sys.modules[__name__], def_root)
            except Exception:
                pass

        def_root.after(1200, _run_prewarm)
    except Exception:
        _WV2_PREWARM_SCHEDULED = False


def _load_local_video_ocr_by_name(on_async_updated: Any = None) -> dict[str, dict[str, Any]]:
    _schedule_wv2_prewarm_if_ready()
    """
    [UI 스레드 0.00ms 무블로킹 조회 + mtime 기반 백그라운드 갱신]:
    - 장시간 유휴 후 첫 귀신검색창 호출 시에도 Tkinter UI 스레드에서 1MB+ video_scene_ocr_cache_v2.json을
      동기 디스크 오픈·JSON 파싱하지 않고 즉시 메모리 캐시를 반환합니다.
    - 실제 파일 mtime/size가 바뀐 경우에만 백그라운드 워커 스레드에서 파싱 후 UI를 갱신합니다.
    """
    now = time.time()
    if float(_VIDEO_OCR_UI_CACHE["ts"]) > 0.0 and (now - float(_VIDEO_OCR_UI_CACHE["ts"])) < 15.0:
        return _VIDEO_OCR_UI_CACHE["by_name"]

    local_appdata = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    candidates = [
        local_appdata / "Merlin" / "video_scene_ocr_cache_v2.json",
        local_appdata / "Ghosti" / "data" / "video_scene_ocr_cache_v2.json",
        local_appdata / "Programs" / "MerlinFamily" / "video_scene_ocr_cache_v2.json",
        Path.home() / ".merlin_z_core" / "video_scene_ocr_cache_v2.json",
    ]
    sig_parts: list[str] = []
    existing_paths: list[Path] = []
    for p in candidates:
        try:
            if p.exists():
                st_p = p.stat()
                sig_parts.append(f"{p}:{st_p.st_mtime_ns}:{st_p.st_size}")
                existing_paths.append(p)
        except Exception:
            pass
    cur_sig = "|".join(sig_parts)
    if cur_sig == _VIDEO_OCR_UI_CACHE.get("mtime_sig") and float(_VIDEO_OCR_UI_CACHE["ts"]) > 0.0:
        _VIDEO_OCR_UI_CACHE["ts"] = now
        return _VIDEO_OCR_UI_CACHE["by_name"]

    if not existing_paths:
        _VIDEO_OCR_UI_CACHE["ts"] = now
        _VIDEO_OCR_UI_CACHE["mtime_sig"] = ""
        _VIDEO_OCR_UI_CACHE["by_name"] = {}
        return _VIDEO_OCR_UI_CACHE["by_name"]

    with _VIDEO_OCR_LOCK:
        if _VIDEO_OCR_UI_CACHE.get("loading"):
            return _VIDEO_OCR_UI_CACHE["by_name"]
        _VIDEO_OCR_UI_CACHE["loading"] = True

    def _bg_load_video_ocr() -> None:
        by_name: dict[str, dict[str, Any]] = {}
        try:
            for p in existing_paths:
                try:
                    raw = json.loads(p.read_text(encoding="utf-8", errors="ignore"))
                    if isinstance(raw, dict):
                        for _idx_v, (sig_key, val) in enumerate(raw.items()):
                            if not isinstance(val, dict):
                                continue
                            fname = str(val.get("videoFileName") or sig_key.split("|", 1)[0]).strip()
                            if not fname or fname in by_name:
                                continue
                            frames = val.get("frames") if isinstance(val.get("frames"), list) else []
                            full_txt = str(val.get("fullText") or "").strip()
                            if not full_txt and frames:
                                parts = []
                                for fr in frames:
                                    t_str = str(fr.get("ocrText") or "").strip()
                                    if t_str:
                                        s_v = int(fr.get("timeSec") or 0)
                                        parts.append(f"[{s_v // 60:02d}:{s_v % 60:02d}] {t_str}")
                                full_txt = "\n".join(parts)
                            if full_txt:
                                by_name[fname] = {
                                    "fullText": full_txt,
                                    "lineCount": int(val.get("lineCount") or len(full_txt.splitlines())),
                                    "keywords": val.get("keywords") or [],
                                }
                            if (_idx_v & 63) == 63:
                                time.sleep(0.001)
                except Exception:
                    pass
            _VIDEO_OCR_UI_CACHE["by_name"] = by_name
            _VIDEO_OCR_UI_CACHE["mtime_sig"] = cur_sig
            _VIDEO_OCR_UI_CACHE["ts"] = time.time()
            if callable(on_async_updated):
                try:
                    on_async_updated()
                except Exception:
                    pass
        finally:
            with _VIDEO_OCR_LOCK:
                _VIDEO_OCR_UI_CACHE["loading"] = False

    threading.Thread(target=_bg_load_video_ocr, daemon=True).start()
    return _VIDEO_OCR_UI_CACHE["by_name"]


def _fetch_video_ocr_from_zcore(file_path_or_name: str) -> dict[str, Any]:
    """5199 Z-코어의 /__videos/extract-ocr-text를 호출해 영상 속 화면 글자 전체를 추출합니다."""
    q = urllib.parse.quote(file_path_or_name)
    url = f"http://127.0.0.1:5199/__videos/extract-ocr-text?p={q}"
    try:
        req = urllib.request.Request(url, headers={"Origin": "http://127.0.0.1:5199"}, method="GET")
        with urllib.request.urlopen(req, timeout=25.0) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
            if isinstance(data, dict):
                _VIDEO_OCR_UI_CACHE["ts"] = 0.0  # 다음 렌더링 시 최신 캐시 반영
                return data
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    return {"ok": False, "error": "UNKNOWN"}


def build_ui2_search_window(
    ctx: dict[str, Any],
    win: tk.Toplevel,
    init_stage: str,
    init_query: str,
    pt_x: int,
    pt_y: int,
    work_area: tuple[int, int, int, int],
) -> None:
    """
    seq_paste_daemon.py로부터 Tkinter 컨텍스트(ctx)를 주입받아 [창 UI ② 👻 귀신검색창]을 렌더링합니다.
    WebView2 프리미엄 UI를 최우선 구동하며, WebView2 미지원 구형 환경에서는 하단 Tkinter UI로 무중단 폴백합니다.
    """
    try:
        import ghost_search_wv2_engine as _wv2_eng

        if _wv2_eng.try_open_ui2_webview2_window(
            sys.modules[__name__], ctx, win, init_stage, init_query, pt_x, pt_y, work_area
        ):
            return
    except Exception:
        pass
    root = ctx["root"]
    active_mode = ctx["active_mode"]
    set_current_open_ui_mode = ctx["set_current_open_ui_mode"]
    ghost_symbol_photo = ctx.get("ghost_symbol_photo")
    close_win = ctx["close_win"]
    get_superpower_settings = ctx["get_superpower_settings"]
    update_superpower_settings = ctx["update_superpower_settings"]
    clicked_superpower_queue = ctx["clicked_superpower_queue"]
    compute_ghost_search_window_3stage_rect = ctx["compute_ghost_search_window_3stage_rect"]
    resolve_ghost_search_auto_stage = ctx["resolve_ghost_search_auto_stage"]
    opened_at = ctx["opened_at"]
    was_mouse_down = ctx["was_mouse_down"]
    is_hovered = ctx["is_hovered"]
    current_win = ctx["current_win"]
    win_rect_ref = ctx.get("win_rect")
    ui_dragging_ref = ctx.get("ui_dragging")
    apply_win_topmost = ctx["apply_win_topmost"]
    record_feature_telemetry = ctx["record_feature_telemetry"]
    thumb_refs = ctx["thumb_refs"]
    global_ai_history = ctx["global_ai_history"]
    get_lightweight_local_files = ctx["get_lightweight_local_files"]
    peek_lightweight_local_files = ctx.get("peek_lightweight_local_files")
    refresh_lightweight_local_files_async = ctx.get("refresh_lightweight_local_files_async")
    check_local_files_changed_async = ctx.get("check_local_files_changed_async")
    extract_chosung = ctx["extract_chosung"]
    eng_to_kor = ctx["eng_to_kor"]
    kor_to_eng = ctx["kor_to_eng"]
    clean_ocr_noise = ctx["clean_ocr_noise"]
    format_rel_time = ctx["format_rel_time"]
    make_context_snippet = ctx["make_context_snippet"]
    toast_queue = ctx["toast_queue"]
    paste_to_target = ctx["paste_to_target"]
    is_input_context = bool(ctx.get("is_input_context", True))
    daemon_set_clipboard = ctx.get("daemon_set_clipboard")
    daemon_copy_file = ctx.get("daemon_copy_file")
    get_last_rbtn_dismiss_esc_ts = ctx["get_last_rbtn_dismiss_esc_ts"]
    get_trial_badge_summary = ctx.get("get_trial_badge_summary")
    check_feature_quota_allowed = ctx.get("check_feature_quota_allowed")
    get_external_drive_banner = ctx.get("get_external_drive_banner")
    decide_external_drive = ctx.get("decide_external_drive")
    get_indexing_progress_banner = ctx.get("get_indexing_progress_banner")
    get_target_ime_korean = ctx.get("get_target_ime_korean")
    report_ui2_ime_korean = ctx.get("report_ui2_ime_korean")

    def _fast_ui2_file_exists(fp_chk: str) -> bool:
        if not fp_chk:
            return False
        now_e = time.monotonic()
        hit_e = _UI2_LIVE_EXISTS_CACHE.get(fp_chk)
        if hit_e is not None and (now_e - hit_e[0]) < 2.5:
            return hit_e[1]
        ok_e = os.path.exists(fp_chk)
        if len(_UI2_LIVE_EXISTS_CACHE) > 512:
            _UI2_LIVE_EXISTS_CACHE.clear()
        _UI2_LIVE_EXISTS_CACHE[fp_chk] = (now_e, ok_e)
        return ok_e

    def _resolve_google_workspace_web_url(fpath: str, text_hint: str = "") -> tuple[str, bool]:
        """
        .gsheet / .gdoc / .gslides 바로가기 파일(구형 JSON 및 Google DriveFS 가상 스텁 공통)에서
        정식 Google Docs/Sheets 웹 URL을 추출합니다. 반환값: (url, is_direct_doc_url)
        """
        if not fpath:
            return ("", False)
        ext_l = Path(fpath).suffix.lower()
        if ext_l not in (".gsheet", ".gdoc", ".gslides"):
            return ("", False)
        try:
            import ghosti_safe_ops as _gso

            meta_g = _gso.resolve_google_workspace_shortcut_meta(fpath, text_hint=text_hint or "")
            u_g = str(meta_g.get("url") or "").strip()
            if u_g:
                return (u_g, bool(meta_g.get("is_direct_url")))
        except Exception:
            pass
        for cand_src in (text_hint or "",):
            m_u = re.search(r"https://(?:docs|drive)\.google\.com/[^\s\"'<>]+", cand_src)
            if m_u:
                return (m_u.group(0), "/drive/search?" not in m_u.group(0))
        import urllib.parse as _up_g
        stem_q = _up_g.quote(Path(fpath).stem or Path(fpath).name)
        return (f"https://drive.google.com/drive/search?q={stem_q}", False)

    def _launch_url_in_default_browser(target_url: str) -> bool:
        if not target_url:
            return False
        if sys.platform == "win32":
            com_inited = False
            try:
                hr = ctypes.windll.ole32.CoInitializeEx(None, 0x2)
                com_inited = hr in (0, 1)
            except Exception:
                pass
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
                rc = int(shell32.ShellExecuteW(None, "open", target_url, None, None, 1) or 0)
                if rc > 32:
                    return True
            except Exception:
                pass
            finally:
                if com_inited:
                    try:
                        ctypes.windll.ole32.CoUninitialize()
                    except Exception:
                        pass
        try:
            import webbrowser
            return bool(webbrowser.open(target_url))
        except Exception:
            return False

    def _open_google_workspace_web(fpath: str, text_hint: str = "") -> str:
        abs_fp = os.path.abspath(fpath) if fpath else ""
        if not abs_fp or not os.path.exists(abs_fp):
            toast_queue.put(("⚠️ 이미 삭제되었거나 이동된 파일입니다.", 2200))
            return "break"
        resolved_url, is_direct = _resolve_google_workspace_web_url(abs_fp, text_hint)
        close_win()

        def _bg_open_gweb() -> None:
            if is_direct and resolved_url:
                if _launch_url_in_default_browser(resolved_url):
                    return
            # 직접 URL이 없는 수동 생성 .gsheet 파일 등은 OS 기본 연결 앱 시도 후 브라우저 드라이브 검색 폴백
            if sys.platform == "win32":
                try:
                    rc = int(ctypes.windll.shell32.ShellExecuteW(None, "open", abs_fp, None, os.path.dirname(abs_fp) or None, 1) or 0)
                    if rc > 32:
                        return
                except Exception:
                    pass
            if resolved_url:
                _launch_url_in_default_browser(resolved_url)

        threading.Thread(target=_bg_open_gweb, daemon=True).start()
        return "break"

    def _open_file_in_os(fpath: str) -> str:
        try:
            _cur_open_q = _get_live_entry_query().strip()
            if _cur_open_q and len(_cur_open_q) >= 2:
                _push_ui2_recent_search(_cur_open_q)
        except Exception:
            pass
        abs_fp = os.path.abspath(fpath) if fpath else ""
        if not abs_fp or not os.path.exists(abs_fp):
            _UI2_LIVE_EXISTS_CACHE[fpath] = (time.monotonic(), False)
            _UI2_LIVE_EXISTS_CACHE[abs_fp] = (time.monotonic(), False)
            if callable(refresh_lightweight_local_files_async):
                refresh_lightweight_local_files_async(
                    lambda: st_state.update({"bg_ui_dirty": True}),
                    force=True,
                )
            st_state["bg_ui_dirty"] = True
            toast_queue.put(("⚠️ 이미 삭제되었거나 이동된 파일이라 목록에서 정리했습니다.", 2200))
            return "break"
        if Path(abs_fp).suffix.lower() in (".gsheet", ".gdoc", ".gslides"):
            return _open_google_workspace_web(abs_fp)

        def _launch_worker(target_p: str) -> None:
            try:
                _chk_req = urllib.request.Request(
                    "http://127.0.0.1:5199/__work/check-open-conflict",
                    data=json.dumps({"path": target_p}, ensure_ascii=False).encode("utf-8"),
                    method="POST",
                    headers={
                        "Content-Type": "application/json",
                        "Origin": "https://ghosti.sundreamer.app",
                    },
                )
                with urllib.request.urlopen(_chk_req, timeout=1.8) as _chk_resp:
                    _chk_json = json.loads(_chk_resp.read().decode("utf-8", errors="ignore") or "{}")
                    if _chk_json.get("conflictHandled") is True:
                        return
            except Exception:
                pass
            opened = False
            if sys.platform == "win32":
                if os.path.isdir(target_p):
                    try:
                        subprocess.Popen(
                            ["explorer.exe", os.path.normpath(target_p)],
                            creationflags=0x08000000,
                            close_fds=True,
                        )
                        opened = True
                    except Exception:
                        pass
                if not opened:
                    com_inited = False
                    try:
                        # Windows ShellExecuteW(한컴PDF/사진앱/DDE 핸들러 포함)는 STA COM 초기화가 필수이며
                        # DETACHED_PROCESS 데몬 스레드에서 단순 os.startfile이 무응답 실패하는 문제를 원천 차단합니다.
                        hr = ctypes.windll.ole32.CoInitializeEx(None, 0x2)  # COINIT_APARTMENTTHREADED
                        com_inited = hr in (0, 1)
                    except Exception:
                        pass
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
                                target_p,
                                None,
                                os.path.dirname(target_p) or None,
                                1,  # SW_SHOWNORMAL
                            )
                            or 0
                        )
                        if rc > 32:
                            opened = True
                    except Exception:
                        pass
                    finally:
                        if com_inited:
                            try:
                                ctypes.windll.ole32.CoUninitialize()
                            except Exception:
                                pass
                if not opened:
                    try:
                        os.startfile(target_p)
                        opened = True
                    except Exception:
                        pass
                if not opened:
                    try:
                        subprocess.Popen(
                            ["cmd.exe", "/c", "start", "", target_p],
                            creationflags=0x08000000,
                            close_fds=True,
                        )
                        opened = True
                    except Exception:
                        pass
            else:
                try:
                    os.startfile(target_p)
                    opened = True
                except Exception:
                    pass
            if not opened:
                toast_queue.put(("⚠️ 파일 열기에 실패했습니다.", 2200))

        try:
            threading.Thread(target=_launch_worker, args=(abs_fp,), daemon=True).start()
            close_win()
        except Exception:
            toast_queue.put(("⚠️ 파일 열기에 실패했습니다.", 2200))
        return "break"

    def _copy_item_to_clipboard(text_val: str = "", file_path: str = "") -> None:
        fp = (file_path or "").strip()
        if fp and os.path.exists(fp) and callable(daemon_copy_file):
            if daemon_copy_file(fp):
                close_win()
                toast_queue.put((f"📋 [{Path(fp).name}] 복사 완료! 원하는 곳에서 Ctrl+V 하세요", 2200))
                return
        t_clean = str(text_val or "").strip() or (fp if fp else "")
        if not t_clean:
            return
        if callable(daemon_set_clipboard):
            daemon_set_clipboard(t_clean)
        else:
            try:
                root.clipboard_clear()
                root.clipboard_append(t_clean)
                root.update_idletasks()
            except Exception:
                pass
        close_win()
        toast_queue.put(("📋 클립보드에 복사했습니다! (Ctrl+V)", 2000))

    active_mode[0] = "ui2"
    set_current_open_ui_mode("ui2")
    pinned_sel_file = ""
    pinned_sel_rec: dict[str, Any] | None = None
    if init_query.startswith("__SEL_FILE__:"):
        cand_sel = init_query[len("__SEL_FILE__:"):].strip()
        if cand_sel and os.path.exists(cand_sel):
            pinned_sel_file = cand_sel
            try:
                p_sel_obj = Path(pinned_sel_file)
                ext_sel = p_sel_obj.suffix.lower()
                kind_sel = (
                    "image"
                    if ext_sel in (".png", ".jpg", ".jpeg", ".jfif", ".webp", ".gif", ".bmp", ".heic", ".heif")
                    else ("video" if ext_sel in (".mp4", ".mov", ".mkv", ".avi", ".webm", ".wmv") else "doc")
                )
                pinned_sel_rec = {
                    "kind": kind_sel,
                    "file_path": pinned_sel_file,
                    "img_path": pinned_sel_file if kind_sel == "image" else "",
                    "ts": float(p_sel_obj.stat().st_mtime),
                    "text": f"📌 선택한 파일 · {p_sel_obj.name} ({p_sel_obj.parent.name})",
                }
            except Exception:
                pinned_sel_rec = None
        init_query = ""
    _local_names_cache = _UI2_LOCAL_NAMES_CACHE
    _ext_exists_cache: dict[str, tuple[float, bool]] = {}

    _UI2_WIN_STATE_FILE = Path(os.environ.get("LOCALAPPDATA") or str(Path.home())) / "Ghosti" / "data" / "ui2_window_state.json"

    def _get_os_boot_epoch() -> int:
        try:
            if sys.platform == "win32":
                k32 = ctypes.windll.kernel32
                k32.GetTickCount64.restype = ctypes.c_uint64
                uptime_sec = float(k32.GetTickCount64()) / 1000.0
                return int(time.time() - uptime_sec)
        except Exception:
            pass
        return 0

    def _load_ui2_window_state() -> dict[str, Any]:
        cur_boot = _get_os_boot_epoch()
        out = {"same_boot": False, "mode": "compact", "width": None, "height": None, "pref_large_w": 900, "pref_large_h": 580}
        raw: dict[str, Any] | None = None
        if isinstance(_UI2_INMEM_WINDOW_STATE, dict) and _UI2_INMEM_WINDOW_STATE:
            raw = dict(_UI2_INMEM_WINDOW_STATE)
        else:
            try:
                if _UI2_WIN_STATE_FILE.exists():
                    loaded = json.loads(_UI2_WIN_STATE_FILE.read_text(encoding="utf-8"))
                    if isinstance(loaded, dict):
                        raw = loaded
            except Exception:
                raw = None
        try:
            if isinstance(raw, dict):
                pw = int(raw.get("pref_large_w") or 900)
                ph = int(raw.get("pref_large_h") or 580)
                if pw == 1060 and ph == 680:
                    pw, ph = 900, 580
                out["pref_large_w"] = max(480, min(pw, 1800))
                out["pref_large_h"] = max(220, min(ph, 1020))
                saved_boot = int(raw.get("boot_epoch") or 0)
                is_inmem = bool(raw.get("_inmem"))
                # 인메모리(동일 데몬 세션) 또는 같은 부팅 세션(절전/NTP 오차 포함 ±300초 허용)일 때 마지막 크기·모드 즉시 복원
                if is_inmem or (cur_boot > 0 and saved_boot > 0 and abs(cur_boot - saved_boot) <= 300):
                    out["same_boot"] = True
                    out["mode"] = "large" if raw.get("mode") == "large" else "compact"
                    if raw.get("width") and raw.get("height"):
                        sw_v, sh_v = int(raw["width"]), int(raw["height"])
                        if sw_v == 1060 and sh_v == 680:
                            sw_v, sh_v = 900, 580
                        out["width"] = max(480, min(sw_v, 1800))
                        out["height"] = max(220, min(sh_v, 1020))
        except Exception:
            pass
        return out

    def _save_ui2_window_state(mode_v: str, w_v: int | None = None, h_v: int | None = None) -> None:
        try:
            prev: dict[str, Any] = dict(_UI2_INMEM_WINDOW_STATE) if _UI2_INMEM_WINDOW_STATE else {}
            if not prev and _UI2_WIN_STATE_FILE.exists():
                try:
                    prev = json.loads(_UI2_WIN_STATE_FILE.read_text(encoding="utf-8")) or {}
                except Exception:
                    prev = {}
            pref_w = int(prev.get("pref_large_w") or 900)
            pref_h = int(prev.get("pref_large_h") or 580)
            if mode_v == "large" and w_v and h_v and int(w_v) >= 480 and int(h_v) >= 220:
                pref_w, pref_h = int(w_v), int(h_v)
            payload = {
                "boot_epoch": _get_os_boot_epoch(),
                "mode": "large" if mode_v == "large" else "compact",
                "width": int(w_v) if (w_v and mode_v == "large") else None,
                "height": int(h_v) if (h_v and mode_v == "large") else None,
                "pref_large_w": pref_w,
                "pref_large_h": pref_h,
                "updated_at": time.time(),
            }
            _UI2_INMEM_WINDOW_STATE.clear()
            _UI2_INMEM_WINDOW_STATE.update(payload)
            _UI2_INMEM_WINDOW_STATE["_inmem"] = True
            _UI2_WIN_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
            _UI2_WIN_STATE_FILE.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass

    _saved_ui2_st = _load_ui2_window_state()
    init_mode = "large" if (init_stage in ("large", "gallery") or (_saved_ui2_st["same_boot"] and _saved_ui2_st["mode"] == "large")) else "compact"
    _init_custom_w = _saved_ui2_st["width"] if (init_mode == "large" and _saved_ui2_st["width"]) else (_saved_ui2_st["pref_large_w"] if init_mode == "large" else None)
    _init_custom_h = _saved_ui2_st["height"] if (init_mode == "large" and _saved_ui2_st["height"]) else (_saved_ui2_st["pref_large_h"] if init_mode == "large" else (None if pinned_sel_file else 330))
    st_state: dict[str, Any] = {
        "mode": init_mode,
        "stage": "large" if init_mode == "large" else ("medium" if pinned_sel_file or init_stage == "medium" or init_query.strip() else "small"),
        "manual_stage": "large" if init_mode == "large" else ("medium" if pinned_sel_file else None),
        "custom_w": _init_custom_w,
        "custom_h": _init_custom_h,
        "pref_large_w": _saved_ui2_st["pref_large_w"],
        "pref_large_h": _saved_ui2_st["pref_large_h"],
        "filter": "all",
        "sel_idx": 0,
        "items": [],
        "debounce_job": None,
        "resize_job": None,
        "last_typing_ts": 0.0,
        "video_ocr_modal_rec": None,
        "video_ocr_loading": False,
        "video_ocr_result_text": "",
        "video_ocr_copied_msg": "",
        "bg_ui_dirty": False,
        "bg_ocr_done_payload": None,
        "user_pos": None,
    }
    try:
        record_feature_telemetry(f"ghost_search_window_{st_state['stage']}")
    except Exception:
        pass

    _dwm_applied_once: list[bool] = [False]

    def _apply_modern_rounded_chrome_once(target_w: tk.Toplevel) -> None:
        """최초 창 표시 직후 단 1회만 독립 WinDLL로 Win11 DWM 라운드를 적용합니다 (전역 user32 오염 0%)."""
        if sys.platform != "win32" or _dwm_applied_once[0]:
            return
        _dwm_applied_once[0] = True
        try:
            wid_r = int(target_w.winfo_id() or 0)
            if wid_r <= 0:
                return
            u32_local = ctypes.WinDLL("user32", use_last_error=True)
            u32_local.GetParent.argtypes = [wintypes.HWND]
            u32_local.GetParent.restype = wintypes.HWND
            par_r = int(u32_local.GetParent(wintypes.HWND(wid_r)) or 0)
            hwnd_r = par_r if par_r > 0 else wid_r
            dwm_local = ctypes.WinDLL("dwmapi", use_last_error=True)
            dwm_local.DwmSetWindowAttribute.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
            dwm_local.DwmSetWindowAttribute.restype = ctypes.c_long
            pref = ctypes.c_int(2)
            dwm_local.DwmSetWindowAttribute(wintypes.HWND(hwnd_r), 33, ctypes.byref(pref), ctypes.sizeof(pref))
            bcol = ctypes.c_uint32(0x00E1D5CB)
            dwm_local.DwmSetWindowAttribute(wintypes.HWND(hwnd_r), 34, ctypes.byref(bcol), ctypes.sizeof(bcol))
        except Exception:
            pass

    # [2026-12-02 멀린님 확정]: 웹 실제 검색창과 동일한 화이트(#FFFFFF) + 틸그린(#0D9488) UI 통일
    try:
        win.configure(bg="#FFFFFF")
    except Exception:
        pass

    outer = tk.Frame(win, bg="#FFFFFF", highlightbackground="#CBD5E1", highlightthickness=1, padx=12, pady=8)
    outer.place(x=0, y=0, relwidth=1.0, relheight=1.0)
    outer.pack_propagate(False)
    outer.grid_propagate(False)

    # 1단 헤더: 일체형 모던 1줄 검색바 ([애기귀신] [귀검창/귀신검색창] + [화이트 검색 입력창 + 틸그린 검색] + [작게/크게] [✕])
    hdr = tk.Frame(outer, bg="#FFFFFF", padx=2, pady=2)
    hdr.pack(fill="x", pady=(0, 4))

    if ghost_symbol_photo is not None:
        ic_lbl = tk.Label(hdr, image=ghost_symbol_photo, bg="#FFFFFF", bd=0, cursor="fleur")
        ic_lbl.image = ghost_symbol_photo
        ic_lbl.pack(side="left", padx=(2, 6))
    else:
        ic_lbl = tk.Label(hdr, text="●", fg="#0D9488", bg="#FFFFFF", font=("Malgun Gothic", 10, "bold"), cursor="fleur")
        ic_lbl.pack(side="left", padx=(2, 6))

    title_badge = tk.Label(
        hdr,
        text="귀신검색창" if st_state["stage"] in ("medium", "large") else "귀검창",
        fg="#0F172A",
        bg="#FFFFFF",
        padx=2,
        pady=2,
        font=("Malgun Gothic", 10, "bold"),
        cursor="fleur",
    )
    title_badge.pack(side="left", padx=(0, 8))

    close_btn = tk.Label(
        hdr,
        text="✕",
        fg="#64748B",
        bg="#F1F5F9",
        padx=8,
        pady=4,
        font=("Malgun Gothic", 9, "bold"),
        cursor="hand2",
    )
    close_btn.pack(side="right", padx=(6, 0))
    close_btn.bind("<Enter>", lambda _e: close_btn.config(fg="#0F172A", bg="#E2E8F0"))
    close_btn.bind("<Leave>", lambda _e: close_btn.config(fg="#64748B", bg="#F1F5F9"))

    large_mode_btn = tk.Label(
        hdr,
        text="⤢ 크게(갤러리)",
        fg="#334155",
        bg="#FFFFFF",
        highlightbackground="#CBD5E1",
        highlightthickness=1,
        padx=8,
        pady=3,
        font=("Malgun Gothic", 8, "bold"),
        cursor="hand2",
    )
    small_mode_btn = tk.Label(
        hdr,
        text="⤡ 작게",
        fg="#FFFFFF",
        bg="#0F172A",
        highlightbackground="#0F172A",
        highlightthickness=1,
        padx=8,
        pady=3,
        font=("Malgun Gothic", 8, "bold"),
        cursor="hand2",
    )
    large_mode_btn.bind("<Button-1>", lambda _e: _set_explicit_stage("large"))
    small_mode_btn.bind("<Button-1>", lambda _e: _set_explicit_stage("small"))

    toggle_mode_btn = tk.Canvas(
        hdr,
        width=28,
        height=26,
        bg="#F1F5F9",
        highlightthickness=1,
        highlightbackground="#CBD5E1",
        cursor="hand2",
    )
    toggle_mode_btn.pack(side="right", padx=(6, 0))

    def _draw_toggle_arrow(is_large_flag: bool, hovered: bool = False) -> None:
        try:
            is_idle_now = _is_idle_bar_now()
            if is_idle_now:
                if large_mode_btn.winfo_manager():
                    large_mode_btn.pack_forget()
                if small_mode_btn.winfo_manager():
                    small_mode_btn.pack_forget()
                if not toggle_mode_btn.winfo_manager():
                    toggle_mode_btn.pack(side="right", padx=(6, 0), before=search_box)
            else:
                if toggle_mode_btn.winfo_manager():
                    toggle_mode_btn.pack_forget()
                if not large_mode_btn.winfo_manager():
                    large_mode_btn.pack(side="right", padx=(4, 0), before=search_box)
                if not small_mode_btn.winfo_manager():
                    small_mode_btn.pack(side="right", padx=(6, 0), before=search_box)
                if is_large_flag:
                    large_mode_btn.config(fg="#FFFFFF", bg="#0F172A", highlightbackground="#0F172A")
                    small_mode_btn.config(fg="#334155", bg="#FFFFFF", highlightbackground="#CBD5E1")
                else:
                    small_mode_btn.config(fg="#FFFFFF", bg="#0F172A", highlightbackground="#0F172A")
                    large_mode_btn.config(fg="#334155", bg="#FFFFFF", highlightbackground="#CBD5E1")

            bg_c = "#0D9488" if is_large_flag else ("#E2E8F0" if hovered else "#F1F5F9")
            fg_c = "#FFFFFF" if is_large_flag else ("#0F172A" if hovered else "#475569")
            toggle_mode_btn.config(bg=bg_c)
            toggle_mode_btn.delete("all")
            if not is_large_flag:
                toggle_mode_btn.create_line(9, 17, 19, 7, fill=fg_c, width=1.8)
                toggle_mode_btn.create_line(14, 7, 19, 7, fill=fg_c, width=1.8)
                toggle_mode_btn.create_line(19, 7, 19, 12, fill=fg_c, width=1.8)
                toggle_mode_btn.create_line(9, 12, 9, 17, fill=fg_c, width=1.8)
                toggle_mode_btn.create_line(9, 17, 14, 17, fill=fg_c, width=1.8)
            else:
                toggle_mode_btn.create_line(7, 19, 12, 14, fill=fg_c, width=1.8)
                toggle_mode_btn.create_line(8, 14, 12, 14, fill=fg_c, width=1.8)
                toggle_mode_btn.create_line(12, 14, 12, 18, fill=fg_c, width=1.8)
                toggle_mode_btn.create_line(21, 5, 16, 10, fill=fg_c, width=1.8)
                toggle_mode_btn.create_line(16, 6, 16, 10, fill=fg_c, width=1.8)
                toggle_mode_btn.create_line(16, 10, 20, 10, fill=fg_c, width=1.8)
        except Exception:
            pass

    search_box = tk.Frame(hdr, bg="#FFFFFF", highlightbackground="#CBD5E1", highlightthickness=1, padx=8, pady=3)
    search_box.pack(side="left", fill="x", expand=True)

    search_go_btn = tk.Label(
        search_box,
        text="검색",
        fg="#FFFFFF",
        bg="#0D9488",
        padx=10,
        pady=2,
        font=("Malgun Gothic", 9, "bold"),
        cursor="hand2",
    )
    search_go_btn.pack(side="right", padx=(6, 0))
    search_go_btn.bind("<Enter>", lambda _e: search_go_btn.config(bg="#0F766E"))
    search_go_btn.bind("<Leave>", lambda _e: search_go_btn.config(bg="#0D9488"))
    def _on_search_go_click(_e=None):
        _q_go = _get_live_entry_query().strip()
        if _q_go and len(_q_go) >= 2:
            _push_ui2_recent_search(_q_go)
        _schedule_query_render(_q_go)
        _render_search_results(force=True)

    search_go_btn.bind("<Button-1>", _on_search_go_click)

    search_hint_lbl = tk.Label(
        search_box,
        text="파일명 · 내용 · 사진 검색",
        fg="#94A3B8",
        bg="#FFFFFF",
        font=("Malgun Gothic", 8),
        cursor="xterm",
    )
    search_hint_lbl.pack(side="right", padx=(6, 0))
    search_hint_lbl.bind("<Button-1>", lambda _e: s_entry.focus_set())

    search_icon_lbl = tk.Label(search_box, text="🔍", fg="#64748B", bg="#FFFFFF", font=("Malgun Gothic", 9))
    search_icon_lbl.pack(side="left", padx=(0, 4))
    search_icon_lbl.bind("<Button-1>", lambda _e: s_entry.focus_set())

    s_entry = tk.Entry(
        search_box,
        width=18,
        fg="#0F172A",
        bg="#FFFFFF",
        insertbackground="#0D9488",
        insertwidth=2,
        relief="flat",
        font=("Malgun Gothic", 10),
    )
    s_entry.pack(side="left", fill="x", expand=True)
    if init_query:
        s_entry.insert(0, init_query)

    _draw_toggle_arrow(st_state["mode"] == "large", False)
    toggle_mode_btn.bind("<Enter>", lambda _e: _draw_toggle_arrow(st_state["mode"] == "large", True))
    toggle_mode_btn.bind("<Leave>", lambda _e: _draw_toggle_arrow(st_state["mode"] == "large", False))
    toggle_mode_btn.bind("<Button-1>", lambda _e: _toggle_window_mode())

    def _sync_search_placeholder(cur_txt: str | None = None) -> None:
        try:
            txt_v = s_entry.get() if cur_txt is None else cur_txt
            if str(txt_v or "").strip():
                if search_hint_lbl.winfo_manager():
                    search_hint_lbl.pack_forget()
            else:
                if not search_hint_lbl.winfo_manager():
                    search_hint_lbl.pack(side="right", padx=(6, 0), before=s_entry)
        except Exception:
            pass

    s_entry.bind("<KeyPress>", lambda _e: search_hint_lbl.pack_forget(), add="+")
    _sync_search_placeholder(init_query)

    # 인-윈도우 다크 컨텍스트 메뉴 관리 (별도 Toplevel 사용 시 seq_paste_daemon 80ms lift 루프에 가려지는 버그 원천 제거)
    _ctx_menu_ref: list[Any] = [None]
    _ctx_temp_expanded_idle: list[bool] = [False]

    def _close_context_menu() -> None:
        cm = _ctx_menu_ref[0]
        _ctx_menu_ref[0] = None
        if cm is not None:
            try:
                cm.destroy()
            except Exception:
                pass
        if _ctx_temp_expanded_idle[0]:
            _ctx_temp_expanded_idle[0] = False
            try:
                if _is_idle_bar_now():
                    st_state["custom_h"] = 62
                    _resize_for_stage(activate=False)
            except Exception:
                pass
        try:
            if isinstance(ui_dragging_ref, list) and ui_dragging_ref:
                ui_dragging_ref[0] = False
        except Exception:
            pass

    def _flush_pending_recent_query() -> None:
        try:
            q_now = _get_live_entry_query().strip()
            if q_now and len(q_now) >= 2:
                _push_ui2_recent_search(q_now)
        except Exception:
            pass

    def _close_win_with_menu() -> None:
        _flush_pending_recent_query()
        _close_context_menu()
        close_win()

    close_btn.bind("<Button-1>", lambda _e: _close_win_with_menu())

    def _open_folder_in_explorer(fpath: str) -> None:
        if not fpath:
            return
        try:
            norm_p = os.path.normpath(fpath)
            if os.path.exists(norm_p):
                # '/select,'와 경로를 별도 인자로 분리해야 공백 포함 경로에서 explorer.exe가 엉뚱한 기본 폴더를 여는 버그를 차단합니다.
                subprocess.Popen(
                    ["explorer.exe", "/select,", norm_p],
                    creationflags=0x08000000 if sys.platform == "win32" else 0,
                )
            else:
                parent_d = str(Path(norm_p).parent)
                if os.path.isdir(parent_d):
                    subprocess.Popen(
                        ["explorer.exe", os.path.normpath(parent_d)],
                        creationflags=0x08000000 if sys.platform == "win32" else 0,
                    )
        except Exception:
            pass

    def _toggle_sound_setting() -> None:
        nxt = not bool(get_superpower_settings().get("sound_enabled", True))
        update_superpower_settings({"sound_enabled": nxt})
        toast_queue.put(("🔊 효과음을 켰습니다." if nxt else "🔇 효과음을 껐습니다.", 1500))

    def _show_context_menu(event, rec: dict[str, Any] | None = None) -> str:
        """귀신검색창 전용 다크 라운드 컨텍스트 메뉴 (파일 종류별 맞춤형 액션 제공)."""
        _close_context_menu()
        try:
            is_hovered[0] = True
            opened_at[0] = time.time()

            menu_items: list[tuple[str, str, Any, str, bool]] = []
            # tuple: (label, badge_text, callback_or_None_for_sep, accent_fg, is_disabled)
            if rec is not None:
                fpath = str(rec.get("file_path") or rec.get("img_path") or "").strip()
                r_kind = str(rec.get("kind") or "doc")
                is_arch = bool(fpath and fpath.lower().endswith(_UI2_ARCHIVE_EXTS))
                norm_fp_chk = fpath.replace("\\", "/").lower()
                is_s_drv_fp = (len(fpath) >= 2 and fpath[0].upper() == "S" and fpath[1] == ":") or ("/s:/" in norm_fp_chk)
                ocr_ok = True
                lbl_ok = True
                if callable(check_feature_quota_allowed):
                    try:
                        ocr_ok = bool(check_feature_quota_allowed("ui3_photo_ocr", interactive_opt_in=False)[0])
                    except Exception:
                        ocr_ok = False
                    try:
                        lbl_ok = True if is_s_drv_fp else bool(check_feature_quota_allowed("feat_ghost_labeler", interactive_opt_in=False)[0])
                    except Exception:
                        lbl_ok = False
                if fpath and r_kind == "folder":
                    menu_items.append(("📂  폴더 열기", "Enter", lambda p=fpath: _open_file_in_os(p), "#0F172A", False))
                    menu_items.append(("📁  상위 폴더에서 보기", "", lambda p=fpath: _open_folder_in_explorer(p), "#334155", False))
                    menu_items.append(("🔗  폴더 경로 복사", "", lambda p=fpath: _copy_item_to_clipboard(p, ""), "#475569", False))
                    menu_items.append(("---", "", None, "", False))
                elif rec.get("remote_only") and not fpath:
                    _rdev = str(rec.get("remote_device_name") or "연결 기기")
                    menu_items.append((f"📡  다른 기기({_rdev[:18]}) 파일", "", lambda d=_rdev: toast_queue.put((f"📡 다른 기기({d})에 저장된 파일입니다. 웹 [2. 귀신검색] 또는 해당 기기에서 확인해 주세요.", 3200)), "#0D9488", False))
                    menu_items.append(("📋  파일명·내용 복사", "", lambda r=rec: _copy_item_to_clipboard(r.get("text", ""), ""), "#334155", False))
                    menu_items.append(("---", "", None, "", False))
                elif fpath:
                    menu_items.append(("▶   원본 파일 열기", "Enter", lambda p=fpath: _open_file_in_os(p), "#0F172A", False))
                    menu_items.append(("📁  폴더에서 위치 보기", "", lambda p=fpath: _open_folder_in_explorer(p), "#334155", False))
                    menu_items.append(("📋  파일 복사 (카톡·메일 붙여넣기)", "", lambda r=rec, p=fpath: _copy_item_to_clipboard(r.get("text", ""), p), "#334155", False))
                    menu_items.append(("🔗  파일 경로 복사", "", lambda p=fpath: _copy_item_to_clipboard(p, ""), "#475569", False))
                    menu_items.append(("---", "", None, "", False))
                    if r_kind == "image":
                        if ocr_ok:
                            menu_items.append(("📝  사진·표 글자 뽑기 (OCR)", "", lambda p=fpath: toast_queue.put((f"__UI3_OCR__|{p}", 8000)), "#0D9488", False))
                        else:
                            menu_items.append(("📝  사진·표 글자 뽑기 (OCR)", "(Pro)", lambda: toast_queue.put(("내 기기 통합 Pro 전용 기능입니다 · 4번 메뉴에서 확인하세요.", 2400)), "#94A3B8", True))
                    elif r_kind == "video":
                        menu_items.append(("✨  영상 속 화면 글자 뽑기", "", lambda r=rec: _open_video_ocr_extractor(r), "#0D9488", False))
                    if is_arch:
                        menu_items.append(("📦  1초 안전 압축 풀기", "", lambda p=fpath: _trigger_ui2_smart_unzip(p), "#D97706", False))
                    if lbl_ok:
                        menu_items.append(("🏷️  AI 파일명 정리 (귀신라벨링)", "", lambda p=fpath: (_close_win_with_menu(), clicked_superpower_queue.put(("labeler", p))), "#0F766E", False))
                    else:
                        menu_items.append(("🏷️  AI 파일명 정리 (귀신라벨링)", "(Pro)", lambda: toast_queue.put(("내 기기 통합 Pro 전용 기능입니다 · 4번 메뉴에서 확인하세요.", 2400)), "#94A3B8", True))
                    menu_items.append(("---", "", None, "", False))
            else:
                menu_items.append(("문서만 모아보기", "", lambda: _switch_filter("doc"), "#334155", False))
                menu_items.append(("사진만 모아보기", "", lambda: _switch_filter("image"), "#334155", False))
                menu_items.append(("영상만 모아보기", "", lambda: _switch_filter("video"), "#334155", False))
                menu_items.append(("폴더만 모아보기", "", lambda: _switch_filter("folder"), "#334155", False))
                menu_items.append(("---", "", None, "", False))

            is_lg = st_state["mode"] == "large"
            menu_items.append(("⤡   작게 보기" if is_lg else "⤢   갤러리 크게 보기", "", _toggle_window_mode, "#334155", False))
            def _reset_excluded_usb_action() -> None:
                if callable(decide_external_drive):
                    decide_external_drive("", "reset_excluded")
                else:
                    toast_queue.put(("🔌 제외된 USB·외장드라이브 기록을 초기화했습니다.", 2600))
                _render_search_results(force=True)

            menu_items.append((
                "🔌  제외된 USB·외장드라이브 초기화",
                "",
                _reset_excluded_usb_action,
                "#475569",
                False,
            ))
            cur_snd = bool(get_superpower_settings().get("sound_enabled", True))
            menu_items.append(("🔇  효과음 끄기" if cur_snd else "🔊  효과음 켜기", "", _toggle_sound_setting, "#64748B", False))
            if rec is None:
                menu_items.append(("---", "", None, "", False))
                menu_items.append(("✕   귀신검색창 닫기", "Esc", _close_win_with_menu, "#64748B", False))

            cm = tk.Frame(win, bg="#FFFFFF", highlightbackground="#0D9488", highlightthickness=1, padx=4, pady=4)
            _ctx_menu_ref[0] = cm
            m_outer = cm

            for lbl_txt, bdg_txt, cb_fn, fg_c, is_dis in menu_items:
                if lbl_txt == "---":
                    tk.Frame(m_outer, bg="#E2E8F0", height=1).pack(fill="x", padx=6, pady=4)
                    continue
                row_f = tk.Frame(m_outer, bg="#FFFFFF", padx=10, pady=5, cursor="arrow" if is_dis else "hand2")
                row_f.pack(fill="x")
                l_main = tk.Label(row_f, text=lbl_txt, fg=fg_c, bg="#FFFFFF", font=("Malgun Gothic", 9), anchor="w")
                l_main.pack(side="left", fill="x", expand=True)
                l_bdg = None
                if bdg_txt:
                    bdg_fg = "#94A3B8"
                    l_bdg = tk.Label(row_f, text=bdg_txt, fg=bdg_fg, bg="#FFFFFF", font=("Malgun Gothic", 8))
                    l_bdg.pack(side="right", padx=(12, 0))

                def _hover_in(_e, rf=row_f, lm=l_main, lb=l_bdg, dis=is_dis):
                    if dis:
                        return
                    rf.config(bg="#F0FDFA")
                    lm.config(bg="#F0FDFA")
                    if lb is not None:
                        lb.config(bg="#F0FDFA")

                def _hover_out(_e, rf=row_f, lm=l_main, lb=l_bdg, dis=is_dis):
                    if dis:
                        return
                    rf.config(bg="#FFFFFF")
                    lm.config(bg="#FFFFFF")
                    if lb is not None:
                        lb.config(bg="#FFFFFF")

                def _exec_item(_e, fn=cb_fn):
                    _close_context_menu()
                    if callable(fn):
                        fn()
                    return "break"

                for w_m in ([row_f, l_main] + ([l_bdg] if l_bdg is not None else [])):
                    w_m.bind("<Enter>", _hover_in)
                    w_m.bind("<Leave>", _hover_out)
                    w_m.bind("<Button-1>", _exec_item)

            cm.update_idletasks()
            mw = max(236, int(cm.winfo_reqwidth()))
            mh = max(60, int(cm.winfo_reqheight()))
            win_w_cur = max(320, int(win.winfo_width() or 520))
            win_h_cur = max(62, int(win.winfo_height() or 62))
            # 1줄 검색바(62px)에서 우클릭한 경우 메뉴가 잘리지 않도록 창 높이를 일시 확장
            if win_h_cur < mh + 16:
                _ctx_temp_expanded_idle[0] = True
                need_h = mh + 20
                st_state["custom_h"] = need_h
                _resize_for_stage(activate=False)
                win_h_cur = need_h
            rel_x = int(getattr(event, "x_root", 0)) - int(win.winfo_rootx())
            rel_y = int(getattr(event, "y_root", 0)) - int(win.winfo_rooty())
            px = max(6, min(rel_x + 2, win_w_cur - mw - 6))
            py = max(6, min(rel_y + 2, win_h_cur - mh - 6))
            cm.place(x=px, y=py, width=mw, height=mh)
            cm.lift()
        except Exception:
            _close_context_menu()
        return "break"

    for _rw in (outer, hdr, ic_lbl, title_badge, search_box, s_entry):
        _rw.bind("<Button-3>", lambda e: _show_context_menu(e, None))
        _rw.bind("<Button-1>", lambda _e: _close_context_menu(), add="+")

    # [유저 키보드 한/영 상태 100% 동기화]:
    # Windows는 Tkinter 새 창에 기본 영문 IME(0)를 할당하므로, 소환 직전 활성 창(또는 마지막 설정)의
    # 한/영 상태를 s_entry의 IMM32 컨텍스트 및 DefaultIMEWnd에 즉시 동기화하여 영타 강제 전환을 원천 해소합니다.
    _ime_sync_state: dict[str, Any] = {
        "user_toggled_in_ui2": False,
        "last_observed_kor": None,
    }

    def _read_entry_ime_is_korean() -> bool | None:
        if sys.platform != "win32":
            return None
        try:
            hwnd_e = s_entry.winfo_id()
            if not hwnd_e:
                return None
            imm32 = ctypes.windll.imm32
            imm32.ImmGetContext.argtypes = [wintypes.HWND]
            imm32.ImmGetContext.restype = wintypes.HANDLE
            imm32.ImmReleaseContext.argtypes = [wintypes.HWND, wintypes.HANDLE]
            imm32.ImmReleaseContext.restype = wintypes.BOOL
            imm32.ImmGetConversionStatus.argtypes = [
                wintypes.HANDLE,
                ctypes.POINTER(wintypes.DWORD),
                ctypes.POINTER(wintypes.DWORD),
            ]
            imm32.ImmGetConversionStatus.restype = wintypes.BOOL
            himc = imm32.ImmGetContext(hwnd_e)
            if himc:
                try:
                    conv = wintypes.DWORD(0)
                    sent = wintypes.DWORD(0)
                    if imm32.ImmGetConversionStatus(himc, ctypes.byref(conv), ctypes.byref(sent)):
                        return bool(conv.value & 0x0001)
                finally:
                    imm32.ImmReleaseContext(hwnd_e, himc)
        except Exception:
            pass
        return None

    def _apply_entry_ime_korean(target_korean: bool) -> None:
        if sys.platform != "win32":
            return
        try:
            if current_win[0] is not win or not win.winfo_exists():
                return
            hwnd_e = s_entry.winfo_id()
            if not hwnd_e:
                return
            u32_i = ctypes.windll.user32
            imm32 = ctypes.windll.imm32
            imm32.ImmGetContext.argtypes = [wintypes.HWND]
            imm32.ImmGetContext.restype = wintypes.HANDLE
            imm32.ImmReleaseContext.argtypes = [wintypes.HWND, wintypes.HANDLE]
            imm32.ImmReleaseContext.restype = wintypes.BOOL
            imm32.ImmGetConversionStatus.argtypes = [
                wintypes.HANDLE,
                ctypes.POINTER(wintypes.DWORD),
                ctypes.POINTER(wintypes.DWORD),
            ]
            imm32.ImmGetConversionStatus.restype = wintypes.BOOL
            imm32.ImmSetConversionStatus.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.DWORD]
            imm32.ImmSetConversionStatus.restype = wintypes.BOOL
            imm32.ImmSetOpenStatus.argtypes = [wintypes.HANDLE, wintypes.BOOL]
            imm32.ImmSetOpenStatus.restype = wintypes.BOOL
            imm32.ImmGetDefaultIMEWnd.argtypes = [wintypes.HWND]
            imm32.ImmGetDefaultIMEWnd.restype = wintypes.HWND

            hwnd_top = int(u32_i.GetParent(hwnd_e) or win.winfo_id() or 0)
            for h_cand in (hwnd_e, hwnd_top):
                if not h_cand:
                    continue
                himc = imm32.ImmGetContext(h_cand)
                if himc:
                    try:
                        conv = wintypes.DWORD(0)
                        sent = wintypes.DWORD(0)
                        imm32.ImmGetConversionStatus(himc, ctypes.byref(conv), ctypes.byref(sent))
                        new_conv = (conv.value | 0x0001) if target_korean else (conv.value & ~0x0001)
                        imm32.ImmSetOpenStatus(himc, 1)
                        imm32.ImmSetConversionStatus(himc, new_conv, sent.value)
                    finally:
                        imm32.ImmReleaseContext(h_cand, himc)
                hime = imm32.ImmGetDefaultIMEWnd(h_cand)
                if hime:
                    out_r = ctypes.c_size_t(0)
                    u32_i.SendMessageTimeoutW(
                        wintypes.HWND(hime),
                        0x0283,  # WM_IME_CONTROL
                        wintypes.WPARAM(0x0002),  # IMC_SETCONVERSIONMODE
                        wintypes.LPARAM(1 if target_korean else 0),
                        0x0002,
                        80,
                        ctypes.byref(out_r),
                    )
            _ime_sync_state["last_observed_kor"] = bool(target_korean)
        except Exception:
            pass

    def _get_live_entry_query() -> str:
        """
        [Windows 한글 IME 조합 중 마지막 글자 실시간 결합 — '바다' 입력 시 '바'만 검색되던 근본 결함 영구 해소]:
        - Tkinter Entry.get()은 Windows 한글 IME가 조합 중인 마지막 음절('다')을 확정(Space/Enter/클릭) 전까지
          반환하지 않아, 화면에는 '바다'가 보이는데 '바' 결과가 뜨고 클릭 순간 목록이 뒤바뀌는 버그가 발생합니다.
        - imm32.ImmGetCompositionStringW(GCS_COMPSTR)로 조합 중인 음절을 실시간 읽어 커서 위치에 합쳐 반환합니다.
        """
        base_txt = s_entry.get()
        if sys.platform != "win32":
            return base_txt
        try:
            hwnd_e = s_entry.winfo_id()
            if not hwnd_e:
                return base_txt
            imm32 = ctypes.windll.imm32
            imm32.ImmGetContext.argtypes = [wintypes.HWND]
            imm32.ImmGetContext.restype = wintypes.HANDLE
            imm32.ImmReleaseContext.argtypes = [wintypes.HWND, wintypes.HANDLE]
            imm32.ImmReleaseContext.restype = wintypes.BOOL
            imm32.ImmGetCompositionStringW.argtypes = [
                wintypes.HANDLE,
                wintypes.DWORD,
                ctypes.c_void_p,
                wintypes.DWORD,
            ]
            imm32.ImmGetCompositionStringW.restype = ctypes.c_long
            himc = imm32.ImmGetContext(hwnd_e)
            if not himc:
                return base_txt
            try:
                cb = imm32.ImmGetCompositionStringW(himc, 0x0008, None, 0)  # GCS_COMPSTR
                if cb and cb > 0:
                    buf = ctypes.create_unicode_buffer(cb // 2 + 1)
                    got = imm32.ImmGetCompositionStringW(himc, 0x0008, buf, cb)
                    if got > 0 and buf.value:
                        try:
                            ins_idx = int(s_entry.index(tk.INSERT))
                        except Exception:
                            ins_idx = len(base_txt)
                        return base_txt[:ins_idx] + buf.value + base_txt[ins_idx:]
            finally:
                imm32.ImmReleaseContext(hwnd_e, himc)
        except Exception:
            pass
        return base_txt

    # 2단 필터 바: 웹 실제 검색창과 동일한 틸그린 알약 [전체] [사진] [동영상] [문서]
    fbar = tk.Frame(outer, bg="#FFFFFF")
    fbar.pack(fill="x", pady=(4, 6))

    filter_btns: dict[str, tk.Label] = {}
    for f_key, f_txt in (("all", "전체"), ("image", "사진"), ("video", "동영상"), ("doc", "문서"), ("folder", "폴더")):
        fb = tk.Label(
            fbar,
            text=f_txt,
            fg="#334155",
            bg="#FFFFFF",
            highlightbackground="#CBD5E1",
            highlightthickness=1,
            padx=11,
            pady=3,
            font=("Malgun Gothic", 8, "bold"),
            cursor="hand2",
        )
        fb.pack(side="left", padx=(0, 6))
        fb.bind("<Button-1>", lambda _e, fk=f_key: _switch_filter(fk))
        filter_btns[f_key] = fb

    def _resolve_ui2_trial_text(stage_name: str = "small") -> str:
        return ""

    trial_lbl = tk.Label(fbar, text="", fg="#64748B", bg="#FFFFFF", font=("Malgun Gothic", 8, "bold"))
    trial_lbl.pack(side="right")

    idx_prog_bar = tk.Frame(outer, bg="#F0FDFA", highlightbackground="#99F6E4", highlightthickness=1, padx=8, pady=3)
    idx_prog_lbl = tk.Label(
        idx_prog_bar, text="", fg="#0F766E", bg="#F0FDFA", font=("Malgun Gothic", 8, "bold"), anchor="w", justify="left"
    )
    idx_prog_lbl.pack(side="left", fill="x", expand=True)
    for _ip_w in (idx_prog_bar, idx_prog_lbl):
        _ip_w.bind("<Button-3>", lambda e: _show_context_menu(e, None))
        _ip_w.bind("<Button-1>", lambda _e: _close_context_menu(), add="+")

    _ext_indexing_lbl_ref: list[Any] = [None]

    smart_tip_frame = tk.Frame(outer, bg="#FFFFFF")
    smart_tip_frame.pack(fill="x")

    def _sync_indexing_progress_bar(cur_w_hint: int | None = None) -> tuple[bool, int]:
        ip_cur = get_indexing_progress_banner() if callable(get_indexing_progress_banner) else None
        active_p = bool(
            isinstance(ip_cur, dict)
            and ip_cur.get("active")
            and 1 <= int(ip_cur.get("pct") or 0) < 100
        )
        pct_p = min(99, max(1, int((ip_cur or {}).get("pct") or 50))) if active_p else 100
        if active_p and isinstance(ip_cur, dict) and (not _is_idle_bar_now()):
            done_p = max(1, int(ip_cur.get("done") or 1))
            tot_p = max(done_p + 1, int(ip_cur.get("total") or 100))
            w_eff = int(cur_w_hint or st_state.get("custom_w") or win.winfo_width() or 520)
            if w_eff < 680:
                txt_p = f"⏳ 파일 글자 읽는 중 ({pct_p}% · {done_p:,}/{tot_p:,}건) — 읽은 파일부터 검색"
            else:
                txt_p = f"⏳ 내 사진·문서 속 글자를 읽는 중 ({pct_p}% · {done_p:,}/{tot_p:,}건) — 읽은 파일부터 먼저 검색됩니다"
            try:
                if idx_prog_lbl.cget("text") != txt_p:
                    idx_prog_lbl.config(text=txt_p)
                if not idx_prog_bar.winfo_manager():
                    if smart_tip_frame.winfo_manager():
                        idx_prog_bar.pack(fill="x", pady=(0, 4), before=smart_tip_frame)
                    elif body_frame.winfo_manager():
                        idx_prog_bar.pack(fill="x", pady=(0, 4), before=body_frame)
                    else:
                        idx_prog_bar.pack(fill="x", pady=(0, 4))
            except Exception:
                pass
        else:
            try:
                if idx_prog_bar.winfo_manager():
                    idx_prog_bar.pack_forget()
            except Exception:
                pass
        return active_p, pct_p

    # [확정 ②] 2.7단 슬림 최근 검색어 5개 바 (1줄 검색바 모드에서는 숨김)
    recent_q_frame = tk.Frame(outer, bg="#FFFFFF", padx=4, pady=2)
    # 초기에는 검색창이 비어있으면 노출
    recent_q_chips: list[tk.Widget] = []

    def _render_recent_queries_bar(current_q: str, idle_mode: bool = False) -> bool:
        clean_q = str(current_q or "").strip()
        for w in recent_q_chips:
            try:
                w.destroy()
            except Exception:
                pass
        recent_q_chips.clear()
        if clean_q:
            recent_q_frame.pack_forget()
            return False
        qs = _load_recent_search_queries()
        if not qs:
            recent_q_frame.pack_forget()
            return False
        recent_q_frame.pack_forget()
        # 1줄 대기 모드에서는 검색바 바로 아래에, 확장 모드에서는 body_frame 위에 배치
        if (not idle_mode) and body_frame.winfo_manager():
            recent_q_frame.pack(fill="x", before=body_frame)
        else:
            recent_q_frame.pack(fill="x", pady=(2, 0))
        title_l = tk.Label(
            recent_q_frame,
            text="⏱️ 최근:",
            fg="#64748B",
            bg="#FFFFFF",
            font=("Malgun Gothic", 8, "bold"),
        )
        title_l.pack(side="left", padx=(0, 4))
        recent_q_chips.append(title_l)

        def _apply_recent_q(target_word: str) -> None:
            s_entry.delete(0, tk.END)
            s_entry.insert(0, target_word)
            _schedule_query_render(target_word)

        for q_item in qs[:5]:
            chip_wrap = tk.Frame(
                recent_q_frame,
                bg="#F1F5F9",
                highlightbackground="#E2E8F0",
                highlightthickness=1,
            )
            chip_wrap.pack(side="left", padx=(0, 4))
            chip = tk.Label(
                chip_wrap,
                text=q_item[:12],
                fg="#334155",
                bg="#F1F5F9",
                padx=6,
                pady=1,
                font=("Malgun Gothic", 8),
                cursor="hand2",
            )
            chip.pack(side="left")
            chip.bind("<Button-1>", lambda _e, tw=q_item: _apply_recent_q(tw))
            del_x = tk.Label(
                chip_wrap,
                text="×",
                fg="#94A3B8",
                bg="#F1F5F9",
                padx=4,
                pady=1,
                font=("Malgun Gothic", 8, "bold"),
                cursor="hand2",
            )
            del_x.pack(side="left")
            del_x.bind("<Enter>", lambda _e, w=del_x: w.config(fg="#EF4444"))
            del_x.bind("<Leave>", lambda _e, w=del_x: w.config(fg="#94A3B8"))
            del_x.bind(
                "<Button-1>",
                lambda _e, tw=q_item: (
                    _remove_recent_search_query(tw),
                    _remove_ui2_recent_search(tw),
                    _render_search_results(force=True),
                ),
            )
            recent_q_chips.append(chip_wrap)

        clear_all_b = tk.Label(
            recent_q_frame,
            text="전체 지우기",
            fg="#64748B",
            bg="#FFFFFF",
            padx=5,
            pady=1,
            font=("Malgun Gothic", 8),
            cursor="hand2",
        )
        clear_all_b.pack(side="right")
        clear_all_b.bind("<Enter>", lambda _e: clear_all_b.config(fg="#0F172A"))
        clear_all_b.bind("<Leave>", lambda _e: clear_all_b.config(fg="#64748B"))
        clear_all_b.bind(
            "<Button-1>",
            lambda _e: (
                _clear_recent_search_queries(),
                _clear_ui2_recent_searches(),
                _render_search_results(force=True),
            ),
        )
        recent_q_chips.append(clear_all_b)
        return True


    # 3단 결과 영역 (빈 영역 우클릭도 메뉴 오픈 + 좌클릭 시 열린 메뉴 닫기)
    body_frame = tk.Frame(outer, bg="#FFFFFF")
    body_frame.pack(fill="both", expand=True)
    body_frame.pack_propagate(False)
    body_frame.grid_propagate(False)
    for _bf_w in (fbar, body_frame):
        _bf_w.bind("<Button-3>", lambda e: _show_context_menu(e, None))
        _bf_w.bind("<Button-1>", lambda _e: _close_context_menu(), add="+")

    def _resize_for_stage(activate: bool = True) -> None:
        st_now = st_state["stage"]
        r3 = compute_ghost_search_window_3stage_rect(
            st_now,
            pt_x,
            pt_y,
            work_area=work_area,
            margin_px=16,
            custom_height=st_state.get("custom_h"),
        )
        wa_l, wa_t, wa_r, wa_b = work_area
        max_w_avail = max(520, (wa_r - wa_l) - 32)
        max_h_avail = max(240, (wa_b - wa_t) - 32)
        rw_t = int(r3["width"])
        rh_t = int(r3["height"])
        cw_user = st_state.get("custom_w")
        ch_user = st_state.get("custom_h")
        if st_now == "large":
            if cw_user:
                rw_t = max(520, min(int(cw_user), max_w_avail))
            if ch_user:
                rh_t = max(240, min(int(ch_user), max_h_avail))
        elif st_now == "medium" and cw_user and ch_user:
            rw_t = max(560, min(int(cw_user), max_w_avail))
            rh_t = max(300, min(int(ch_user), max_h_avail))
        # [2귀신-101] 작게/중형/크게(large) 모두 마우스 커서 위치(pt_x, pt_y) 기준으로 소환 (기억된 크기 반영 후 작업영역 클램핑)
        tx = max(wa_l + 16, min(int(pt_x), wa_r - 16 - rw_t))
        ty = max(wa_t + 16, min(int(pt_y), wa_b - 16 - rh_t))
        # 사용자가 드래그로 옮겨놓은 위치가 있으면 열려 있는 동안 확장/필터 전환 시 옮긴 자리를 유지
        user_pos = st_state.get("user_pos")
        if isinstance(user_pos, tuple) and len(user_pos) == 2:
            ux, uy = int(user_pos[0]), int(user_pos[1])
            if sys.platform == "win32":
                try:
                    u32_r = ctypes.windll.user32
                    vx = int(u32_r.GetSystemMetrics(76))  # SM_XVIRTUALSCREEN
                    vy = int(u32_r.GetSystemMetrics(77))  # SM_YVIRTUALSCREEN
                    vw = int(u32_r.GetSystemMetrics(78)) or 1920  # SM_CXVIRTUALSCREEN
                    vh = int(u32_r.GetSystemMetrics(79)) or 1080  # SM_CYVIRTUALSCREEN
                    tx = max(vx + 4, min(ux, vx + vw - rw_t - 4))
                    ty = max(vy + 4, min(uy, vy + vh - rh_t - 4))
                except Exception:
                    tx, ty = ux, uy
            else:
                tx, ty = ux, uy
        if activate:
            was_mouse_down[0] = True
        apply_win_topmost(win, tx, ty, rw_t, rh_t, activate=activate)
        _apply_modern_rounded_chrome_once(win)
        if activate:
            try:
                s_entry.focus_force()
            except Exception:
                pass

    # [탐색기형 8방향 실화면 무진동 자유 크기 조절 (Resize) & 드래그 이동 — 물리 커서 폴링 + 단일 원자 SetWindowPos]:
    # 1) <B1-Motion> + win.geometry()의 비동기 큐 적체(드롭 후 잔여 떨림) 및 자식 HWND 이동 피드백 진동(드드득)을 원천 차단하기 위해
    #    로컬 독립 WinDLL(user32)의 GetCursorPos / GetAsyncKeyState 물리 폴링 + 단일 원자 SetWindowPos를 사용합니다.
    # 2) 드래그 도중에는 리사이즈 핸들 자식 HWND를 일시 숨기고 결과 카드 래퍼(content_wrap)의 레이아웃 재계산을 동결하여
    #    안쪽 실제 검색 화면은 100% 그대로 보여준 채 카드 지글거림 0%로 테두리·헤더만 부드럽게 따라가며, 드롭 순간 1회 정돈합니다.
    _u32_ui2_drag = None
    if sys.platform == "win32":
        try:
            _u32_ui2_drag = ctypes.WinDLL("user32", use_last_error=True)
            _u32_ui2_drag.GetParent.argtypes = [wintypes.HWND]
            _u32_ui2_drag.GetParent.restype = wintypes.HWND
            _u32_ui2_drag.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
            _u32_ui2_drag.GetWindowRect.restype = wintypes.BOOL
            _u32_ui2_drag.GetCursorPos.argtypes = [ctypes.POINTER(wintypes.POINT)]
            _u32_ui2_drag.GetCursorPos.restype = wintypes.BOOL
            _u32_ui2_drag.GetAsyncKeyState.argtypes = [ctypes.c_int]
            _u32_ui2_drag.GetAsyncKeyState.restype = ctypes.c_short
            _u32_ui2_drag.GetSystemMetrics.argtypes = [ctypes.c_int]
            _u32_ui2_drag.GetSystemMetrics.restype = ctypes.c_int
            _u32_ui2_drag.SetWindowPos.argtypes = [
                wintypes.HWND,
                wintypes.HWND,
                ctypes.c_int,
                ctypes.c_int,
                ctypes.c_int,
                ctypes.c_int,
                ctypes.c_uint,
            ]
            _u32_ui2_drag.SetWindowPos.restype = wintypes.BOOL
        except Exception:
            _u32_ui2_drag = None

    def _get_top_hwnd_and_rect() -> tuple[int, int, int, int, int]:
        wx_f = int(win.winfo_x())
        wy_f = int(win.winfo_y())
        ww_f = max(500, int(win.winfo_width() or 520))
        wh_f = max(62, int(win.winfo_height() or 330))
        if _u32_ui2_drag is not None:
            try:
                wid_c = int(win.winfo_id() or 0)
                if wid_c > 0:
                    par_c = int(_u32_ui2_drag.GetParent(wintypes.HWND(wid_c)) or 0)
                    hwnd_c = par_c if par_c > 0 else wid_c
                    rc_c = wintypes.RECT()
                    if _u32_ui2_drag.GetWindowRect(wintypes.HWND(hwnd_c), ctypes.byref(rc_c)):
                        rw_c = int(rc_c.right - rc_c.left)
                        rh_c = int(rc_c.bottom - rc_c.top)
                        if rw_c > 50 and rh_c > 30:
                            return hwnd_c, int(rc_c.left), int(rc_c.top), rw_c, rh_c
                    return hwnd_c, wx_f, wy_f, ww_f, wh_f
            except Exception:
                pass
        return 0, wx_f, wy_f, ww_f, wh_f

    def _is_primary_mouse_phys_down() -> bool:
        if _u32_ui2_drag is None:
            return True
        try:
            vk_btn = 0x02 if _u32_ui2_drag.GetSystemMetrics(23) else 0x01
            return (_u32_ui2_drag.GetAsyncKeyState(vk_btn) & 0x8000) != 0
        except Exception:
            return False

    def _read_phys_cursor_xy(fallback_x: int = 0, fallback_y: int = 0) -> tuple[int, int]:
        if _u32_ui2_drag is not None:
            try:
                pt_c = wintypes.POINT()
                if _u32_ui2_drag.GetCursorPos(ctypes.byref(pt_c)):
                    return int(pt_c.x), int(pt_c.y)
            except Exception:
                pass
        return fallback_x, fallback_y

    _edge_cursor_map = {
        "n": "size_ns",
        "s": "size_ns",
        "w": "size_we",
        "e": "size_we",
        "nw": "size_nw_se",
        "se": "size_nw_se",
        "ne": "size_ne_sw",
        "sw": "size_ne_sw",
    }

    _rsz_state: dict[str, Any] = {
        "active": False,
        "edge": "",
        "sx": 0,
        "sy": 0,
        "sw": 520,
        "sh": 330,
        "wx": 0,
        "wy": 0,
        "hwnd": 0,
        "last_pt": (0, 0),
        "last_rect": (0, 0, 520, 330),
        "poll_job": None,
        "ghost": None,
        "ghost_lbl": None,
    }

    def _destroy_resize_ghost() -> None:
        g_win = _rsz_state.get("ghost")
        _rsz_state["ghost"] = None
        _rsz_state["ghost_lbl"] = None
        if g_win is not None:
            try:
                g_win.destroy()
            except Exception:
                pass

    def _poll_live_resize_tick() -> None:
        _rsz_state["poll_job"] = None
        if not _rsz_state.get("active"):
            return
        if current_win[0] is not win or not win.winfo_exists():
            _rsz_state["active"] = False
            _destroy_resize_ghost()
            if isinstance(ui_dragging_ref, list) and ui_dragging_ref:
                ui_dragging_ref[0] = False
            return
        if not _is_primary_mouse_phys_down():
            _on_edge_resize_end()
            return
        try:
            is_hovered[0] = True
            was_mouse_down[0] = True
            opened_at[0] = time.time()
            cx, cy = _read_phys_cursor_xy(_rsz_state["last_pt"][0], _rsz_state["last_pt"][1])
            if (cx, cy) != _rsz_state["last_pt"]:
                _rsz_state["last_pt"] = (cx, cy)
                edge = str(_rsz_state.get("edge") or "se")
                dx = cx - int(_rsz_state["sx"])
                dy = cy - int(_rsz_state["sy"])
                wa_l, wa_t, wa_r, wa_b = work_area
                max_w = max(540, (wa_r - wa_l) - 24)
                max_h = max(280, (wa_b - wa_t) - 24)
                min_w, min_h = 520, 240
                ox, oy = int(_rsz_state["wx"]), int(_rsz_state["wy"])
                ow, oh = int(_rsz_state["sw"]), int(_rsz_state["sh"])
                nx, ny, nw, nh = ox, oy, ow, oh

                if "e" in edge:
                    nw = max(min_w, min(ow + dx, max_w))
                if "w" in edge:
                    right_anchor = ox + ow
                    nw = max(min_w, min(ow - dx, max_w))
                    nx = right_anchor - nw
                if "s" in edge:
                    nh = max(min_h, min(oh + dy, max_h))
                if "n" in edge:
                    bottom_anchor = oy + oh
                    nh = max(min_h, min(oh - dy, max_h))
                    ny = bottom_anchor - nh

                if (nx, ny, nw, nh) != _rsz_state["last_rect"]:
                    _rsz_state["last_rect"] = (nx, ny, nw, nh)
                    # [무진동 외곽선 가이드(Ghost Outline) 정공법]:
                    # 드래그 중 무거운 본체 창(150+ 위젯)을 매 프레임 재그리기하면 좌/상단 리사이즈 시
                    # 반대편 모서리가 흔들리는 '드드득' 진동이 필연적으로 발생하므로,
                    # 초경량 틸그린 외곽선 가이드만 83Hz로 부드럽게 추적하고 드롭 시 본체를 1회 원자 적용합니다.
                    g_win = _rsz_state.get("ghost")
                    if g_win is not None:
                        try:
                            g_win.geometry(f"{nw}x{nh}{nx:+d}{ny:+d}")
                            g_lbl = _rsz_state.get("ghost_lbl")
                            if g_lbl is not None:
                                g_lbl.config(text=f"{nw} × {nh}")
                        except Exception:
                            pass
                    else:
                        win.geometry(f"{nw}x{nh}{nx:+d}{ny:+d}")
        except Exception:
            pass
        if _rsz_state.get("active"):
            try:
                _rsz_state["poll_job"] = win.after(12, _poll_live_resize_tick)
            except Exception:
                pass

    def _on_edge_resize_start(event, edge: str) -> str:
        try:
            if current_win[0] is not win or not win.winfo_exists():
                return "break"
            if _drag_state.get("active"):
                return "break"
            prev_pj = _rsz_state.get("poll_job")
            if prev_pj is not None:
                try:
                    win.after_cancel(prev_pj)
                except Exception:
                    pass
                _rsz_state["poll_job"] = None
            _destroy_resize_ghost()
            _close_context_menu()
            is_hovered[0] = True
            was_mouse_down[0] = True
            opened_at[0] = time.time()
            if isinstance(ui_dragging_ref, list) and ui_dragging_ref:
                ui_dragging_ref[0] = True
            hwnd_c, wx, wy, ww, wh = _get_top_hwnd_and_rect()
            sx, sy = _read_phys_cursor_xy(int(getattr(event, "x_root", wx)), int(getattr(event, "y_root", wy)))
            _set_resize_handles_visible(False)
            win.config(cursor=_edge_cursor_map.get(edge, "size_nw_se"))
            # 초경량 틸그린 2px 외곽선 가이드 생성 (내부 100% 투명, 자식 위젯 2개뿐 → 0% 드드득)
            g_win = None
            g_lbl = None
            try:
                _ckey = "#FF00FE"
                g_win = tk.Toplevel(root)
                g_win.overrideredirect(True)
                g_win.attributes("-topmost", True)
                g_win.attributes("-transparentcolor", _ckey)
                g_win.configure(bg="#0D9488")
                g_inner = tk.Frame(g_win, bg=_ckey)
                g_inner.pack(fill="both", expand=True, padx=2, pady=2)
                g_lbl = tk.Label(
                    g_inner,
                    text=f"{ww} × {wh}",
                    fg="#FFFFFF",
                    bg="#0D9488",
                    padx=6,
                    pady=2,
                    font=("Malgun Gothic", 8, "bold"),
                )
                g_lbl.place(relx=1.0, rely=1.0, x=-6, y=-6, anchor="se")
                g_win.geometry(f"{ww}x{wh}{wx:+d}{wy:+d}")
                g_win.lift()
            except Exception:
                _destroy_resize_ghost()
                g_win = None
                g_lbl = None
            _rsz_state.update(
                {
                    "active": True,
                    "edge": edge,
                    "sx": sx,
                    "sy": sy,
                    "sw": ww,
                    "sh": wh,
                    "wx": wx,
                    "wy": wy,
                    "hwnd": hwnd_c,
                    "last_pt": (sx, sy),
                    "last_rect": (wx, wy, ww, wh),
                    "ghost": g_win,
                    "ghost_lbl": g_lbl,
                    "poll_job": win.after(12, _poll_live_resize_tick),
                }
            )
        except Exception:
            pass
        return "break"

    def _on_edge_resize_end(_event=None) -> str:
        if not _rsz_state.get("active"):
            return "break"
        _rsz_state["active"] = False
        prev_pj = _rsz_state.get("poll_job")
        if prev_pj is not None:
            try:
                win.after_cancel(prev_pj)
            except Exception:
                pass
            _rsz_state["poll_job"] = None
        _destroy_resize_ghost()
        opened_at[0] = time.time()
        was_mouse_down[0] = True
        is_hovered[0] = True
        if isinstance(ui_dragging_ref, list) and ui_dragging_ref:
            ui_dragging_ref[0] = False
        try:
            win.config(cursor="")
        except Exception:
            pass
        nx, ny, nw, nh = _rsz_state["last_rect"]
        st_state["mode"] = "large"
        st_state["manual_stage"] = "large"
        st_state["stage"] = "large"
        st_state["custom_w"] = nw
        st_state["custom_h"] = nh
        st_state["pref_large_w"] = nw
        st_state["pref_large_h"] = nh
        st_state["user_pos"] = (nx, ny)
        try:
            body_frame.pack_propagate(False)
            outer.place_configure(x=0, y=0, width="", height="", relwidth=1.0, relheight=1.0)
            win.geometry(f"{nw}x{nh}{nx:+d}{ny:+d}")
        except Exception:
            pass
        if isinstance(win_rect_ref, list) and win_rect_ref:
            win_rect_ref[0] = (nx, ny, nx + nw, ny + nh)
        _save_ui2_window_state("large", nw, nh)
        _set_resize_handles_visible(True)
        _render_search_results(force=True)
        return "break"

    # 8방향 탐색기형 자유 리사이즈 핸들 (4변: n/s/w/e + 4모서리 대각선: nw/ne/sw/se)
    rsz_top = tk.Frame(win, bg="#FFFFFF", height=6, cursor="size_ns")
    rsz_bottom = tk.Frame(win, bg="#FFFFFF", height=6, cursor="size_ns")
    rsz_left = tk.Frame(win, bg="#FFFFFF", width=6, cursor="size_we")
    rsz_right = tk.Frame(win, bg="#FFFFFF", width=6, cursor="size_we")
    rsz_nw = tk.Frame(win, bg="#FFFFFF", width=14, height=14, cursor="size_nw_se")
    rsz_ne = tk.Frame(win, bg="#FFFFFF", width=9, height=9, cursor="size_ne_sw")
    rsz_sw = tk.Frame(win, bg="#FFFFFF", width=14, height=14, cursor="size_ne_sw")
    rsz_grip = tk.Canvas(win, width=16, height=16, bg="#FFFFFF", highlightthickness=0, cursor="size_nw_se")
    rsz_grip.create_line(5, 14, 14, 5, fill="#CBD5E1", width=1.5)
    rsz_grip.create_line(9, 14, 14, 9, fill="#94A3B8", width=1.5)

    _all_rsz_handles = (
        (rsz_top, "n", {"relx": 0.0, "rely": 0.0, "relwidth": 1.0, "anchor": "nw"}),
        (rsz_bottom, "s", {"relx": 0.0, "rely": 1.0, "relwidth": 1.0, "anchor": "sw"}),
        (rsz_left, "w", {"relx": 0.0, "rely": 0.0, "relheight": 1.0, "anchor": "nw"}),
        (rsz_right, "e", {"relx": 1.0, "rely": 0.0, "relheight": 1.0, "anchor": "ne"}),
        (rsz_nw, "nw", {"relx": 0.0, "rely": 0.0, "anchor": "nw"}),
        (rsz_ne, "ne", {"relx": 1.0, "rely": 0.0, "anchor": "ne"}),
        (rsz_sw, "sw", {"relx": 0.0, "rely": 1.0, "anchor": "sw"}),
        (rsz_grip, "se", {"relx": 1.0, "rely": 1.0, "anchor": "se"}),
    )

    def _set_resize_handles_visible(show_flag: bool) -> None:
        if _rsz_state.get("active") and show_flag:
            return
        for _w_r, _ek, _pl in _all_rsz_handles:
            try:
                if show_flag:
                    _w_r.place(**_pl)
                    _w_r.lift()
                else:
                    _w_r.place_forget()
            except Exception:
                pass
        if _ctx_menu_ref[0] is not None:
            try:
                _ctx_menu_ref[0].lift()
            except Exception:
                pass

    for _rw_w, _edge_k, _pl_cfg in _all_rsz_handles:
        _rw_w.bind("<ButtonPress-1>", lambda e, ek=_edge_k: _on_edge_resize_start(e, ek))
        _rw_w.bind("<ButtonRelease-1>", _on_edge_resize_end)
    win.bind("<ButtonRelease-1>", lambda _e: _on_edge_resize_end() if _rsz_state.get("active") else None, add="+")
    _set_resize_handles_visible(True)

    # [상단 헤더·필터바 드래그 자유 이동 (멀티모니터 지원 · 물리 커서 폴링 + 원자적 SetWindowPos · 바깥 클릭 오닫힘 0%)]:
    # 버튼·검색 입력칸·외곽 테두리를 제외한 헤더(로고·배지·빈 공간)·필터바 빈 공간을 좌클릭 드래그해 원하는 위치로 즉시 이동합니다.
    _drag_state: dict[str, Any] = {
        "active": False,
        "dx": 0,
        "dy": 0,
        "w": 520,
        "h": 330,
        "hwnd": 0,
        "last_pt": (0, 0),
        "poll_job": None,
    }

    def _poll_live_drag_tick() -> None:
        _drag_state["poll_job"] = None
        if not _drag_state.get("active"):
            return
        if current_win[0] is not win or not win.winfo_exists():
            _drag_state["active"] = False
            if isinstance(ui_dragging_ref, list) and ui_dragging_ref:
                ui_dragging_ref[0] = False
            return
        if not _is_primary_mouse_phys_down():
            _on_drag_end()
            return
        try:
            is_hovered[0] = True
            was_mouse_down[0] = True
            opened_at[0] = time.time()
            cx, cy = _read_phys_cursor_xy(_drag_state["last_pt"][0], _drag_state["last_pt"][1])
            if (cx, cy) != _drag_state["last_pt"]:
                _drag_state["last_pt"] = (cx, cy)
                ww = int(_drag_state["w"])
                wh = int(_drag_state["h"])
                nx = cx - int(_drag_state["dx"])
                ny = cy - int(_drag_state["dy"])
                if _u32_ui2_drag is not None:
                    try:
                        vx = int(_u32_ui2_drag.GetSystemMetrics(76))
                        vy = int(_u32_ui2_drag.GetSystemMetrics(77))
                        vw = int(_u32_ui2_drag.GetSystemMetrics(78)) or 1920
                        vh = int(_u32_ui2_drag.GetSystemMetrics(79)) or 1080
                        nx = max(vx - ww + 100, min(nx, vx + vw - 100))
                        ny = max(vy, min(ny, vy + vh - 48))
                    except Exception:
                        pass
                st_state["user_pos"] = (nx, ny)
                hwnd_d = int(_drag_state.get("hwnd") or 0)
                if _u32_ui2_drag is not None and hwnd_d > 0:
                    # SWP_NOSIZE(0x0001) | SWP_NOZORDER(0x0004) | SWP_NOACTIVATE(0x0010) | SWP_NOOWNERZORDER(0x0200)
                    _u32_ui2_drag.SetWindowPos(
                        wintypes.HWND(hwnd_d),
                        wintypes.HWND(-1),
                        nx,
                        ny,
                        0,
                        0,
                        0x0001 | 0x0004 | 0x0010 | 0x0200,
                    )
                else:
                    win.geometry(f"{nx:+d}{ny:+d}")
                if isinstance(win_rect_ref, list) and win_rect_ref:
                    win_rect_ref[0] = (nx, ny, nx + ww, ny + wh)
        except Exception:
            pass
        if _drag_state.get("active"):
            try:
                _drag_state["poll_job"] = win.after(10, _poll_live_drag_tick)
            except Exception:
                pass

    def _on_drag_start(event) -> None:
        try:
            if current_win[0] is not win or not win.winfo_exists():
                return
            if _rsz_state.get("active"):
                return
            prev_dj = _drag_state.get("poll_job")
            if prev_dj is not None:
                try:
                    win.after_cancel(prev_dj)
                except Exception:
                    pass
                _drag_state["poll_job"] = None
            _close_context_menu()
            is_hovered[0] = True
            was_mouse_down[0] = True
            opened_at[0] = time.time()
            if isinstance(ui_dragging_ref, list) and ui_dragging_ref:
                ui_dragging_ref[0] = True
            hwnd_c, wx, wy, ww, wh = _get_top_hwnd_and_rect()
            cx, cy = _read_phys_cursor_xy(int(getattr(event, "x_root", wx)), int(getattr(event, "y_root", wy)))
            _drag_state.update(
                {
                    "active": True,
                    "dx": cx - wx,
                    "dy": cy - wy,
                    "w": ww,
                    "h": wh,
                    "hwnd": hwnd_c,
                    "last_pt": (cx, cy),
                    "poll_job": win.after(10, _poll_live_drag_tick),
                }
            )
        except Exception:
            pass

    def _on_drag_end(_event=None) -> None:
        if not _drag_state.get("active"):
            return
        _drag_state["active"] = False
        prev_dj = _drag_state.get("poll_job")
        if prev_dj is not None:
            try:
                win.after_cancel(prev_dj)
            except Exception:
                pass
            _drag_state["poll_job"] = None
        opened_at[0] = time.time()
        was_mouse_down[0] = True
        is_hovered[0] = True
        if isinstance(ui_dragging_ref, list) and ui_dragging_ref:
            ui_dragging_ref[0] = False
        user_p = st_state.get("user_pos")
        if isinstance(user_p, tuple) and len(user_p) == 2:
            try:
                ww = int(_drag_state.get("w") or 520)
                wh = int(_drag_state.get("h") or 330)
                ux, uy = int(user_p[0]), int(user_p[1])
                win.geometry(f"{ww}x{wh}{ux:+d}{uy:+d}")
                if isinstance(win_rect_ref, list) and win_rect_ref:
                    win_rect_ref[0] = (ux, uy, ux + ww, uy + wh)
            except Exception:
                pass

    _drag_widgets: list[Any] = [hdr, title_badge, fbar, trial_lbl]
    if ghost_symbol_photo is not None:
        try:
            ic_lbl.config(cursor="fleur")
            _drag_widgets.append(ic_lbl)
        except Exception:
            pass
    for _dw in _drag_widgets:
        try:
            if _dw in (hdr, fbar, trial_lbl):
                _dw.config(cursor="fleur")
            _dw.bind("<ButtonPress-1>", _on_drag_start, add="+")
            _dw.bind("<ButtonRelease-1>", _on_drag_end, add="+")
        except Exception:
            pass

    def _set_explicit_stage(target_st: str) -> str:
        is_hovered[0] = True
        opened_at[0] = time.time()
        was_mouse_down[0] = True
        is_large = target_st == "large"
        st_state["mode"] = "large" if is_large else "compact"
        st_state["manual_stage"] = "large" if is_large else None
        st_state["stage"] = "large" if is_large else "small"
        if is_large:
            pw = int(st_state.get("pref_large_w") or 900)
            ph = int(st_state.get("pref_large_h") or 580)
            st_state["custom_w"] = pw
            st_state["custom_h"] = ph
            _save_ui2_window_state("large", pw, ph)
        else:
            st_state["custom_w"] = None
            st_state["custom_h"] = 330
            _save_ui2_window_state("compact", None, None)
        record_feature_telemetry(f"ghost_search_window_{'large' if is_large else 'small'}")
        _render_search_results(force=True)
        _resize_for_stage(activate=True)
        return "break"

    def _toggle_window_mode(_e=None) -> str:
        return _set_explicit_stage("small" if st_state["mode"] == "large" else "large")

    def _switch_filter(new_flt: str) -> None:
        is_hovered[0] = True
        st_state["video_ocr_modal_rec"] = None
        st_state["filter"] = new_flt
        st_state["sel_idx"] = 0
        _render_search_results()
        _resize_for_stage(activate=False)

    _UI2_ARCHIVE_EXTS = (".zip", ".7z", ".rar", ".tar", ".gz", ".tgz")
    _ui2_unzip_busy = [False]

    def _load_ui2_archive_mod() -> Any:
        _bdir = Path(getattr(sys, "_MEIPASS", str(Path(__file__).resolve().parent)))
        for _cand_ag in (
            _bdir,
            Path(__file__).resolve().parent,
            Path(__file__).resolve().parent / "os_agent",
            Path(r"D:\Ghosti\universal_z_core\os_agent"),
        ):
            if _cand_ag.exists() and str(_cand_ag) not in sys.path:
                sys.path.insert(0, str(_cand_ag))
        try:
            import plugin_ghosti_archive as _arch_mod

            return _arch_mod
        except Exception:
            import plugin_ghosti_care_suite as _cs_fallback

            return _cs_fallback

    def _trigger_ui2_smart_unzip(arch_fp: str) -> str:
        """Ctrl+0 귀신검색창에서 압축파일(.zip/.7z/.rar/.tar/.gz/.tgz)을 1클릭으로 안전 폴더에 해제하고 즉시 검색 연동합니다."""
        if not arch_fp or not os.path.exists(arch_fp) or _ui2_unzip_busy[0]:
            return "break"
        _ui2_unzip_busy[0] = True
        is_hovered[0] = True
        opened_at[0] = time.time()
        arch_name = Path(arch_fp).name
        toast_queue.put((f"⏳ '{arch_name}' 1초 압축 해제 중... (한글깨짐·폭탄 방지)", 2400))

        def _on_done(res: dict[str, Any]) -> None:
            if not res.get("ok") and res.get("needPassword"):
                try:
                    arch_mod = _load_ui2_archive_mod()
                    err_msg = str(res.get("message") or "") if res.get("wrongPassword") else ""
                    parent_target = win if (current_win[0] is win and win.winfo_exists()) else None
                    pwd = arch_mod._prompt_archive_password_tk(
                        arch_name,
                        error_message=err_msg,
                        parent_win=parent_target,
                    )
                except Exception:
                    pwd = None
                if pwd is None:
                    _ui2_unzip_busy[0] = False
                    toast_queue.put(("암호 입력이 취소되었습니다.", 2000))
                    return
                threading.Thread(target=_worker, args=(pwd,), daemon=True).start()
                return

            _ui2_unzip_busy[0] = False
            if res.get("ok"):
                out_folder = str(res.get("extractedFolder") or "")
                cnt = int(res.get("extractedCount") or 0)
                if out_folder and sys.platform == "win32":
                    try:
                        os.startfile(out_folder)
                    except Exception:
                        pass
                folder_label = Path(out_folder).name if out_folder else arch_name
                toast_queue.put(
                    (f"✅ '{folder_label}' 폴더에 {cnt}개 파일 해제 완료! 방금 풀린 문서도 바로 검색됩니다.", 3200)
                )
                try:
                    if current_win[0] is win and win.winfo_exists():
                        _ext_exists_cache.clear()
                        _render_search_results()
                except Exception:
                    pass
            else:
                err_txt = str(res.get("message") or res.get("error") or "압축 해제에 실패했습니다.")
                toast_queue.put((f"⚠️ {err_txt}", 3200))

        def _worker(pwd_val: str | None = None) -> None:
            try:
                arch_mod = _load_ui2_archive_mod()
                res = arch_mod.smart_extract_archive(arch_fp, password=pwd_val)
            except Exception as ex:
                res = {"ok": False, "message": f"압축 해제 오류: {ex}"}
            try:
                root.after(0, lambda r=res: _on_done(r))
            except Exception:
                _ui2_unzip_busy[0] = False

        threading.Thread(target=_worker, args=(None,), daemon=True).start()
        return "break"

    def _open_video_ocr_extractor(rec: dict[str, Any]) -> None:
        """선택한 동영상에서 화면 속 글자 전체를 추출하여 바로 복사·커서 주입할 수 있는 인라인 뷰를 엽니다."""
        is_hovered[0] = True
        opened_at[0] = time.time()
        st_state["video_ocr_modal_rec"] = rec
        st_state["video_ocr_copied_msg"] = ""
        cached_txt = str(rec.get("video_ocr_full") or "").strip()
        if cached_txt and len(cached_txt.splitlines()) >= 2:
            st_state["video_ocr_loading"] = False
            st_state["video_ocr_result_text"] = cached_txt
            if st_state["mode"] == "compact" and st_state["stage"] == "small":
                st_state["stage"] = "medium"
                st_state["custom_h"] = 460
            _render_search_results()
            _resize_for_stage(activate=False)
            return

        st_state["video_ocr_loading"] = True
        st_state["video_ocr_result_text"] = "👻 아기귀신이 영상 구간별 화면 글자(자막·발표자료·간판)를 싹 긁어오는 중이에요..."
        if st_state["mode"] == "compact" and st_state["stage"] == "small":
            st_state["stage"] = "medium"
            st_state["custom_h"] = 460
        _render_search_results()
        _resize_for_stage(activate=False)

        target_fp = str(rec.get("file_path") or "").strip()

        def _bg_job() -> None:
            res = _fetch_video_ocr_from_zcore(target_fp)
            if not res.get("ok"):
                err_s = str(res.get("error") or "UNKNOWN")
                ft = f"⚠️ 영상 글자 추출에 실패했습니다 ({err_s})."
            else:
                ft = str(res.get("fullText") or "").strip()
                if not ft:
                    ft = "이 영상에서는 추출 가능한 화면 글자(자막·발표자료·표지판)가 감지되지 않았어요."
                else:
                    rec["video_ocr_full"] = ft
                    rec["video_ocr_lines"] = int(res.get("lineCount") or len(ft.splitlines()))
            st_state["bg_ocr_done_payload"] = ft
            st_state["bg_ui_dirty"] = True

        threading.Thread(target=_bg_job, daemon=True).start()

    def _copy_video_ocr_text(txt: str) -> None:
        if not txt or st_state.get("video_ocr_loading"):
            return
        try:
            root.clipboard_clear()
            root.clipboard_append(txt)
            root.update_idletasks()
            st_state["video_ocr_copied_msg"] = "✓ 클립보드에 전체 복사 완료!"
            _render_search_results()
        except Exception:
            pass

    def _is_idle_bar_now() -> bool:
        """호출 직후 빈 검색어 + 선택 파일 없음 + 소형 기본 상태 ➔ 초심플 1줄 검색바 모드."""
        cur_q_chk = _get_live_entry_query().strip()
        return (
            (not cur_q_chk)
            and (not pinned_sel_file)
            and (st_state["mode"] == "compact")
            and (st_state["filter"] == "all")
            and (st_state.get("manual_stage") is None)
            and (st_state.get("video_ocr_modal_rec") is None)
        )

    _last_ui_render_sig: list[Any] = [None]

    def _render_search_results(force: bool = False) -> None:
        is_idle_bar = _is_idle_bar_now()
        if is_idle_bar:
            _sync_search_placeholder("")
            title_badge.config(text="귀검창")
            _draw_toggle_arrow(False, False)
            _idle_recent_qs = tuple(_load_recent_search_queries())
            if not force and _last_ui_render_sig[0] == ("IDLE_BAR", _idle_recent_qs):
                return
            _last_ui_render_sig[0] = ("IDLE_BAR", _idle_recent_qs)
            for _hf in (fbar, idx_prog_bar, smart_tip_frame, recent_q_frame, body_frame):
                try:
                    _hf.pack_forget()
                except Exception:
                    pass
            _has_recent_bar = bool(_idle_recent_qs) and _render_recent_queries_bar("", idle_mode=True)
            _set_resize_handles_visible(False)
            st_state["stage"] = "small"
            st_state["custom_w"] = None
            st_state["custom_h"] = 96 if _has_recent_bar else 62
            st_state["items"] = []
            if st_state.get("initial_mapped"):
                _resize_for_stage(activate=True)
            return

        # 검색어 입력·필터 선택·크게 보기 시 숨겨둔 영역 및 8방향 리사이즈 핸들 복원
        _set_resize_handles_visible(True)
        try:
            if not fbar.winfo_manager():
                fbar.pack(fill="x", pady=(4, 4))
            if not smart_tip_frame.winfo_manager():
                smart_tip_frame.pack(fill="x")
            if not body_frame.winfo_manager():
                body_frame.pack(fill="both", expand=True)
        except Exception:
            pass

        _render_recent_queries_bar(_get_live_entry_query())
        _ext_indexing_lbl_ref[0] = None
        for ch in smart_tip_frame.winfo_children():
            ch.destroy()
        for ch in body_frame.winfo_children():
            ch.destroy()
        thumb_refs.clear()

        content_wrap = tk.Frame(body_frame, bg="#FFFFFF")
        content_wrap.place(x=0, y=0, relwidth=1.0, relheight=1.0)
        content_wrap.pack_propagate(False)
        content_wrap.grid_propagate(False)
        content_wrap.bind("<Button-3>", lambda e: _show_context_menu(e, None))
        content_wrap.bind("<Button-1>", lambda _e: _close_context_menu(), add="+")

        flt_now = st_state["filter"]
        for k, b in filter_btns.items():
            if k == flt_now:
                b.config(fg="#FFFFFF", bg="#0D9488", highlightbackground="#0D9488")
            else:
                b.config(fg="#334155", bg="#FFFFFF", highlightbackground="#CBD5E1")

        # 동영상 OCR 추출 결과 전용 뷰가 열려 있는 경우
        active_vid_rec = st_state.get("video_ocr_modal_rec")
        if active_vid_rec is not None:
            v_title = Path(str(active_vid_rec.get("file_path") or "동영상")).name
            hdr_box = tk.Frame(content_wrap, bg="#F8FAFC", highlightbackground="#2DD4BF", highlightthickness=1, padx=8, pady=6)
            hdr_box.pack(fill="x", pady=(2, 6))
            tk.Label(
                hdr_box,
                text=f"📝 영상 속 글자 뽑기: {v_title[:42]}",
                fg="#0F766E",
                bg="#F8FAFC",
                font=("Malgun Gothic", 9, "bold"),
            ).pack(side="left")
            back_b = tk.Label(
                hdr_box,
                text="← 검색 목록으로",
                fg="#334155",
                bg="#FFFFFF",
                highlightbackground="#CBD5E1",
                highlightthickness=1,
                padx=8,
                pady=2,
                font=("Malgun Gothic", 8, "bold"),
                cursor="hand2",
            )
            back_b.pack(side="right")
            back_b.bind(
                "<Button-1>",
                lambda _e: (st_state.update({"video_ocr_modal_rec": None}), _render_search_results()),
            )

            txt_box = tk.Text(
                content_wrap,
                height=11,
                fg="#F8FAFC",
                bg="#F8FAFC",
                insertbackground="#5EEAD4",
                relief="flat",
                padx=8,
                pady=6,
                wrap="word",
                font=("Malgun Gothic", 9),
            )
            txt_box.pack(fill="both", expand=True, pady=(0, 6))
            txt_box.insert("1.0", st_state.get("video_ocr_result_text") or "")
            txt_box.config(state="disabled")

            act_row = tk.Frame(content_wrap, bg="#FFFFFF")
            act_row.pack(fill="x")
            res_str = str(st_state.get("video_ocr_result_text") or "")
            can_copy = (
                (not st_state.get("video_ocr_loading"))
                and ("감지되지 않았어요" not in res_str)
                and ("실패했습니다" not in res_str)
            )
            if can_copy:
                cp_b = tk.Label(
                    act_row,
                    text=st_state.get("video_ocr_copied_msg") or "📋 추출된 글자 전체 복사",
                    fg="#0B1120",
                    bg="#FDE047",
                    padx=10,
                    pady=4,
                    font=("Malgun Gothic", 9, "bold"),
                    cursor="hand2",
                )
                cp_b.pack(side="left", padx=(0, 6))
                cp_b.bind("<Button-1>", lambda _e, t=res_str: _copy_video_ocr_text(t))

                ins_b = tk.Label(
                    act_row,
                    text="📎 작업 중이던 커서에 바로 붙여넣기",
                    fg="#0B1120",
                    bg="#2DD4BF",
                    padx=10,
                    pady=4,
                    font=("Malgun Gothic", 9, "bold"),
                    cursor="hand2",
                )
                ins_b.pack(side="left")
                ins_b.bind("<Button-1>", lambda _e, t=res_str: paste_to_target(text_val=t, file_path=""))
            return

        q = _get_live_entry_query().strip()
        # [단일 SSOT] 최근 검색어 1줄 바는 상단 _render_recent_queries_bar(recent_q_frame) 1곳에서만 표시합니다 (중복 2줄 렌더링 영구 제거).

        vid_ocr_map = _load_local_video_ocr_by_name(
            on_async_updated=lambda: st_state.update({"bg_ui_dirty": True})
        )

        pool: list[dict] = []
        seen_fpaths: set[str] = set()
        # [탐색기·바탕화면 선택 파일 [1]번 최상단 고정]: 창 열기 시 1회 캐싱한 레코드를 즉시 편입하되 삭제된 파일은 즉시 제외
        if pinned_sel_rec is not None and pinned_sel_file and _fast_ui2_file_exists(pinned_sel_file):
            seen_fpaths.add(pinned_sel_file.lower())
            pool.append(pinned_sel_rec)
        local_files_ready = True
        if callable(peek_lightweight_local_files):
            local_files_list, local_files_ready = peek_lightweight_local_files()
            if not local_files_ready and callable(refresh_lightweight_local_files_async) and not st_state.get("bg_scan_scheduled"):
                st_state["bg_scan_scheduled"] = True

                def _on_bg_files_ready() -> None:
                    st_state["bg_scan_scheduled"] = False
                    st_state["bg_ui_dirty"] = True

                refresh_lightweight_local_files_async(_on_bg_files_ready)
        else:
            local_files_list = get_lightweight_local_files()

        # [UI 스레드 O(1) 파일명 셋 캐시]: 14,000건에 대해 매 타수마다 Path() 객체를 생성하던 병목 제거
        _lf_id = id(local_files_list)
        _lf_len = len(local_files_list)
        if _local_names_cache["list_id"] == _lf_id and _local_names_cache["list_len"] == _lf_len:
            local_file_names_low = _local_names_cache["names"]
        else:
            _new_names: set[str] = set()
            for _fl in local_files_list:
                _fp0 = _fl.get("file_path")
                if _fp0:
                    _s0 = str(_fp0)
                    _bn = _s0.rsplit("\\", 1)[-1]
                    if "/" in _bn:
                        _bn = _bn.rsplit("/", 1)[-1]
                    if _bn:
                        _new_names.add(_bn.lower())
            _local_names_cache["list_id"] = _lf_id
            _local_names_cache["list_len"] = _lf_len
            _local_names_cache["names"] = _new_names
            local_file_names_low = _new_names

        # [GHOSTKEY_PAUSED · 2026-12-01 멀린님 확정]:
        # 클립보드 복사 기록은 귀신키(GhostKey) 전용 기능이며 현재 귀신키 중단 상태이므로
        # 본체 귀신검색창 초기 목록에서 클립보드 텍스트·캡처 기록 노출을 주석 숨김 처리합니다.
        # (추후 귀신키 재개 시 아래 주석을 해제하면 기존 클립보드 통합 히스토리가 즉시 복원됩니다.)
        # _CLIP_FNAME_RE = re.compile(
        #     r"^[^\r\n\\/:*?\"<>|]{1,180}\.(?:jpg|jpeg|jfif|png|webp|gif|bmp|heic|heif|mp4|mov|avi|mkv|wmv|pdf|docx?|xlsx?|pptx?|hwpx?|txt|csv)$",
        #     re.IGNORECASE,
        # )
        # seen_clip_texts: set[str] = set()
        # for rec in reversed(global_ai_history):
        #     fp_hist = str(rec.get("file_path") or "").strip()
        #     if fp_hist:
        #         fp_low = fp_hist.lower()
        #         if fp_low in seen_fpaths:
        #             continue
        #         if not _fast_ui2_file_exists(fp_hist):
        #             continue
        #         seen_fpaths.add(fp_low)
        #         pool.append(rec)
        #         continue
        #     raw_clip_t = str(rec.get("text") or "").strip()
        #     if not raw_clip_t:
        #         continue
        #     norm_clip_t = re.sub(r"\s+", " ", raw_clip_t).lower()
        #     if norm_clip_t in seen_clip_texts:
        #         continue
        #     seen_clip_texts.add(norm_clip_t)
        #     if rec.get("kind", "text") == "text" and _CLIP_FNAME_RE.match(raw_clip_t):
        #         if raw_clip_t.lower() in local_file_names_low:
        #             continue
        #         labeled_rec = dict(rec)
        #         labeled_rec["text"] = f"[📋 복사한 이름] {raw_clip_t}"
        #         labeled_rec["_is_copied_filename_text"] = True
        #         pool.append(labeled_rec)
        #         continue
        #     pool.append(rec)

        # [봉인 존중 연동] 사용자가 더블클릭·우클릭으로 직접 압축을 푼 직후 등록된 문서·본문 스니펫 0.05초 즉시 편입 (30초 존재 캐시로 UI I/O 블로킹 0%)
        try:
            _now_ex = time.time()
            for erec in _load_extracted_queue_fast()[:30]:
                efp = str(erec.get("filePath") or "").strip()
                if not efp or efp.lower() in seen_fpaths:
                    continue
                _ex_hit = _ext_exists_cache.get(efp)
                if _ex_hit is not None and (_now_ex - _ex_hit[0]) < 30.0:
                    _efp_ok = _ex_hit[1]
                else:
                    _efp_ok = os.path.exists(efp)
                    _ext_exists_cache[efp] = (_now_ex, _efp_ok)
                if not _efp_ok:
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
                pool.append({
                    "kind": ekind,
                    "file_path": efp,
                    "img_path": efp if ekind == "image" else "",
                    "ts": float(erec.get("indexedTs") or time.time()),
                    "text": f"📦 {efn}" + (f" — {esnip}" if esnip else f" ({Path(efp).parent.name})"),
                })
        except Exception:
            pass

        def _kind_matches_filter(k_val: Any) -> bool:
            if flt_now == "all":
                return True
            if flt_now == "doc":
                return k_val in ("text", "doc")
            if flt_now == "image":
                return k_val == "image"
            if flt_now == "video":
                return k_val == "video"
            if flt_now == "folder":
                return k_val == "folder"
            return True

        def _enrich_video_rec(frec_in: dict) -> dict:
            if frec_in.get("kind") != "video" or not vid_ocr_map:
                return frec_in
            v_fname = frec_in.get("_fname")
            if not v_fname:
                _raw_vp = str(frec_in.get("file_path") or "")
                v_fname = _raw_vp.rsplit("\\", 1)[-1].rsplit("/", 1)[-1]
            ocr_info = vid_ocr_map.get(v_fname) if v_fname else None
            if ocr_info and ocr_info.get("fullText"):
                enriched = dict(frec_in)
                enriched["video_ocr_full"] = ocr_info["fullText"]
                enriched["video_ocr_lines"] = ocr_info["lineCount"]
                flat_ocr = re.sub(r"\[\d{2}:\d{2}\]\s*", "", ocr_info["fullText"]).replace("\n", " · ")
                enriched["text"] = f"{frec_in.get('text', '')} | 📝화면글자: {flat_ocr[:180]}"
                return enriched
            return frec_in

        if flt_now != "all":
            pool = [r for r in pool if _kind_matches_filter(r.get("kind"))]

        if not q:
            # [무검색어(열기·필터전환·크게/작게 토글) O(1) Top-K 패스트패스]:
            # 이미 최신순 정렬된 local_files_list(최대 3.6만 건) 전체를 매 클릭마다 복사·순회하지 않고 상위 표시분(최대 12건)만 0.2ms 내에 즉시 추출!
            for frec in local_files_list:
                if len(pool) >= 12:
                    break
                if not _kind_matches_filter(frec.get("kind")):
                    continue
                fp_loc = str(frec.get("file_path") or "")
                if fp_loc and fp_loc.lower() in seen_fpaths:
                    continue
                pool.append(_enrich_video_rec(frec))
        else:
            local_name_size_seen: set[tuple[str, int]] = set()
            for frec in local_files_list:
                if not _kind_matches_filter(frec.get("kind")):
                    continue
                fp_loc = str(frec.get("file_path") or "")
                if fp_loc and fp_loc.lower() in seen_fpaths:
                    continue
                fn_low = str(frec.get("_fname") or (os.path.basename(fp_loc) if fp_loc else "")).lower()
                if fn_low:
                    local_name_size_seen.add((fn_low, int(frec.get("_size") or 0)))
                pool.append(_enrich_video_rec(frec))
            # [3귀신 연동] 4. 내 기기 통합 원격(타 PC·모바일) 카탈로그 항목 편입 (내 PC 중복 자동 스킵)
            for rrec in _load_remote_device_sync_catalog_items():
                if not _kind_matches_filter(rrec.get("kind")):
                    continue
                rfp = str(rrec.get("file_path") or "")
                if rfp and rfp.lower() in seen_fpaths:
                    continue
                rfn = str(rrec.get("_fname") or "").lower()
                rsz = int(rrec.get("_size") or 0)
                if rfn and (rfn, rsz) in local_name_size_seen:
                    continue
                pool.append(rrec)

        matched: list[tuple[float, dict]] = []
        if q:
            q_work = re.sub(r"[.,!?'\"“”‘’()\[\]{}#~]", " ", q.lower())
            q_field_scope = "any"
            _fn_scope_m = re.compile(r"(?:^|\s)(?:파일\s*이름|파일\s*명|파일명|제목)(?:에|에서|속에|안에|중에|중에서)(?=\s|$)")
            if _fn_scope_m.search(q_work):
                q_field_scope = "filename"
                q_work = _fn_scope_m.sub(" ", q_work)
            q_work = re.sub(r"웃고\s*있는", "웃는", q_work)
            q_work = re.sub(r"(찾아|보여|알려|읽어|모아|골라|열어|검색해|확인해|해)\s+(줘|봐|달라|줄래|주세요)", r"\1\2", q_work)
            q_work = re.sub(r"([가-힣]+(?:는|은|던|진|힌|인|된|간|온|운|한))((?:것|거|걸)(?:들)?(?:을|를|이|가|은|는|도|만|에|야|지|죠)?)(?=\s|$)", r"\1 \2", q_work)
            _raw_q_words = [w for w in q_work.split() if w]
            _pred_rx = re.compile(r"^(?:찾|보여|보이|검색하|검색해|모아|골라|열어|찍|촬영하|적힌|적혀|쓰인|쓴|끼고|낀|입고|입은|들어가|들어간|포함되|포함된|나오|나온|있|없|어딨)(?:고있|어있|아있|고|어|아|여|어둔|어놓은|던|는|은|을|지|나|요|래|줄래|줘|봐|달라)*$")
            _dep_rx = re.compile(r"^(?:것|거|건|걸|곳|데)(?:들)?(?:을|를|이|가|은|는|도|만|에|야|지|죠)?$")
            _contain_rx = re.compile(r"^(?:들어간|들어가|포함된|포함한|적힌|적혀있는|쓰인|있는|나온)$")
            _media_set = {"사진", "사진들", "동영상", "영상", "문서", "서류", "파일", "자료", "장면", "모습", "폴더", "폴더들", "디렉토리"}
            _explicit_t: set[str] = set()
            for _wi in range(len(_raw_q_words) - 1):
                if _contain_rx.match(_raw_q_words[_wi + 1]):
                    _explicit_t.add(re.sub(r"(이|가|을|를|은|는)$", "", _raw_q_words[_wi]))
            _single_qw = len(_raw_q_words) == 1
            _clean_q_terms: list[str] = []
            _fallback_media: list[str] = []
            for _rw in _raw_q_words:
                if _dep_rx.match(_rw) or _contain_rx.match(_rw) or (_pred_rx.match(_rw) and _rw not in ("웃는", "웃고")):
                    continue
                _cw = _rw if (_single_qw or len(_rw) < 3 or _rw.endswith(("양이", "아지", "멍이", "랑이", "닷가", "창가", "물가", "걸이", "놀이"))) else re.sub(r"(에서|으로|이랑|하고|들의|들을|들|의|을|를|은|는|이|가|에|와|과|도|만)$", "", _rw)
                if not _cw or _dep_rx.match(_cw) or (_pred_rx.match(_cw) and _cw not in ("웃는", "웃고") and _cw not in _explicit_t):
                    continue
                if _cw in _media_set and _cw not in _explicit_t:
                    _fallback_media.append(_cw)
                    continue
                _clean_q_terms.append(_cw)
            if not _clean_q_terms and _fallback_media:
                _clean_q_terms = _fallback_media
            q_exp = _expand_camel_search_text(" ".join(_clean_q_terms) if _clean_q_terms else q)
            q_terms = [t for t in re.split(r"\s+", q_exp) if t]
            def _term_in_hay(tm: str, hay: str) -> bool:
                if tm in ("썬글라스", "선글라스"):
                    return "선글라스" in hay or "썬글라스" in hay
                if tm in ("웃는", "웃고", "미소", "웃음"):
                    return any(v in hay for v in ("웃는", "웃고", "미소", "웃음"))
                if tm in ("까페", "카페"):
                    return "카페" in hay or "까페" in hay
                return tm in hay
            q_low = (" ".join(_clean_q_terms) if _clean_q_terms else q).lower()
            has_explicit_chosung = bool(re.search(r"[ㄱ-ㅎ]", q_low))
            q_cho = extract_chosung(q_low) if has_explicit_chosung else ""
            q_kor_alt = eng_to_kor(q) if re.search(r"[A-Za-z]", q) else ""
            q_eng_alt = kor_to_eng(q) if re.search(r"[가-힣ㄱ-ㅎㅏ-ㅣ]", q) else ""
            q_kor_alt_low = q_kor_alt.lower() if q_kor_alt else ""
            q_eng_alt_low = q_eng_alt.lower() if (q_eng_alt and len(q_eng_alt) >= 2) else ""
            people_tags_map = _load_ui2_people_tags_map()
            for idx_p, r in enumerate(pool):
                raw_t = r.get("text", "")
                _fp_pt = str(r.get("img_path") or r.get("file_path") or "").strip()
                _bn_pt = os.path.basename(_fp_pt).lower() if _fp_pt else ""
                _person_str = people_tags_map.get(_bn_pt, "") if (_bn_pt and people_tags_map) else ""
                _src_sig = (len(raw_t), _person_str)
                cached_low = r.get("_search_low")
                if cached_low is None or r.get("_search_src_len") != _src_sig:
                    clean_t = clean_ocr_noise(raw_t) if r.get("kind") == "image" else raw_t
                    combined_t = f"{clean_t} {_person_str}".strip() if _person_str else clean_t
                    cached_low = combined_t.lower()
                    r["_search_low"] = cached_low
                    r["_search_exp"] = _expand_camel_search_text(combined_t)
                    r["_search_src_len"] = _src_sig
                    r.pop("_search_cho", None)
                t_low = cached_low
                t_exp = r.get("_search_exp") or t_low
                fp_stem_low = r.get("_stem_low")
                if fp_stem_low is None:
                    _fp_any = r.get("file_path") or r.get("img_path") or ""
                    if _fp_any:
                        _bn_s = str(_fp_any).rsplit("\\", 1)[-1]
                        if "/" in _bn_s:
                            _bn_s = _bn_s.rsplit("/", 1)[-1]
                        _dot_s = _bn_s.rfind(".")
                        fp_stem_raw = _bn_s[:_dot_s] if _dot_s > 0 else _bn_s
                        fp_stem_low = fp_stem_raw.lower()
                        fp_stem_exp = _expand_camel_search_text(fp_stem_raw)
                    else:
                        fp_stem_low = ""
                        fp_stem_exp = ""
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
                elif q_kor_alt_low and q_kor_alt_low in t_low:
                    sc = 0.85
                elif q_eng_alt_low and q_eng_alt_low in t_low:
                    sc = 0.85
                if sc > 0:
                    matched.append((sc - idx_p * 0.0001, r))
            if matched:
                matched.sort(key=lambda x: x[0], reverse=True)

        has_rich = any(m[1].get("kind") in ("image", "doc", "video") for m in matched[:5])
        auto_stage, _auto_slim_h = resolve_ghost_search_auto_stage(
            mode=st_state["mode"],
            has_query=bool(q),
            matched_count=len(matched) if q else len(pool[:5]),
            has_rich_preview=has_rich,
        )
        # [타이핑 중 창 크기 요요(커졌다 작아졌다 반복) 원천 차단]:
        # 1) 소형(small) 상태에서는 결과 건수 변동에 따라 높이를 매 글자마다 들썩이지 않고 330px로 안정 유지.
        # 2) 검색어 입력 중(q != "") 이미 medium(960x640)으로 확장된 상태라면 한글 조합 중간(0건) 등에
        #    절대 small로 다시 쪼그라들지 않고(래치 유지) 검색어를 완전히 비웠을 때만 small로 복귀.
        # 3) small -> medium 자동 확장은 타이핑이 멈춘 뒤(260ms) 단 1회만 부드럽게 실행.
        stable_small_h = 330
        prev_stage = st_state["stage"]
        prev_h = st_state.get("custom_h")
        pending_auto_expand = False
        if st_state == "large" or st_state.get("manual_stage") == "large" or st_state["mode"] == "large":
            st_state["stage"] = "large"
            # 사용자가 리사이즈로 지정한 custom_w / custom_h를 절대 지우지 않고 보존!
        elif st_state.get("manual_stage") == "medium":
            st_state["stage"] = "medium"
            st_state["custom_h"] = None
        elif not q:
            st_state["stage"] = "small"
            st_state["custom_h"] = stable_small_h
        else:
            if prev_stage == "medium":
                # 이미 중형이면 입력 도중 절대 소형으로 축소하지 않음 (요요 0%)
                st_state["stage"] = "medium"
                st_state["custom_h"] = None
            elif auto_stage == "medium":
                since_type = time.time() - float(st_state.get("last_typing_ts") or 0.0)
                if since_type >= 0.25:
                    st_state["stage"] = "medium"
                    st_state["custom_h"] = None
                    record_feature_telemetry("ghost_search_window_medium")
                else:
                    # 아직 타이핑 중이면 현재 소형(520x330)을 유지하고 입력 멈춤 260ms 후 1회만 확장 예약
                    st_state["stage"] = "small"
                    st_state["custom_h"] = stable_small_h
                    pending_auto_expand = True
            else:
                st_state["stage"] = "small"
                st_state["custom_h"] = stable_small_h

        prev_rjob = st_state.get("resize_job")
        if prev_rjob is not None:
            try:
                win.after_cancel(prev_rjob)
            except Exception:
                pass
            st_state["resize_job"] = None
        if pending_auto_expand and current_win[0] is win:
            def _apply_delayed_auto_expand() -> None:
                st_state["resize_job"] = None
                if current_win[0] is win:
                    _render_search_results()
            st_state["resize_job"] = win.after(260, _apply_delayed_auto_expand)

        st_now = st_state["stage"]
        cur_h = st_state.get("custom_h")
        is_lg_mode = st_state["mode"] == "large"
        title_badge.config(text="귀신검색창" if st_now in ("medium", "large") else "귀검창")
        _draw_toggle_arrow(is_lg_mode, False)
        _sync_search_placeholder(q)
        _last_ui_render_sig[0] = (
            "LIST",
            q,
            flt_now,
            st_now,
            st_state["sel_idx"],
            len(matched) if q else len(pool[:5]),
        )

        cur_w_eff = (
            int(st_state.get("custom_w") or st_state.get("pref_large_w") or 900)
            if st_now == "large"
            else (960 if st_now == "medium" else 520)
        )
        cur_h_eff = (
            int(st_state.get("custom_h") or st_state.get("pref_large_h") or 580)
            if st_now == "large"
            else (640 if st_now == "medium" else 330)
        )
        use_two_cols = bool(st_now == "large" and cur_w_eff >= 740)
        if st_now == "small":
            max_cnt = 5
            snip_len = 34
        elif st_now == "medium":
            max_cnt = 8
            snip_len = 46
        else:
            rows_fit = max(3, min(14, max(120, cur_h_eff - 118) // 35))
            max_cnt = rows_fit * (2 if use_two_cols else 1)
            col_px = (cur_w_eff - 28) // (2 if use_two_cols else 1)
            snip_len = max(22, min(68, (col_px - 150) // 7))

        if not q:
            candidates = pool[:max_cnt]
            trial_lbl.config(
                text="",
                fg="#94A3B8",
            )
        elif matched:
            candidates = [m[1] for m in matched[:max_cnt]]
            trial_lbl.config(
                text=f"'{q[:8]}' {len(matched)}건" + (" · 상세미리보기" if st_now == "medium" else ""),
                fg="#0F766E",
            )
        else:
            # [무관한 파일 오노출 원천 차단]: 검색어(q)와 일치하는 파일이 0건일 때 최근 파일 목록(pool[:max_cnt])을
            # 검색 결과처럼 억지로 띄우지 않고, 깔끔한 '일치 결과 없음' 빈 상태를 표시합니다.
            candidates = []
            trial_lbl.config(text=f"'{q[:10]}' 일치하는 파일 없음", fg="#FBBF24")

        # ⏳ [내 PC 파일·사진·문서 정리 미완료(1~99%) 시 1줄 슬림 진행 바 — 제자리 갱신 전용(100% 완료 시 높이 0px 완전 숨김)]:
        idx_prog_active, idx_prog_pct = _sync_indexing_progress_bar(cur_w_eff)

        # 🔌 [외장/USB 드라이브 생애 1회 질문 · 인덱싱 중 탈착 금지 · 완료 안내 배너 (왼쪽 잘림 0% anchor='w')]:
        ext_banner = get_external_drive_banner() if callable(get_external_drive_banner) else None
        if isinstance(ext_banner, dict):
            ext_st = str(ext_banner.get("status") or "")
            ext_drv = str(ext_banner.get("drive") or "")
            if ext_st == "indexing":
                ext_pct = int(ext_banner.get("pct") or 10)
                ext_min = int(ext_banner.get("est_min") or 1)
                ext_bar = tk.Frame(smart_tip_frame, bg="#FFFBEB", highlightbackground="#F59E0B", highlightthickness=1, padx=6, pady=4)
                ext_bar.pack(fill="x", pady=(0, 4))
                ext_idx_txt = (
                    f"⏳ 외장({ext_drv}) 인덱싱 {ext_pct}% (약 {ext_min}분) — 완료 전 USB 분리 금지"
                    if cur_w_eff < 680
                    else f"⏳ 외장({ext_drv}) 인덱싱 중 ({ext_pct}% · 약 {ext_min}분 소요) — 완료 안내 전까지 절대 USB를 뽑지 마세요!"
                )
                ext_idx_lbl = tk.Label(
                    ext_bar,
                    text=ext_idx_txt,
                    fg="#FDE047",
                    bg="#FFFBEB",
                    font=("Malgun Gothic", 8, "bold"),
                    anchor="w",
                    justify="left",
                )
                ext_idx_lbl.pack(side="left", fill="x", expand=True)
                _ext_indexing_lbl_ref[0] = ext_idx_lbl
            elif ext_st == "completed":
                ext_cnt = int(ext_banner.get("count") or 0)
                ext_bar = tk.Frame(smart_tip_frame, bg="#F0FDFA", highlightbackground="#10B981", highlightthickness=1, padx=6, pady=4)
                ext_bar.pack(fill="x", pady=(0, 4))
                tk.Label(
                    ext_bar,
                    text=f"✅ 외장({ext_drv} · {ext_cnt}건) 인덱싱 완료! 이제 안전하게 뽑으셔도 됩니다.",
                    fg="#0F766E",
                    bg="#F0FDFA",
                    font=("Malgun Gothic", 8, "bold"),
                    anchor="w",
                    justify="left",
                ).pack(side="left", fill="x", expand=True)
            elif ext_st == "prompt":
                ext_vid = str(ext_banner.get("vol_id") or "")
                ext_files = int(ext_banner.get("est_files") or 0)
                ext_min = int(ext_banner.get("est_min") or 1)
                ext_bar = tk.Frame(smart_tip_frame, bg="#F0FDFA", highlightbackground="#2DD4BF", highlightthickness=1, padx=6, pady=4)
                ext_bar.pack(fill="x", pady=(0, 4))

                def _on_ext_decide(dec_val: str, vid_target: str = ext_vid) -> None:
                    is_hovered[0] = True
                    opened_at[0] = time.time()
                    if callable(decide_external_drive):
                        decide_external_drive(vid_target, dec_val)
                    _render_search_results()

                btn_no = tk.Label(
                    ext_bar,
                    text="제외",
                    fg="#475569",
                    bg="#FFFFFF",
                    highlightbackground="#CBD5E1",
                    highlightthickness=1,
                    padx=8,
                    pady=1,
                    font=("Malgun Gothic", 8, "bold"),
                    cursor="hand2",
                )
                btn_no.pack(side="right", padx=(4, 0))
                btn_no.bind("<Button-1>", lambda _e: _on_ext_decide("excluded"))

                btn_yes = tk.Label(
                    ext_bar,
                    text="포함",
                    fg="#0B1120",
                    bg="#2DD4BF",
                    padx=8,
                    pady=1,
                    font=("Malgun Gothic", 8, "bold"),
                    cursor="hand2",
                )
                btn_yes.pack(side="right", padx=(6, 0))
                btn_yes.bind("<Button-1>", lambda _e: _on_ext_decide("included"))

                tk.Label(
                    ext_bar,
                    text=f"외장 {ext_drv} (약 {ext_files:,}건 · 약 {ext_min}분) 검색에 포함할까요?",
                    fg="#0F766E",
                    bg="#F0FDFA",
                    font=("Malgun Gothic", 8, "bold"),
                    anchor="w",
                    justify="left",
                ).pack(side="left", fill="x", expand=True)

        # 👻 [글자 많은 영상 감지 메시지]: 노출된 영상 중 화면 글자(OCR)가 있거나 영상 필터일 때 1줄 팁 표시!
        rich_ocr_vid = next(
            (c for c in candidates if c.get("kind") == "video" and len(str(c.get("video_ocr_full") or "")) >= 12),
            None,
        )
        any_vid = next((c for c in candidates if c.get("kind") == "video"), None)
        if rich_ocr_vid is not None:
            tip_bar = tk.Frame(smart_tip_frame, bg="#F0FDFA", highlightbackground="#99F6E4", highlightthickness=1, padx=8, pady=3)
            tip_bar.pack(fill="x", pady=(0, 4))
            tk.Label(
                tip_bar,
                text="👻 영상 속 화면 글자 발견! 영상을 클릭하면 하단에 추출된 글자가 바로 표시됩니다!",
                fg="#0F766E",
                bg="#F0FDFA",
                font=("Malgun Gothic", 8, "bold"),
                anchor="w",
            ).pack(side="left", fill="x", expand=True)
        elif flt_now == "video" and any_vid is not None:
            tip_bar = tk.Frame(smart_tip_frame, bg="#F8FAFC", highlightbackground="#E2E8F0", highlightthickness=1, padx=8, pady=3)
            tip_bar.pack(fill="x", pady=(0, 4))
            tk.Label(
                tip_bar,
                text="👻 강의·회의·자막 영상은 클릭하면 화면 속 글자가 하단에 바로 표시되어 즉시 복사할 수 있어요!",
                fg="#0F766E",
                bg="#F8FAFC",
                font=("Malgun Gothic", 8, "bold"),
                anchor="w",
            ).pack(side="left", fill="x", expand=True)

        if (
            st_state.get("initial_mapped")
            and (not _rsz_state.get("active"))
            and (prev_stage != st_now or prev_h != cur_h)
            and current_win[0] is win
        ):
            _resize_for_stage(activate=False)

        st_state["items"] = candidates
        locked_fp = str(st_state.get("selected_fp_lock") or "").strip().lower()
        if locked_fp and candidates:
            for _ci, _crec in enumerate(candidates):
                _cfp = str(_crec.get("img_path") or _crec.get("file_path") or "").strip().lower()
                if _cfp and _cfp == locked_fp:
                    st_state["sel_idx"] = _ci
                    break
        st_state["sel_idx"] = min(st_state["sel_idx"], max(0, len(candidates) - 1))

        if not candidates:
            if not local_files_ready or idx_prog_active:
                empty_msg = (
                    f"⏳ 아직 내 파일을 {idx_prog_pct}%까지 읽었어요!\n"
                    f"찾으시는 '{q[:20]}' 파일이 남은 {max(1, 100 - idx_prog_pct)}%에 있을 수 있으니, 완료되면 바로 찾아드릴게요."
                    if q
                    else f"⏳ 내 사진·문서 속 글자를 읽는 중입니다 ({idx_prog_pct}%) — 읽은 파일부터 바로 표시됩니다."
                )
            else:
                empty_msg = (
                    f"🔍 '{q[:20]}'와(과) 일치하는 파일이 없습니다.\n다른 검색어나 상단 탭(전체 · 문서 · 사진 · 영상)을 확인해 보세요."
                    if q
                    else "표시할 항목이 없습니다."
                )
            empty_lbl = tk.Label(
                content_wrap,
                text=empty_msg,
                fg="#0F766E" if (not local_files_ready or idx_prog_active) else "#64748B",
                bg="#FFFFFF",
                font=("Malgun Gothic", 9),
                justify="center",
            )
            empty_lbl.pack(pady=28)
            empty_lbl.bind("<Button-3>", lambda e: _show_context_menu(e, None))
            empty_lbl.bind("<Button-1>", lambda _e: _close_context_menu(), add="+")
            return

        list_host = content_wrap
        preview_pane = None
        use_media_grid = bool(st_now == "large" and flt_now in ("image", "video"))
        grid_cols = 4
        if st_now == "medium":
            preview_pane = tk.Frame(
                content_wrap,
                bg="#F8FAFC",
                highlightbackground="#0D9488",
                highlightthickness=1,
                padx=10,
                pady=8,
                width=380,
            )
            preview_pane.pack(side="right", fill="y", padx=(8, 0))
            preview_pane.pack_propagate(False)

            list_host = tk.Frame(content_wrap, bg="#FFFFFF")
            list_host.pack(side="left", fill="both", expand=True)
            list_host.pack_propagate(False)
            list_host.grid_propagate(False)

        # [2귀신-103/104 근본 수정] 검색 결과가 여러 건(18건+)일 때 창 높이 밖으로 잘리지 않고
        # 마우스 휠·스크롤바 드래그로 맨 밑 마지막 항목까지 끊김 없이 볼 수 있도록 tk.Canvas + Scrollbar 적용
        _list_canvas = tk.Canvas(list_host, bg="#FFFFFF", bd=0, highlightthickness=0, yscrollincrement=20)
        _list_sb = tk.Scrollbar(list_host, orient="vertical", command=_list_canvas.yview, width=14)
        _list_canvas.configure(yscrollcommand=_list_sb.set)
        _list_sb.pack(side="right", fill="y")
        _list_canvas.pack(side="left", fill="both", expand=True)

        def _on_sb_press(_e=None) -> None:
            st_state["sb_dragging"] = True
            if isinstance(ui_dragging_ref, list) and ui_dragging_ref:
                ui_dragging_ref[0] = True

        def _on_sb_release(_e=None) -> None:
            st_state["sb_dragging"] = False
            try:
                if _list_canvas.winfo_exists():
                    st_state["list_scroll_y"] = float(_list_canvas.yview()[0])
            except Exception:
                pass
            if isinstance(ui_dragging_ref, list) and ui_dragging_ref:
                ui_dragging_ref[0] = False

        _list_sb.bind("<ButtonPress-1>", _on_sb_press, add="+")
        _list_sb.bind("<ButtonRelease-1>", _on_sb_release, add="+")

        list_parent = tk.Frame(_list_canvas, bg="#FFFFFF")
        _list_win_id = _list_canvas.create_window((0, 0), window=list_parent, anchor="nw")

        def _sync_list_scrollregion(_e=None) -> None:
            try:
                if not _list_canvas.winfo_exists() or not list_parent.winfo_exists():
                    return
                list_parent.update_idletasks()
                req_h = max(int(list_parent.winfo_reqheight() or 0), int(list_parent.winfo_height() or 0))
                req_w = max(int(_list_canvas.winfo_width() or 0), int(list_parent.winfo_reqwidth() or 0), 100)
                bbox = _list_canvas.bbox("all")
                max_h = max(req_h, int(bbox[3]) if bbox and len(bbox) >= 4 else 0) + 18
                _list_canvas.configure(scrollregion=(0, 0, req_w, max_h))
            except Exception:
                pass

        def _sync_list_canvas_width(ev) -> None:
            try:
                _list_canvas.itemconfigure(_list_win_id, width=max(100, int(ev.width)))
                _sync_list_scrollregion()
            except Exception:
                pass

        def _on_list_mousewheel(ev) -> str:
            try:
                if not _list_canvas.winfo_exists():
                    return "break"
                delta = int(getattr(ev, "delta", 0))
                if delta != 0:
                    st_state["wheel_active_until"] = time.monotonic() + 0.45
                    step_units = int(-3 * (delta / 120))
                    if step_units == 0:
                        step_units = -3 if delta > 0 else 3
                    _list_canvas.yview_scroll(step_units, "units")
                    st_state["list_scroll_y"] = float(_list_canvas.yview()[0])
            except Exception:
                pass
            return "break"

        list_parent.bind("<Configure>", _sync_list_scrollregion)
        _list_canvas.bind("<Configure>", _sync_list_canvas_width)
        win.bind("<MouseWheel>", _on_list_mousewheel)
        for _sw_w in (_list_canvas, list_parent):
            _sw_w.bind("<MouseWheel>", _on_list_mousewheel)
            _sw_w.bind("<Button-3>", lambda e: _show_context_menu(e, None))
            _sw_w.bind("<Button-1>", lambda _e: _close_context_menu(), add="+")

        if use_media_grid:
            cur_w_grid = int(st_state.get("custom_w") or win.winfo_width() or 900)
            grid_cols = max(3, min(5, cur_w_grid // 210))
            for _gc in range(grid_cols):
                list_parent.grid_columnconfigure(_gc, weight=1, uniform="ui2grid")
        elif use_two_cols:
            list_parent.grid_columnconfigure(0, weight=1, uniform="ui2lg")
            list_parent.grid_columnconfigure(1, weight=1, uniform="ui2lg")

        pending_thumb_paths: list[str] = []
        _grid_ocr_ok = True
        _grid_lbl_ok = True
        if use_media_grid and callable(check_feature_quota_allowed):
            try:
                _grid_ocr_ok = bool(check_feature_quota_allowed("ui3_photo_ocr", interactive_opt_in=False)[0])
            except Exception:
                _grid_ocr_ok = False
            try:
                _grid_lbl_ok = bool(check_feature_quota_allowed("feat_ghost_labeler", interactive_opt_in=False)[0])
            except Exception:
                _grid_lbl_ok = False

        for idx_c, rec in enumerate(candidates):
            is_sel = idx_c == st_state["sel_idx"]
            kind = rec.get("kind", "text")
            row_fp = str(rec.get("img_path") or rec.get("file_path") or "").strip()

            def _on_pick(_e=None, r=rec, i_row=idx_c):
                _close_context_menu()
                if r.get("kind") == "video" and r.get("video_ocr_full") and st_now != "medium":
                    _open_video_ocr_extractor(r)
                    return
                need_preview_expand = st_state["mode"] == "compact" and st_state["stage"] == "small"
                if st_state["sel_idx"] != i_row or need_preview_expand:
                    st_state["sel_idx"] = i_row
                    st_state["selected_fp_lock"] = str(r.get("img_path") or r.get("file_path") or "").strip()
                    if st_state["mode"] == "compact" and (r.get("file_path") or r.get("img_path") or r.get("text")):
                        st_state["stage"] = "medium"
                        st_state["manual_stage"] = "medium"
                        st_state["custom_h"] = None
                        _resize_for_stage(activate=False)
                    _render_search_results(force=True)
                    return "break"
                fpath = str(r.get("file_path") or r.get("img_path") or "").strip()
                if r.get("remote_only") and not fpath:
                    _rdev = str(r.get("remote_device_name") or "연결 기기")
                    toast_queue.put((f"📡 다른 기기({_rdev})에 저장된 파일입니다. 웹 [2. 귀신검색] 또는 해당 기기에서 확인해 주세요.", 3200))
                    return "break"
                is_folder_row = (r.get("kind") == "folder") or bool(fpath and os.path.isdir(fpath))
                if fpath and (is_folder_row or not is_input_context):
                    _open_file_in_os(fpath)
                elif is_input_context:
                    paste_to_target(text_val=r.get("text", ""), file_path=fpath)
                else:
                    _copy_item_to_clipboard(text_val=r.get("text", ""), file_path=fpath)

            def _on_dbl_pick(_e=None, r=rec):
                _close_context_menu()
                fpath = str(r.get("file_path") or r.get("img_path") or "").strip()
                if r.get("remote_only") and not fpath:
                    _rdev = str(r.get("remote_device_name") or "연결 기기")
                    toast_queue.put((f"📡 다른 기기({_rdev})에 저장된 파일입니다. 웹 [2. 귀신검색] 또는 해당 기기에서 확인해 주세요.", 3200))
                    return "break"
                if fpath:
                    _open_file_in_os(fpath)
                elif is_input_context:
                    paste_to_target(text_val=r.get("text", ""), file_path="")
                else:
                    _copy_item_to_clipboard(text_val=r.get("text", ""), file_path="")

            if use_media_grid:
                g_border = "#0D9488" if is_sel else "#E2E8F0"
                g_thick = 2 if is_sel else 1
                g_card = tk.Frame(
                    list_parent,
                    bg="#F8FAFC",
                    highlightbackground=g_border,
                    highlightthickness=g_thick,
                    cursor="hand2",
                )
                g_card.grid(row=idx_c // grid_cols, column=idx_c % grid_cols, padx=5, pady=5, sticky="nsew")

                thumb_box = tk.Frame(g_card, bg="#F1F5F9", height=116)
                thumb_box.pack(fill="x")
                thumb_box.pack_propagate(False)
                t_lbl = None
                if Image is not None and ImageTk is not None:
                    try:
                        tb_raw = rec.get("thumb_bytes")
                        if not tb_raw and row_fp:
                            tb_raw = _peek_cached_small_thumb_bytes(row_fp)
                            if tb_raw is None:
                                with _UI2_CACHE_LOCK:
                                    if row_fp not in _UI2_THUMB_INFLIGHT and row_fp not in pending_thumb_paths:
                                        pending_thumb_paths.append(row_fp)
                        if tb_raw:
                            im_g = Image.open(io.BytesIO(tb_raw)).convert("RGB")
                            im_g.thumbnail((196, 114))
                            th_g = ImageTk.PhotoImage(im_g, master=root)
                            thumb_refs.append(th_g)
                            t_lbl = tk.Label(thumb_box, image=th_g, bg="#F1F5F9", bd=0)
                            t_lbl.pack(expand=True)
                    except Exception:
                        t_lbl = None
                if t_lbl is None:
                    t_lbl = tk.Label(
                        thumb_box,
                        text="🎬" if kind == "video" else "🖼️",
                        fg="#94A3B8",
                        bg="#F1F5F9",
                        font=("Malgun Gothic", 18),
                    )
                    t_lbl.pack(expand=True)

                cap_bar = tk.Frame(g_card, bg="#0F172A", padx=6, pady=4)
                cap_bar.pack(fill="x")
                chip_row = tk.Frame(cap_bar, bg="#0F172A")
                chip_row.pack(fill="x", pady=(0, 2))
                norm_g_fp = row_fp.replace("\\", "/").lower()
                is_s_g = (len(row_fp) >= 2 and row_fp[0].upper() == "S" and row_fp[1] == ":") or ("/s:/" in norm_g_fp)
                lbl_allow_g = True if is_s_g else _grid_lbl_ok
                if row_fp:
                    lbl_chip = tk.Label(
                        chip_row,
                        text="🏷 귀신라벨링" if lbl_allow_g else "🏷 라벨링(Pro)",
                        fg="#FDE047" if lbl_allow_g else "#64748B",
                        bg="#1E293B",
                        padx=5,
                        pady=1,
                        font=("Malgun Gothic", 7, "bold"),
                        cursor="hand2" if lbl_allow_g else "arrow",
                    )
                    lbl_chip.pack(side="left", padx=(0, 4))
                    if lbl_allow_g:
                        lbl_chip.bind("<Button-1>", lambda _e, fp=row_fp: (_close_win_with_menu(), clicked_superpower_queue.put(("labeler", fp))))
                    else:
                        lbl_chip.bind("<Button-1>", lambda _e: toast_queue.put(("내 기기 통합 Pro 전용 기능입니다 · 4번 메뉴에서 확인하세요.", 2400)))

                    if kind == "image":
                        ocr_chip = tk.Label(
                            chip_row,
                            text="OCR" if _grid_ocr_ok else "OCR(Pro)",
                            fg="#FFFFFF" if _grid_ocr_ok else "#64748B",
                            bg="#334155" if _grid_ocr_ok else "#1E293B",
                            padx=5,
                            pady=1,
                            font=("Malgun Gothic", 7, "bold"),
                            cursor="hand2" if _grid_ocr_ok else "arrow",
                        )
                        ocr_chip.pack(side="left")
                        if _grid_ocr_ok:
                            ocr_chip.bind("<Button-1>", lambda _e, fp=row_fp: toast_queue.put((f"__UI3_OCR__|{fp}", 8000)))
                        else:
                            ocr_chip.bind("<Button-1>", lambda _e: toast_queue.put(("내 기기 통합 Pro 전용 기능입니다 · 4번 메뉴에서 확인하세요.", 2400)))
                    elif kind == "video":
                        v_chip = tk.Label(
                            chip_row,
                            text="글자뽑기" if rec.get("video_ocr_full") else "영상",
                            fg="#0F172A" if rec.get("video_ocr_full") else "#CBD5E1",
                            bg="#FDE047" if rec.get("video_ocr_full") else "#334155",
                            padx=5,
                            pady=1,
                            font=("Malgun Gothic", 7, "bold"),
                            cursor="hand2",
                        )
                        v_chip.pack(side="left")
                        v_chip.bind("<Button-1>", lambda _e, r=rec: _open_video_ocr_extractor(r))

                fname_g = Path(row_fp).name if row_fp else str(rec.get("text") or "")[:20]
                fn_lbl = tk.Label(
                    cap_bar,
                    text=fname_g[:20],
                    fg="#F8FAFC",
                    bg="#0F172A",
                    font=("Malgun Gothic", 8, "bold"),
                    anchor="w",
                )
                fn_lbl.pack(fill="x")

                for _gw in (g_card, thumb_box, t_lbl, cap_bar, fn_lbl):
                    _gw.bind("<Button-1>", _on_pick)
                    _gw.bind("<Double-Button-1>", _on_dbl_pick)
                    _gw.bind("<Button-3>", lambda e, r=rec: _show_context_menu(e, r))
                    _gw.bind("<MouseWheel>", _on_list_mousewheel)
                continue

            c_bg = "#F0FDFA" if is_sel else "#FFFFFF"
            b_col = "#0D9488" if is_sel else "#E2E8F0"
            card = tk.Frame(
                list_parent,
                bg=c_bg,
                highlightbackground=b_col,
                highlightthickness=1,
                padx=8,
                pady=5,
                cursor="hand2",
            )
            if use_two_cols:
                card.grid(row=idx_c // 2, column=idx_c % 2, padx=4, pady=3, sticky="ew")
            else:
                card.pack(fill="x", pady=2)

            row_fp_early = row_fp
            is_arch_row = bool(row_fp_early and row_fp_early.lower().endswith(_UI2_ARCHIVE_EXTS))
            icon_ch = (
                "폴더"
                if kind == "folder"
                else (
                    "ZIP"
                    if is_arch_row
                    else ("사진" if kind == "image" else ("영상" if kind == "video" else "문서"))
                )
            )
            rel_t = format_rel_time(rec.get("ts", time.time()))
            raw_txt = rec.get("text", "")
            disp_txt = _mask_sensitive_doc_text(clean_ocr_noise(raw_txt) if kind == "image" else raw_txt)
            snip = make_context_snippet(disp_txt, q, max_len=snip_len)

            num_l = tk.Label(
                card,
                text=f"[{idx_c + 1}]",
                fg="#0D9488" if is_sel else "#94A3B8",
                bg=c_bg,
                font=("Malgun Gothic", 8, "bold"),
            )
            num_l.pack(side="left", padx=(0, 4))

            kind_tag_fg = "#B45309" if kind == "folder" else ("#0284C7" if kind == "image" else ("#7C3AED" if kind == "video" else ("#D97706" if is_arch_row else "#475569")))
            kind_tag_bg = "#FEF3C7" if kind == "folder" else ("#E0F2FE" if kind == "image" else ("#F3E8FF" if kind == "video" else ("#FEF3C7" if is_arch_row else "#F1F5F9")))
            kind_l = tk.Label(
                card,
                text=icon_ch,
                fg=kind_tag_fg,
                bg=kind_tag_bg,
                padx=5,
                pady=0,
                font=("Malgun Gothic", 7, "bold"),
            )
            kind_l.pack(side="left", padx=(0, 6))

            if st_now != "medium" and kind in ("image", "video") and Image is not None and ImageTk is not None:
                try:
                    img_cand_p = row_fp
                    tb_raw = rec.get("thumb_bytes")
                    if not tb_raw and img_cand_p:
                        tb_raw = _peek_cached_small_thumb_bytes(img_cand_p)
                        if tb_raw is None:
                            with _UI2_CACHE_LOCK:
                                if img_cand_p not in _UI2_THUMB_INFLIGHT and img_cand_p not in pending_thumb_paths:
                                    pending_thumb_paths.append(img_cand_p)
                    if tb_raw:
                        im_p = Image.open(io.BytesIO(tb_raw))
                        im_p.thumbnail((42, 28))
                        th_p = ImageTk.PhotoImage(im_p, master=root)
                        thumb_refs.append(th_p)
                        tl = tk.Label(card, image=th_p, bg=c_bg, bd=0)
                        tl.pack(side="left", padx=(0, 5))
                except Exception:
                    pass

            if row_fp:
                more_b = tk.Label(
                    card,
                    text="⋯",
                    fg="#64748B",
                    bg=c_bg,
                    padx=5,
                    pady=0,
                    font=("Malgun Gothic", 9, "bold"),
                    cursor="hand2",
                )
                more_b.pack(side="right", padx=(4, 0))
                more_b.bind("<Enter>", lambda _e, mb=more_b: mb.config(fg="#0D9488"))
                more_b.bind("<Leave>", lambda _e, mb=more_b: mb.config(fg="#64748B"))
                more_b.bind("<Button-1>", lambda e, r=rec: _show_context_menu(e, r))
                more_b.bind("<Button-3>", lambda e, r=rec: _show_context_menu(e, r))

            if kind == "video" and bool(rec.get("video_ocr_full")):
                vocr_b = tk.Label(
                    card,
                    text="글자감지",
                    fg="#0F172A",
                    bg="#FEF08A",
                    padx=5,
                    pady=0,
                    font=("Malgun Gothic", 7, "bold"),
                )
                vocr_b.pack(side="right", padx=(4, 0))

            time_l = tk.Label(card, text=rel_t, fg="#94A3B8", bg=c_bg, font=("Malgun Gothic", 8))
            time_l.pack(side="right", padx=(4, 0))

            body_l = tk.Label(
                card,
                text=snip,
                fg="#0F172A" if is_sel else "#334155",
                bg=c_bg,
                font=("Malgun Gothic", 9, "bold" if is_sel else "normal"),
                anchor="w",
            )
            body_l.pack(side="left", fill="x", expand=True)

            for w_it in (card, num_l, kind_l, body_l, time_l):
                w_it.bind("<Button-1>", _on_pick)
                w_it.bind("<Double-Button-1>", _on_dbl_pick)
                w_it.bind("<Button-3>", lambda e, r=rec: _show_context_menu(e, r))
                w_it.bind("<MouseWheel>", _on_list_mousewheel)

        win.after_idle(_sync_list_scrollregion)

        if pending_thumb_paths:
            _enqueue_ui2_thumbs_bg(
                list(pending_thumb_paths),
                lambda: st_state.update({"bg_ui_dirty": True}),
            )

        if preview_pane is not None and candidates:
            sel_rec = candidates[st_state["sel_idx"]]
            s_kind = sel_rec.get("kind", "text")
            s_fpath = str(sel_rec.get("img_path") or sel_rec.get("file_path") or "").strip()
            s_txt = sel_rec.get("video_ocr_full") or sel_rec.get("text", "")
            tk.Label(
                preview_pane,
                text="👻 선택 항목 상세 미리보기",
                fg="#0F766E",
                bg="#F8FAFC",
                font=("Malgun Gothic", 9, "bold"),
                anchor="w",
            ).pack(fill="x", pady=(0, 6))

            # [타이핑 버벅임 0% 보장]: UI 메인 스레드에서 5~15MB 원본 사진/동영상을 동기 디스크 오픈·디코딩하지 않고,
            # 메모리 LRU 캐시(352x220) 또는 소형 썸네일을 0.2ms 내에 즉시 그린 뒤 미캐싱 고화질 미리보기만 백그라운드 스레드에서 디코드합니다!
            if s_kind in ("image", "video") and Image is not None and ImageTk is not None:
                big_photo = None
                img_dim_str = ""
                try:
                    norm_sfp = os.path.normcase(os.path.abspath(s_fpath)) if s_fpath else ""
                    with _UI2_CACHE_LOCK:
                        cached_prev = _UI2_PREVIEW_BYTES_CACHE.get(norm_sfp) if norm_sfp else None
                    if cached_prev and cached_prev[0]:
                        img_dim_str = cached_prev[1]
                        with Image.open(io.BytesIO(cached_prev[0])) as pv_im:
                            big_photo = ImageTk.PhotoImage(pv_im.copy(), master=root)
                    else:
                        quick_tb = sel_rec.get("thumb_bytes") or (_peek_cached_small_thumb_bytes(s_fpath) if s_fpath else b"")
                        if quick_tb:
                            with Image.open(io.BytesIO(quick_tb)) as raw_tb:
                                im_copy = raw_tb.convert("RGB").resize((260, 165))
                                big_photo = ImageTk.PhotoImage(im_copy, master=root)
                        should_spawn_pv = False
                        if s_fpath and norm_sfp:
                            with _UI2_CACHE_LOCK:
                                if norm_sfp not in _UI2_PREVIEW_INFLIGHT:
                                    _UI2_PREVIEW_INFLIGHT.add(norm_sfp)
                                    should_spawn_pv = True
                        if should_spawn_pv:
                            def _decode_preview_bg(target_fp: str, target_norm: str) -> None:
                                try:
                                    pv_bytes, _ = _get_or_make_preview_bytes(target_fp)
                                    if pv_bytes:
                                        st_state["bg_ui_dirty"] = True
                                except Exception:
                                    pass
                                finally:
                                    with _UI2_CACHE_LOCK:
                                        _UI2_PREVIEW_INFLIGHT.discard(target_norm)

                            threading.Thread(
                                target=_decode_preview_bg,
                                args=(s_fpath, norm_sfp),
                                daemon=True,
                            ).start()
                except Exception:
                    big_photo = None

                if big_photo is not None:
                    thumb_refs.append(big_photo)
                    img_holder = tk.Frame(
                        preview_pane,
                        bg="#F1F5F9",
                        highlightbackground="#E2E8F0",
                        highlightthickness=1,
                        height=228,
                    )
                    img_holder.pack(fill="x", pady=(0, 6))
                    img_holder.pack_propagate(False)
                    tk.Label(img_holder, image=big_photo, bg="#F1F5F9", bd=0).pack(expand=True)

                if s_fpath:
                    fname_only = Path(s_fpath).name
                    icon_m = "🎬" if s_kind == "video" else "🖼️"
                    meta_line = f"{icon_m} {fname_only}" + (f" ({img_dim_str})" if img_dim_str else "")
                    tk.Label(
                        preview_pane,
                        text=meta_line[:48],
                        fg="#64748B",
                        bg="#F8FAFC",
                        font=("Malgun Gothic", 8),
                        anchor="w",
                    ).pack(fill="x", pady=(0, 4))
            elif s_fpath:
                tk.Label(
                    preview_pane,
                    text=f"📂 {Path(s_fpath).name}"[:48],
                    fg="#475569",
                    bg="#F8FAFC",
                    font=("Malgun Gothic", 8, "bold"),
                    anchor="w",
                ).pack(fill="x", pady=(0, 4))
            elif sel_rec.get("_is_copied_filename_text"):
                tk.Label(
                    preview_pane,
                    text="📋 클립보드에 복사해 둔 이름(글자)입니다 — 실제 사진 파일이 아님",
                    fg="#B45309",
                    bg="#F8FAFC",
                    font=("Malgun Gothic", 8, "bold"),
                    anchor="w",
                    wraplength=350,
                    justify="left",
                ).pack(fill="x", pady=(0, 4))

            disp_preview_txt = _mask_sensitive_doc_text(
                clean_ocr_noise(str(s_txt)) if s_kind == "image" else str(s_txt)
            )
            tk.Label(
                preview_pane,
                text=disp_preview_txt[:220],
                fg="#0F172A",
                bg="#F8FAFC",
                font=("Malgun Gothic", 9),
                justify="left",
                wraplength=350,
                anchor="w",
            ).pack(fill="x", pady=(0, 6))

            # [아이디·비밀번호 옆 작은 📋 개별 복사 아이콘]: 문서/시트/텍스트 내 자격증명 패턴 감지 시 즉시 노출
            cred_matches = re.findall(
                r"(?i)(아이디|계정|ID|이메일|비밀번호|비번|패스워드|PW|Password)\s*[:：=]\s*([^\s,;|/()\[\]{}]+)",
                str(s_txt),
            )
            if cred_matches:
                cred_box = tk.Frame(preview_pane, bg="#F8FAFC")
                cred_box.pack(fill="x", pady=(0, 6))
                seen_creds: set[tuple[str, str]] = set()
                for raw_k, raw_v in cred_matches[:4]:
                    val_c = str(raw_v).strip()
                    if not val_c:
                        continue
                    is_pw_c = bool(re.search(r"(?i)비밀번호|비번|패스워드|pw|password", str(raw_k)))
                    lbl_ko_c = "비밀번호" if is_pw_c else "아이디"
                    dedup_k = (lbl_ko_c, val_c)
                    if dedup_k in seen_creds:
                        continue
                    seen_creds.add(dedup_k)
                    c_row = tk.Frame(cred_box, bg="#FFFFFF", highlightbackground="#E2E8F0", highlightthickness=1, padx=6, pady=3)
                    c_row.pack(fill="x", pady=1)
                    tk.Label(
                        c_row,
                        text=f"{lbl_ko_c}: {val_c[:28]}",
                        fg="#0F172A",
                        bg="#FFFFFF",
                        font=("Malgun Gothic", 8, "bold"),
                        anchor="w",
                    ).pack(side="left")
                    cp_icon_b = tk.Label(
                        c_row,
                        text="📋",
                        fg="#0D9488",
                        bg="#F0FDFA",
                        padx=5,
                        pady=1,
                        font=("Malgun Gothic", 8, "bold"),
                        cursor="hand2",
                    )
                    cp_icon_b.pack(side="left", padx=(4, 0))
                    cp_icon_b.bind(
                        "<Button-1>",
                        lambda _e, v=val_c, lk=lbl_ko_c: (
                            _copy_item_to_clipboard(v, ""),
                            toast_queue.put((f"📋 {lk}({v}) 복사 완료! (Ctrl+V)", 2000)),
                        ),
                    )
            if s_fpath:
                if s_fpath.lower().endswith(_UI2_ARCHIVE_EXTS):
                    unz_prev_b = tk.Label(
                        preview_pane,
                        text="📦 1초 압축 풀기 (한글깨짐·폭탄 방지 · 즉시 검색)",
                        fg="#0F172A",
                        bg="#FEF08A",
                        highlightbackground="#EAB308",
                        highlightthickness=1,
                        padx=8,
                        pady=5,
                        font=("Malgun Gothic", 9, "bold"),
                        cursor="hand2",
                    )
                    unz_prev_b.pack(fill="x", pady=(0, 4))
                    unz_prev_b.bind(
                        "<Button-1>",
                        lambda _e, fp=s_fpath: _trigger_ui2_smart_unzip(fp),
                    )
                if Path(s_fpath).suffix.lower() in (".gsheet", ".gdoc", ".gslides"):
                    gweb_b = tk.Label(
                        preview_pane,
                        text="🌐 Google 문서·시트 웹에서 열기 ↗",
                        fg="#FFFFFF",
                        bg="#059669",
                        padx=8,
                        pady=5,
                        font=("Malgun Gothic", 9, "bold"),
                        cursor="hand2",
                    )
                    gweb_b.pack(fill="x", pady=(0, 3))
                    gweb_b.bind(
                        "<Button-1>",
                        lambda _e, fp=s_fpath, t=str(s_txt): _open_google_workspace_web(fp, t),
                    )
                exp_row = tk.Frame(preview_pane, bg="#F8FAFC")
                exp_row.pack(fill="x", pady=2)
                exp_row.grid_columnconfigure(0, weight=1, uniform="actbtn")
                exp_row.grid_columnconfigure(1, weight=1, uniform="actbtn")
                open_b = tk.Label(
                    exp_row,
                    text="📂 원본 열기",
                    fg="#FFFFFF",
                    bg="#0D9488",
                    padx=6,
                    pady=4,
                    font=("Malgun Gothic", 9, "bold"),
                    cursor="hand2",
                )
                open_b.grid(row=0, column=0, sticky="ew", padx=(0, 3))
                open_b.bind("<Button-1>", lambda _e, fp=s_fpath: _open_file_in_os(fp))
                copy_b = tk.Label(
                    exp_row,
                    text="📋 복사하기",
                    fg="#334155",
                    bg="#FFFFFF",
                    highlightbackground="#CBD5E1",
                    highlightthickness=1,
                    padx=6,
                    pady=4,
                    font=("Malgun Gothic", 9, "bold"),
                    cursor="hand2",
                )
                copy_b.grid(row=0, column=1, sticky="ew", padx=(3, 0))
                copy_b.bind("<Button-1>", lambda _e, t=str(s_txt), fp=s_fpath: _copy_item_to_clipboard(t, fp))
            else:
                copy_b = tk.Label(
                    preview_pane,
                    text="📋 클립보드에 복사하기",
                    fg="#334155",
                    bg="#FFFFFF",
                    highlightbackground="#CBD5E1",
                    highlightthickness=1,
                    padx=8,
                    pady=4,
                    font=("Malgun Gothic", 9, "bold"),
                    cursor="hand2",
                )
                copy_b.pack(fill="x", pady=2)
                copy_b.bind("<Button-1>", lambda _e, t=str(s_txt): _copy_item_to_clipboard(t, ""))

            if is_input_context or not s_fpath:
                act_b = tk.Label(
                    preview_pane,
                    text="📎 현재 커서에 바로 꽂기 (Enter)" if is_input_context else "📎 바로 붙여넣기",
                    fg="#FFFFFF",
                    bg="#0D9488",
                    padx=8,
                    pady=4,
                    font=("Malgun Gothic", 9, "bold"),
                    cursor="hand2",
                )
                act_b.pack(fill="x", pady=2)
                act_b.bind(
                    "<Button-1>",
                    lambda _e, r=sel_rec: paste_to_target(
                        r.get("text", ""), r.get("file_path") or r.get("img_path") or ""
                    ),
                )

            norm_pv_fp = s_fpath.replace("\\", "/").lower()
            is_s_drv_pv = (len(s_fpath) >= 2 and s_fpath[0].upper() == "S" and s_fpath[1] == ":") or ("/s:/" in norm_pv_fp)
            pv_ocr_ok = True
            pv_lbl_ok = True
            if callable(check_feature_quota_allowed):
                try:
                    pv_ocr_ok = bool(check_feature_quota_allowed("ui3_photo_ocr", interactive_opt_in=False)[0])
                except Exception:
                    pv_ocr_ok = False
                try:
                    pv_lbl_ok = True if is_s_drv_pv else bool(check_feature_quota_allowed("feat_ghost_labeler", interactive_opt_in=False)[0])
                except Exception:
                    pv_lbl_ok = False

            if sel_rec.get("kind") == "image":
                if pv_ocr_ok:
                    ocr_jump = tk.Label(
                        preview_pane,
                        text="📝 사진·표 글자 뽑기 (OCR)",
                        fg="#0F172A",
                        bg="#FFFFFF",
                        highlightbackground="#CBD5E1",
                        highlightthickness=1,
                        padx=8,
                        pady=4,
                        font=("Malgun Gothic", 9, "bold"),
                        cursor="hand2",
                    )
                    ocr_jump.pack(fill="x", pady=2)
                    ocr_jump.bind(
                        "<Button-1>",
                        lambda _e, ip=s_fpath: toast_queue.put((f"__UI3_OCR__|{ip}", 8000)),
                    )
                else:
                    ocr_jump = tk.Label(
                        preview_pane,
                        text="📝 사진·표 글자 뽑기 (OCR)  (Pro)",
                        fg="#94A3B8",
                        bg="#F1F5F9",
                        highlightbackground="#E2E8F0",
                        highlightthickness=1,
                        padx=8,
                        pady=4,
                        font=("Malgun Gothic", 9),
                        cursor="arrow",
                    )
                    ocr_jump.pack(fill="x", pady=2)
                    ocr_jump.bind(
                        "<Button-1>",
                        lambda _e: toast_queue.put(("내 기기 통합 Pro 전용 기능입니다 · 4번 메뉴에서 확인하세요.", 2400)),
                    )
            elif sel_rec.get("kind") == "video":
                if s_fpath:
                    vcap_b = tk.Label(
                        preview_pane,
                        text="📸 이 장면 캡처 이미지 복사",
                        fg="#FFFFFF",
                        bg="#0D9488",
                        padx=8,
                        pady=4,
                        font=("Malgun Gothic", 9, "bold"),
                        cursor="hand2",
                    )
                    vcap_b.pack(fill="x", pady=2)

                    def _on_copy_vid_frame(_e=None, vp=s_fpath):
                        if _copy_video_frame_to_win32_clipboard(vp):
                            toast_queue.put(("📸 동영상 장면 캡처 이미지를 복사했습니다 (Ctrl+V로 바로 붙여넣기)", 2600))
                        else:
                            toast_queue.put(("⚠️ 이 동영상의 캡처 썸네일을 불러오지 못했습니다.", 2200))

                    vcap_b.bind("<Button-1>", _on_copy_vid_frame)
                vocr_extract_b = tk.Label(
                    preview_pane,
                    text="📝 영상 속 글자 뽑기" if not sel_rec.get("video_ocr_full") else "📝 추출된 영상 글자 보기",
                    fg="#0F172A",
                    bg="#FFFFFF",
                    highlightbackground="#CBD5E1",
                    highlightthickness=1,
                    padx=8,
                    pady=4,
                    font=("Malgun Gothic", 9, "bold"),
                    cursor="hand2",
                )
                vocr_extract_b.pack(fill="x", pady=2)
                vocr_extract_b.bind("<Button-1>", lambda _e, r=sel_rec: _open_video_ocr_extractor(r))
                if sel_rec.get("video_ocr_full"):
                    vocr_copy_b = tk.Label(
                        preview_pane,
                        text="📋 추출된 영상 글자 전체 복사하기",
                        fg="#0F172A",
                        bg="#FEF08A",
                        highlightbackground="#EAB308",
                        highlightthickness=1,
                        padx=8,
                        pady=4,
                        font=("Malgun Gothic", 9, "bold"),
                        cursor="hand2",
                    )
                    vocr_copy_b.pack(fill="x", pady=2)
                    vocr_copy_b.bind(
                        "<Button-1>",
                        lambda _e, t=str(sel_rec.get("video_ocr_full") or ""): _copy_video_ocr_text(t),
                    )
            if s_fpath:
                if pv_lbl_ok:
                    lbl_jump = tk.Label(
                        preview_pane,
                        text="🏷️ AI 파일명 정리 (귀신라벨링)",
                        fg="#0F766E",
                        bg="#F0FDFA",
                        highlightbackground="#99F6E4",
                        highlightthickness=1,
                        padx=8,
                        pady=4,
                        font=("Malgun Gothic", 9, "bold"),
                        cursor="hand2",
                    )
                    lbl_jump.pack(fill="x", pady=2)
                    lbl_jump.bind(
                        "<Button-1>",
                        lambda _e, fp=s_fpath: (close_win(), clicked_superpower_queue.put(("labeler", fp))),
                    )
                else:
                    lbl_jump = tk.Label(
                        preview_pane,
                        text="🏷️ AI 파일명 정리 (귀신라벨링)  (Pro)",
                        fg="#94A3B8",
                        bg="#F1F5F9",
                        highlightbackground="#E2E8F0",
                        highlightthickness=1,
                        padx=8,
                        pady=4,
                        font=("Malgun Gothic", 9),
                        cursor="arrow",
                    )
                    lbl_jump.pack(fill="x", pady=2)
                    lbl_jump.bind(
                        "<Button-1>",
                        lambda _e: toast_queue.put(("내 기기 통합 Pro 전용 기능입니다 · 4번 메뉴에서 확인하세요.", 2400)),
                    )

    last_typed_q = [_get_live_entry_query()]

    def _schedule_query_render(cur_q: str) -> None:
        last_typed_q[0] = cur_q
        st_state["selected_fp_lock"] = ""
        st_state["last_typing_ts"] = time.time()
        if st_state["mode"] == "compact":
            st_state["manual_stage"] = None
        st_state["sel_idx"] = 0
        prev_rjob_k = st_state.get("resize_job")
        if prev_rjob_k is not None:
            try:
                win.after_cancel(prev_rjob_k)
            except Exception:
                pass
            st_state["resize_job"] = None
        prev_job = st_state.get("debounce_job")
        if prev_job is not None:
            try:
                win.after_cancel(prev_job)
            except Exception:
                pass

        prev_idle_job = st_state.get("idle_recent_job")
        if prev_idle_job is not None:
            try:
                win.after_cancel(prev_idle_job)
            except Exception:
                pass
            st_state["idle_recent_job"] = None

        def _commit_idle_recent_query() -> None:
            st_state["idle_recent_job"] = None
            if current_win[0] is not win:
                return
            live_q = _get_live_entry_query().strip()
            if live_q and len(live_q) >= 2 and live_q == cur_q.strip():
                _push_ui2_recent_search(live_q)
                _render_recent_queries_bar(live_q)

        def _apply_debounced() -> None:
            st_state["debounce_job"] = None
            if current_win[0] is win:
                _render_recent_queries_bar(cur_q)
                _render_search_results()
                if cur_q and len(cur_q.strip()) >= 2:
                    st_state["idle_recent_job"] = win.after(1800, _commit_idle_recent_query)

        st_state["debounce_job"] = win.after(75, _apply_debounced)

    def _on_key_rel(event=None):
        is_hovered[0] = True
        if event and event.keysym in (
            "Up", "Down", "Return", "Escape", "Tab",
            "Control_L", "Control_R", "Shift_L", "Shift_R",
            "Alt_L", "Alt_R", "Super_L", "Super_R", "Win_L", "Win_R", "Caps_Lock",
        ):
            return
        cur_q = _get_live_entry_query()
        _sync_search_placeholder(cur_q)
        if cur_q == last_typed_q[0]:
            return
        _schedule_query_render(cur_q)

    def _on_down(_e=None):
        if st_state["items"]:
            st_state["sel_idx"] = (st_state["sel_idx"] + 1) % len(st_state["items"])
            _render_search_results()
        return "break"

    def _on_up(_e=None):
        if st_state["items"]:
            st_state["sel_idx"] = (st_state["sel_idx"] - 1) % len(st_state["items"])
            _render_search_results()
        return "break"

    def _on_ret(_e=None):
        cur_q_ret = _get_live_entry_query().strip()
        if cur_q_ret:
            _push_ui2_recent_search(cur_q_ret)
        if st_state["items"]:
            r = st_state["items"][st_state["sel_idx"]]
            fpath = str(r.get("file_path") or r.get("img_path") or "").strip()
            if r.get("remote_only") and not fpath:
                _rdev = str(r.get("remote_device_name") or "연결 기기")
                toast_queue.put((f"📡 다른 기기({_rdev})에 저장된 파일입니다. 웹 [2. 귀신검색] 또는 해당 기기에서 확인해 주세요.", 3200))
                return "break"
            is_folder_row = (r.get("kind") == "folder") or bool(fpath and os.path.isdir(fpath))
            if fpath and (is_folder_row or not is_input_context):
                _open_file_in_os(fpath)
            elif is_input_context:
                paste_to_target(r.get("text", ""), fpath)
            else:
                _copy_item_to_clipboard(r.get("text", ""), fpath)
        return "break"

    s_entry.bind("<KeyRelease>", _on_key_rel)
    s_entry.bind("<Return>", _on_ret)
    win.bind("<Down>", _on_down)
    win.bind("<Up>", _on_up)
    win.bind("<Return>", _on_ret)
    win.bind(
        "<Escape>",
        lambda _e: None if (time.time() - get_last_rbtn_dismiss_esc_ts()) < 0.45 else _close_win_with_menu(),
    )

    # [원자적 페인팅 & 첫 실행 0.05초 즉시 오픈]:
    # withdraw 상태에서 메모리 캐시 기반 결과 위젯을 먼저 조립한 뒤(_render_search_results < 1ms)
    # _resize_for_stage(activate=True)로 ShowWindow + SetForegroundWindow를 한 번에 수행해 빈 창 깜빡임과 포커스 누락을 원천 차단합니다.
    _render_search_results()
    _resize_for_stage(activate=True)
    st_state["initial_mapped"] = True
    # 소환 직전 사용자가 설정해 둔 키보드 한/영 상태를 검색 입력창에 즉시 동기화 (영타 강제 초기화 차단)
    _want_ime_kor = get_target_ime_korean() if callable(get_target_ime_korean) else None
    if _want_ime_kor is not None:
        _apply_entry_ime_korean(bool(_want_ime_kor))

        def _reverify_initial_ime(target_k: bool = bool(_want_ime_kor)) -> None:
            if current_win[0] is not win or _ime_sync_state.get("user_toggled_in_ui2"):
                return
            cur_k = _read_entry_ime_is_korean()
            if cur_k is not None and cur_k != target_k:
                _apply_entry_ime_korean(target_k)

        try:
            win.after(28, _reverify_initial_ime)
        except Exception:
            pass

    # [열려 있는 동안 파일 추가·변경·백그라운드 썸네일 디코딩 실시간 자동 반영 (메인 스레드 폴링으로 Tcl 스레드 충돌 0%, 닫혀 있을 때는 타이머 0개로 CPU 0.00%)]
    _init_eb = get_external_drive_banner() if callable(get_external_drive_banner) else None
    _init_eb_struct = f"{_init_eb.get('status')}|{_init_eb.get('vol_id','')}" if isinstance(_init_eb, dict) else ""
    _init_eb_sig = f"{_init_eb_struct}|{_init_eb.get('pct','')}|{_init_eb.get('est_min','')}" if isinstance(_init_eb, dict) else ""
    _init_ip = get_indexing_progress_banner() if callable(get_indexing_progress_banner) else None
    _init_ip_sig = (
        f"{_init_ip.get('active')}|{_init_ip.get('pct','')}|{_init_ip.get('done','')}"
        if isinstance(_init_ip, dict) and _init_ip.get("active")
        else ""
    )
    last_ext_banner_sig = [_init_eb_sig]
    last_ext_struct_sig = [_init_eb_struct]
    last_idx_prog_sig = [_init_ip_sig]

    _last_banner_poll_mono = [0.0]

    def _poll_main_thread_ui2_updates() -> None:
        try:
            if current_win[0] is not win or not win.winfo_exists():
                return
            # 리사이즈·드래그 이동 도중에는 모든 백그라운드 폴링 UI 변형을 일시 보류하여 손끝 떨림 0% 보장
            if _rsz_state.get("active") or _drag_state.get("active"):
                win.after(70, _poll_main_thread_ui2_updates)
                return
            _now_poll_m = time.monotonic()
            _do_banner_poll = (_now_poll_m - _last_banner_poll_mono[0]) >= 0.75
            if _do_banner_poll:
                _last_banner_poll_mono[0] = _now_poll_m
            if _do_banner_poll and callable(get_indexing_progress_banner):
                ip_now = get_indexing_progress_banner()
                ip_sig = (
                    f"{ip_now.get('active')}|{ip_now.get('pct','')}|{ip_now.get('done','')}"
                    if isinstance(ip_now, dict) and ip_now.get("active")
                    else ""
                )
                if ip_sig != last_idx_prog_sig[0]:
                    prev_was_active = bool(last_idx_prog_sig[0])
                    last_idx_prog_sig[0] = ip_sig
                    # [드롭 후 창 떨림 0% 근본 해결]: 진행 숫자가 바뀔 때 전체 목록 위젯을 부수지 않고 1줄 라벨 텍스트만 제자리 갱신!
                    _sync_indexing_progress_bar()
                    if prev_was_active and not ip_sig and callable(refresh_lightweight_local_files_async):
                        def _on_idx_finish_refresh() -> None:
                            if not st_state.get("items"):
                                st_state["bg_ui_dirty"] = True
                        refresh_lightweight_local_files_async(_on_idx_finish_refresh)
            if _do_banner_poll and callable(get_external_drive_banner):
                eb_now = get_external_drive_banner()
                eb_struct = (
                    f"{eb_now.get('status')}|{eb_now.get('vol_id','')}"
                    if isinstance(eb_now, dict)
                    else ""
                )
                eb_sig = (
                    f"{eb_struct}|{eb_now.get('pct','')}|{eb_now.get('est_min','')}"
                    if isinstance(eb_now, dict)
                    else ""
                )
                if eb_sig != last_ext_banner_sig[0]:
                    last_ext_banner_sig[0] = eb_sig
                    if eb_struct != last_ext_struct_sig[0]:
                        last_ext_struct_sig[0] = eb_struct
                        st_state["bg_ui_dirty"] = True
                    elif isinstance(eb_now, dict) and str(eb_now.get("status") or "") == "indexing" and _ext_indexing_lbl_ref[0] is not None:
                        try:
                            ext_drv_p = str(eb_now.get("drive") or "")
                            ext_pct_p = int(eb_now.get("pct") or 10)
                            ext_min_p = int(eb_now.get("est_min") or 1)
                            w_cur_p = int(st_state.get("custom_w") or win.winfo_width() or 520)
                            new_ext_t = (
                                f"⏳ 외장({ext_drv_p}) 인덱싱 {ext_pct_p}% (약 {ext_min_p}분) — 완료 전 USB 분리 금지"
                                if w_cur_p < 680
                                else f"⏳ 외장({ext_drv_p}) 인덱싱 중 ({ext_pct_p}% · 약 {ext_min_p}분 소요) — 완료 안내 전까지 절대 USB를 뽑지 마세요!"
                            )
                            _ext_indexing_lbl_ref[0].config(text=new_ext_t)
                        except Exception:
                            pass
            if st_state.get("bg_ocr_done_payload") is not None:
                ft_done = st_state["bg_ocr_done_payload"]
                st_state["bg_ocr_done_payload"] = None
                st_state["video_ocr_loading"] = False
                st_state["video_ocr_result_text"] = ft_done
                st_state["bg_ui_dirty"] = True
            # [한글 IME 조합음 실시간 감시]: KeyRelease가 누락되거나 IME 조합 중 음절이 바뀐 경우도 75ms 디바운스 경유 동기화(UI 프리징 0%)
            live_q_poll = _get_live_entry_query()
            if live_q_poll != last_typed_q[0]:
                _schedule_query_render(live_q_poll)
            # 사용자가 귀신검색창 안에서 직접 한/영 키를 눌러 바꾼 언어 상태도 실시간 추적해 다음 소환 시 일관 유지
            cur_ime_k = _read_entry_ime_is_korean()
            if cur_ime_k is not None and cur_ime_k != _ime_sync_state.get("last_observed_kor"):
                if _ime_sync_state.get("last_observed_kor") is not None:
                    _ime_sync_state["user_toggled_in_ui2"] = True
                _ime_sync_state["last_observed_kor"] = cur_ime_k
                if callable(report_ui2_ime_korean):
                    report_ui2_ime_korean(cur_ime_k)
            if st_state.get("bg_ui_dirty"):
                # [창 튐·드래그/휠 끊김 0% 근본 방어]: 1줄 대기, 우클릭 메뉴, 스크롤바 드래그, 휠 조작 직후에는 리렌더 보류
                if st_state.get("sb_dragging") or (time.monotonic() < float(st_state.get("wheel_active_until") or 0.0)):
                    pass
                else:
                    st_state["bg_ui_dirty"] = False
                    if (not _is_idle_bar_now()) and (_ctx_menu_ref[0] is None):
                        _render_search_results(force=True)
            win.after(70, _poll_main_thread_ui2_updates)
        except Exception:
            try:
                if current_win[0] is win and win.winfo_exists():
                    win.after(200, _poll_main_thread_ui2_updates)
            except Exception:
                pass

    win.after(70, _poll_main_thread_ui2_updates)

    if callable(check_local_files_changed_async):
        def _notify_fs_changed() -> None:
            _VIDEO_OCR_UI_CACHE["ts"] = 0.0
            # [15초 주기 창 튐 0% 근본 차단]:
            # 사용자가 보고 있는 결과 목록을 백그라운드 임시파일 변화로 임의 새로고침하지 않습니다.
            # 오직 검색 결과가 0건일 때(방금 저장한 파일을 기다리는 상황)만 자동 갱신합니다.
            if (not _is_idle_bar_now()) and (not st_state.get("items")):
                st_state["bg_ui_dirty"] = True

        def _poll_open_window_fs_changes() -> None:
            try:
                if current_win[0] is not win or not win.winfo_exists():
                    return
                if not _is_idle_bar_now():
                    check_local_files_changed_async(_notify_fs_changed)
                win.after(1500, _poll_open_window_fs_changes)
            except Exception:
                pass

        win.after(1200, _poll_open_window_fs_changes)
