"""1~4귀신 공용 4호컴(해나라 QA) / 3호컴(달나라 QA) SSH 실측 도구.

버그 분석 착수 전 반드시 실행해 실제 구동 중인 Z-Core 버전·프로세스·블랙박스 로그를 먼저 실측합니다.
사용법:
  python tools/inspect_pc4_logs.py            # 기본: 4호컴(해나라 QA · USER@100.114.100.24)
  python tools/inspect_pc4_logs.py --pc 3     # 3호컴(달나라 QA · chiuk@100.102.43.42)
  python tools/inspect_pc4_logs.py --tail 60  # 로그 tail 줄 수 지정
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import deploy_mode_switcher_cluster as cluster  # noqa: E402

TARGETS = {
    "4": ("4호컴 (사무실 해나라 QA)", "USER@100.114.100.24"),
    "3": ("3호컴 (사무실 달나라 QA)", "chiuk@100.102.43.42"),
    "2": ("2호컴 (사무실 통합테스트)", "sun-multi@100.88.230.16"),
}


def main() -> int:
    parser = argparse.ArgumentParser(description="QA PC SSH 상태 및 Z-Core 로그 실측 도구")
    parser.add_argument("--pc", choices=sorted(TARGETS.keys()), default="4", help="대상 PC 번호 (기본: 4호컴)")
    parser.add_argument("--tail", type=int, default=35, help="최신 로그 tail 줄 수 (기본: 35)")
    args = parser.parse_args()

    label, ssh_target = TARGETS[args.pc]
    key_path = cluster.resolve_ssh_key()
    tail_n = max(10, min(200, int(args.tail)))

    ps_script = f"""
Write-Output "=== [{label} ({ssh_target})] Z-Core 헬스 ==="
try {{
  $h = (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:5199/__merlin/health -TimeoutSec 3).Content | ConvertFrom-Json
  Write-Output ("HEALTH_OK VER=" + $h.version + " STAGED=" + $h.stagedUpdateVersion + " UPDATING=" + $h.selfUpdateInProgress + " TESTER_MANUAL=" + $h.isTesterManualUpdateMachine)
}} catch {{
  Write-Output ("HEALTH_ERR=" + $_.Exception.Message)
}}

Write-Output "`n=== 실행 중 Merlin_Z_Core 프로세스 ==="
Get-Process -Name "Merlin_Z_Core*" -ErrorAction SilentlyContinue |
  Select-Object Id, ProcessName, StartTime, @{{N='MemMB';E={{[math]::Round($_.WorkingSet64/1MB,1)}}}} |
  Format-Table -AutoSize

Write-Output "=== 최신 로그·상태 파일 목록 ==="
$roots = @(
  "$env:LOCALAPPDATA\\MerlinFamily",
  "$env:LOCALAPPDATA\\Merlin",
  "$env:LOCALAPPDATA\\Ghosti"
)
$logFiles = @()
foreach ($rt in $roots) {{
  if (Test-Path $rt) {{
    $logFiles += Get-ChildItem -Path $rt -Recurse -File -Include *.log, *crash*.txt, *error*.txt, *update*.json -ErrorAction SilentlyContinue
  }}
}}
$logFiles = $logFiles | Sort-Object LastWriteTime -Descending
$logFiles | Select-Object -First 12 FullName, Length, LastWriteTime | Format-Table -AutoSize

Write-Output "=== 최신 로그 상위 3개 Tail ({tail_n}줄) ==="
foreach ($f in ($logFiles | Where-Object {{ $_.Extension -in '.log', '.txt' }} | Select-Object -First 3)) {{
  Write-Output ("--- " + $f.FullName + " (" + $f.LastWriteTime + ") ---")
  Get-Content $f.FullName -Tail {tail_n} -ErrorAction SilentlyContinue
}}
"""
    res = cluster.run_remote_ps(ssh_target, key_path, ps_script, timeout_sec=25)
    if res.stdout:
        print(res.stdout)
    if res.returncode != 0 and res.stderr:
        print("STDERR:", res.stderr, file=sys.stderr)
    return res.returncode


if __name__ == "__main__":
    raise SystemExit(main())
