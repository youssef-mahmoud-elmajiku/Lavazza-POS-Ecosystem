"""
Bon Lavazza POS - Real-Time Bi-Directional Multi-Branch Sync Engine
1. Inbound SSE Stream + Resilient Polling from Central Web Hub & data/orders.json (scoped to THIS branch_id!)
2. Outbound Offline-First Outbox Queue (guarantees zero lost sales, cash IN/OUT, shifts, or audit logs!)
3. Real-Time Heartbeats so the Manager Web Portal sees online/offline status & live drawer balance per branch.
"""

import os
import json
import time
import threading
import datetime
import urllib.request
import urllib.parse
import urllib.error
from typing import Callable, List, Dict, Any, Optional

import branches_config
import database

BASE_DIR = branches_config.BASE_DIR
ORDERS_JSON_PATH = os.path.join(BASE_DIR, "data", "orders.json")


def _utc_iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


class WebSyncWorker:
    def __init__(self, broadcast_callback: Optional[Callable[[Dict[str, Any]], None]] = None):
        self.broadcast_callback = broadcast_callback
        self.running = False
        self._main_thread: Optional[threading.Thread] = None
        self._sse_thread: Optional[threading.Thread] = None
        self._last_mtime = 0.0
        self._last_hub_poll = 0.0
        self._last_heartbeat = 0.0
        self._flush_event = threading.Event()
        self._file_lock = threading.Lock()
        self.hub_status: Dict[str, Any] = {
            "enabled": True,
            "url": "http://127.0.0.1:3000",
            "branch_id": database.ACTIVE_BRANCH_ID,
            "branch_name": database.BRANCH_PROFILE["name"],
            "state": "idle",  # idle | connected | unreachable | blocked_antibot | auth_error
            "sse_active": False,
            "pending_outbox": 0,
            "message": "جاري الاتصال بالمركز الرئيسي للمنظومة...",
            "last_checked": None,
            "last_synced_count": 0,
        }

    def start(self):
        if self.running:
            return
        self.running = True
        self.hub_status["branch_id"] = database.ACTIVE_BRANCH_ID
        self.hub_status["branch_name"] = database.BRANCH_PROFILE["name"]

        self._main_thread = threading.Thread(target=self._run_loop, daemon=True, name=f"HubSync-{database.ACTIVE_BRANCH_ID}")
        self._sse_thread = threading.Thread(target=self._run_sse_listener, daemon=True, name=f"HubSSE-{database.ACTIVE_BRANCH_ID}")
        self._main_thread.start()
        self._sse_thread.start()
        print(f"[HubSync:{database.ACTIVE_BRANCH_ID}] Real-time sync + SSE listener + Offline Outbox started.")

    def stop(self):
        self.running = False
        self._flush_event.set()

    def trigger_flush(self):
        """Wake up background sync worker immediately after checkout/expense/shift action."""
        self._flush_event.set()

    def _get_sync_settings(self) -> Dict[str, str]:
        conn = database.get_db()
        try:
            c = conn.cursor()
            c.execute("""
                SELECT key, value FROM settings
                WHERE key IN ('web_sync_enabled', 'central_hub_url', 'hub_sync_key')
            """)
            return {r["key"]: r["value"] for r in c.fetchall()}
        finally:
            conn.close()

    def _http_json(self, url: str, method: str = "GET", payload: Optional[dict] = None, headers: Optional[dict] = None) -> Dict[str, Any]:
        req_headers = {
            "Accept": "application/json",
            "User-Agent": f"ElmajikuCode-LavazzaPOS/{database.ACTIVE_BRANCH_ID}",
        }
        if headers:
            req_headers.update(headers)
        data_bytes = None
        if payload is not None:
            data_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            req_headers["Content-Type"] = "application/json"

        req = urllib.request.Request(url, data=data_bytes, headers=req_headers, method=method)
        with urllib.request.urlopen(req, timeout=6) as resp:
            raw = resp.read().decode("utf-8", errors="replace").strip()
            if not raw.startswith("{") and not raw.startswith("["):
                if "aes.js" in raw or "slowAES" in raw or "<html" in raw.lower():
                    return {"_blocked_antibot": True}
                return {"_invalid_json": True}
            return json.loads(raw)

    def _run_sse_listener(self):
        """Persistent SSE stream from Central Web Hub for instant (<100ms) web order arrival."""
        while self.running:
            cfg = self._get_sync_settings()
            base_url = (cfg.get("central_hub_url") or "http://127.0.0.1:3000").strip().rstrip("/")
            hub_key = (cfg.get("hub_sync_key") or "LVZ-HUB-SYNC-2026-SECURE").strip()

            if cfg.get("web_sync_enabled", "1") != "1" or not base_url.startswith("http"):
                self.hub_status["sse_active"] = False
                time.sleep(3)
                continue

            stream_url = (
                f"{base_url}/api/hub/stream"
                f"?branchId={urllib.parse.quote(database.ACTIVE_BRANCH_ID)}"
                f"&hub_key={urllib.parse.quote(hub_key)}"
            )
            try:
                req = urllib.request.Request(stream_url, headers={
                    "Accept": "text/event-stream",
                    "User-Agent": f"ElmajikuCode-LavazzaPOS/{database.ACTIVE_BRANCH_ID}",
                })
                with urllib.request.urlopen(req, timeout=45) as resp:
                    ctype = resp.headers.get("Content-Type", "")
                    if "text/event-stream" not in ctype.lower():
                        self.hub_status["sse_active"] = False
                        time.sleep(8)
                        continue

                    self.hub_status["sse_active"] = True
                    cur_event = None
                    cur_data_lines: List[str] = []

                    while self.running:
                        raw_line = resp.readline()
                        if not raw_line:
                            break
                        line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
                        if line == "":
                            if cur_data_lines and cur_event:
                                payload_str = "\n".join(cur_data_lines)
                                try:
                                    parsed = json.loads(payload_str)
                                    if cur_event == "new_web_order":
                                        self._import_orders_list([parsed], source_label="sse")
                                    elif cur_event == "web_order_updated" and self.broadcast_callback:
                                        self.broadcast_callback({"event": "web_order_updated", "order": parsed})
                                except Exception:
                                    pass
                            cur_event = None
                            cur_data_lines = []
                        elif line.startswith(":"):
                            continue
                        elif line.startswith("event:"):
                            cur_event = line[6:].strip()
                        elif line.startswith("data:"):
                            cur_data_lines.append(line[5:].strip())
            except Exception:
                self.hub_status["sse_active"] = False
                time.sleep(3)

    def _run_loop(self):
        # Initial startup pass
        self.scan_and_sync()
        self.poll_hub_orders()
        self.flush_outbox_and_heartbeat()

        while self.running:
            try:
                # Wait up to 0.9s or wake immediately when triggered
                self._flush_event.wait(timeout=0.9)
                triggered = self._flush_event.is_set()
                self._flush_event.clear()

                # 1. Watch local orders.json for instant offline-cohost updates
                if os.path.exists(ORDERS_JSON_PATH):
                    mtime = os.path.getmtime(ORDERS_JSON_PATH)
                    if mtime != self._last_mtime:
                        self._last_mtime = mtime
                        self.scan_and_sync()

                now = time.time()
                # 2. Flush outbox whenever triggered or every 4s
                if triggered or (now - self._last_heartbeat >= 4.0):
                    self._last_heartbeat = now
                    self.flush_outbox_and_heartbeat()

                # 3. Backup poll from Central Hub every 4s
                if now - self._last_hub_poll >= 4.0:
                    self._last_hub_poll = now
                    self.poll_hub_orders()
            except Exception as e:
                print(f"[HubSync:{database.ACTIVE_BRANCH_ID}] Loop error: {e}")
                time.sleep(2)

    def _order_belongs_to_branch(self, wo: Dict[str, Any]) -> bool:
        cust = wo.get("customer", {}) or {}
        raw_bid = cust.get("branchId") or wo.get("branchId")
        raw_bname = cust.get("branchName") or wo.get("branchName") or ""
        resolved = branches_config.resolve_branch_id(raw_bid, raw_bname)
        return resolved == database.ACTIVE_BRANCH_ID

    def _import_orders_list(self, web_orders: List[Dict[str, Any]], source_label: str = "local") -> List[Dict[str, Any]]:
        if not isinstance(web_orders, list) or not web_orders:
            return []

        conn = database.get_db()
        cursor = conn.cursor()
        new_imported_orders: List[Dict[str, Any]] = []

        try:
            cursor.execute("""
                SELECT id, shift_number, cashier_name, branch_name
                FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1
            """)
            shift = cursor.fetchone()
            shift_id = shift["id"] if shift else 1
            cashier_name = shift["cashier_name"] if shift else f"كاشير {database.BRANCH_PROFILE['short_name']}"
            branch_name = database.BRANCH_PROFILE["name"]

            for wo in web_orders:
                wo_id = wo.get("id")
                if not wo_id:
                    continue

                # Branch Filter: ONLY process orders routed to THIS branch desktop!
                if not self._order_belongs_to_branch(wo):
                    continue

                cursor.execute("SELECT id, status FROM orders WHERE web_order_id = ? OR id = ?", (wo_id, wo_id))
                existing = cursor.fetchone()
                if existing:
                    continue

                raw_status = str(wo.get("status", "pending")).strip().lower()
                if raw_status in ("pending", "pending_web"):
                    local_status = "pending_web"
                elif raw_status in ("preparing", "ready", "delivering", "completed", "cancelled"):
                    local_status = raw_status
                else:
                    local_status = "pending_web"

                cursor.execute("BEGIN IMMEDIATE")
                cursor.execute("SELECT COALESCE(MAX(check_number), 100) FROM orders WHERE shift_id = ?", (shift_id,))
                next_check = cursor.fetchone()[0] + 1

                cust = wo.get("customer", {}) or {}
                cust_name = str(cust.get("name", "عميل موقع")).strip()
                cust_phone = str(cust.get("phone", "")).strip()
                cust_addr = str(cust.get("address", "")).strip()
                cust_notes = str(cust.get("notes", "")).strip()
                order_branch = branch_name

                pricing = wo.get("pricing", {}) or {}
                subtotal = float(pricing.get("subtotal", 0.0) or 0.0)
                delivery_fee = float(pricing.get("deliveryFee", 15.0) or 0.0)
                grand_total = float(pricing.get("grandTotal", subtotal + delivery_fee) or 0.0)

                items = wo.get("items", []) or []

                cursor.execute("""
                    INSERT INTO orders (
                        id, check_number, order_type, status, table_id,
                        customer_name, customer_phone, customer_address,
                        shift_id, cashier_name, branch_id, branch_name,
                        subtotal, discount, delivery_fee, tax, grand_total,
                        paid_cash, paid_card, paid_wallet, change_due,
                        payment_method, notes, items_count,
                        is_web_order, web_order_id, shift_recorded,
                        created_at, updated_at
                    ) VALUES (
                        ?, ?, 'delivery', ?, NULL,
                        ?, ?, ?,
                        ?, ?, ?, ?,
                        ?, 0.0, ?, 0.0, ?,
                        0.0, 0.0, 0.0, 0.0,
                        'cash', ?, ?,
                        1, ?, ?,
                        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                    )
                """, (
                    wo_id, next_check, local_status,
                    cust_name, cust_phone, cust_addr,
                    shift_id, cashier_name, database.ACTIVE_BRANCH_ID, order_branch,
                    subtotal, delivery_fee, grand_total,
                    cust_notes, len(items),
                    wo_id, 1 if local_status == "completed" else 0
                ))

                norm_items = []
                for it in items:
                    it_id = str(it.get("id", "prod"))
                    it_name = str(it.get("product_name") or it.get("name") or "صنف")
                    u_price = float(it.get("unit_price", it.get("unitPrice", 0.0)) or 0.0)
                    qty = float(it.get("quantity", 1) or 1)
                    it_sub = float(it.get("subtotal", u_price * qty) or (u_price * qty))
                    w_val = str(it.get("weight", ""))
                    w_label = str(it.get("weight_label") or it.get("weightLabel") or "")
                    grind = str(it.get("grind", ""))
                    seasoning = str(it.get("seasoning", ""))

                    cursor.execute("""
                        INSERT INTO order_items (
                            order_id, product_id, product_name, unit_price, quantity,
                            subtotal, weight, weight_label, grind, seasoning, modifiers, notes
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '')
                    """, (
                        wo_id, it_id, it_name, u_price, qty,
                        it_sub, w_val, w_label, grind, seasoning
                    ))

                    norm_items.append({
                        "product_id": it_id,
                        "product_name": it_name,
                        "name": it_name,
                        "unit_price": u_price,
                        "unitPrice": u_price,
                        "quantity": qty,
                        "subtotal": it_sub,
                        "weight": w_val,
                        "weight_label": w_label,
                        "weightLabel": w_label,
                        "grind": grind,
                        "seasoning": seasoning
                    })

                if cust_phone:
                    cursor.execute("""
                        INSERT INTO customers (phone, name, address, notes, orders_count)
                        VALUES (?, ?, ?, ?, 1)
                        ON CONFLICT(phone) DO UPDATE SET
                            name = excluded.name,
                            address = excluded.address,
                            notes = excluded.notes,
                            orders_count = customers.orders_count + 1,
                            updated_at = CURRENT_TIMESTAMP
                    """, (cust_phone, cust_name, cust_addr, cust_notes))

                cursor.execute("COMMIT")

                if local_status == "pending_web":
                    order_dict = {
                        "id": wo_id,
                        "check_number": next_check,
                        "order_type": "delivery",
                        "status": "pending_web",
                        "customer_name": cust_name,
                        "customer_phone": cust_phone,
                        "customer_address": cust_addr,
                        "branch_id": database.ACTIVE_BRANCH_ID,
                        "branch_name": order_branch,
                        "subtotal": subtotal,
                        "delivery_fee": delivery_fee,
                        "grand_total": grand_total,
                        "payment_method": "cash",
                        "notes": cust_notes,
                        "is_web_order": 1,
                        "web_order_id": wo_id,
                        "items": norm_items,
                        "created_at": datetime.datetime.now().strftime("%Y-%m-%d %I:%M:%S %p")
                    }
                    new_imported_orders.append(order_dict)

                print(f"[HubSync:{database.ACTIVE_BRANCH_ID}:{source_label}] Imported web order {wo_id} (#{next_check}) -> {cust_name}")

        except Exception as e:
            try:
                cursor.execute("ROLLBACK")
            except Exception:
                pass
            print(f"[HubSync:{database.ACTIVE_BRANCH_ID}] DB import error: {e}")
        finally:
            conn.close()

        if new_imported_orders and self.broadcast_callback:
            for no in new_imported_orders:
                self.broadcast_callback({
                    "event": "new_web_order",
                    "order": no,
                    "timestamp": time.time()
                })

        return new_imported_orders

    def scan_and_sync(self):
        """Read local data/orders.json and import orders routed to this branch."""
        if not os.path.exists(ORDERS_JSON_PATH):
            return
        with self._file_lock:
            try:
                with open(ORDERS_JSON_PATH, "r", encoding="utf-8") as f:
                    web_orders = json.load(f)
            except Exception:
                return
        self._import_orders_list(web_orders, source_label="file")

    def poll_hub_orders(self) -> Dict[str, Any]:
        """Fetch pending web orders specifically for THIS branch from Central Web Hub."""
        cfg = self._get_sync_settings()
        base_url = (cfg.get("central_hub_url") or "http://127.0.0.1:3000").strip().rstrip("/")
        hub_key = (cfg.get("hub_sync_key") or "LVZ-HUB-SYNC-2026-SECURE").strip()
        now_str = datetime.datetime.now().strftime("%H:%M:%S")

        if cfg.get("web_sync_enabled", "1") != "1" or not base_url.startswith("http"):
            self.hub_status.update({
                "enabled": False,
                "url": base_url,
                "state": "idle",
                "message": "المزامنة مع المركز موقفة من الإعدادات",
                "last_checked": now_str,
            })
            return self.hub_status

        try:
            url = f"{base_url}/api/hub/pending-orders?branchId={urllib.parse.quote(database.ACTIVE_BRANCH_ID)}"
            res = self._http_json(url, method="GET", headers={"X-Hub-Key": hub_key})
            if res.get("_blocked_antibot"):
                self.hub_status.update({
                    "enabled": True,
                    "url": base_url,
                    "state": "blocked_antibot",
                    "message": "الرابط البعيد محمي ببوابة متصفح تمنع الاتصال التلقائي — استخدم سيرفر الويب المركزي",
                    "last_checked": now_str,
                })
                return self.hub_status

            if res.get("success") and isinstance(res.get("orders"), list):
                imported = self._import_orders_list(res["orders"], source_label="hub_poll")
                self.hub_status.update({
                    "enabled": True,
                    "url": base_url,
                    "state": "connected",
                    "message": f"متصل بالمنظومة المركزية ⚡ ({database.BRANCH_PROFILE['short_name']})",
                    "last_checked": now_str,
                    "last_synced_count": len(imported),
                })
                return self.hub_status

        except urllib.error.HTTPError as he:
            if he.code == 401:
                self.hub_status.update({
                    "enabled": True,
                    "url": base_url,
                    "state": "auth_error",
                    "message": "مفتاح ربط الفرع مع المركز غير متطابق",
                    "last_checked": now_str,
                })
                return self.hub_status
        except Exception:
            pass

        self.hub_status.update({
            "enabled": True,
            "url": base_url,
            "state": "unreachable",
            "message": "وضع الأوفلاين المحلي نشط — جاري الانتظار للاتصال بالسيرفر المركزي (لن تضيع أي بيانات)",
            "last_checked": now_str,
        })
        return self.hub_status

    def flush_outbox_and_heartbeat(self):
        """Send live heartbeat + drain pending offline events to Central Web Hub."""
        cfg = self._get_sync_settings()
        base_url = (cfg.get("central_hub_url") or "http://127.0.0.1:3000").strip().rstrip("/")
        hub_key = (cfg.get("hub_sync_key") or "LVZ-HUB-SYNC-2026-SECURE").strip()

        conn = database.get_db()
        try:
            c = conn.cursor()
            c.execute("SELECT COUNT(*) FROM sync_outbox WHERE status = 'pending'")
            pending_count = int(c.fetchone()[0] or 0)
            self.hub_status["pending_outbox"] = pending_count

            c.execute("SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1")
            shift = c.fetchone()
            drawer_cash = 0.0
            active_cashier = "-"
            active_shift_num = None
            if shift:
                active_cashier = shift["cashier_name"]
                active_shift_num = shift["shift_number"]
                drawer_cash = (float(shift["opening_cash"] or 0) + float(shift["total_cash"] or 0)) - float(shift["total_expenses"] or 0)

            c.execute("SELECT COUNT(*), COALESCE(SUM(grand_total), 0) FROM orders WHERE DATE(created_at) = DATE('now', 'localtime') AND status != 'cancelled'")
            row_stats = c.fetchone()
            today_orders = int(row_stats[0] or 0)
            today_sales = float(row_stats[1] or 0.0)

            c.execute("SELECT event_id, branch_id, event_type, payload_json, created_at FROM sync_outbox WHERE status = 'pending' ORDER BY created_at ASC LIMIT 25")
            pending_rows = c.fetchall()
        finally:
            conn.close()

        if cfg.get("web_sync_enabled", "1") != "1" or not base_url.startswith("http"):
            return

        # 1. Send Heartbeat
        try:
            self._http_json(
                f"{base_url}/api/hub/heartbeat",
                method="POST",
                payload={
                    "branchId": database.ACTIVE_BRANCH_ID,
                    "branchName": database.BRANCH_PROFILE["name"],
                    "port": database.BRANCH_PROFILE["desktop_port"],
                    "activeCashier": active_cashier,
                    "activeShiftNumber": active_shift_num,
                    "drawerExpectedCash": round(drawer_cash, 2),
                    "todayOrders": today_orders,
                    "todaySales": round(today_sales, 2),
                    "pendingOutboxCount": pending_count,
                },
                headers={"X-Hub-Key": hub_key}
            )
        except Exception:
            return

        # 2. Drain Outbox Batch
        if not pending_rows:
            return

        events_payload = []
        for r in pending_rows:
            try:
                p_obj = json.loads(r["payload_json"])
            except Exception:
                p_obj = {}
            events_payload.append({
                "eventId": r["event_id"],
                "branchId": r["branch_id"],
                "eventType": r["event_type"],
                "payload": p_obj,
                "createdAt": r["created_at"],
            })

        try:
            res = self._http_json(
                f"{base_url}/api/hub/sync-events",
                method="POST",
                payload={"branchId": database.ACTIVE_BRANCH_ID, "events": events_payload},
                headers={"X-Hub-Key": hub_key}
            )
            accepted = res.get("acceptedIds") or []
            if accepted:
                wconn = database.get_db()
                try:
                    wc = wconn.cursor()
                    wc.execute("BEGIN IMMEDIATE")
                    placeholders = ",".join("?" * len(accepted))
                    wc.execute(
                        f"UPDATE sync_outbox SET status = 'sent', sent_at = CURRENT_TIMESTAMP WHERE event_id IN ({placeholders})",
                        accepted
                    )
                    wc.execute("COMMIT")
                    wc.execute("SELECT COUNT(*) FROM sync_outbox WHERE status = 'pending'")
                    self.hub_status["pending_outbox"] = int(wc.fetchone()[0] or 0)
                finally:
                    wconn.close()
        except Exception as err:
            # Record retry error silently; keep events safe in outbox!
            pass

    def update_web_order_status(self, web_order_id: str, new_status: str, note: str = "") -> bool:
        """Push order status update to Central Web Hub (async non-blocking) AND local orders.json."""
        status_notes = {
            "preparing": f"تم قبول الطلب في {database.BRANCH_PROFILE['name']} وجاري التحضير والطحن ☕",
            "ready": f"تم تجهيز الطلب في {database.BRANCH_PROFILE['name']} وبانتظار خروج كابتن التوصيل 📦",
            "delivering": "خرج الطلب الآن مع طيار بن لفازا وفي الطريق إليك 🛵",
            "completed": "تم تسليم الطلب بنجاح. بالهناء والشفاء ✨",
            "cancelled": "تم إلغاء الطلب من الفرع",
        }
        status_note = note or status_notes.get(new_status, f"تحديث الحالة: {new_status}")

        # 1. Push immediately to Central Hub API without blocking the POS UI thread
        cfg = self._get_sync_settings()
        base_url = (cfg.get("central_hub_url") or "http://127.0.0.1:3000").strip().rstrip("/")
        hub_key = (cfg.get("hub_sync_key") or "LVZ-HUB-SYNC-2026-SECURE").strip()
        if base_url.startswith("http") and cfg.get("web_sync_enabled", "1") == "1":
            def _push_async():
                try:
                    hub_status = new_status if new_status in ("pending", "preparing", "ready", "delivering", "completed", "cancelled") else "preparing"
                    req = urllib.request.Request(
                        f"{base_url}/api/hub/orders/{urllib.parse.quote(web_order_id)}/status",
                        data=json.dumps({"status": hub_status, "note": status_note}, ensure_ascii=False).encode("utf-8"),
                        headers={
                            "Content-Type": "application/json",
                            "Accept": "application/json",
                            "X-Hub-Key": hub_key,
                            "User-Agent": f"ElmajikuCode-LavazzaPOS/{database.ACTIVE_BRANCH_ID}",
                        },
                        method="PATCH"
                    )
                    urllib.request.urlopen(req, timeout=3)
                except Exception:
                    pass
            threading.Thread(target=_push_async, daemon=True).start()

        # 2. Local data/orders.json mirror
        local_updated = False
        if os.path.exists(ORDERS_JSON_PATH):
            with self._file_lock:
                try:
                    with open(ORDERS_JSON_PATH, "r", encoding="utf-8") as f:
                        web_orders = json.load(f)
                except Exception:
                    web_orders = None

                if isinstance(web_orders, list):
                    now_iso = _utc_iso_now()
                    for o in web_orders:
                        if o.get("id") == web_order_id:
                            o["status"] = new_status if new_status in ("pending", "preparing", "ready", "delivering", "completed", "cancelled") else o.get("status", "preparing")
                            o["updatedAt"] = now_iso
                            o.setdefault("history", []).append({
                                "status": o["status"],
                                "note": status_note,
                                "timestamp": now_iso
                            })
                            local_updated = True
                            break

                    if local_updated:
                        temp_file = f"{ORDERS_JSON_PATH}.tmp.{os.getpid()}.{threading.get_ident()}"
                        try:
                            with open(temp_file, "w", encoding="utf-8") as f:
                                json.dump(web_orders, f, ensure_ascii=False, indent=2)
                            os.replace(temp_file, ORDERS_JSON_PATH)
                            self._last_mtime = os.path.getmtime(ORDERS_JSON_PATH)
                        except Exception:
                            if os.path.exists(temp_file):
                                try:
                                    os.remove(temp_file)
                                except Exception:
                                    pass
        return local_updated


sync_worker = WebSyncWorker()
