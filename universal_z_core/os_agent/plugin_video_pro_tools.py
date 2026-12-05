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


class _OnnxLicensePlateDetector:
    """[SSOT v5.3] MIT 라이선스 ONNX 차량 번호판 AI 감지기 (license_plate_detector.onnx · 640x640 letterbox + NMS)."""

    def __init__(self, model_path: Path, conf_thresh: float = 0.35, iou_thresh: float = 0.45) -> None:
        import onnxruntime as ort

        self.session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
        self.input_name = self.session.get_inputs()[0].name
        self.conf_thresh = float(conf_thresh)
        self.iou_thresh = float(iou_thresh)

    @staticmethod
    def _nms(boxes: List[Tuple[float, float, float, float]], scores: List[float], iou_thr: float) -> List[int]:
        if not boxes:
            return []
        order = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)
        keep: List[int] = []
        while order:
            i = order.pop(0)
            keep.append(i)
            x1, y1, x2, y2 = boxes[i]
            area_i = max(0.0, x2 - x1) * max(0.0, y2 - y1)
            nxt: List[int] = []
            for j in order:
                xx1 = max(x1, boxes[j][0])
                yy1 = max(y1, boxes[j][1])
                xx2 = min(x2, boxes[j][2])
                yy2 = min(y2, boxes[j][3])
                inter = max(0.0, xx2 - xx1) * max(0.0, yy2 - yy1)
                area_j = max(0.0, boxes[j][2] - boxes[j][0]) * max(0.0, boxes[j][3] - boxes[j][1])
                union = area_i + area_j - inter + 1e-6
                if (inter / union) <= iou_thr:
                    nxt.append(j)
            order = nxt
        return keep

    def detect(self, frame_bgr: Any) -> List[Tuple[int, int, int, int]]:
        import numpy as np

        fh, fw = frame_bgr.shape[:2]
        scale = min(640.0 / fw, 640.0 / fh)
        nw, nh = int(round(fw * scale)), int(round(fh * scale))
        pad_x = (640 - nw) // 2
        pad_y = (640 - nh) // 2

        try:
            import cv2

            resized = cv2.resize(frame_bgr, (nw, nh), interpolation=cv2.INTER_LINEAR)
            rgb = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB)
        except Exception:
            from PIL import Image

            pil_im = Image.fromarray(frame_bgr[:, :, ::-1]).resize((nw, nh))
            rgb = np.asarray(pil_im, dtype=np.uint8)

        canvas = np.full((640, 640, 3), 114, dtype=np.uint8)
        canvas[pad_y : pad_y + nh, pad_x : pad_x + nw] = rgb
        blob = np.transpose(canvas.astype(np.float32) / 255.0, (2, 0, 1))[None, ...]

        raw = self.session.run(None, {self.input_name: blob})[0]  # (1, 5, 8400)
        preds = raw[0]
        if preds.shape[0] == 5:
            preds = preds.T  # (8400, 5) -> cx, cy, w, h, conf

        confs = preds[:, 4]
        mask = confs >= self.conf_thresh
        sel = preds[mask]
        if sel.shape[0] == 0:
            return []

        boxes_xyxy: List[Tuple[float, float, float, float]] = []
        scores: List[float] = []
        for row in sel:
            cx, cy, bw, bh, sc = float(row[0]), float(row[1]), float(row[2]), float(row[3]), float(row[4])
            x1 = (cx - bw * 0.5 - pad_x) / scale
            y1 = (cy - bh * 0.5 - pad_y) / scale
            x2 = (cx + bw * 0.5 - pad_x) / scale
            y2 = (cy + bh * 0.5 - pad_y) / scale
            # 번호판 경계 10% 여유 마진 확장
            mx = (x2 - x1) * 0.10
            my = (y2 - y1) * 0.10
            boxes_xyxy.append((max(0.0, x1 - mx), max(0.0, y1 - my), min(float(fw), x2 + mx), min(float(fh), y2 + my)))
            scores.append(sc)

        keep = self._nms(boxes_xyxy, scores, self.iou_thresh)
        out: List[Tuple[int, int, int, int]] = []
        for idx in keep[:20]:
            x1, y1, x2, y2 = boxes_xyxy[idx]
            w_i = int(round(x2 - x1))
            h_i = int(round(y2 - y1))
            if w_i >= 10 and h_i >= 6:
                out.append((int(round(x1)), int(round(y1)), w_i, h_i))
        return out


def _load_license_plate_detector() -> Tuple[str, Any]:
    """1순위: MIT ONNX 번호판 AI 감지기, 미배치 시 2순위: OpenCV 형태학 폴백."""
    here = Path(__file__).resolve().parent
    for cand in (
        here / "models" / "license_plate_detector.onnx",
        here.parent / "models" / "license_plate_detector.onnx",
        Path(os.environ.get("LOCALAPPDATA") or "") / "Merlin_Z_Core" / "models" / "license_plate_detector.onnx",
    ):
        if cand.is_file():
            try:
                return ("onnx_mit_plate", _OnnxLicensePlateDetector(cand))
            except Exception:
                pass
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
                plate_boxes = plate_obj.detect(frame) if (plate_kind == "onnx_mit_plate" and plate_obj is not None) else _detect_license_plates_open_cv(frame)
                for (px, py, pbw, pbh) in plate_boxes:
                    _apply_pixel_mosaic(frame, px, py, pbw, pbh, block_size)
                    detected_boxes += 1

            if ff_proc is not None and ff_proc.stdin is not None:
                ff_proc.stdin.write(frame.tobytes())
            elif cv_writer is not None:
                cv_writer.write(frame)
            processed += 1
    finally:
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
        "message": f"🕵️ 얼굴·번호판 자동 모자이크 완료! ({out_file.name})",
    }
