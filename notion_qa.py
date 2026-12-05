#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
귀신같이 (Ghosti) 비동기 노션 QA 자동화 파이프라인 CLI & 무토큰 감시 데몬 (notion_qa.py)
- 핵심 기능:
  1. fetch_bugs(): 노션 칸반 보드에서 상태가 '발견된 버그'인 티켓의 ID, 제목, 본문 내용을 조회하여 출력
  2. complete_bug(page_id, guide_text):
     - 해당 카드의 상태를 '재테스트 대기'로 변경
     - 비개발자 테스터(알바생)가 전문용어 없이 바로 따라 할 수 있는 친절한 말투로
       카드 본문 맨 아래에 "[AI 수정 완료 및 재테스트 지시]\\n" + guide_text 블록을 추가
     - 완료 직후 자동으로 남은 '발견된 버그' 목록을 조회하여 다음 버그 수정 여부를 브리핑
  3. watch_bugs(interval_sec):
     - 평상시 AI 토큰 소모 0원으로 파이썬이 백그라운드에서 노션 보드를 감시하다가,
       새로운 '발견된 버그'가 올라오는 순간 즉시 감지하여 에이전트를 깨우는 감시 모드
"""

import os
import re
import sys
import time
import json
from datetime import datetime
from typing import Any, Dict, List, Optional, Set, Tuple

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

try:
    import requests
except ImportError:
    print("❌ 'requests' 라이브러리가 설치되어 있지 않습니다.")
    print("👉 설치 명령어: pip install requests")
    sys.exit(1)


# =====================================================================
# 1. 연동 설정 (현재 프로젝트 폴더의 .env.local 로드)
# =====================================================================
def load_env_local(env_path: str = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env.local")) -> None:
    """현재 프로젝트 폴더의 .env.local 파일에서 NOTION_TOKEN과 NOTION_DATABASE_ID를 로드합니다."""
    if not os.path.exists(env_path):
        return
    try:
        with open(env_path, "r", encoding="utf-8") as f:
            for raw_line in f:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                key = k.strip()
                val = v.strip().strip('"').strip("'")
                if key and val and not os.environ.get(key):
                    os.environ[key] = val
    except Exception:
        pass


load_env_local()

DATABASE_ID: str = os.getenv("NOTION_DATABASE_ID", "400f9ffd2c1d807fa3e7c705d2b0ceab").strip()
NOTION_TOKEN: str = os.getenv(
    "NOTION_TOKEN",
    "[여기에 아까 발급받은 secret_ 또는 ntn_ 토큰 붙여넣기]",
).strip()
NOTION_VERSION: str = "2022-06-28"
NOTION_API_BASE: str = "https://api.notion.com/v1"

# 칸반 보드 4단계 상태 컬럼값 정의 (좌 -> 우 순서: 테스트 미션 -> 발견된 버그 -> 재테스트 대기 -> 완료)
# ⚠️ '수정 중' 컬럼은 영구 삭제·폐지됨 (절대 사용 금지)
STATUS_MISSION = "테스트 미션"
STATUS_IN_TEST = "테스트 중"
STATUS_DISCOVERED = "발견된 버그"
STATUS_FIXING = "버그 수정중"
STATUS_READY_FOR_QA = "재테스트 대기"
STATUS_DONE = "완료"


# =====================================================================
# 2. 노션 API 공통 헬퍼 & 데이터베이스 스키마 자동 감지기
# =====================================================================
def get_headers() -> Dict[str, str]:
    return {
        "Authorization": f"Bearer {NOTION_TOKEN}",
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
    }


def ensure_valid_token() -> None:
    global NOTION_TOKEN
    if (
        not NOTION_TOKEN
        or NOTION_TOKEN.startswith("[여기에")
        or NOTION_TOKEN == "YOUR_NOTION_TOKEN"
    ):
        print("\n⚠️  [알림] NOTION_TOKEN이 아직 설정되지 않았습니다.")
        print("   💡 .env.local 파일에 NOTION_TOKEN=ntn_... 형태로 넣어두시면 자동 로드됩니다.")
        user_token = input("🔑 Notion Token 입력: ").strip()
        if not user_token:
            print("❌ 토큰이 입력되지 않아 종료합니다.")
            sys.exit(1)
        NOTION_TOKEN = user_token


class NotionKanbanSchema:
    """
    노션 데이터베이스의 실제 속성(Property) 이름과 타입을 자동 감지합니다.
    카드(Page) ID가 잘못 입력된 경우에도 상위 데이터베이스 ID를 자동 추적합니다.
    """

    def __init__(self) -> None:
        self.title_prop_name: str = "이름"
        self.status_prop_name: str = "상태"
        self.status_prop_type: str = "status"  # 'status' 또는 'select'
        self._loaded: bool = False

    def detect(self, database_id: str) -> None:
        global DATABASE_ID
        if self._loaded:
            return
        url = f"{NOTION_API_BASE}/databases/{database_id}"
        res = requests.get(url, headers=get_headers(), timeout=15)
        if res.status_code == 400 and "is a page, not a database" in res.text:
            page_res = requests.get(
                f"{NOTION_API_BASE}/pages/{database_id}", headers=get_headers(), timeout=15
            )
            if page_res.status_code == 200:
                parent_db = page_res.json().get("parent", {}).get("database_id")
                if parent_db:
                    DATABASE_ID = parent_db
                    res = requests.get(
                        f"{NOTION_API_BASE}/databases/{DATABASE_ID}",
                        headers=get_headers(),
                        timeout=15,
                    )
        if res.status_code != 200:
            raise RuntimeError(
                f"데이터베이스 조회 실패 (HTTP {res.status_code}): {res.text}\n"
                "👉 1) NOTION_TOKEN이 정확한지, 2) 해당 노션 데이터베이스 우측 상단 [...] -> [연결(Connections)]에 통합 앱이 추가되었는지 확인해 주세요."
            )

        data = res.json()
        props: Dict[str, Any] = data.get("properties", {})

        for prop_name, prop_meta in props.items():
            if prop_meta.get("type") == "title":
                self.title_prop_name = prop_name
                break

        preferred_names = ["상태", "Status", "status", "진행 상태", "진행상태", "단계"]
        found_status = False

        for candidate in preferred_names:
            if candidate in props and props[candidate].get("type") in ("status", "select"):
                self.status_prop_name = candidate
                self.status_prop_type = props[candidate]["type"]
                found_status = True
                break

        if not found_status:
            for prop_name, prop_meta in props.items():
                if prop_meta.get("type") == "status":
                    self.status_prop_name = prop_name
                    self.status_prop_type = "status"
                    found_status = True
                    break

        if not found_status:
            for prop_name, prop_meta in props.items():
                if prop_meta.get("type") == "select":
                    self.status_prop_name = prop_name
                    self.status_prop_type = "select"
                    found_status = True
                    break

        # 실제 노션 DB에 등록된 상태 옵션명을 자동 감지하여 호환 바인딩 (미션 / 발견 버그 / 재테스트 / 완료)
        global STATUS_MISSION, STATUS_IN_TEST, STATUS_DISCOVERED, STATUS_FIXING, STATUS_READY_FOR_QA, STATUS_DONE
        status_meta = props.get(self.status_prop_name, {})
        raw_opts = (
            status_meta.get(self.status_prop_type, {}).get("options", [])
            if self.status_prop_type in ("status", "select")
            else []
        )
        opt_names = {o.get("name", "") for o in raw_opts if o.get("name")}
        for cand in ("미션", "테스트 미션"):
            if cand in opt_names:
                STATUS_MISSION = cand
                break
        for cand in ("발견 버그", "발견된 버그", "버그/요청"):
            if cand in opt_names:
                STATUS_DISCOVERED = cand
                break
        for cand in ("재테스트", "재테스트 대기"):
            if cand in opt_names:
                STATUS_READY_FOR_QA = cand
                break
        for cand in ("버그 수정중", "수정 중", "수정중"):
            if cand in opt_names:
                STATUS_FIXING = cand
                break
        for cand in ("완료", "Done"):
            if cand in opt_names:
                STATUS_DONE = cand
                break

        self._loaded = True


SCHEMA = NotionKanbanSchema()


def extract_plain_text(rich_text_list: List[Dict[str, Any]]) -> str:
    """Notion rich_text 배열에서 순수 문자열만 추출합니다."""
    return "".join(item.get("plain_text", "") for item in (rich_text_list or []))


def is_red_annotated(bdata: Dict[str, Any]) -> bool:
    """블록 자체 색상이나 내부 rich_text 중 붉은색(red) 글씨가 포함되어 있는지 감지합니다."""
    blk_color = str(bdata.get("color", "")).lower()
    if "red" in blk_color:
        return True
    for rt in bdata.get("rich_text", []) or []:
        ann_color = str((rt.get("annotations") or {}).get("color", "")).lower()
        if "red" in ann_color:
            return True
    return False


def resolve_tester_name(title_text: str = "", track_name: str = "") -> str:
    """[테스터 단일 SSOT] 1·2귀신(🟢) 카드 = 해나라, 3·4귀신(🟣) 카드 = 달나라."""
    t = (track_name or "").strip()
    if t in ("해나라", "달나라"):
        return t
    title = title_text or ""
    if any(tag in title for tag in ("[3귀신", "[4귀신", "[5귀신")) or "🟣" in title:
        return "달나라"
    return "해나라"


def _format_blocks_recursive(
    blocks: List[Dict[str, Any]], indent: str = "", tester_name: str = "해나라"
) -> List[str]:
    lines: List[str] = []
    for blk in blocks:
        btype = blk.get("type", "")
        bdata = blk.get(btype, {})
        red_prefix = f"🔴 [{tester_name}님 붉은색 코멘트] " if is_red_annotated(bdata) else ""

        if btype in (
            "paragraph",
            "heading_1",
            "heading_2",
            "heading_3",
            "quote",
            "callout",
        ):
            text = extract_plain_text(bdata.get("rich_text", []))
            if text.strip():
                lines.append(f"{indent}{red_prefix}{text}")
        elif btype in ("bulleted_list_item", "numbered_list_item"):
            text = extract_plain_text(bdata.get("rich_text", []))
            if text.strip():
                lines.append(f"{indent}{red_prefix}• {text}")
        elif btype == "to_do":
            text = extract_plain_text(bdata.get("rich_text", []))
            checked = "☑" if bdata.get("checked") else "☐"
            if text.strip():
                lines.append(f"{indent}{checked} {red_prefix}{text}")
        elif btype == "code":
            text = extract_plain_text(bdata.get("rich_text", []))
            if text.strip():
                lines.append(f"{indent}[코드] {text}")
        elif btype == "image":
            img_info = bdata.get("file") or bdata.get("external") or {}
            img_url = img_info.get("url", "")
            caption = extract_plain_text(bdata.get("caption", []))
            label = f"[첨부 이미지{': ' + caption if caption else ''}]"
            lines.append(f"{indent}{label} {img_url[:70]}..." if img_url else f"{indent}{label}")
        elif btype == "divider":
            lines.append(f"{indent}----------------------------------------")

        # 항목 바로 아래 들여쓰기(하위 블록)된 코멘트·이미지도 재귀 조회
        if blk.get("has_children"):
            child_url = f"{NOTION_API_BASE}/blocks/{blk['id']}/children?page_size=100"
            try:
                c_res = requests.get(child_url, headers=get_headers(), timeout=10)
                if c_res.status_code == 200:
                    c_blocks = c_res.json().get("results", [])
                    lines.extend(_format_blocks_recursive(c_blocks, indent + "   ↳ ", tester_name))
            except Exception:
                pass
    return lines


def fetch_page_body_text(page_id: str, tester_name: str = "해나라") -> str:
    """카드(Page) 내부의 본문 블록(children)을 조회하여 읽기 좋은 텍스트로 변환합니다 (붉은색 인라인 코멘트 자동 감지)."""
    url = f"{NOTION_API_BASE}/blocks/{page_id}/children?page_size=100"
    res = requests.get(url, headers=get_headers(), timeout=15)
    if res.status_code != 200:
        return "(본문 블록 조회 실패)"

    blocks = res.json().get("results", [])
    lines = _format_blocks_recursive(blocks, "", tester_name)
    return "\n".join(lines).strip() if lines else "(본문 내용 없음)"


# =====================================================================
# 3. 핵심 요청 함수 1: fetch_bugs()
# =====================================================================
def _is_onboarding_card_for_role3(title_text: str) -> bool:
    """
    [1귀신 본진 ↔ 3귀신 온보딩 분담 가드]
    3귀신(--role 3) 창이 [3귀신] 카드와 함께 [1귀신] 중 '온보딩/쇼룸/둘러보기' 카드를 전담하고,
    1귀신 본진(--role 1) 창과는 100% 상호 배타적으로 분리하여 충돌을 원천 차단합니다.
    (단, '귀신비서 초기 『내 컴퓨터 연결』 유도 ... 거절 시 온보딩 이동'은 본진 귀신비서 엔진 카드이므로 1귀신 본진 유지)
    """
    if "귀신비서 초기" in title_text and "내 컴퓨터 연결" in title_text:
        return False
    return any(
        kw in title_text
        for kw in (
            "[온보딩",
            "귀신같이 온보딩]",
            "웹 온보딩",
            "온보딩 대기",
            "온보딩 둘러보기",
            "온보딩 체험관",
            "온보딩 쇼룸",
        )
    )


def classify_ghosti_bug_role(title_text: str, body_text: str = "", app_select: str = "") -> str:
    """
    멀린님 최종 확정 1~5귀신 × 2인 QA 체제 (`1~4귀신` 현역 + `5귀신` 동면, 단일 본진 D:\\Ghosti) 노션 QA 카드 역할 자동 분류기:
    - '1': 1귀신 (--role 1, 해나라) — `[1귀신]` (온보딩 + 1. 귀신비서 · 6대 정리 탭 · 얼굴 인식키 · 구독/오프라인 인증키 · Z-코어 총괄)
    - '2': 2귀신 (--role 2, 해나라) — `[2귀신]` 및 `[귀신창]` (2. 귀신검색 · OCR · 동영상 3종 · 라벨러)
    - '3': 3귀신 (--role 3, 달나라) — `[3귀신]` (3. 내 기기 통합)
    - '4': 4귀신 (--role 4, 달나라) — `[4귀신]` (4. 사진 공유)
    - '5': 5귀신 (--role 5, 달나라 · 동면) — `[5귀신]` (5. 업무 공유 S:)
    """
    if "[5귀신" in title_text or "5귀신]" in title_text:
        return "5"
    if "[4귀신" in title_text or "4귀신]" in title_text:
        return "4"
    if "[1귀신" in title_text or "1귀신]" in title_text:
        return "1"
    if (
        "[2귀신" in title_text
        or "2귀신]" in title_text
        or "[귀신창" in title_text
        or "귀신창]" in title_text
        or app_select == "귀신창"
    ):
        return "2"
    if "[3귀신" in title_text or "3귀신]" in title_text:
        return "3"

    # 말머리가 구버전 '[귀신같이]'인 경우 키워드 폴백 분류
    combined = f"{title_text} {app_select}"
    if any(k in combined for k in ("업무 공유", "업무공유", "S:", "S드라이브", "B2B", "팀 드라이브")):
        return "5"
    if any(k in combined for k in ("사진 공유", "사진공유", "공유방", "패밀리", "동창회", "동호회", "가족방", "모임방")):
        return "4"
    if any(k in combined for k in ("내 기기 통합", "내기기 통합", "기기 통합", "클립보드", "백업 폴더")):
        return "3"
    if any(k in combined for k in ("귀신창", "귀신검색", "동영상", "글자", "문서", "라벨러", "검색시", "검색창")):
        return "2"
    return "1"


def _matches_role_strict(title_text: str, app_select: str, role: str, target_status: str = "", page_id: str = "") -> bool:
    """
    4귀신 × 2인 QA 체제 엄격한 role 매칭 (단일 1|2|3|4 및 복합 1,2|3,4|all 완벽 지원):
    - role == "1": "[1귀신" (온보딩 + 1. 귀신비서) 감지
    - role == "2": "[2귀신" 및 "[귀신창" 감지
    - role == "3": "[3귀신" (3. 사진공유 + 4. 내 기기 통합 Pro) 감지
    - role == "4": "[4귀신" (5. 업무 공유 S:) 감지
    - role == "1,2" / "3,4" 등 복합 지정: 쉼표 구분 각 role 중 하나라도 매칭되면 True
    - role == "all": 1~4귀신, 귀신창, 귀신같이 전체 감지
    """
    if role == "all":
        # 동면 중인 5귀신 카드는 명시적 --role 5 호출이 아닐 때 자동 제외하여 오감지 차단
        if "[5귀신" in title_text or "5귀신]" in title_text:
            return False
        return True
    if "," in role:
        sub_roles = [r.strip() for r in role.split(",") if r.strip() in ("1", "2", "3", "4", "5")]
        if sub_roles:
            return any(_matches_role_strict(title_text, app_select, sr, target_status, page_id) for sr in sub_roles)
        return True
    has_explicit_1234 = any(
        tag in title_text for tag in ("[1귀신", "1귀신]", "[2귀신", "2귀신]", "[3귀신", "3귀신]", "[4귀신", "4귀신]", "[5귀신", "5귀신]")
    )
    if role == "1":
        if "[1귀신" in title_text or "1귀신]" in title_text:
            return True
        if has_explicit_1234 or "[귀신창" in title_text or app_select == "귀신창":
            return False
        return classify_ghosti_bug_role(title_text, "", app_select) == "1"
    if role == "2":
        if "[2귀신" in title_text or "2귀신]" in title_text or "[귀신창" in title_text or "귀신창]" in title_text or app_select == "귀신창":
            return True
        if has_explicit_1234:
            return False
        return classify_ghosti_bug_role(title_text, "", app_select) == "2"
    if role == "3":
        if "[3귀신" in title_text or "3귀신]" in title_text:
            return True
        if has_explicit_1234 or "[귀신창" in title_text or app_select == "귀신창":
            return False
        return classify_ghosti_bug_role(title_text, "", app_select) == "3"
    if role == "4":
        if "[4귀신" in title_text or "4귀신]" in title_text:
            return True
        if has_explicit_1234 or "[귀신창" in title_text or app_select == "귀신창":
            return False
        return classify_ghosti_bug_role(title_text, "", app_select) == "4"
    if role == "5":
        if "[5귀신" in title_text or "5귀신]" in title_text:
            return True
        if has_explicit_1234 or "[귀신창" in title_text or app_select == "귀신창":
            return False
        return classify_ghosti_bug_role(title_text, "", app_select) == "5"
    return True


def query_bugs_raw(
    target_status: Optional[str] = None,
    role: Optional[str] = None,
    track: Optional[str] = None,
) -> List[Dict[str, str]]:
    """출력 없이 지정된 상태의 카드 배열만 조용히 반환합니다 (--role 1|2|3|4|1,2|3,4|all 완벽 지원)."""
    ensure_valid_token()
    SCHEMA.detect(DATABASE_ID)
    resolved_status = target_status or STATUS_DISCOVERED

    # 하위 호환: track 인자가 넘어온 경우 role로 변환, 복합 role('1,2', '3,4' 등) 정규화
    resolved_role = (role or "").strip().lower()
    if not resolved_role and track:
        t_low = track.strip().lower()
        resolved_role = {"free": "1", "sync": "2", "share": "3", "work": "4"}.get(t_low, "all")
    if resolved_role != "all":
        norm_role = ",".join(r for r in ("1", "2", "3", "4") if r in resolved_role)
        resolved_role = norm_role if norm_role else "all"

    url = f"{NOTION_API_BASE}/databases/{DATABASE_ID}/query"
    if SCHEMA.status_prop_type == "status":
        filter_payload = {
            "property": SCHEMA.status_prop_name,
            "status": {"equals": resolved_status},
        }
    else:
        filter_payload = {
            "property": SCHEMA.status_prop_name,
            "select": {"equals": resolved_status},
        }

    payload = {
        "filter": filter_payload,
        "sorts": [{"timestamp": "created_time", "direction": "ascending"}],
    }

    res = requests.post(url, headers=get_headers(), json=payload, timeout=15)
    if res.status_code != 200:
        return []

    results = res.json().get("results", [])
    bugs: List[Dict[str, str]] = []
    for page in results:
        page_id: str = page.get("id", "")
        props: Dict[str, Any] = page.get("properties", {})
        title_obj = props.get(SCHEMA.title_prop_name, {})
        title_text = extract_plain_text(title_obj.get("title", [])) or "(제목 없음)"
        app_select = (props.get("앱", {}).get("select") or {}).get("name", "")
        # 센스톡·썬드리머·멀린비서·스튜디오·멀린허브 카드는 제외하고, [1귀신]/[2귀신]/[3귀신]/[귀신창]/[귀신같이] 전담!
        is_other_project_card = (
            app_select in ("센스톡", "썬드리머", "멀린비서", "스튜디오", "멀린허브", "MerlinHub")
            or any(
                k in title_text
                for k in (
                    "[스튜디오",
                    "스튜디오]",
                    "[센스톡",
                    "[썬드리머",
                    "[멀린비서",
                    "[멀린허브",
                    "[MerlinHub",
                )
            )
        )
        if is_other_project_card:
            continue
        is_ghosti_card = (
            any(
                tag in title_text
                for tag in (
                    "[1귀신",
                    "1귀신]",
                    "[2귀신",
                    "2귀신]",
                    "[3귀신",
                    "3귀신]",
                    "[4귀신",
                    "4귀신]",
                    "[귀신창",
                    "귀신창]",
                    "[귀신같이",
                    "귀신같이]",
                )
            )
            or (app_select in ("귀신같이", "Ghosti", "귀신창"))
        )
        if not is_ghosti_card and any(
            k in title_text
            for k in ("센스톡", "썬드리머", "멀린비서", "멀린허브", "충전소", "귀신팸", "귀신코인", "스튜디오")
        ):
            continue
        if not _matches_role_strict(title_text, app_select, resolved_role, resolved_status, page_id):
            continue
        card_role = classify_ghosti_bug_role(title_text, "", app_select)
        track_select = (props.get("담당", {}).get("select") or {}).get("name", "")
        body_text = fetch_page_body_text(page_id, resolve_tester_name(title_text, track_select))
        if (
            not app_select
            and not is_ghosti_card
            and any(k in body_text for k in ("센스톡", "썬드리머", "멀린비서", "스튜디오", "sensetalk", "sundreamer"))
        ):
            continue
        bugs.append(
            {
                "index": str(len(bugs) + 1),
                "page_id": page_id,
                "title": title_text,
                "body": body_text,
                "url": page.get("url", ""),
                "role": card_role,
            }
        )
    return bugs


def fetch_bugs(target_status: Optional[str] = None) -> List[Dict[str, str]]:
    """
    상태가 '발견 버그'(기본값)인 카드를 조회하여
    터미널에 카드 ID, 제목, 본문 내용을 출력하고 리스트로 반환합니다. (100% 읽기 전용)
    """
    bugs = query_bugs_raw(target_status)
    resolved_status = target_status or STATUS_DISCOVERED

    print("\n" + "=" * 72)
    print(f"🐛 [Ghosti 노션 QA 보드] '{resolved_status}' 티켓 목록 (총 {len(bugs)}건)")
    print("=" * 72)

    if not bugs:
        print(f"✨ 현재 '{resolved_status}' 상태인 카드가 없습니다!")
        print("=" * 72)
        return []

    for bug in bugs:
        print(f"\n[{bug['index']}] 📌 제목: {bug['title']}")
        print(f"    🆔 카드 ID: {bug['page_id']}")
        print("    📝 본문 내용:")
        for line in bug["body"].splitlines():
            print(f"       {line}")
        print("-" * 72)

    return bugs


# =====================================================================
# 4. 핵심 요청 함수 2: complete_bug(page_id, guide_text)
#    (비개발자 테스터 눈높이 맞춤 문구 + 다음 대기 버그 자동 제안)
# =====================================================================
def mark_fixing(page_id: str) -> bool:
    """
    에이전트가 처리할 버그 카드를 발견하자마자, 알바생이 기다리며 답답해하지 않도록
    우선 '버그 수정중' 컬럼으로 즉시 이동시켜 작업 착수를 알립니다.
    """
    return update_bug_status(page_id, STATUS_FIXING)


def _fetch_page_top_blocks(page_id: str) -> List[Dict[str, Any]]:
    url = f"{NOTION_API_BASE}/blocks/{page_id.strip()}/children?page_size=100"
    res = requests.get(url, headers=get_headers(), timeout=15)
    if res.status_code != 200:
        return []
    return res.json().get("results", [])


def find_inline_target_block_id(
    blocks: List[Dict[str, Any]],
    step_num: Optional[str] = None,
) -> Optional[str]:
    """
    미션 카드 내부에서 AI 피드백을 맨 밑이 아니라 '해당 단계(to_do) 또는 테스터 붉은색 코멘트(및 첨부 이미지) 바로 밑'에
    기록하기 위해 Notion API의 `after` 기준 블록 ID를 탐색합니다.
    """
    import re

    if not blocks:
        return None

    # 1) 특정 단계 번호(예: '0', '1', '2', '4')가 지정된 경우 해당 to_do 섹션의 마지막 테스터 블록(붉은 코멘트/이미지) 반환
    if step_num is not None:
        target_todo_idx: Optional[int] = None
        for idx, blk in enumerate(blocks):
            if blk.get("type") == "to_do":
                txt = extract_plain_text(blk.get("to_do", {}).get("rich_text", [])).strip()
                m = re.match(r"^(\d+)[.)\s]", txt)
                if m and m.group(1) == str(step_num):
                    target_todo_idx = idx
                    break
        if target_todo_idx is not None:
            last_id = blocks[target_todo_idx]["id"]
            for j in range(target_todo_idx + 1, len(blocks)):
                nb = blocks[j]
                ntype = nb.get("type", "")
                if ntype in ("to_do", "divider"):
                    break
                ndata = nb.get(ntype, {})
                ntxt = extract_plain_text(ndata.get("rich_text", [])).strip()
                if is_red_annotated(ndata) or ntype == "image" or (ntxt and not ntxt.startswith("[AI ")):
                    last_id = nb["id"]
                elif ntxt.startswith("[AI ") or "AI 수정 완료" in ntxt:
                    last_id = nb["id"]
            return last_id

    # 2) 단계 번호 미지정 시: 카드 내 마지막 붉은색(red) 테스터 코멘트 블록(및 바로 아래 첨부된 이미지 블록) 탐색
    last_red_idx: Optional[int] = None
    for idx, blk in enumerate(blocks):
        btype = blk.get("type", "")
        bdata = blk.get(btype, {})
        if is_red_annotated(bdata):
            last_red_idx = idx

    if last_red_idx is not None:
        target_idx = last_red_idx
        while target_idx + 1 < len(blocks) and blocks[target_idx + 1].get("type") == "image":
            target_idx += 1
        return blocks[target_idx]["id"]

    # 3) 붉은색 코멘트가 없으면 마지막 미체크(checked=False) to_do 블록 바로 아래에 배치
    for idx in range(len(blocks) - 1, -1, -1):
        blk = blocks[idx]
        if blk.get("type") == "to_do" and not blk.get("to_do", {}).get("checked", False):
            return blk["id"]

    # 4) 그 외 일반 텍스트 카드는 빈 줄을 제외한 마지막 본문 블록 바로 아래에 배치
    for idx in range(len(blocks) - 1, -1, -1):
        blk = blocks[idx]
        btype = blk.get("type", "")
        bdata = blk.get(btype, {})
        txt = extract_plain_text(bdata.get("rich_text", [])).strip()
        if txt or btype == "image":
            return blk["id"]

    return None


MAX_QA_TODOS_PER_CARD: int = 2
MAX_QA_TODOS_LOGIC_WALKTHROUGH: int = 2
_BANNED_DUMMY_RULE_PHRASES = (
    "내부 설계 규칙대로 정확하고 안전하게",
    "정상 작동하는지 확인합니다",
)
_BANNED_DEV_JARGON_RE = re.compile(
    r"\b(?:RichEdit\w*|HWND|SendInput|WM_\w+|EM_\w+|PATCH\s+/v1|POST\s+/v1|DOM| Soft-Wrap)\b",
    re.IGNORECASE,
)


def validate_qa_card_rules(
    rule_lines: List[str],
    todo_count: int,
    context_name: str = "노션 QA 미션카드/재테스트 안내",
    max_todos: Optional[int] = None,
) -> None:
    """
    [전사 강령 제16조 제5·6항 코드 강제 가드]
    1) 맨 첫 줄에 📌 + [기존 규칙 유지] 또는 [신규 변경 규칙] 태그와 함께
       개발 용어 없는 1~2줄 테스트 판정 기준(정상/비정상 기준) 요약 필수
    2) 1개 카드(또는 재테스트 안내)당 to_do 체크박스 항목은 기본 상한(MAX_QA_TODOS_PER_CARD) 이하로 제한하며,
       초반 둘러보기/완주 점검 카드에 한해서만 별도 상한(MAX_QA_TODOS_LOGIC_WALKTHROUGH)을 적용합니다.
    """
    effective_max = max_todos if max_todos is not None else MAX_QA_TODOS_PER_CARD
    if todo_count <= 0:
        raise ValueError(
            f"❌ [{context_name} | 제16조 위반] 클릭 가능한 체크박스(to_do) 테스트 항목이 0개입니다 (통문단 작성 금지)."
        )
    if todo_count > effective_max:
        raise ValueError(
            f"❌ [{context_name} | 제16조 제6항 위반] 한 카드에는 테스트 항목을 최대 {effective_max}개 이하만 넣을 수 있습니다 "
            f"(현재 {todo_count}개). 초과 시 반드시 별도 미션카드로 분할하세요!"
        )

    non_empty = [ln.strip() for ln in rule_lines if ln and ln.strip()]
    if not non_empty:
        raise ValueError(
            f"❌ [{context_name} | 제16조 제5항 위반] 맨 첫 줄 테스트 판정 기준 규칙 요약(1~2줄)이 누락되었습니다!"
        )

    joined = "\n".join(non_empty)
    first_line = non_empty[0]
    if "📌" not in first_line:
        raise ValueError(
            f"❌ [{context_name} | 제16조 제5항 위반] 맨 첫 줄은 반드시 '📌 [테스트 기준 규칙 | 기존 규칙 유지]' 또는 "
            f"'📌 [테스트 기준 규칙 | 신규 변경 규칙]'으로 시작해 판정 기준을 1~2줄로 요약해야 합니다!"
        )
    if ("기존 규칙 유지" not in joined) and ("신규 변경 규칙" not in joined):
        raise ValueError(
            f"❌ [{context_name} | 제16조 제5항 위반] 테스터가 '새로 바뀐 규칙이냐?'고 혼돈하지 않도록 첫 줄에 반드시 "
            f"'[기존 규칙 유지]' 또는 '[신규 변경 규칙]' 태그를 명시해야 합니다!"
        )
    for dummy in _BANNED_DUMMY_RULE_PHRASES:
        if dummy in joined:
            raise ValueError(
                f"❌ [{context_name} | 제16조 제5항 위반] 공허한 상투어('{dummy}') 사용 금지! 실제 통과/실패 판정 기준을 적으세요."
            )
    jargon_hit = _BANNED_DEV_JARGON_RE.search(joined)
    if jargon_hit:
        raise ValueError(
            f"❌ [{context_name} | 제16조 제5항 위반] 규칙 요약에 개발 전문용어('{jargon_hit.group(0)}') 사용 금지! 평이한 한글 기준으로 적으세요."
        )

    # 헤더 단독 줄을 제외한 실제 규칙 설명 줄 수 계산 (맨 첫 줄에 헤더+본문을 같이 적거나 헤더 다음 1~2줄로 작성 허용 -> 최대 2줄)
    body_lines = non_empty[1:] if re.match(r"^📌\s*\[[^\]]+\]\s*$", first_line) else non_empty
    if len(body_lines) > 2 or len(joined) > 280:
        raise ValueError(
            f"❌ [{context_name} | 제16조 제5항 위반] 맨 첫 줄 규칙 요약이 너무 깁니다 (현재 본문 {len(body_lines)}줄, {len(joined)}자). "
            f"테스터가 한눈에 기준을 알 수 있도록 핵심 판정 기준만 딱 1~2줄(280자 이내)로 압축하세요!"
        )


def build_feedback_blocks(
    guide_text: str,
    header_label: str = "↳ 🛠️ [AI 수정 완료 및 재테스트 안내]",
    header_color: str = "green",
    timestamp_str: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    [전사 QA 일관성 규칙] 재테스트 안내문을 단일 통문단(paragraph)으로 뭉개지 않고:
    1) 상단 헤더 + 📌 [1. 내부 로직·작동 규칙 요약]은 깔끔한 안내 문단으로,
    2) 🧪 [2. 항목별 구체적 테스트 방법] 아래의 각 테스트 항목(1), 1., ①, ☐, - [ ] 등)은
       반드시 실제 클릭 가능한 노션 체크박스 블록("type": "to_do")으로 분리 생성합니다.
       (테스터가 수동으로 취소선을 긋지 않고 체크박스 클릭 한 번으로 완료 표시 가능)
    """
    ts = timestamp_str or datetime.now().strftime("%Y-%m-%d %H:%M")
    if re.search(r"github\.com/[^\s)]+\.apk", guide_text, re.IGNORECASE):
        raise ValueError(
            "❌ [전사 공지 위반] 노션 QA 카드에 GitHub .apk 직접 다운로드 링크 기재 영구 금지! "
            "반드시 비서(Secretary)에게 .aab 스토어 출시를 요청하고 Google Play 내부 테스트 기준으로만 안내하세요."
        )
    raw_lines = [ln.rstrip() for ln in guide_text.replace("\\n", "\n").splitlines()]

    # 이미 guide_text 첫 줄에 중복 헤더가 들어있는 경우 제거
    cleaned_lines: List[str] = []
    for idx, ln in enumerate(raw_lines):
        s = ln.strip()
        if idx == 0 and s.startswith("↳") and ("AI" in s and ("안내]" in s or "완료]" in s)):
            continue
        cleaned_lines.append(ln)

    blocks: List[Dict[str, Any]] = []
    intro_lines: List[str] = []
    in_checklist_section = False
    checklist_heading_text: Optional[str] = None
    todo_items: List[Tuple[str, bool]] = []

    item_start_re = re.compile(
        r"^(?:[☐☑✅]\s*|[-*•]\s*\[\s*[xX ]?\s*\]\s*|(?:[-*•]\s*)?(?:\d+[.)]|[①-⑳])\s+|[-*•]\s+)"
    )
    explicit_box_re = re.compile(r"^(?:[☐☑✅]\s*|[-*•]\s*\[\s*[xX ]?\s*\]\s*)")
    is_retest_mode = ("재테스트" in header_label) or ("🧪" in guide_text)

    for ln in cleaned_lines:
        s = ln.strip()
        if not s:
            continue
        if "🧪" in s or re.match(r"^\[?2\.\s*항목별", s):
            in_checklist_section = True
            checklist_heading_text = s
            continue

        is_checked = s.startswith(("☑", "✅")) or bool(re.match(r"^[-*•]\s*\[[xX]\]", s))

        if in_checklist_section:
            if item_start_re.match(s) or not todo_items:
                # 앞쪽 죽은 체크기호(☐, - [ ], • )만 벗겨내고 번호(1), 2) 등)는 유지
                clean_item = explicit_box_re.sub("", s).strip()
                clean_item = re.sub(r"^[-*•]\s+(?=(?:\d+[.)]|[①-⑳]))", "", clean_item).strip()
                clean_item = re.sub(r"^[-*•]\s+", "", clean_item).strip() if not re.match(r"^(?:\d+[.)]|[①-⑳])", clean_item) else clean_item
                todo_items.append((clean_item, is_checked))
            else:
                # 번호 없이 줄바꿈된 이어지는 문장은 직전 체크박스 항목에 자연스럽게 병합
                prev_txt, prev_chk = todo_items[-1]
                todo_items[-1] = (f"{prev_txt} {s}", prev_chk)
        elif explicit_box_re.match(s) or (is_retest_mode and re.match(r"^(?:\d+[.)]|[①-⑳])\s+", s) and "📌" not in "\n".join(intro_lines[-1:])):
            # 🧪 헤더 없이 바로 체크박스/번호 목록으로 작성된 재테스트 안내도 to_do로 변환 (단, 📌 요약 내부의 1) 2)는 제외)
            if explicit_box_re.match(s) or ("📌" not in guide_text):
                in_checklist_section = True
                clean_item = explicit_box_re.sub("", s).strip()
                todo_items.append((clean_item, is_checked))
            else:
                intro_lines.append(s)
        else:
            intro_lines.append(s)

    if "재테스트" in header_label:
        validate_qa_card_rules(
            rule_lines=intro_lines,
            todo_count=len([it for it, _ in todo_items if it]),
            context_name="재테스트 안내(build_feedback_blocks)",
        )

    blocks.append(
        {
            "object": "block",
            "type": "paragraph",
            "paragraph": {
                "rich_text": [
                    {
                        "type": "text",
                        "text": {"content": f"{header_label} ({ts})"},
                        "annotations": {"bold": True, "color": header_color},
                    }
                ]
            },
        }
    )

    if intro_lines:
        intro_joined = "\n".join(intro_lines)[:1850]
        is_new_policy = ("신규 변경 규칙" in intro_joined) or ("바뀐 정책" in intro_joined) or ("변경 정책" in intro_joined)
        callout_emoji = "📢" if is_new_policy else "📌"
        callout_color = "yellow_background" if is_new_policy else "blue_background"
        display_intro = re.sub(r"^[📌📢]\s*", "", intro_joined).strip()
        blocks.append(
            {
                "object": "block",
                "type": "callout",
                "callout": {
                    "icon": {"type": "emoji", "emoji": callout_emoji},
                    "color": callout_color,
                    "rich_text": [
                        {
                            "type": "text",
                            "text": {"content": display_intro[:1900]},
                        }
                    ],
                },
            }
        )

    if checklist_heading_text:
        blocks.append(
            {
                "object": "block",
                "type": "paragraph",
                "paragraph": {
                    "rich_text": [
                        {
                            "type": "text",
                            "text": {"content": checklist_heading_text[:1900]},
                            "annotations": {"bold": True},
                        }
                    ]
                },
            }
        )

    for item_txt, chk in todo_items:
        if not item_txt:
            continue
        blocks.append(
            {
                "object": "block",
                "type": "to_do",
                "to_do": {
                    "rich_text": [{"type": "text", "text": {"content": item_txt[:1900]}}],
                    "checked": bool(chk),
                },
            }
        )

    return blocks


def insert_inline_ai_feedback(
    page_id: str,
    guide_text: str,
    header_label: str = "↳ 🛠️ [AI 수정 완료 및 재테스트 안내]",
    header_color: str = "green",
    after_block_id: Optional[str] = None,
    step_num: Optional[str] = None,
) -> bool:
    """
    카드 맨 밑에 구분선(divider)과 함께 누적시키는 대신,
    해당 단계(to_do) 또는 테스터의 붉은색 코멘트 바로 아래(`after: target_block_id`)에
    실제 클릭 가능한 노션 체크박스(`to_do`) 블록 구조로 인라인 기록합니다.
    """
    clean_page_id = page_id.strip()
    blocks_url = f"{NOTION_API_BASE}/blocks/{clean_page_id}/children"
    timestamp_str = datetime.now().strftime("%Y-%m-%d %H:%M")

    target_after_id = after_block_id
    if not target_after_id:
        blocks = _fetch_page_top_blocks(clean_page_id)
        target_after_id = find_inline_target_block_id(blocks, step_num=step_num)

    children_payload = build_feedback_blocks(
        guide_text=guide_text,
        header_label=header_label,
        header_color=header_color,
        timestamp_str=timestamp_str,
    )

    req_body: Dict[str, Any] = {"children": children_payload}
    if target_after_id:
        req_body["after"] = target_after_id

    block_res = requests.patch(
        blocks_url,
        headers=get_headers(),
        json=req_body,
        timeout=15,
    )
    if block_res.status_code != 200 and "after" in req_body:
        # fallback if target_after_id was archived/nested
        req_body.pop("after", None)
        block_res = requests.patch(
            blocks_url,
            headers=get_headers(),
            json=req_body,
            timeout=15,
        )
    return block_res.status_code == 200


def complete_bug(
    page_id: str,
    guide_text: str,
    after_block_id: Optional[str] = None,
    step_num: Optional[str] = None,
) -> bool:
    """
    1) 해당 카드의 상태를 '재테스트 대기'로 변경하고,
    2) 카드 맨 밑이 아닌 '해당 단계(리스트) 또는 테스터 코멘트 바로 밑'에 인라인으로 AI 피드백 블록을 추가하며,
    3) 남은 '발견된 버그'가 있으면 다음 번호 버그를 이어서 수정할지 자동으로 브리핑합니다.
    """
    ensure_valid_token()
    SCHEMA.detect(DATABASE_ID)

    clean_page_id = page_id.strip()

    # 1단계: 먼저 해당 단계/붉은 코멘트 바로 아래에 인라인으로 "[AI 수정 완료 및 재테스트 안내]" 추가
    full_instruction_text = f"↳ 🛠️ [AI 수정 완료 및 재테스트 안내]\n{guide_text.strip()}"
    ok_block = insert_inline_ai_feedback(
        clean_page_id,
        guide_text,
        header_label="↳ 🛠️ [AI 수정 완료 및 재테스트 안내]",
        header_color="green",
        after_block_id=after_block_id,
        step_num=step_num,
    )
    if not ok_block:
        print("⚠️ 인라인 본문 블록 추가에 실패했습니다.")
        return False

    # 2단계: 원본 카드를 삭제(archived: True)하지 않고 상태만 안전하게 '재테스트 대기'로 변경 (드래그 중 카드 증발 원천 방지)
    if not _patch_status_raw(clean_page_id, STATUS_READY_FOR_QA):
        print("❌ 카드 상태 변경 실패")
        return False

    print("\n✅ [노션 인라인 피드백 자동 반영 완료!]")
    print(f"   • 카드 ID : {clean_page_id}")
    print(f"   • 상태 변경: '{STATUS_READY_FOR_QA}' 🚀")
    tester_label = "테스터"
    try:
        r_pg = requests.get(f"{NOTION_API_BASE}/pages/{clean_page_id}", headers=get_headers(), timeout=10)
        if r_pg.status_code == 200:
            pg_props = r_pg.json().get("properties", {})
            pg_title = extract_plain_text(pg_props.get(SCHEMA.title_prop_name, {}).get("title", []))
            pg_track = (pg_props.get("담당", {}).get("select") or {}).get("name", "")
            tester_label = resolve_tester_name(pg_title, pg_track) + "님"
    except Exception:
        pass
    print(f"   • {tester_label} 인라인 안내문:\n     {full_instruction_text.replace(chr(10), chr(10) + '     ')}")

    # 3단계: 남은 '발견 버그' 자동 확인 후 다음 작업 제안 (추가 토큰 0)
    remaining_bugs = query_bugs_raw()
    if remaining_bugs:
        next_bug = remaining_bugs[0]
        print("\n" + "🔔" * 24)
        print(
            f"👉 [자동 감지] 아직 대기 중인 다음 버그가 {len(remaining_bugs)}건 있습니다!"
        )
        print(f"   • 다음 버그 제목: {next_bug['title']}")
        print(f"   • 다음 버그 내용: {next_bug['body']}")
        print("   💬 이어서 이 버그도 바로 수정할까요?")
        print("🔔" * 24)
    else:
        print(f"\n🎉 현재 '{STATUS_DISCOVERED}' 컬럼의 모든 티켓 처리가 끝났습니다!")
    # [노션 순정 필터·뷰 관리 전환] 스크립트에서 완료 카드를 임의로 보관함(archived: true)으로 숨기지 않음
    return True


def trim_done_cards(keep_count: int = 4) -> int:
    return 0
    """
    [영구 폐지 — 멀린님 지시 (2026-11-18)]:
    '완료' 컬럼 카드는 테스터들에게 자체 규칙을 정해주었으므로 AI·워커가 절대 손대거나 보관(archived: true)하지 않습니다.
    """
    _ = keep_count
    return 0


def archive_done(
    page_id: str,
    memo_text: str = "",
    after_block_id: Optional[str] = None,
    step_num: Optional[str] = None,
) -> bool:
    """
    테스터(1·2귀신=해나라님, 3·4귀신=달나라님)가 메시지 작성 후 '발견된 버그'로 넘긴 카드를
    AI가 확인/반영한 뒤 해당 코멘트 바로 아래에 인라인 피드백을 기록하고 '완료' 상태로 넘기는 함수입니다.
    """
    ensure_valid_token()
    SCHEMA.detect(DATABASE_ID)

    clean_page_id = page_id.strip()

    # 1단계: 해당 코멘트/단계 바로 아래에 인라인으로 "[AI 확인 및 반영 완료]" 블록 추가
    if memo_text.strip():
        insert_inline_ai_feedback(
            clean_page_id,
            memo_text,
            header_label="↳ ✅ [AI 확인 및 반영 완료]",
            header_color="blue",
            after_block_id=after_block_id,
            step_num=step_num,
        )

    # 2단계: 카드의 상태를 '완료'로 변경
    ok = update_bug_status(clean_page_id, STATUS_DONE)
    return ok


def _patch_status_raw(page_id: str, new_status: str) -> bool:
    page_url = f"{NOTION_API_BASE}/pages/{page_id.strip()}"
    if SCHEMA.status_prop_type == "status":
        status_update = {SCHEMA.status_prop_name: {"status": {"name": new_status}}}
    else:
        status_update = {SCHEMA.status_prop_name: {"select": {"name": new_status}}}
    res = requests.patch(page_url, headers=get_headers(), json={"properties": status_update}, timeout=15)
    return res.status_code == 200


def _upload_image_to_notion_for_clone(img_url: str) -> Optional[str]:
    """노션 내부 S3 만료 이미지 URL을 다운로드하여 Notion File Upload API(/v1/file_uploads)로 영구 재업로드합니다."""
    try:
        r_dl = requests.get(img_url, timeout=20)
        if r_dl.status_code != 200:
            return None
        content_type = r_dl.headers.get("Content-Type", "image/png").split(";")[0].strip()
        if not content_type.startswith("image/"):
            content_type = "image/png"
        ext = content_type.split("/")[-1]
        filename = f"qa_screenshot.{ext}"
        r_init = requests.post(
            f"{NOTION_API_BASE}/file_uploads",
            headers=get_headers(),
            json={"filename": filename, "content_type": content_type},
            timeout=15,
        )
        if r_init.status_code != 200:
            return None
        upload_id = r_init.json().get("id")
        if not upload_id:
            return None
        send_headers = {
            "Authorization": f"Bearer {NOTION_TOKEN.strip()}",
            "Notion-Version": NOTION_VERSION,
        }
        r_send = requests.post(
            f"{NOTION_API_BASE}/file_uploads/{upload_id}/send",
            headers=send_headers,
            files={"file": (filename, r_dl.content, content_type)},
            timeout=30,
        )
        if r_send.status_code == 200:
            return upload_id
    except Exception:
        pass
    return None


def _sanitize_block_for_clone(blk: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    btype = blk.get("type")
    if not btype or btype in ("unsupported", "child_page", "child_database"):
        return None
    bdata = dict(blk.get(btype) or {})
    if btype == "image":
        if "file" in bdata:
            f_url = bdata["file"].get("url", "")
            upload_id = _upload_image_to_notion_for_clone(f_url) if f_url else None
            if upload_id:
                bdata = {
                    "type": "file_upload",
                    "file_upload": {"id": upload_id},
                    "caption": bdata.get("caption", []),
                }
            else:
                bdata = {
                    "type": "external",
                    "external": {"url": f_url},
                    "caption": bdata.get("caption", []),
                }
        elif "external" in bdata:
            bdata = {
                "type": "external",
                "external": {"url": bdata["external"].get("url", "")},
                "caption": bdata.get("caption", []),
            }
    new_blk: Dict[str, Any] = {"object": "block", "type": btype, btype: bdata}
    if blk.get("has_children"):
        try:
            r_c = requests.get(
                f"{NOTION_API_BASE}/blocks/{blk['id']}/children?page_size=100",
                headers=get_headers(),
                timeout=15,
            )
            if r_c.status_code == 200:
                c_list = []
                for cb in r_c.json().get("results", []):
                    scb = _sanitize_block_for_clone(cb)
                    if scb:
                        c_list.append(scb)
                if c_list:
                    new_blk[btype]["children"] = c_list
        except Exception:
            pass
    return new_blk


def move_card_to_column_bottom(page_id: str, target_status: str) -> bool:
    """
    노션 칸반 보드(Board View)는 수동 정렬 배열(collection_view.page_sort)을 사용하므로
    단순 PATCH /v1/pages 상태 변경만으로는 테스터가 맨 위에 끌어다 놓은 카드의 보드 순서가 바뀌지 않습니다.
    반면 POST /v1/pages로 새로 생성된 카드는 노션 보드의 page_sort 맨 끝(컬럼 맨 아래)에 100% 추가됩니다.
    따라서 기존 카드의 속성·아이콘·본문 블록(첨부 이미지 /v1/file_uploads 재업로드 포함)을 그대로 복제해
    target_status 컬럼 맨 아래에 생성한 뒤 기존 카드를 보관(archived: True) 처리합니다.
    """
    ensure_valid_token()
    SCHEMA.detect(DATABASE_ID)
    clean_id = page_id.strip()

    try:
        r_page = requests.get(f"{NOTION_API_BASE}/pages/{clean_id}", headers=get_headers(), timeout=15)
        if r_page.status_code != 200:
            return _patch_status_raw(clean_id, target_status)
        page_data = r_page.json()
        props = page_data.get("properties", {})
        new_props: Dict[str, Any] = {}

        title_items = props.get(SCHEMA.title_prop_name, {}).get("title", [])
        new_props[SCHEMA.title_prop_name] = {"title": title_items}

        if SCHEMA.status_prop_type == "status":
            new_props[SCHEMA.status_prop_name] = {"status": {"name": target_status}}
        else:
            new_props[SCHEMA.status_prop_name] = {"select": {"name": target_status}}

        title_plain = extract_plain_text(title_items)
        if "앱" in props:
            app_val = (props["앱"].get("select") or {}).get("name") or "귀신같이"
            new_props["앱"] = {"select": {"name": app_val}}
        if "우선순위" in props and props["우선순위"].get("select"):
            new_props["우선순위"] = {"select": {"name": props["우선순위"]["select"]["name"]}}
        if "담당" in props:
            raw_track = (props["담당"].get("select") or {}).get("name") or ""
            track_val = resolve_tester_name(title_plain, raw_track)
            new_props["담당"] = {"select": {"name": track_val}}
        if "담당자" in props and props["담당자"].get("people"):
            people_ids = [{"id": u["id"]} for u in props["담당자"]["people"] if isinstance(u, dict) and u.get("id")]
            if people_ids:
                new_props["담당자"] = {"people": people_ids}

        raw_blocks = _fetch_page_top_blocks(clean_id)
        cloned_blocks: List[Dict[str, Any]] = []
        for b in raw_blocks:
            sb = _sanitize_block_for_clone(b)
            if sb:
                cloned_blocks.append(sb)

        create_payload: Dict[str, Any] = {
            "parent": {"database_id": DATABASE_ID},
            "properties": new_props,
            "children": cloned_blocks[:100],
        }
        if page_data.get("icon"):
            create_payload["icon"] = page_data["icon"]

        r_create = requests.post(
            f"{NOTION_API_BASE}/pages",
            headers=get_headers(),
            json=create_payload,
            timeout=30,
        )
        if r_create.status_code != 200:
            return _patch_status_raw(clean_id, target_status)

        new_page_id = r_create.json().get("id", "")
        if len(cloned_blocks) > 100 and new_page_id:
            for i in range(100, len(cloned_blocks), 100):
                requests.patch(
                    f"{NOTION_API_BASE}/blocks/{new_page_id}/children",
                    headers=get_headers(),
                    json={"children": cloned_blocks[i : i + 100]},
                    timeout=30,
                )

        requests.patch(
            f"{NOTION_API_BASE}/pages/{clean_id}",
            headers=get_headers(),
            json={"archived": True},
            timeout=15,
        )
        print(f"📌 [맨 아래 배치 완료] 기존 카드({clean_id}) ➔ 컬럼 최하단 신규 카드({new_page_id}) 이동 완료")
        return True
    except Exception:
        return _patch_status_raw(clean_id, target_status)


def update_bug_status(page_id: str, new_status: str) -> bool:
    """카드의 상태만 원하는 단계(예: '재테스트 대기', '발견된 버그')로 변경합니다 (원본 카드 삭제/복제 없이 안전하게 상태만 패치)."""
    ensure_valid_token()
    SCHEMA.detect(DATABASE_ID)
    ok = _patch_status_raw(page_id.strip(), new_status)
    if ok:
        print(f"✅ 카드({page_id}) 상태가 '{new_status}'(으)로 변경되었습니다.")
        return True
    print(f"❌ 상태 변경 실패 ({page_id} -> {new_status})")
    return False


def create_mission(
    title: str,
    steps_text: str,
    initial_status: Optional[str] = None,
    rule_summary_text: Optional[str] = None,
    track_select_name: Optional[str] = None,
) -> Optional[str]:
    """
    [전사 강령 제16조 제5·6항 준수]
    1) 맨 첫 줄: 📌 [테스트 기준 규칙 | 기존 규칙 유지] 또는 [신규 변경 규칙] + 1~2줄 평이한 판정 기준 요약 (공허한 상투어·개발 용어 금지)
    2) 하단 체크리스트: 실제 클릭 가능한 to_do 블록 기본 상한 이하, 초반 둘러보기/완주 점검 카드는 별도 상한 적용
    3) 노션 DB '담당' 속성('해나라' 또는 '달나라') 자동 부착 (1·2귀신 🟢 -> '해나라', 3·4귀신 🟣 -> '달나라')
    """
    ensure_valid_token()
    SCHEMA.detect(DATABASE_ID)
    resolved_status = initial_status or STATUS_MISSION

    clean_title = title.strip()
    is_dalnara_role = any(tag in clean_title for tag in ("[3귀신", "[4귀신")) or (
        track_select_name and track_select_name.strip() == "달나라" and "[1귀신" not in clean_title and "[2귀신" not in clean_title
    )

    if is_dalnara_role:
        clean_title = "🟣 " + clean_title.lstrip("🎯📱🟢🟣 ")
    else:
        if not any(tag in clean_title for tag in ("[1귀신", "[2귀신", "[3귀신", "[4귀신", "[귀신창", "[귀신같이")):
            clean_title = f"🟢 [1귀신] {clean_title.lstrip('🎯📱🟢🟣 ')}"
        else:
            clean_title = "🟢 " + clean_title.lstrip("🎯📱🟢🟣 ")

    if track_select_name and track_select_name.strip() in ("해나라", "달나라"):
        resolved_track = track_select_name.strip()
    elif is_dalnara_role or clean_title.startswith("🟣"):
        resolved_track = "달나라"
    else:
        resolved_track = "해나라"

    is_logic_walkthrough = (
        any(k in clean_title for k in ("둘러보기", "완주"))
        and not any(k in clean_title for k in ("엣지", "스트레스", "고강도", "저강도"))
    )
    allowed_max_todos = MAX_QA_TODOS_LOGIC_WALKTHROUGH if is_logic_walkthrough else MAX_QA_TODOS_PER_CARD

    if SCHEMA.status_prop_type == "status":
        status_prop = {"status": {"name": resolved_status}}
    else:
        status_prop = {"select": {"name": resolved_status}}

    raw_lines = [
        ln.strip()
        for ln in steps_text.replace("\\n", "\n").splitlines()
        if ln.strip()
    ]

    summary_raw = (rule_summary_text or "").replace("\\n", "\n").strip()
    summary_lines = [ln.strip() for ln in summary_raw.splitlines() if ln.strip()]
    if summary_lines and "📌" not in summary_lines[0]:
        summary_lines[0] = f"📌 {summary_lines[0]}"

    validate_qa_card_rules(
        rule_lines=summary_lines,
        todo_count=len(raw_lines),
        context_name=f"신규 미션카드({clean_title})",
        max_todos=allowed_max_todos,
    )
    summary_body = "\n".join(summary_lines)
    is_new_policy_mission = ("신규 변경 규칙" in summary_body) or ("바뀐 정책" in summary_body) or ("변경 정책" in summary_body)
    mission_callout_emoji = "📢" if is_new_policy_mission else "📌"
    mission_callout_color = "yellow_background" if is_new_policy_mission else "blue_background"
    clean_summary_body = re.sub(r"^[📌📢]\s*", "", summary_body).strip()

    children_blocks: List[Dict[str, Any]] = [
        {
            "object": "block",
            "type": "callout",
            "callout": {
                "icon": {"type": "emoji", "emoji": mission_callout_emoji},
                "color": mission_callout_color,
                "rich_text": [
                    {
                        "type": "text",
                        "text": {"content": clean_summary_body[:1950]},
                    }
                ],
            },
        },
        {
            "object": "block",
            "type": "heading_3",
            "heading_3": {
                "rich_text": [
                    {
                        "type": "text",
                        "text": {"content": "🧪 [2. 항목별 구체적 테스트 방법 (체크리스트)]"},
                        "annotations": {"bold": True},
                    }
                ]
            },
        },
    ]

    for step_line in raw_lines:
        children_blocks.append(
            {
                "object": "block",
                "type": "to_do",
                "to_do": {
                    "rich_text": [
                        {"type": "text", "text": {"content": step_line[:1900]}}
                    ],
                    "checked": False,
                },
            }
        )

    # 하단 고정 안내 문구 폐지 (테스터는 각 항목 바로 아래에 붉은색 글씨로 인라인 코멘트 작성)

    payload = {
        "parent": {"database_id": DATABASE_ID},
        "properties": {
            SCHEMA.title_prop_name: {
                "title": [{"type": "text", "text": {"content": clean_title}}]
            },
            SCHEMA.status_prop_name: status_prop,
            "앱": {"select": {"name": "귀신같이"}},
            "담당": {"select": {"name": resolved_track}},
        },
        "children": children_blocks,
    }

    res = requests.post(
        f"{NOTION_API_BASE}/pages",
        headers=get_headers(),
        json=payload,
        timeout=15,
    )

    if res.status_code != 200:
        print(f"❌ 테스트 미션 카드 생성 실패 (HTTP {res.status_code}): {res.text}")
        return None

    new_page_id = res.json().get("id", "")
    print("\n🎯 [알바생용 노션 테스트 미션 카드 생성 완료!]")
    print(f"   • 미션 제목: {clean_title}")
    print(f"   • 담당 태그: '{resolved_track}'")
    print(f"   • 배치 컬럼: '{resolved_status}'")
    print(f"   • 카드 ID  : {new_page_id}")
    return new_page_id


def create_split_retest_card(source_page_id: str, new_title: str, guide_text: str) -> str:
    """
    긴 버그/재테스트 카드에서 통과(☑)분을 '완료'로 보내고 남은 미검증 항목만 깔끔한 새 카드로 '재테스트 대기'에 생성합니다.
    🚨 [필수 가드]: 테스터(해나라·달나라)들이 노션 보드에서 '담당(해나라/달나라)', '담당자(people)', '앱(귀신같이)' 필터로 조회할 때
    절대 누락·비가시화되지 않도록 원본 카드(source_page_id)의 담당·담당자·앱·우선순위 속성을 100% 자동 상속(및 제목 기반 추론 보강)합니다.
    """
    ensure_valid_token()
    SCHEMA.detect(DATABASE_ID)
    headers = get_headers()
    clean_title = new_title.strip()
    if not clean_title:
        raise ValueError("새 재테스트 카드 제목(new_title)이 비어 있습니다.")

    src_props: Dict[str, Any] = {}
    if source_page_id and source_page_id.strip():
        r_src = requests.get(f"{NOTION_API_BASE}/pages/{source_page_id.strip()}", headers=headers, timeout=15)
        if r_src.status_code == 200:
            src_props = r_src.json().get("properties") or {}

    raw_track = ((src_props.get("담당") or {}).get("select") or {}).get("name") or ""
    track_val = resolve_tester_name(clean_title, raw_track)
    app_val = ((src_props.get("앱") or {}).get("select") or {}).get("name") or "귀신같이"

    new_props: Dict[str, Any] = {
        SCHEMA.title_prop_name: {"title": [{"type": "text", "text": {"content": clean_title}}]},
        SCHEMA.status_prop_name: (
            {"status": {"name": STATUS_READY_FOR_QA}}
            if SCHEMA.status_prop_type == "status"
            else {"select": {"name": STATUS_READY_FOR_QA}}
        ),
        "담당": {"select": {"name": track_val}},
        "앱": {"select": {"name": app_val}},
    }
    if "우선순위" in src_props and src_props["우선순위"].get("select"):
        new_props["우선순위"] = {"select": {"name": src_props["우선순위"]["select"]["name"]}}
    if "담당자" in src_props and src_props["담당자"].get("people"):
        people_ids = [{"id": u["id"]} for u in src_props["담당자"]["people"] if isinstance(u, dict) and u.get("id")]
        if people_ids:
            new_props["담당자"] = {"people": people_ids}

    blocks = build_feedback_blocks(guide_text, header_label="🛠️ [AI 수정 완료 및 재테스트 안내]")
    res = requests.post(
        f"{NOTION_API_BASE}/pages",
        headers=headers,
        json={"parent": {"database_id": DATABASE_ID}, "properties": new_props, "children": blocks},
        timeout=20,
    )
    res.raise_for_status()
    return res.json().get("id", "")


def update_todo_block_text(block_id: str, new_text: str, checked: bool = False) -> bool:
    """개별 to_do 블록의 텍스트를 업데이트하며, 기체크(checked=True) 여부를 보존합니다."""
    ensure_valid_token()
    url = f"{NOTION_API_BASE}/blocks/{block_id.strip()}"
    payload = {
        "to_do": {
            "rich_text": [{"type": "text", "text": {"content": new_text.strip()[:1900]}}],
            "checked": bool(checked),
        }
    }
    res = requests.patch(url, headers=get_headers(), json=payload, timeout=15)
    return res.status_code == 200


def update_page_title(page_id: str, new_title: str) -> bool:
    """노션 카드(Page)의 제목을 업데이트합니다."""
    ensure_valid_token()
    SCHEMA.detect(DATABASE_ID)
    url = f"{NOTION_API_BASE}/pages/{page_id.strip()}"
    payload = {
        "properties": {
            SCHEMA.title_prop_name: {
                "title": [{"type": "text", "text": {"content": new_title.strip()}}]
            }
        }
    }
    res = requests.patch(url, headers=get_headers(), json=payload, timeout=15)
    return res.status_code == 200


# =====================================================================
# 5. 무토큰 백그라운드 감시 모드: watch_bugs(interval_sec)
#    (평상시 AI 토큰 소모 0원 -> 새 버그 등록 시에만 즉시 종료하며 에이전트 호출)
# =====================================================================
def watch_bugs(interval_sec: int = 15) -> None:
    """
    파이썬이 혼자 노션 API만 무료로 폴링하다가,
    '발견된 버그' 컬럼에 새로운 카드가 올라오는 순간 즉시 출력하고 종료하여
    AI 에이전트가 자동으로 깨어나 "새 버그 수정할까요?"라고 물어보게 합니다.
    """
    ensure_valid_token()
    SCHEMA.detect(DATABASE_ID)

    print(
        f"👀 [무토큰 파이썬 감시병 가동] {interval_sec}초 간격으로 노션 '{STATUS_DISCOVERED}' 컬럼을 감시합니다 (평상시 AI 토큰 소모 0)..."
    )
    seen_ids: Set[str] = set()

    while True:
        try:
            bugs = query_bugs_raw()
            new_bugs = [b for b in bugs if b["page_id"] not in seen_ids]
            if new_bugs:
                print("\n" + "🚨" * 24)
                print(
                    f"🔔 [새 버그 자동 감지!] 노션 보드에 '{STATUS_DISCOVERED}' {len(new_bugs)}건이 확인되었습니다!"
                )
                for idx, b in enumerate(new_bugs, start=1):
                    print(f"\n[{idx}] 📌 제목: {b['title']}")
                    print(f"    🆔 카드 ID: {b['page_id']}")
                    print(f"    📝 내용: {b['body']}")
                print("\n💬 멀린님, 방금 감지된 위 버그를 바로 수정할까요?")
                print("🚨" * 24)
                return
        except KeyboardInterrupt:
            print("\n👋 감시 모드를 종료합니다.")
            return
        except Exception as e:
            print(f"⚠️ 일시적 네트워크 재시도 대기 중: {e}")

        time.sleep(interval_sec)


# =====================================================================
# 6. 터미널 인터랙션 CLI 루프
# =====================================================================
def resolve_target_bug(
    user_key: str, current_bugs: List[Dict[str, str]]
) -> Tuple[Optional[str], Optional[str]]:
    key = user_key.strip()
    if not key:
        return None, None

    for bug in current_bugs:
        if bug["index"] == key:
            return bug["page_id"], bug["title"]

    normalized_key = key.replace("-", "").lower()
    for bug in current_bugs:
        norm_id = bug["page_id"].replace("-", "").lower()
        if norm_id == normalized_key or norm_id.startswith(normalized_key):
            return bug["page_id"], bug["title"]

    if len(normalized_key) >= 32:
        return key, "(직접 입력된 카드)"

    return None, None


def run_cli() -> None:
    print("\n" + "━" * 72)
    print("🤖 Ghosti × Notion 무인 QA 파이프라인 CLI 가동")
    print(f"   • 연동 Database ID: {DATABASE_ID}")
    print("━" * 72)

    current_bugs = fetch_bugs()

    while True:
        print("\n[명령어 안내]")
        print(f"  • r 또는 Enter : '{STATUS_DISCOVERED}' 목록 새로고침 (fetch_bugs)")
        print(f"  • c [번호/ID]  : 수정 완료 처리 -> '{STATUS_READY_FOR_QA}' 변경 + 쉬운 재테스트 안내 추가")
        print("  • w            : 무토큰 실시간 감시 모드 켜기 (새 버그 등록 시 즉시 알림)")
        print("  • q            : 종료")

        cmd_raw = input("\n👉 명령 입력: ").strip()
        if not cmd_raw or cmd_raw.lower() == "r":
            current_bugs = fetch_bugs()
            continue

        if cmd_raw.lower() in ("q", "quit", "exit"):
            print("👋 Ghosti 노션 QA CLI를 종료합니다.")
            break

        if cmd_raw.lower() in ("w", "watch"):
            watch_bugs(15)
            current_bugs = fetch_bugs()
            continue

        parts = cmd_raw.split(maxsplit=1)
        action = parts[0].lower()
        target_arg = parts[1].strip() if len(parts) > 1 else ""

        if action in ("c", "complete", "done"):
            if not target_arg:
                target_arg = input("   🔢 완료 처리할 카드의 [목록 번호] 또는 [카드 ID] 입력: ").strip()

            page_id, title = resolve_target_bug(target_arg, current_bugs)
            if not page_id:
                print("   ⚠️ 해당하는 카드를 찾지 못했습니다.")
                continue

            print(f"\n   🎯 선택된 카드: {title} ({page_id})")
            print(f"   💬 {resolve_tester_name(title)}님에게 전달할 쉬운 [재테스트 안내문]을 입력하세요.")
            print("      (여러 줄 입력 가능 — 입력을 마치려면 빈 줄에서 Enter)")

            guide_lines: List[str] = []
            while True:
                line = input("      > ")
                if not line.strip() and guide_lines:
                    break
                if line.strip():
                    guide_lines.append(line)

            guide_text = "\n".join(guide_lines).strip()
            if not guide_text:
                print("   ⚠️ 안내문이 비어 있어 취소되었습니다.")
                continue

            if complete_bug(page_id, guide_text):
                current_bugs = fetch_bugs()

        else:
            page_id, title = resolve_target_bug(cmd_raw, current_bugs)
            if page_id:
                print(f"\n   🎯 선택된 카드: {title} ({page_id})")
                guide_text = input("   💬 쉬운 재테스트 안내문 입력 (1줄): ").strip()
                if guide_text:
                    if complete_bug(page_id, guide_text):
                        current_bugs = fetch_bugs()
            else:
                print("   ❓ 알 수 없는 명령어입니다. ('r', 'c 1', 'w', 'q' 중 입력)")


if __name__ == "__main__":
    if len(sys.argv) >= 2:
        subcmd = sys.argv[1].lower()
        if subcmd == "fetch":
            fetch_bugs()
            sys.exit(0)
        elif subcmd == "watch":
            interval = int(sys.argv[2]) if len(sys.argv) >= 3 else 15
            watch_bugs(interval)
            sys.exit(0)
        elif subcmd == "status" and len(sys.argv) >= 4:
            update_bug_status(sys.argv[2], sys.argv[3])
            sys.exit(0)
        elif subcmd in ("trim-done", "trim") and len(sys.argv) >= 2:
            print("🚫 [영구 비활성화] 완료 카드는 테스터 자체 관리 규칙에 따라 스크립트에서 절대 건드리지 않습니다.")
            sys.exit(0)
        elif subcmd == "done" and len(sys.argv) >= 3:
            target_id = sys.argv[2]
            memo = " ".join(sys.argv[3:]) if len(sys.argv) >= 4 else "확인 및 완료 처리"
            ok = archive_done(target_id, memo)
            sys.exit(0 if ok else 1)
        elif subcmd == "complete" and len(sys.argv) >= 4:
            target_id = sys.argv[2]
            guide = " ".join(sys.argv[3:])
            ok = complete_bug(target_id, guide)
            sys.exit(0 if ok else 1)
        elif subcmd == "mission" and len(sys.argv) >= 4:
            mission_title = sys.argv[2]
            if len(sys.argv) >= 5 and (
                "📌" in sys.argv[3]
                or "기존 규칙 유지" in sys.argv[3]
                or "신규 변경 규칙" in sys.argv[3]
            ):
                mission_rule = sys.argv[3]
                mission_steps = " ".join(sys.argv[4:])
                created_id = create_mission(
                    mission_title, mission_steps, rule_summary_text=mission_rule
                )
            else:
                mission_steps = " ".join(sys.argv[3:])
                created_id = create_mission(mission_title, mission_steps)
            sys.exit(0 if created_id else 1)

    run_cli()
