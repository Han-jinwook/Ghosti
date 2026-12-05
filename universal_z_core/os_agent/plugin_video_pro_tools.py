# -*- coding: utf-8 -*-
"""
[SSOT v5.3 / 2귀신 3단계] 동영상 3종 Pro 도구 (100% 오프라인 · 라이선스 클린)
1) 무인코딩 구간 자르기: FFmpeg LGPL v2.1 (-c copy) ±10/20/30초 및 지정 구간
2) 증거 리포트 생성: 핵심 장면 프레임 + 파일명/SHA-256/타임스탬프/OCR 메타데이터 PDF·PNG 리포트
3) 자동 모자이크: 내장 YuNet(얼굴) + Apache/MIT OpenCV(번호판) + Windows 하드웨어 인코더 h264_mf
   (※ AGPL YOLOv8 · GPL libx264 절대 사용 금지)
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


def _is_video_pro_entitled() -> bool:
    """[SSOT v5.3] 로컬 구독 원장 · 정식 Ed25519 오프라인 키 · VIP 베타(12/14~12/31) 단일 판별."""
    now_ts = time.time()
    if 1797174000.0 <= now_ts <= 1798729199.0:
        return True
    try:
        import offline_ed25519_license as _oel

        if _oel.is_offline_pro_license_active():
            return True
    except Exception:
        pass
    try:
        lp = Path(os.environ.get("LOCALAPPDATA") or tempfile.gettempdir()) / "Merlin" / "superpower_trial_ledger.json"
        if lp.exists():
            raw = json.loads(lp.read_text(encoding="utf-8", errors="ignore") or "{}")
            if isinstance(raw, dict):
                for item in [raw] + [v for v in raw.values() if isinstance(v, dict)]:
                    if item.get("isSubscribed"):
                        return True
    except Exception:
        pass
    return False


def _find_lgpl_ffmpeg() -> Optional[str]:
    """FFmpeg LGPL v2.1 실행파일 탐색 (환경변수 ➔ 앱 번들 ➔ 시스템 PATH ➔ plugin_ghosti_os 폴백)."""
    env_p = str(os.environ.get("GHOSTI_FFMPEG_PATH") or "").strip()
    if env_p and os.path.isfile(env_p):
        return env_p
    here = Path(__file__).resolve().parent
    for cand in (
        here / "ffmpeg_lgpl" / "ffmpeg.exe",
        here.parent / "ffmpeg_lgpl" / "ffmpeg.exe",
        Path(os.environ.get("LOCALAPPDATA") or "") / "Merlin_Z_Core" / "ffmpeg_lgpl" / "ffmpeg.exe",
    ):
        if cand.is_file():
            return str(cand)
    sys_ff = shutil.which("ffmpeg")
    if sys_ff:
        return sys_ff
    try:
        import plugin_ghosti_os as _pgo

        ff_pgo = _pgo.find_ffmpeg_exe()
        if ff_pgo and os.path.isfile(str(ff_pgo)):
            return str(ff_pgo)
    except Exception:
        pass
    return None


def _trim_video_winrt_fallback(src: Path, out_file: Path, s_sec: float, e_sec: float) -> Tuple[bool, str]:
    """[순정 Windows 10/11 무설치 폴백] Windows.Media.Transcoding.MediaTranscoder 하드웨어 구간 자르기."""
    if os.name != "nt":
        return False, "NON_WINDOWS"
    ps_script = (
        "$ErrorActionPreference='Stop';"
        "Add-Type -AssemblyName System.Runtime.WindowsRuntime;"
        "$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0];"
        "Function AwaitOp($op, $rt) { $t = $asTaskGeneric.MakeGenericMethod($rt).Invoke($null, @($op)); $t.Wait(); return $t.Result };"
        "$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncActionWithProgress`1' })[0];"
        "[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null;"
        "[Windows.Storage.StorageFolder,Windows.Storage,ContentType=WindowsRuntime] | Out-Null;"
        "[Windows.Media.Transcoding.MediaTranscoder,Windows.Media.Transcoding,ContentType=WindowsRuntime] | Out-Null;"
        "[Windows.Media.MediaProperties.MediaEncodingProfile,Windows.Media.MediaProperties,ContentType=WindowsRuntime] | Out-Null;"
        "$srcFile = AwaitOp ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:GHOSTI_TRIM_SRC)) ([Windows.Storage.StorageFile]);"
        "$dstDir = AwaitOp ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($env:GHOSTI_TRIM_DIR)) ([Windows.Storage.StorageFolder]);"
        "$dstFile = AwaitOp ($dstDir.CreateFileAsync($env:GHOSTI_TRIM_NAME, [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile]);"
        "$tc = New-Object Windows.Media.Transcoding.MediaTranscoder;"
        "$tc.HardwareAccelerationEnabled = $true;"
        "$tc.TrimStartTime = [TimeSpan]::FromSeconds([double]$env:GHOSTI_TRIM_START);"
        "$tc.TrimStopTime = [TimeSpan]::FromSeconds([double]$env:GHOSTI_TRIM_END);"
        "$prof = [Windows.Media.MediaProperties.MediaEncodingProfile]::CreateMp4([Windows.Media.MediaProperties.VideoEncodingQuality]::HD720p);"
        "$prep = AwaitOp ($tc.PrepareFileTranscodeAsync($srcFile, $dstFile, $prof)) ([Windows.Media.Transcoding.PrepareTranscodeResult]);"
        "if (-not $prep.CanTranscode) { throw ('CannotTranscode:' + $prep.FailureReason) };"
        "$act = $prep.TranscodeAsync();"
        "$t2 = $asTaskAction.MakeGenericMethod([double]).Invoke($null, @($act)); $t2.Wait();"
        "Write-Output 'WINRT_TRIM_OK'"
    )
    env = os.environ.copy()
    env["GHOSTI_TRIM_SRC"] = str(src.resolve())
    env["GHOSTI_TRIM_DIR"] = str(out_file.parent.resolve())
    env["GHOSTI_TRIM_NAME"] = out_file.name
    env["GHOSTI_TRIM_START"] = f"{s_sec:.3f}"
    env["GHOSTI_TRIM_END"] = f"{e_sec:.3f}"
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps_script],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=90,
            creationflags=0x08000000,
        )
        if proc.returncode == 0 and out_file.is_file() and out_file.stat().st_size > 0:
            return True, "winrt_hw"
        err = (proc.stderr or b"").decode("utf-8", errors="ignore")[-200:]
        return False, err
    except Exception as e:
        return False, str(e)


def _trim_video_opencv_fallback(src: Path, out_file: Path, s_sec: float, e_sec: float) -> Tuple[bool, str]:
    """[최후 안전 폴백] OpenCV 프레임 단위 구간 저장 (mp4v)."""
    try:
        import cv2
    except Exception as e:
        return False, str(e)
    cap = cv2.VideoCapture(str(src))
    if not cap.isOpened():
        return False, "OPEN_FAILED"
    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        if fps <= 0.1:
            fps = 30.0
        fw = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280)
        fh = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 720)
        start_f = max(0, int(round(s_sec * fps)))
        end_f = max(start_f + 1, int(round(e_sec * fps)))
        cap.set(cv2.CAP_PROP_POS_FRAMES, start_f)
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        writer = cv2.VideoWriter(str(out_file), fourcc, fps, (fw, fh))
        written = 0
        try:
            cur = start_f
            while cur <= end_f:
                ok_r, frame = cap.read()
                if not ok_r or frame is None:
                    break
                writer.write(frame)
                written += 1
                cur += 1
        finally:
            writer.release()
        if written > 0 and out_file.is_file() and out_file.stat().st_size > 0:
            return True, "opencv_mp4v"
        return False, "NO_FRAMES"
    finally:
        plate_obj = None
        det_obj = None
        cap.release()


def _unique_output_path(folder: Path, stem: str, ext: str) -> Path:
    """덮어쓰기 방지 안전한 출력 파일 경로 생성 (_1, _2 ...)."""
    cand = folder / f"{stem}{ext}"
    if not cand.exists():
        return cand
    for idx in range(1, 999):
        cand = folder / f"{stem}_{idx}{ext}"
        if not cand.exists():
            return cand
    return folder / f"{stem}_{int(time.time())}{ext}"


def _fmt_mmss(sec: float) -> str:
    s = max(0, int(round(sec)))
    m, r = divmod(s, 60)
    h, m = divmod(m, 60)
    if h > 0:
        return f"{h:02d}{m:02d}{r:02d}"
    return f"{m:02d}{r:02d}"


def _fmt_hhmmss(sec: float) -> str:
    s = max(0, int(round(sec)))
    m, r = divmod(s, 60)
    h, m = divmod(m, 60)
    return f"{h:02d}:{m:02d}:{r:02d}"


def _sha256_prefix(fpath: Path, max_mb: int = 8) -> str:
    """증거 무결성 확인용 파일 앞부분 SHA-256 해시 16자리."""
    h = hashlib.sha256()
    limit = max_mb * 1024 * 1024
    read_n = 0
    try:
        with fpath.open("rb") as fp:
            while read_n < limit:
                chunk = fp.read(min(262144, limit - read_n))
                if not chunk:
                    break
                h.update(chunk)
                read_n += len(chunk)
        return h.hexdigest()[:16].upper()
    except Exception:
        return "UNKNOWN"


# ─────────────────────────────────────────────────────────────────────────────
# 1) 무인코딩 구간 자르기 (FFmpeg LGPL v2.1 -c copy)
# ─────────────────────────────────────────────────────────────────────────────
def trim_video_lossless(
    src_path: str,
    *,
    start_sec: Optional[float] = None,
    end_sec: Optional[float] = None,
    center_sec: Optional[float] = None,
    delta_sec: float = 15.0,
    output_dir: Optional[str] = None,
    bypass_pro_check: bool = False,
) -> Dict[str, Any]:
    """[Pro ①] FFmpeg LGPL v2.1 `-c copy` 기반 초고속 무인코딩 구간 자르기 (±10/20/30초 또는 지정 구간)."""
    if not bypass_pro_check and not _is_video_pro_entitled():
        return {"ok": False, "code": "PRO_REQUIRED", "message": "👑 동영상 무인코딩 자르기는 귀신 Pro 전용 기능입니다."}

    src = Path(src_path)
    if not src.is_file():
        return {"ok": False, "code": "NOT_FOUND", "message": "동영상 파일을 찾을 수 없습니다."}

    ffmpeg_bin = _find_lgpl_ffmpeg()

    if start_sec is None or end_sec is None:
        c_sec = max(0.0, float(center_sec or 0.0))
        d_sec = max(1.0, min(600.0, float(delta_sec or 15.0)))
        s_sec = max(0.0, c_sec - d_sec)
        e_sec = c_sec + d_sec
    else:
        s_sec = max(0.0, float(start_sec))
        e_sec = max(s_sec + 1.0, float(end_sec))

    out_folder = Path(output_dir) if output_dir else src.parent
    out_folder.mkdir(parents=True, exist_ok=True)
    ext = src.suffix.lower() if (ffmpeg_bin and src.suffix.lower() in (".mp4", ".mov", ".mkv", ".avi")) else ".mp4"
    out_file = _unique_output_path(out_folder, f"{src.stem}_clip_{_fmt_mmss(s_sec)}_{_fmt_mmss(e_sec)}", ext)

    if ffmpeg_bin:
        cmd = [
            ffmpeg_bin,
            "-y",
            "-ss",
            f"{s_sec:.3f}",
            "-to",
            f"{e_sec:.3f}",
            "-i",
            str(src),
            "-c",
            "copy",
            "-avoid_negative_ts",
            "make_zero",
            str(out_file),
        ]
        try:
            proc = subprocess.run(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=90,
                creationflags=0x08000000 if os.name == "nt" else 0,
            )
            if proc.returncode == 0 and out_file.is_file() and out_file.stat().st_size > 0:
                return {
                    "ok": True,
                    "engine": "ffmpeg_lgpl_copy",
                    "output_path": str(out_file),
                    "start_sec": s_sec,
                    "end_sec": e_sec,
                    "size_bytes": out_file.stat().st_size,
                    "message": f"✂️ 무인코딩 구간 자르기 완료! ({out_file.name})",
                }
        except Exception:
            pass

    # 2순위: 순정 Windows 10/11 내장 WinRT MediaTranscoder 하드웨어 구간 자르기
    ok_winrt, winrt_info = _trim_video_winrt_fallback(src, out_file, s_sec, e_sec)
    if ok_winrt:
        return {
            "ok": True,
            "engine": "winrt_hw",
            "output_path": str(out_file),
            "start_sec": s_sec,
            "end_sec": e_sec,
            "size_bytes": out_file.stat().st_size,
            "message": f"✂️ 구간 자르기 완료! ({out_file.name})",
        }

    # 3순위: 최후 안전 폴백 (OpenCV 프레임 구간 저장)
    ok_cv, cv_info = _trim_video_opencv_fallback(src, out_file, s_sec, e_sec)
    if ok_cv:
        return {
            "ok": True,
            "engine": "opencv_mp4v",
            "output_path": str(out_file),
            "start_sec": s_sec,
            "end_sec": e_sec,
            "size_bytes": out_file.stat().st_size,
            "message": f"✂️ 구간 자르기 완료! ({out_file.name})",
        }
    return {"ok": False, "code": "TRIM_FAILED", "message": f"구간 자르기 실패: winrt={winrt_info} / cv={cv_info}"}


# ─────────────────────────────────────────────────────────────────────────────
# 2) 증거 리포트 생성 (PDF / PNG — 100% 오프라인)
# ─────────────────────────────────────────────────────────────────────────────
def generate_video_evidence_report(
    src_path: str,
    *,
    timestamps: Optional[List[float]] = None,
    ocr_text: str = "",
    output_format: str = "pdf",
    output_dir: Optional[str] = None,
    bypass_pro_check: bool = False,
) -> Dict[str, Any]:
    """[Pro ②] 핵심 장면 프레임 + 파일명/SHA-256/타임스탬프/OCR 메타데이터 증거 리포트(PDF/PNG) 생성."""
    if not bypass_pro_check and not _is_video_pro_entitled():
        return {"ok": False, "code": "PRO_REQUIRED", "message": "👑 동영상 증거 리포트는 귀신 Pro 전용 기능입니다."}

    src = Path(src_path)
    if not src.is_file():
        return {"ok": False, "code": "NOT_FOUND", "message": "동영상 파일을 찾을 수 없습니다."}

    try:
        import cv2
        from PIL import Image, ImageDraw, ImageFont
    except Exception as e:
        return {"ok": False, "code": "DEP_MISSING", "message": f"이미지 처리 모듈 로드 실패: {e}"}

    cap = cv2.VideoCapture(str(src))
    if not cap.isOpened():
        return {"ok": False, "code": "OPEN_FAILED", "message": "동영상 파일을 열 수 없습니다."}

    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        if fps <= 0.1:
            fps = 30.0
        frame_cnt = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration = frame_cnt / fps if frame_cnt > 0 else 0.0

        if timestamps and len(timestamps) > 0:
            ts_list = [max(0.0, float(t)) for t in timestamps[:12]]
        else:
            if duration > 4.0:
                ts_list = [duration * r for r in (0.1, 0.35, 0.65, 0.9)]
            else:
                ts_list = [0.0]

        frames: List[Tuple[float, Image.Image]] = []
        for ts in ts_list:
            cap.set(cv2.CAP_PROP_POS_MSEC, ts * 1000.0)
            ok_r, bgr = cap.read()
            if not ok_r or bgr is None:
                continue
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            frames.append((ts, Image.fromarray(rgb)))
    finally:
        plate_obj = None
        det_obj = None
        cap.release()

    if not frames:
        return {"ok": False, "code": "NO_FRAMES", "message": "동영상에서 장면을 추출하지 못했습니다."}

    # 폰트 로드 (Windows 맑은고딕 우선)
    font_title = font_body = ImageFont.load_default()
    for fp in (r"C:\Windows\Fonts\malgunbd.ttf", r"C:\Windows\Fonts\malgun.ttf"):
        if os.path.isfile(fp):
            try:
                font_title = ImageFont.truetype(fp, 24)
                font_body = ImageFont.truetype(fp, 15)
                break
            except Exception:
                pass

    sha_short = _sha256_prefix(src)
    created_str = time.strftime("%Y-%m-%d %H:%M:%S")
    page_w, page_h = 1240, 1754  # A4 150dpi
    pages: List[Image.Image] = []

    # 페이지당 최대 2장면 배치
    for idx in range(0, len(frames), 2):
        canvas = Image.new("RGB", (page_w, page_h), (255, 255, 255))
        draw = ImageDraw.Draw(canvas)
        # 헤더
        draw.rectangle([0, 0, page_w, 128], fill=(15, 23, 42))
        draw.text((44, 26), "Ghosti 동영상 증거 리포트 (오프라인 로컬 생성)", fill=(255, 255, 255), font=font_title)
        draw.text(
            (44, 68),
            f"파일: {src.name}  |  SHA-256(8MB): {sha_short}  |  생성일시: {created_str}",
            fill=(203, 213, 225),
            font=font_body,
        )
        draw.text((44, 94), f"경로: {str(src)[:92]}", fill=(148, 163, 184), font=font_body)

        y_cur = 156
        for sub_ts, pil_img in frames[idx : idx + 2]:
            draw.text((44, y_cur), f"▶ 장면 타임스탬프: {_fmt_hhmmss(sub_ts)}", fill=(15, 118, 110), font=font_body)
            y_cur += 28
            im_copy = pil_img.copy()
            im_copy.thumbnail((page_w - 88, 620), Image.Resampling.LANCZOS)
            canvas.paste(im_copy, (44, y_cur))
            draw.rectangle([44, y_cur, 44 + im_copy.width, y_cur + im_copy.height], outline=(226, 232, 240), width=2)
            y_cur += im_copy.height + 36

        if idx == 0 and ocr_text.strip():
            draw.text((44, min(y_cur, page_h - 140)), f"[추출 글자 요약] {ocr_text.strip()[:160]}", fill=(51, 65, 85), font=font_body)

        pages.append(canvas)

    out_folder = Path(output_dir) if output_dir else src.parent
    out_folder.mkdir(parents=True, exist_ok=True)
    fmt = "png" if str(output_format).lower() == "png" else "pdf"
    out_file = _unique_output_path(out_folder, f"{src.stem}_evidence_report", f".{fmt}")

    if fmt == "pdf":
        pages[0].save(str(out_file), "PDF", resolution=150.0, save_all=True, append_images=pages[1:])
    else:
        pages[0].save(str(out_file), "PNG")

    return {
        "ok": True,
        "output_path": str(out_file),
        "page_count": len(pages),
        "frame_count": len(frames),
        "sha256_prefix": sha_short,
        "message": f"📄 증거 리포트 생성 완료! ({out_file.name})",
    }


# ─────────────────────────────────────────────────────────────────────────────
# 3) 자동 모자이크 (YuNet 얼굴 + Apache/MIT OpenCV 번호판 + h264_mf)
# ─────────────────────────────────────────────────────────────────────────────
def _apply_pixel_mosaic(frame: Any, x: int, y: int, w: int, h: int, block_size: int = 16) -> None:
    import cv2

    fh, fw = frame.shape[:2]
    x1 = max(0, int(x))
    y1 = max(0, int(y))
    x2 = min(fw, int(x + w))
    y2 = min(fh, int(y + h))
    rw, rh = x2 - x1, y2 - y1
    if rw < 6 or rh < 6:
        return
    roi = frame[y1:y2, x1:x2]
    sw = max(2, rw // max(4, int(block_size)))
    sh = max(2, rh // max(4, int(block_size)))
    small = cv2.resize(roi, (sw, sh), interpolation=cv2.INTER_LINEAR)
    frame[y1:y2, x1:x2] = cv2.resize(small, (rw, rh), interpolation=cv2.INTER_NEAREST)


_KR_PLATE_RE = None


def _is_korean_plate_text(txt: str) -> bool:
    """한국 차량 번호판 텍스트 패턴 판별 (예: 12가3456, 123나4567, 서울12가3456, 4자리 숫자 단독 번호판 등)."""
    import re

    global _KR_PLATE_RE
    if _KR_PLATE_RE is None:
        _KR_PLATE_RE = re.compile(r"(\d{2,3}\s*[가-힣]\s*\d{4}|[가-힣]{2}\s*\d{2}\s*[가-힣]\s*\d{4})")
    s = re.sub(r"[\s\-·_]+", "", str(txt or "").strip())
    if not s:
        return False
    if _KR_PLATE_RE.search(s):
        return True
    # 2줄 번호판 하단 4자리 숫자 또는 3자리+한글+4자리 근접 패턴
    if re.fullmatch(r"\d{2,3}[가-힣]\d{3,4}", s):
        return True
    return False


class _ApachePpocrLicensePlateDetector:
    """[SSOT v5.3] 100% Apache-2.0 내장 PP-OCRv4/v5(_PpOcrRuntimeSession.infer_pil_image) 메모리 직결 한국 번호판 정밀 감지기."""

    def __init__(self, frame_stride: int = 4) -> None:
        import ppocr_v5_worker as _ppw

        self.frame_stride = max(1, int(frame_stride))
        self._frame_idx = 0
        self._last_boxes: List[Tuple[int, int, int, int]] = []
        self._sess = _ppw._PpOcrRuntimeSession()

    def detect(self, frame_bgr: Any) -> List[Tuple[int, int, int, int]]:
        self._frame_idx += 1
        if self._frame_idx > 1 and (self._frame_idx % self.frame_stride) != 1:
            return list(self._last_boxes)

        fh, fw = frame_bgr.shape[:2]
        boxes: List[Tuple[int, int, int, int]] = []
        try:
            from PIL import Image

            pil_rgb = Image.fromarray(frame_bgr[:, :, ::-1])
            res = self._sess.infer_pil_image(pil_rgb, filter_video_ui=True, _allow_roi_zoom=False) or {}
            raw_boxes = [b for b in (res.get("boxes") or []) if isinstance(b, dict)]

            def _add_rect(x1: float, y1: float, x2: float, y2: float) -> None:
                bw, bh = x2 - x1, y2 - y1
                if bw < 16 or bh < 8:
                    return
                mx, my = bw * 0.15, bh * 0.18
                rx1 = max(0, int(round(x1 - mx)))
                ry1 = max(0, int(round(y1 - my)))
                rx2 = min(fw, int(round(x2 + mx)))
                ry2 = min(fh, int(round(y2 + my)))
                rect = (rx1, ry1, rx2 - rx1, ry2 - ry1)
                if rect not in boxes:
                    boxes.append(rect)

            # 1) 단일 박스 매칭
            for bx in raw_boxes:
                txt = str(bx.get("text") or "").strip()
                if _is_korean_plate_text(txt):
                    _add_rect(float(bx["x0"]), float(bx["y0"]), float(bx["x1"]), float(bx["y1"]))

            # 2) 좌우 인접 박스 결합 매칭 (예: "123가" + "4567")
            sorted_bx = sorted(raw_boxes, key=lambda b: (float(b.get("y0", 0)), float(b.get("x0", 0))))
            n_bx = len(sorted_bx)
            for i in range(n_bx):
                b1 = sorted_bx[i]
                y1_a, y2_a = float(b1.get("y0", 0)), float(b1.get("y1", 0))
                h_a = max(1.0, y2_a - y1_a)
                x1_a, x2_a = float(b1.get("x0", 0)), float(b1.get("x1", 0))
                t_a = str(b1.get("text") or "").strip()
                for j in range(i + 1, min(n_bx, i + 6)):
                    b2 = sorted_bx[j]
                    y1_b, y2_b = float(b2.get("y0", 0)), float(b2.get("y1", 0))
                    # y축 중첩 및 좌우 근접 확인
                    y_overlap = min(y2_a, y2_b) - max(y1_a, y1_b)
                    if y_overlap < h_a * 0.35:
                        continue
                    x1_b, x2_b = float(b2.get("x0", 0)), float(b2.get("x1", 0))
                    gap = x1_b - x2_a
                    if -h_a * 0.5 <= gap <= h_a * 2.5:
                        merged_txt = f"{t_a}{str(b2.get('text') or '').strip()}"
                        if _is_korean_plate_text(merged_txt):
                            _add_rect(min(x1_a, x1_b), min(y1_a, y1_b), max(x2_a, x2_b), max(y2_a, y2_b))
        except Exception:
            pass

        self._last_boxes = boxes[:20]
        return list(self._last_boxes)


def _load_license_plate_detector() -> Tuple[str, Any]:
    """1순위: 내장 100% Apache-2.0 PP-OCRv4/v5 한국 번호판 정밀 감지기 (추가 용량 0MB), 미가용 시 OpenCV 형태학 폴백."""
    try:
        det = _ApachePpocrLicensePlateDetector(frame_stride=4)
        return ("apache_ppocr_plate", det)
    except Exception:
        return ("opencv_morph", None)


def _detect_license_plates_open_cv(frame: Any) -> List[Tuple[int, int, int, int]]:
    """Apache/MIT 라이선스 OpenCV 형태학적 윤곽선 기반 차량 번호판 후보 감지기."""
    import cv2

    boxes: List[Tuple[int, int, int, int]] = []
    fh, fw = frame.shape[:2]
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    blur = cv2.bilateralFilter(gray, 9, 55, 55)
    edges = cv2.Canny(blur, 50, 180)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 3))
    closed = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, kernel)
    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for cnt in contours:
        x, y, w, h = cv2.boundingRect(cnt)
        if w < 44 or h < 14 or w > fw * 0.45 or h > fh * 0.25:
            continue
        ratio = w / float(h)
        if 2.0 <= ratio <= 5.5:
            boxes.append((x, y, w, h))
    return boxes[:12]


def _load_yunet_or_haar_face_detector(fw: int, fh: int) -> Tuple[str, Any]:
    """OpenCV 내장 YuNet(MIT/BSD) 우선 로드, 모델 미배치 시 Haar Cascade 자동 폴백."""
    import cv2

    here = Path(__file__).resolve().parent
    for cand in (
        here / "models" / "face_detection_yunet_2023mar.onnx",
        here.parent / "models" / "face_detection_yunet_2023mar.onnx",
        Path(os.environ.get("LOCALAPPDATA") or "") / "Merlin_Z_Core" / "models" / "face_detection_yunet_2023mar.onnx",
    ):
        if cand.is_file() and hasattr(cv2, "FaceDetectorYN"):
            try:
                det = cv2.FaceDetectorYN.create(str(cand), "", (fw, fh), 0.72, 0.3, 500)
                return ("yunet", det)
            except Exception:
                pass
    haar_p = os.path.join(getattr(cv2.data, "haarcascades", ""), "haarcascade_frontalface_default.xml")
    if os.path.isfile(haar_p):
        return ("haar", cv2.CascadeClassifier(haar_p))
    return ("none", None)


def apply_video_auto_mosaic(
    src_path: str,
    *,
    mosaic_faces: bool = True,
    mosaic_plates: bool = True,
    block_size: int = 16,
    output_dir: Optional[str] = None,
    bypass_pro_check: bool = False,
    progress_cb: Optional[Any] = None,
) -> Dict[str, Any]:
    """[Pro ③] YuNet 얼굴 + Apache/MIT 번호판 자동 모자이크 (Windows 하드웨어 인코더 h264_mf 우선, GPL libx264 미사용)."""
    if not bypass_pro_check and not _is_video_pro_entitled():
        return {"ok": False, "code": "PRO_REQUIRED", "message": "👑 동영상 얼굴·번호판 자동 모자이크는 귀신 Pro 전용 기능입니다."}

    src = Path(src_path)
    if not src.is_file():
        return {"ok": False, "code": "NOT_FOUND", "message": "동영상 파일을 찾을 수 없습니다."}

    try:
        import cv2
    except Exception as e:
        return {"ok": False, "code": "DEP_MISSING", "message": f"OpenCV 로드 실패: {e}"}

    cap = cv2.VideoCapture(str(src))
    if not cap.isOpened():
        return {"ok": False, "code": "OPEN_FAILED", "message": "동영상 파일을 열 수 없습니다."}

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if fps <= 0.1:
        fps = 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    fw = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280)
    fh = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 720)

    out_folder = Path(output_dir) if output_dir else src.parent
    out_folder.mkdir(parents=True, exist_ok=True)
    out_file = _unique_output_path(out_folder, f"{src.stem}_mosaic", ".mp4")

    det_kind, det_obj = _load_yunet_or_haar_face_detector(fw, fh) if mosaic_faces else ("none", None)
    plate_kind, plate_obj = _load_license_plate_detector() if mosaic_plates else ("none", None)
    ffmpeg_bin = _find_lgpl_ffmpeg()
    ff_proc = None
    cv_writer = None
    encoder_used = "h264_mf"

    if ffmpeg_bin:
        cmd = [
            ffmpeg_bin,
            "-y",
            "-f",
            "rawvideo",
            "-vcodec",
            "rawvideo",
            "-pix_fmt",
            "bgr24",
            "-s",
            f"{fw}x{fh}",
            "-r",
            f"{fps:.3f}",
            "-i",
            "-",
            "-i",
            str(src),
            "-map",
            "0:v:0",
            "-map",
            "1:a?",
            "-c:v",
            "h264_mf",
            "-b:v",
            "4M",
            "-c:a",
            "copy",
            str(out_file),
        ]
        try:
            ff_proc = subprocess.Popen(
                cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                creationflags=0x08000000 if os.name == "nt" else 0,
            )
        except Exception:
            ff_proc = None

    if ff_proc is None:
        encoder_used = "opencv_mp4v"
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        cv_writer = cv2.VideoWriter(str(out_file), fourcc, fps, (fw, fh))

    processed = 0
    detected_boxes = 0
    try:
        while True:
            ok_r, frame = cap.read()
            if not ok_r or frame is None:
                break
            if mosaic_faces and det_obj is not None:
                if det_kind == "yunet":
                    _, faces = det_obj.detect(frame)
                    if faces is not None:
                        for f_row in faces:
                            _apply_pixel_mosaic(frame, int(f_row[0]), int(f_row[1]), int(f_row[2]), int(f_row[3]), block_size)
                            detected_boxes += 1
                elif det_kind == "haar":
                    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                    for (fx, fy, fbw, fbh) in det_obj.detectMultiScale(gray, 1.15, 5, minSize=(28, 28)):
                        _apply_pixel_mosaic(frame, fx, fy, fbw, fbh, block_size)
                        detected_boxes += 1
            if mosaic_plates:
                plate_boxes = plate_obj.detect(frame) if (plate_kind == "apache_ppocr_plate" and plate_obj is not None) else _detect_license_plates_open_cv(frame)
                for (px, py, pbw, pbh) in plate_boxes:
                    _apply_pixel_mosaic(frame, px, py, pbw, pbh, block_size)
                    detected_boxes += 1

            if ff_proc is not None and ff_proc.stdin is not None:
                ff_proc.stdin.write(frame.tobytes())
            elif cv_writer is not None:
                cv_writer.write(frame)
            processed += 1
            if callable(progress_cb) and (processed == 1 or processed % 5 == 0):
                try:
                    progress_cb(processed, total_frames)
                except Exception:
                    pass
    finally:
        plate_obj = None
        det_obj = None
        cap.release()
        if ff_proc is not None:
            try:
                if ff_proc.stdin:
                    ff_proc.stdin.close()
                ff_proc.wait(timeout=60)
            except Exception:
                pass
        if cv_writer is not None:
            cv_writer.release()

    if not out_file.is_file() or out_file.stat().st_size == 0:
        return {"ok": False, "code": "MOSAIC_FAILED", "message": "모자이크 영상 저장에 실패했습니다."}

    return {
        "ok": True,
        "output_path": str(out_file),
        "frames_processed": processed,
        "detections": detected_boxes,
        "encoder": encoder_used,
        "face_detector": det_kind,
        "plate_detector": plate_kind,
        "message": f"🕵️ 얼굴·번호판 자동 모자이크 완료! ({out_file.name}) · 공유·게시 전 저장된 영상을 반드시 한 번 재생해 가림 상태를 확인해 주세요.",
    }
