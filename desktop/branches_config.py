"""
Bon Lavazza - Authoritative Website Branches & Immutable Company Identity Registry
Reads canonical branch definitions directly from the storefront catalog (catalog.json / bon_lavazza_data.json)
so every Branch Desktop executable stays 100% synced with the website.
"""

import os
import sys
import json
from typing import Dict, Any, List, Optional

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DESKTOP_DIR = os.path.dirname(os.path.abspath(__file__))
CATALOG_PATH = os.path.join(BASE_DIR, "catalog.json")

# Immutable Brand & System Owner Constants (Never editable in Branch Settings!)
COMPANY_IDENTITY: Dict[str, str] = {
    "store_name": "بن لفازا - LAVAZZA",
    "receipt_header": "بن لفازا - ملوك القهوة والتوليفات الفاخرة",
    "phone_orders": "01018215013",
    "phone_wholesale": "01012706862",
    "tax_number": "489-321-705",
    "commercial_reg": "184920",
    "company_name": "شركة ماجيكو كود - Elmajiku Code",
    "company_website": "https://elmajiku-code.gt.tc/",
    "developer_name": "م. يوسف محمود",
    "developer_phone": "01038760075",
}

DEFAULT_PORT_MAP = {
    "ring-road-1": 8081,
    "ring-road-2": 8082,
    "kayman": 8083,
    "damo": 8084,
}

DEFAULT_SHORT_NAMES = {
    "ring-road-1": "الدائري (ابشواي)",
    "ring-road-2": "الدائري (كريستال)",
    "kayman": "الكيمان",
    "damo": "دمو",
}

FALLBACK_BRANCHES: List[Dict[str, Any]] = [
    {
        "id": "ring-road-1",
        "num": "01",
        "short_name": "الدائري (ابشواي)",
        "name": "فرع الدائري (دخلة ابشواي)",
        "address": "الطريق الدائري - دخلة ابشواي السياحي - الفيوم",
        "phone": "01012706862",
        "hours": "7:00 ص - 2:00 ص",
        "desktop_port": 8081,
    },
    {
        "id": "ring-road-2",
        "num": "02",
        "short_name": "الدائري (كريستال)",
        "name": "فرع الدائري (كريستال بلاس)",
        "address": "الطريق الدائري - قبل قاعة كريستال بلاس - الفيوم",
        "phone": "01018215013",
        "hours": "7:00 ص - 2:00 ص",
        "desktop_port": 8082,
    },
    {
        "id": "kayman",
        "num": "03",
        "short_name": "الكيمان",
        "name": "فرع الكيمان (شارع المدارس)",
        "address": "الكيمان - أمام موقف سنهور - الفيوم",
        "phone": "01012706862",
        "hours": "6:30 ص - 2:00 ص",
        "desktop_port": 8083,
    },
    {
        "id": "damo",
        "num": "04",
        "short_name": "دمو",
        "name": "فرع دمو (أمام البريد)",
        "address": "دمو - أمام البريد مباشرة - الفيوم",
        "phone": "01018215013",
        "hours": "7:00 ص - 1:30 ص",
        "desktop_port": 8084,
    },
]


def load_website_branches() -> List[Dict[str, Any]]:
    """Load the official 4 branches directly from website catalog.json with resilient normalization."""
    if not os.path.exists(CATALOG_PATH):
        return list(FALLBACK_BRANCHES)

    try:
        with open(CATALOG_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        raw_branches = data.get("branches")
        if not isinstance(raw_branches, list) or not raw_branches:
            return list(FALLBACK_BRANCHES)

        normalized: List[Dict[str, Any]] = []
        code_by_num = {"01": "ring-road-1", "02": "ring-road-2", "03": "kayman", "04": "damo"}
        for b in raw_branches:
            num = str(b.get("num", "01"))
            code = str(b.get("code") or code_by_num.get(num) or "ring-road-1")
            normalized.append({
                "id": code,
                "num": num,
                "short_name": DEFAULT_SHORT_NAMES.get(code, b.get("name", code)),
                "name": str(b.get("name", "")).strip(),
                "address": str(b.get("location") or b.get("address") or "").strip(),
                "phone": str(b.get("phone") or "01012706862").strip(),
                "hours": str(b.get("hours") or "7:00 ص - 2:00 ص").strip(),
                "desktop_port": int(b.get("desktopPort") or DEFAULT_PORT_MAP.get(code, 8080)),
            })
        return normalized
    except Exception as err:
        print(f"[BranchConfig] Warning reading catalog.json branches: {err}")
        return list(FALLBACK_BRANCHES)


def resolve_branch_id(raw_id: Optional[str], branch_name: str = "") -> str:
    """Resolve branch ID cleanly from slug, numeric ID, or Arabic branch name."""
    branches = load_website_branches()
    valid_ids = {b["id"] for b in branches}
    if raw_id and str(raw_id).strip() in valid_ids:
        return str(raw_id).strip()

    bn = f"{raw_id or ''} {branch_name or ''}".strip()
    if "ابشواي" in bn or bn.strip() in ("1", "01"):
        return "ring-road-1"
    if "كريستال" in bn or "المسلة" in bn or bn.strip() in ("2", "02"):
        return "ring-road-2"
    if "كيمان" in bn or "الكيمان" in bn or bn.strip() in ("3", "03"):
        return "kayman"
    if "دمو" in bn or bn.strip() in ("4", "04"):
        return "damo"
    return branches[0]["id"] if branches else "ring-road-1"


def get_active_branch_id() -> str:
    """Determine active branch ID from CLI flag (--branch <id>) or LAVAZZA_BRANCH_ID env."""
    for i, arg in enumerate(sys.argv):
        if arg == "--branch" and i + 1 < len(sys.argv):
            return resolve_branch_id(sys.argv[i + 1])
        if arg.startswith("--branch="):
            return resolve_branch_id(arg.split("=", 1)[1])

    env_val = os.environ.get("LAVAZZA_BRANCH_ID")
    if env_val:
        return resolve_branch_id(env_val)

    return "ring-road-1"


def get_branch_profile(branch_id: Optional[str] = None) -> Dict[str, Any]:
    """Return full runtime config and isolated DB path for a specific branch."""
    branches = load_website_branches()
    target_id = resolve_branch_id(branch_id or get_active_branch_id())
    matched = next((b for b in branches if b["id"] == target_id), branches[0])

    branch_dir = os.path.join(DESKTOP_DIR, "branches", matched["id"])
    os.makedirs(branch_dir, exist_ok=True)
    db_path = os.path.join(branch_dir, "lavazza_pos.db")
    profile_dir = os.path.join(branch_dir, "qt_profile")
    os.makedirs(profile_dir, exist_ok=True)

    return {
        **matched,
        "branch_dir": branch_dir,
        "db_path": db_path,
        "qt_profile_dir": profile_dir,
    }
