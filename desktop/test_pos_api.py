"""
End-to-end Test Suite for Bon Lavazza POS API & Workflows
"""

import sys
import os
import tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

if sys.stdout.encoding != "utf-8":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from fastapi.testclient import TestClient
import api
import branches_config
import database


def run_tests():
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_db = os.path.join(tmpdir, "test_branch.db")
        database.set_active_branch("ring-road-1")
        database.DB_PATH = tmp_db
        database.BRANCH_PROFILE["db_path"] = tmp_db
        database.init_database()

        with TestClient(api.app) as client:
            print("1. Testing Authentication, Quick Users & RBAC...")
            qu = client.get("/api/auth/quick-users")
            assert qu.status_code == 200
            assert qu.json()["branch"]["id"] == "ring-road-1"

            login_cashier = client.post("/api/auth/login", json={"username": "cashier", "password": "1234"})
            assert login_cashier.status_code == 200, login_cashier.text
            cashier_token = login_cashier.json()["token"]
            cashier_headers = {"Authorization": f"Bearer {cashier_token}"}

            login_mgr = client.post("/api/auth/login", json={"username": "manager", "password": "lavazza@mgr2026"})
            assert login_mgr.status_code == 200, login_mgr.text
            mgr_token = login_mgr.json()["token"]
            mgr_headers = {"Authorization": f"Bearer {mgr_token}"}

            me_res = client.get("/api/auth/me", headers=mgr_headers)
            assert me_res.status_code == 200 and me_res.json()["user"]["role"] == "manager"

            # Cashier MUST be blocked (403) from settings and audit logs
            blocked_set = client.post("/api/settings", json={"vat_rate": "5"}, headers=cashier_headers)
            assert blocked_set.status_code == 403, f"Expected 403 for cashier settings, got {blocked_set.status_code}"
            blocked_audit = client.get("/api/audit-logs", headers=cashier_headers)
            assert blocked_audit.status_code == 403

            # Manager can update operational settings, but CANNOT overwrite immutable company identity
            mgr_set = client.post(
                "/api/settings",
                json={"vat_rate": "14", "company_name": "HACKED_CO", "store_name": "FAKE STORE"},
                headers=mgr_headers
            )
            assert mgr_set.status_code == 200
            effective = client.get("/api/settings").json()["settings"]
            assert effective["vat_rate"] == "14"
            assert effective["company_name"] == branches_config.COMPANY_IDENTITY["company_name"]
            assert effective["store_name"] == branches_config.COMPANY_IDENTITY["store_name"]
            print("   ✓ Auth, RBAC (403 cashier / 200 manager) & Immutable Company Constants verified!")

            print("2. Testing /api/status & /api/catalog...")
            status_data = client.get("/api/status").json()
            assert status_data["status"] == "online"
            assert status_data["branch"]["id"] == "ring-road-1"
            cat_data = client.get("/api/catalog").json()
            assert len(cat_data["categories"]) >= 10
            assert len(cat_data["products"]) >= 150
            print(f"   ✓ Catalog & Branch Status OK ({len(cat_data['products'])} products)")

            print("3. Testing Takeaway Order, Cancel & Manager PIN...")
            takeaway_payload = {
                "order_type": "takeaway",
                "subtotal": 120.0,
                "discount": 10.0,
                "delivery_fee": 0.0,
                "tax": 0.0,
                "grand_total": 110.0,
                "paid_cash": 150.0,
                "paid_card": 0.0,
                "paid_wallet": 0.0,
                "change_due": 40.0,
                "payment_method": "cash",
                "notes": "قهوة مظبوط",
                "items": [{
                    "product_id": "lavazza-espresso",
                    "product_name": "لفازا اسبريسو ايطالي",
                    "unit_price": 450.0,
                    "quantity": 0.25,
                    "subtotal": 112.5,
                    "weight": "quarter",
                    "weight_label": "ربع كيلو (250 جم)",
                    "grind": "تركي ناعم (مع وش)",
                    "seasoning": "محوج حبهان وسط",
                    "modifiers": "",
                    "notes": ""
                }]
            }
            ord_res = client.post("/api/orders", json=takeaway_payload, headers=cashier_headers).json()
            assert ord_res["status"] == "success"
            ord_id = ord_res["order"]["id"]

            pin_ok = client.post("/api/auth/verify-manager-pin", json={"pin": "1010"})
            assert pin_ok.status_code == 200 and pin_ok.json()["status"] == "authorized"
            pin_bad = client.post("/api/auth/verify-manager-pin", json={"pin": "0000"})
            assert pin_bad.status_code == 403

            cancel_res = client.post(f"/api/orders/{ord_id}/cancel", json={"reason": "اختبار مرتجع"}, headers=cashier_headers)
            assert cancel_res.status_code == 200

            print("4. Testing Dine-In Table & Table Transfer...")
            dine_payload = {
                "order_type": "dine_in",
                "table_id": "T-01",
                "subtotal": 60.0,
                "grand_total": 60.0,
                "payment_method": "cash",
                "items": [{"product_id": "item-1", "product_name": "قهوة تركي دبل", "unit_price": 30.0, "quantity": 2, "subtotal": 60.0}]
            }
            assert client.post("/api/orders", json=dine_payload, headers=cashier_headers).status_code == 200
            assert client.post("/api/tables/transfer", json={"from_table_id": "T-01", "to_table_id": "T-02"}).status_code == 200
            tables = {t["id"]: t for t in client.get("/api/tables").json()["tables"]}
            assert tables["T-01"]["status"] == "available" and tables["T-02"]["status"] == "occupied"

            print("5. Testing Safe Drop, Shift Expense & Audit Log Verification...")
            assert client.post("/api/shift/expense", json={"type": "expense", "title": "شراء نعناع", "amount": 45.0}, headers=cashier_headers).status_code == 200
            assert client.post("/api/shift/expense", json={"type": "safe_drop", "title": "توريد خزنة مسائي", "amount": 200.0}, headers=mgr_headers).status_code == 200
            shift_cur = client.get("/api/shift/current").json()["shift"]
            assert shift_cur["total_expenses"] >= 245.0

            audit_logs = client.get("/api/audit-logs", headers=mgr_headers).json()["logs"]
            actions = {l["action"] for l in audit_logs}
            assert "CANCEL_ORDER" in actions
            assert "SHIFT_SAFE_DROP" in actions
            assert "UPDATE_SETTINGS" in actions
            print("   ✓ Audit Logs recorded Cancel Order, Safe Drop & Settings changes!")

        print("\n==========================================")
        print(" 🎉 ALL MULTI-BRANCH POS API TESTS PASSED! 🎉")
        print("==========================================")


if __name__ == "__main__":
    run_tests()
