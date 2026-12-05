"""
Lavazza Desktop POS - Branch Backend API, RBAC Security & Central Hub Sync Client
Runs locally per official branch, executes instant offline-first SQLite WAL transactions,
enforces role-based permissions, and streams real-time events to/from the Central Web Hub.
"""

import os
import json
import sqlite3
import datetime
import asyncio
import urllib.parse
import platform
import secrets
import threading
import time
import uuid
from typing import Optional, List, Dict, Any

from fastapi import FastAPI, HTTPException, Query, Body, WebSocket, WebSocketDisconnect, Request, Header, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import branches_config
import database
from sync_worker import sync_worker

try:
    import winsound
except ImportError:
    winsound = None

ALERT_WAV_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "order_alert.wav")

_db_write_lock = threading.Lock()
_orders_json_lock = threading.Lock()

ALLOWED_SETTING_KEYS = {
    "printer_type",
    "vat_rate",
    "delivery_default_fee",
    "receipt_footer",
    "auto_print",
    "sound_effects",
    "cash_drawer",
    "auto_print_web_orders",
    "sound_web_orders",
    "web_sync_enabled",
    "central_hub_url",
    "hub_sync_key",
}

app = FastAPI(title="Bon Lavazza Branch POS & Sync Engine", version="3.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def private_network_cors_middleware(request: Request, call_next):
    # Support Chromium Private Network Access (PNA) preflight when public/remote pages call localhost
    if request.method == "OPTIONS" and request.headers.get("access-control-request-private-network"):
        origin = request.headers.get("origin") or "*"
        req_headers = request.headers.get("access-control-request-headers") or "Content-Type, Authorization, X-POS-Token"
        return Response(
            status_code=204,
            headers={
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Allow-Credentials": "true",
                "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
                "Access-Control-Allow-Headers": req_headers,
                "Access-Control-Allow-Private-Network": "true",
                "Access-Control-Max-Age": "600",
            },
        )
    response = await call_next(request)
    if request.headers.get("origin"):
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response

# ----------------- WebSocket Real-Time Connection Pool -----------------
active_websockets: List[WebSocket] = []
main_event_loop: Optional[asyncio.AbstractEventLoop] = None


def broadcast_sync(message: dict):
    """Broadcast real-time POS events to connected screens in this branch."""
    if not active_websockets:
        return
    msg_str = json.dumps(message, ensure_ascii=False)
    for ws in list(active_websockets):
        try:
            if main_event_loop and main_event_loop.is_running():
                asyncio.run_coroutine_threadsafe(ws.send_text(msg_str), main_event_loop)
        except Exception:
            pass


# ----------------- Pydantic Models -----------------
class LoginModel(BaseModel):
    username: str
    password: str


class VerifyPinModel(BaseModel):
    pin: str


class UserCreateModel(BaseModel):
    username: str
    full_name: str
    role: str = "cashier"
    password: str
    pin: Optional[str] = None


class OrderItemModel(BaseModel):
    product_id: str
    product_name: str
    unit_price: float
    quantity: float = 1
    subtotal: float
    weight: Optional[str] = ""
    weight_label: Optional[str] = ""
    grind: Optional[str] = ""
    seasoning: Optional[str] = ""
    modifiers: Optional[str] = ""
    notes: Optional[str] = ""


class CreateOrderModel(BaseModel):
    order_type: str = "takeaway"
    table_id: Optional[str] = None
    customer_name: Optional[str] = ""
    customer_phone: Optional[str] = ""
    customer_address: Optional[str] = ""
    courier_id: Optional[str] = None
    courier_name: Optional[str] = ""
    courier_phone: Optional[str] = ""
    subtotal: float
    discount: float = 0.0
    delivery_fee: float = 0.0
    tax: float = 0.0
    grand_total: float
    paid_cash: float = 0.0
    paid_card: float = 0.0
    paid_wallet: float = 0.0
    change_due: float = 0.0
    payment_method: str = "cash"
    notes: Optional[str] = ""
    items: List[OrderItemModel]


class UpdateTableOrderModel(BaseModel):
    items: List[OrderItemModel]
    subtotal: float
    discount: float = 0.0
    tax: float = 0.0
    grand_total: float
    paid_cash: float = 0.0
    paid_card: float = 0.0
    paid_wallet: float = 0.0
    change_due: float = 0.0
    payment_method: str = "cash"
    notes: Optional[str] = ""
    settle: bool = False


class CourierModel(BaseModel):
    name: str
    phone: str
    status: Optional[str] = "available"


class AcceptWebOrderModel(BaseModel):
    courier_id: Optional[str] = None


class ShiftExpenseModel(BaseModel):
    type: str = "expense"  # expense | deposit | safe_drop
    title: str
    amount: float
    notes: Optional[str] = ""


class OpenShiftModel(BaseModel):
    shift_number: int
    cashier_name: str
    opening_cash: float = 0.0


class CloseShiftModel(BaseModel):
    closing_cash_actual: float
    notes: Optional[str] = ""


class TableTransferModel(BaseModel):
    from_table_id: str
    to_table_id: str


class DispatchCourierModel(BaseModel):
    order_ids: List[str]
    courier_id: str


class CancelOrderModel(BaseModel):
    reason: Optional[str] = "إلغاء من الكاشير"
    manager_pin: Optional[str] = None


# ----------------- Helpers & Auth -----------------
def dict_from_row(row):
    return dict(row) if row else None


def _extract_session_user(authorization: Optional[str] = None, x_pos_token: Optional[str] = None) -> Optional[Dict[str, Any]]:
    token = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
    elif x_pos_token:
        token = x_pos_token.strip()
    if not token:
        return None

    conn = database.get_db()
    try:
        c = conn.cursor()
        c.execute("""
            SELECT s.token, s.user_id, s.username, s.full_name, s.role, s.expires_at
            FROM sessions s
            WHERE s.token = ? AND s.expires_at > CURRENT_TIMESTAMP
        """, (token,))
        row = dict_from_row(c.fetchone())
        return row
    finally:
        conn.close()


def _require_authenticated_user(authorization: Optional[str], x_pos_token: Optional[str]) -> Dict[str, Any]:
    user = _extract_session_user(authorization, x_pos_token)
    if not user:
        raise HTTPException(status_code=401, detail="يرجى تسجيل الدخول إلى شاشة الكاشير أولاً")
    return user


def _require_manager_or_supervisor(authorization: Optional[str], x_pos_token: Optional[str]) -> Dict[str, Any]:
    user = _require_authenticated_user(authorization, x_pos_token)
    if user["role"] not in ("owner", "manager", "supervisor"):
        raise HTTPException(status_code=403, detail="هذا الإجراء متاح فقط للمدير أو مشرف الفرع")
    return user


def _record_order_in_shift(cursor, order_id: str):
    """Idempotently credit a completed order's revenue into its shift."""
    cursor.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
    ord_row = dict_from_row(cursor.fetchone())
    if not ord_row or ord_row["status"] != "completed" or ord_row.get("shift_recorded", 0) == 1:
        return

    grand_total = float(ord_row.get("grand_total") or 0.0)
    delivery_fee = float(ord_row.get("delivery_fee") or 0.0)
    paid_cash = float(ord_row.get("paid_cash") or 0.0)
    paid_card = float(ord_row.get("paid_card") or 0.0)
    change_due = float(ord_row.get("change_due") or 0.0)
    method = ord_row.get("payment_method") or "cash"

    cash_collected = 0.0
    card_collected = 0.0

    if method == "cash":
        raw_cash = paid_cash if paid_cash > 0 else grand_total
        cash_collected = max(0.0, raw_cash - change_due)
    elif method == "card":
        card_collected = paid_card if paid_card > 0 else grand_total
    elif method == "split":
        cash_collected = max(0.0, paid_cash - change_due)
        card_collected = paid_card
    elif method == "wallet":
        cash_collected = 0.0
        card_collected = 0.0

    cursor.execute("""
        UPDATE shifts SET
            total_sales = total_sales + ?,
            total_cash = total_cash + ?,
            total_card = total_card + ?,
            total_delivery = total_delivery + ?,
            orders_count = orders_count + 1
        WHERE id = ?
    """, (grand_total, cash_collected, card_collected, delivery_fee, ord_row["shift_id"]))

    cursor.execute("UPDATE orders SET shift_recorded = 1 WHERE id = ?", (order_id,))


def _effective_settings_dict(raw_db_settings: Dict[str, str]) -> Dict[str, str]:
    """Merge branch settings with immutable system company constants."""
    merged = dict(raw_db_settings)
    merged.update(branches_config.COMPANY_IDENTITY)
    merged["branch_id"] = database.BRANCH_PROFILE["id"]
    merged["branch_name"] = database.BRANCH_PROFILE["name"]
    merged["branch_address"] = database.BRANCH_PROFILE["address"]
    merged["branch_phone"] = database.BRANCH_PROFILE["phone"]
    return merged


# ----------------- Lifecycle Hooks -----------------
@app.on_event("startup")
async def on_startup():
    global main_event_loop
    main_event_loop = asyncio.get_running_loop()
    database.init_database()
    sync_worker.broadcast_callback = broadcast_sync
    sync_worker.start()
    print(f"[Startup:{database.ACTIVE_BRANCH_ID}] Branch POS API & Central Hub Sync ready ({database.BRANCH_PROFILE['name']}).")


@app.on_event("shutdown")
def on_shutdown():
    sync_worker.stop()


# ----------------- WebSocket Real-Time Endpoint -----------------
@app.websocket("/ws/pos")
async def websocket_pos_endpoint(websocket: WebSocket):
    await websocket.accept()
    active_websockets.append(websocket)
    try:
        await websocket.send_text(json.dumps({
            "event": "connected",
            "branch_id": database.ACTIVE_BRANCH_ID,
            "branch_name": database.BRANCH_PROFILE["name"],
            "timestamp": datetime.datetime.now().isoformat()
        }))
        while True:
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_text(json.dumps({"event": "pong"}))
    except WebSocketDisconnect:
        if websocket in active_websockets:
            active_websockets.remove(websocket)
    except Exception:
        if websocket in active_websockets:
            active_websockets.remove(websocket)


# ----------------- Authentication & Staff RBAC Endpoints -----------------
@app.get("/api/auth/quick-users")
def get_quick_users():
    """Return active non-sensitive user profiles for touch login tiles."""
    conn = database.get_db()
    c = conn.cursor()
    c.execute("SELECT id, username, full_name, role FROM users WHERE is_active = 1 ORDER BY CASE role WHEN 'owner' THEN 1 WHEN 'manager' THEN 2 WHEN 'supervisor' THEN 3 ELSE 4 END")
    users = [dict(r) for r in c.fetchall()]
    conn.close()
    return {
        "users": users,
        "branch": database.BRANCH_PROFILE,
        "company": branches_config.COMPANY_IDENTITY,
        "all_branches": branches_config.load_website_branches(),
    }


@app.post("/api/auth/login")
def login_pos(data: LoginModel):
    uname = data.username.strip().lower()
    secret = data.password.strip()
    if not uname or not secret:
        raise HTTPException(status_code=400, detail="يرجى إدخال اسم المستخدم وكلمة المرور أو الـ PIN")

    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT * FROM users WHERE LOWER(username) = ? AND is_active = 1", (uname,))
        user = dict_from_row(c.fetchone())

        if not user or not (database.verify_secret(secret, user["password_hash"]) or database.verify_secret(secret, user["pin_hash"])):
            c.execute("BEGIN IMMEDIATE")
            database.log_audit(c, uname, "anonymous", "POS_LOGIN_FAILED", f"محاولة دخول فاشلة للحساب {uname}", "warning")
            c.execute("COMMIT")
            conn.close()
            raise HTTPException(status_code=401, detail="كلمة المرور أو رمز PIN غير صحيح")

        token = secrets.token_urlsafe(32)
        c.execute("BEGIN IMMEDIATE")
        c.execute("""
            INSERT INTO sessions (token, user_id, username, full_name, role, expires_at)
            VALUES (?, ?, ?, ?, ?, datetime('now', '+24 hours'))
        """, (token, user["id"], user["username"], user["full_name"], user["role"]))
        database.log_audit(c, user["full_name"], user["role"], "POS_LOGIN_SUCCESS", f"تسجيل دخول في {database.BRANCH_PROFILE['name']}")
        c.execute("COMMIT")
        conn.close()

    sync_worker.trigger_flush()
    return {
        "status": "success",
        "token": token,
        "user": {
            "id": user["id"],
            "username": user["username"],
            "full_name": user["full_name"],
            "role": user["role"],
        },
        "branch": database.BRANCH_PROFILE,
        "company": branches_config.COMPANY_IDENTITY,
    }


@app.post("/api/auth/logout")
def logout_pos(authorization: Optional[str] = Header(default=None), x_pos_token: Optional[str] = Header(default=None)):
    token = authorization[7:].strip() if authorization and authorization.startswith("Bearer ") else (x_pos_token or "").strip()
    user = _extract_session_user(authorization, x_pos_token)
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("BEGIN IMMEDIATE")
        if token:
            c.execute("DELETE FROM sessions WHERE token = ?", (token,))
        if user:
            database.log_audit(c, user["full_name"], user["role"], "POS_LOGOUT", f"تسجيل خروج من {database.BRANCH_PROFILE['name']}")
        c.execute("COMMIT")
        conn.close()
    sync_worker.trigger_flush()
    return {"status": "success"}


@app.get("/api/auth/me")
def get_auth_me(authorization: Optional[str] = Header(default=None), x_pos_token: Optional[str] = Header(default=None)):
    user = _require_authenticated_user(authorization, x_pos_token)
    return {
        "status": "success",
        "user": user,
        "branch": database.BRANCH_PROFILE,
        "company": branches_config.COMPANY_IDENTITY,
    }


@app.post("/api/auth/verify-manager-pin")
def verify_manager_pin(data: VerifyPinModel):
    pin = data.pin.strip()
    if not pin:
        raise HTTPException(status_code=400, detail="أدخل رمز المدير")
    conn = database.get_db()
    c = conn.cursor()
    c.execute("SELECT id, username, full_name, role, password_hash, pin_hash FROM users WHERE role IN ('owner', 'manager', 'supervisor') AND is_active = 1")
    candidates = [dict(r) for r in c.fetchall()]
    conn.close()

    for cand in candidates:
        if database.verify_secret(pin, cand["pin_hash"]) or database.verify_secret(pin, cand["password_hash"]):
            return {"status": "authorized", "authorizer": cand["full_name"], "role": cand["role"]}
    raise HTTPException(status_code=403, detail="رمز المدير / المشرف غير صحيح")


@app.get("/api/users")
def list_branch_users(authorization: Optional[str] = Header(default=None), x_pos_token: Optional[str] = Header(default=None)):
    _require_manager_or_supervisor(authorization, x_pos_token)
    conn = database.get_db()
    c = conn.cursor()
    c.execute("SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY created_at ASC")
    users = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"users": users}


@app.post("/api/users")
def create_branch_user(data: UserCreateModel, authorization: Optional[str] = Header(default=None), x_pos_token: Optional[str] = Header(default=None)):
    actor = _require_manager_or_supervisor(authorization, x_pos_token)
    if actor["role"] == "supervisor" and data.role in ("owner", "manager"):
        raise HTTPException(status_code=403, detail="لا يملك المشرف صلاحية إنشاء حساب مدير عام")

    uname = data.username.strip().lower()
    if len(uname) < 3 or len(data.password.strip()) < 4:
        raise HTTPException(status_code=400, detail="اسم المستخدم وكلمة المرور مطلوبان (4 أحرف/أرقام على الأقل)")

    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT 1 FROM users WHERE LOWER(username) = ?", (uname,))
        if c.fetchone():
            conn.close()
            raise HTTPException(status_code=400, detail="اسم المستخدم موجود بالفعل")
        uid = f"usr-{uuid.uuid4().hex[:6]}"
        c.execute("BEGIN IMMEDIATE")
        c.execute("""
            INSERT INTO users (id, username, full_name, role, password_hash, pin_hash, is_active)
            VALUES (?, ?, ?, ?, ?, ?, 1)
        """, (
            uid, uname, data.full_name.strip(), data.role,
            database.hash_secret(data.password.strip()),
            database.hash_secret((data.pin or data.password).strip())
        ))
        database.log_audit(c, actor["full_name"], actor["role"], "CREATE_STAFF", f"إضافة موظف: {data.full_name} ({data.role})")
        c.execute("COMMIT")
        conn.close()
    sync_worker.trigger_flush()
    return {"status": "success", "message": f"تم إضافة الموظف {data.full_name} بنجاح"}


@app.delete("/api/users/{user_id}")
def delete_branch_user(user_id: str, authorization: Optional[str] = Header(default=None), x_pos_token: Optional[str] = Header(default=None)):
    actor = _require_manager_or_supervisor(authorization, x_pos_token)
    if user_id in ("usr-owner", "usr-mgr"):
        raise HTTPException(status_code=400, detail="لا يمكن حذف حساب الإدارة الأساسي")
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("BEGIN IMMEDIATE")
        c.execute("UPDATE users SET is_active = 0 WHERE id = ?", (user_id,))
        database.log_audit(c, actor["full_name"], actor["role"], "DEACTIVATE_STAFF", f"تعطيل حساب {user_id}", "warning")
        c.execute("COMMIT")
        conn.close()
    sync_worker.trigger_flush()
    return {"status": "success"}


# ----------------- REST Endpoints -----------------
@app.get("/api/status")
def get_status():
    conn = database.get_db()
    c = conn.cursor()

    c.execute("SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1")
    shift = dict_from_row(c.fetchone())

    c.execute("SELECT key, value FROM settings")
    raw_settings = {r["key"]: r["value"] for r in c.fetchall()}
    settings = _effective_settings_dict(raw_settings)

    c.execute("SELECT COUNT(*) FROM orders WHERE DATE(created_at) = DATE('now', 'localtime')")
    today_orders_count = c.fetchone()[0]

    c.execute("SELECT COALESCE(SUM(grand_total), 0) FROM orders WHERE DATE(created_at) = DATE('now', 'localtime') AND status != 'cancelled'")
    today_sales_total = c.fetchone()[0]

    c.execute("SELECT COUNT(*) FROM orders WHERE is_web_order = 1 AND status = 'pending_web'")
    pending_web_count = c.fetchone()[0]

    c.execute("SELECT COUNT(*) FROM sync_outbox WHERE status = 'pending'")
    outbox_pending = c.fetchone()[0]

    conn.close()
    return {
        "status": "online",
        "current_time": datetime.datetime.now().strftime("%Y-%m-%d %I:%M:%S %p"),
        "branch": database.BRANCH_PROFILE,
        "company": branches_config.COMPANY_IDENTITY,
        "all_branches": branches_config.load_website_branches(),
        "shift": shift,
        "settings": settings,
        "stats": {
            "today_orders": today_orders_count,
            "today_sales": today_sales_total,
            "pending_web_orders": pending_web_count,
            "outbox_pending": outbox_pending,
        }
    }


@app.get("/api/catalog")
def get_catalog():
    conn = database.get_db()
    c = conn.cursor()
    c.execute("SELECT * FROM categories ORDER BY sort_order ASC")
    categories = [dict(r) for r in c.fetchall()]
    c.execute("SELECT * FROM products WHERE is_active = 1 ORDER BY is_popular DESC, name ASC")
    products = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"categories": categories, "products": products}


# ----------------- Web Orders Endpoints -----------------
@app.get("/api/web-orders/pending")
def get_pending_web_orders():
    conn = database.get_db()
    c = conn.cursor()
    c.execute("""
        SELECT * FROM orders
        WHERE is_web_order = 1 AND status = 'pending_web'
        ORDER BY created_at DESC
    """)
    orders = [dict(r) for r in c.fetchall()]
    for o in orders:
        c.execute("SELECT * FROM order_items WHERE order_id = ?", (o["id"],))
        o["items"] = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"orders": orders, "total": len(orders)}


@app.post("/api/web-orders/{order_id}/accept")
def accept_web_order(order_id: str, data: Optional[AcceptWebOrderModel] = Body(default=None)):
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT web_order_id, is_web_order FROM orders WHERE id = ?", (order_id,))
        row = c.fetchone()
        if not row:
            conn.close()
            raise HTTPException(status_code=404, detail="الطلب غير موجود")

        courier_id = data.courier_id if data and data.courier_id else None
        courier_name = ""
        courier_phone = ""
        if courier_id:
            c.execute("SELECT name, phone FROM couriers WHERE id = ?", (courier_id,))
            crow = c.fetchone()
            if crow:
                courier_name = crow["name"]
                courier_phone = crow["phone"]

        web_id = row["web_order_id"] or order_id
        c.execute("BEGIN IMMEDIATE")
        if courier_id:
            c.execute("""
                UPDATE orders
                SET status = 'preparing', courier_id = ?, courier_name = ?, courier_phone = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            """, (courier_id, courier_name, courier_phone, order_id))
        else:
            c.execute("UPDATE orders SET status = 'preparing', updated_at = CURRENT_TIMESTAMP WHERE id = ?", (order_id,))

        c.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
        accepted = dict_from_row(c.fetchone())
        c.execute("SELECT * FROM order_items WHERE order_id = ?", (order_id,))
        accepted["items"] = [dict(r) for r in c.fetchall()]
        accept_note = f"تم قبول الطلب في {database.BRANCH_PROFILE['name']} وجاري التحضير والطحن ☕"
        if courier_name:
            accept_note += f" (الكابتن المعين: {courier_name})"
        database.enqueue_sync_event(c, "order_updated", {"order": accepted})
        database.enqueue_sync_event(c, "web_order_status", {
            "webOrderId": web_id,
            "orderId": order_id,
            "status": "preparing",
            "note": accept_note,
            "courierName": courier_name,
            "courierPhone": courier_phone,
        })
        c.execute("COMMIT")
        conn.close()

    sync_worker.update_web_order_status(web_id, "preparing", accept_note)
    sync_worker.trigger_flush()
    broadcast_sync({"event": "web_order_accepted", "order_id": order_id})
    return {"status": "success", "order": accepted, "message": "تم قبول أوردر الموقع وجاري تحضيره"}


@app.post("/api/web-orders/{order_id}/reject")
def reject_web_order(order_id: str, authorization: Optional[str] = Header(default=None), x_pos_token: Optional[str] = Header(default=None)):
    actor = _extract_session_user(authorization, x_pos_token)
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT web_order_id FROM orders WHERE id = ?", (order_id,))
        row = c.fetchone()
        if not row:
            conn.close()
            raise HTTPException(status_code=404, detail="الطلب غير موجود")
        web_id = row["web_order_id"] or order_id
        c.execute("BEGIN IMMEDIATE")
        c.execute("UPDATE orders SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?", (order_id,))
        database.log_audit(c, actor["full_name"] if actor else "كاشير", actor["role"] if actor else "cashier", "REJECT_WEB_ORDER", f"رفض طلب ويب {order_id}", "warning")
        database.enqueue_sync_event(c, "order_cancelled", {"orderId": order_id, "reason": "رفض من الفرع", "actor": actor["full_name"] if actor else "كاشير"})
        database.enqueue_sync_event(c, "web_order_status", {"webOrderId": web_id, "orderId": order_id, "status": "cancelled", "note": "تم رفض / إلغاء الطلب من الفرع"})
        c.execute("COMMIT")
        conn.close()

    sync_worker.update_web_order_status(web_id, "cancelled")
    sync_worker.trigger_flush()
    broadcast_sync({"event": "web_order_updated", "order_id": order_id})
    return {"status": "success", "message": "تم إلغاء الطلب وتحديث حالة الموقع"}


@app.get("/api/sync/status")
def get_sync_status():
    return {
        "local_orders_file": os.path.exists(os.path.join(branches_config.BASE_DIR, "data", "orders.json")),
        "branch": database.BRANCH_PROFILE,
        "remote": sync_worker.hub_status,
    }


@app.post("/api/sync/trigger")
def trigger_manual_sync():
    sync_worker.scan_and_sync()
    hub = sync_worker.poll_hub_orders()
    sync_worker.flush_outbox_and_heartbeat()
    return {"status": "success", "remote": hub}


@app.post("/api/sound/alert")
def play_loud_alert():
    try:
        if winsound is not None and platform.system() == "Windows" and os.path.exists(ALERT_WAV_PATH):
            winsound.PlaySound(ALERT_WAV_PATH, winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_NODEFAULT)
            return {"status": "played"}
    except Exception as e:
        return {"status": "skipped", "error": str(e)}
    return {"status": "unsupported"}


# ----------------- Unified Order Creation (POS + Website Format) -----------------
def _execute_create_order(body: dict, session_user: Optional[Dict[str, Any]] = None):
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("BEGIN IMMEDIATE")

        try:
            c.execute("SELECT id, shift_number, cashier_name, branch_name FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1")
            shift = c.fetchone()
            shift_id = shift["id"] if shift else 1
            cashier = (session_user["full_name"] if session_user else None) or (shift["cashier_name"] if shift else f"كاشير {database.BRANCH_PROFILE['short_name']}")
            branch_id = database.ACTIVE_BRANCH_ID
            branch = database.BRANCH_PROFILE["name"]

            # CASE A: Website Direct Order Format
            if "customer" in body and isinstance(body.get("customer"), dict):
                cust = body.get("customer", {})
                cust_name = str(cust.get("name", "عميل موقع")).strip()
                cust_phone = str(cust.get("phone", "")).strip()
                cust_addr = str(cust.get("address", "")).strip()
                cust_notes = str(cust.get("notes", "")).strip()
                order_branch_id = branches_config.resolve_branch_id(cust.get("branchId"), cust.get("branchName") or branch)
                target_branch_prof = branches_config.get_branch_profile(order_branch_id)
                order_branch = target_branch_prof["name"]

                date_str = datetime.datetime.now().strftime("%y%m%d")
                c.execute("SELECT COALESCE(MAX(check_number), 100) FROM orders WHERE shift_id = ?", (shift_id,))
                next_check = c.fetchone()[0] + 1

                custom_id = body.get("id") or body.get("orderId")
                if custom_id:
                    web_order_id = str(custom_id)
                    c.execute("SELECT 1 FROM orders WHERE id = ? OR web_order_id = ?", (web_order_id, web_order_id))
                    if c.fetchone():
                        c.execute("ROLLBACK")
                        conn.close()
                        wa_text = f"*طلب دليفري جديد من متجر بن لفازا الرسمي ☕*\n*كود التتبع:* {web_order_id}"
                        whatsapp_url = f"https://wa.me/{branches_config.COMPANY_IDENTITY['phone_orders'].replace('0', '20', 1)}?text={urllib.parse.quote(wa_text)}"
                        return {
                            "success": True,
                            "orderId": web_order_id,
                            "duplicate": True,
                            "whatsappUrl": whatsapp_url
                        }
                else:
                    web_order_id = f"LAV-{date_str}-{next_check:04d}"
                    c.execute("SELECT 1 FROM orders WHERE id = ?", (web_order_id,))
                    if c.fetchone():
                        web_order_id = f"{web_order_id}-{uuid.uuid4().hex[:4].upper()}"

                web_items = body.get("items", [])
                calculated_items = []
                subtotal = 0.0

                for it in web_items:
                    it_id = str(it.get("id", ""))
                    c.execute("SELECT * FROM products WHERE id = ?", (it_id,))
                    p = dict_from_row(c.fetchone())
                    if not p:
                        c.execute("SELECT * FROM products WHERE name LIKE ? LIMIT 1", (f"%{it_id}%",))
                        p = dict_from_row(c.fetchone())

                    qty = float(it.get("quantity", 1))
                    weight = it.get("weight", "quarter")
                    grind = it.get("grind", "حبوب بدون طحن (Beans)")
                    seasoning = it.get("seasoning", "سادة بدون إضافات")

                    if p:
                        p_name = p["name"]
                        if p["is_bean"]:
                            if weight == "kilo":
                                u_price, w_lbl = float(p["price_kilo"]), "كيلو كامل (1000 جم)"
                            elif weight == "half":
                                u_price, w_lbl = float(p["price_half"]), "نصف كيلو (500 جم)"
                            else:
                                u_price, w_lbl = float(p["price_quarter"]), "ربع كيلو (250 جم)"
                        else:
                            u_price, w_lbl = float(p["price"]), ""
                    else:
                        p_name = it.get("name") or it_id or "صنف قهوة"
                        u_price = float(it.get("unitPrice", 150.0))
                        w_lbl = str(it.get("weightLabel", "ربع كيلو (250 جم)"))

                    it_sub = u_price * qty
                    subtotal += it_sub
                    calculated_items.append({
                        "product_id": it_id or "bean",
                        "product_name": p_name,
                        "unit_price": u_price,
                        "quantity": qty,
                        "subtotal": it_sub,
                        "weight": weight,
                        "weight_label": w_lbl,
                        "grind": grind,
                        "seasoning": seasoning
                    })

                delivery_fee = 0.0 if subtotal >= 500 else 15.0
                grand_total = subtotal + delivery_fee
                is_for_this_branch = (order_branch_id == branch_id)

                if is_for_this_branch:
                    c.execute("""
                        INSERT INTO orders (
                            id, check_number, order_type, status, table_id,
                            customer_name, customer_phone, customer_address,
                            shift_id, cashier_name, branch_id, branch_name,
                            subtotal, discount, delivery_fee, tax, grand_total,
                            paid_cash, paid_card, paid_wallet, change_due,
                            payment_method, notes, items_count,
                            is_web_order, web_order_id, created_at, updated_at
                        ) VALUES (
                            ?, ?, 'delivery', 'pending_web', NULL,
                            ?, ?, ?,
                            ?, ?, ?, ?,
                            ?, 0.0, ?, 0.0, ?,
                            0.0, 0.0, 0.0, 0.0,
                            'cash', ?, ?,
                            1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                        )
                    """, (
                        web_order_id, next_check,
                        cust_name, cust_phone, cust_addr,
                        shift_id, cashier, order_branch_id, order_branch,
                        subtotal, delivery_fee, grand_total,
                        cust_notes, len(calculated_items),
                        web_order_id
                    ))

                    for it in calculated_items:
                        c.execute("""
                            INSERT INTO order_items (
                                order_id, product_id, product_name, unit_price, quantity,
                                subtotal, weight, weight_label, grind, seasoning, modifiers, notes
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '')
                        """, (
                            web_order_id, it["product_id"], it["product_name"], it["unit_price"], it["quantity"],
                            it["subtotal"], it["weight"], it["weight_label"], it["grind"], it["seasoning"]
                        ))

                    if cust_phone:
                        c.execute("""
                            INSERT INTO customers (phone, name, address, notes, orders_count)
                            VALUES (?, ?, ?, ?, 1)
                            ON CONFLICT(phone) DO UPDATE SET
                                name = excluded.name,
                                address = excluded.address,
                                notes = excluded.notes,
                                orders_count = customers.orders_count + 1,
                                updated_at = CURRENT_TIMESTAMP
                        """, (cust_phone, cust_name, cust_addr, cust_notes))

                    c.execute("COMMIT")
                    conn.close()
                else:
                    # Order belongs to another branch (e.g. website hit wrong local port first); never pollute THIS branch's DB
                    c.execute("ROLLBACK")
                    conn.close()

                now_iso = datetime.datetime.now().isoformat() + "Z"
                web_order_record = {
                    "id": web_order_id,
                    "status": "pending",
                    "createdAt": now_iso,
                    "updatedAt": now_iso,
                    "customer": {
                        "name": cust_name,
                        "phone": cust_phone,
                        "address": cust_addr,
                        "branchId": order_branch_id,
                        "branchName": order_branch,
                        "notes": cust_notes
                    },
                    "items": [
                        {
                            "id": it["product_id"],
                            "name": it["product_name"],
                            "type": "bean" if it["weight"] else "tool",
                            "weight": it["weight"],
                            "weightLabel": it["weight_label"],
                            "grind": it["grind"],
                            "seasoning": it["seasoning"],
                            "unitPrice": it["unit_price"],
                            "quantity": it["quantity"],
                            "subtotal": it["subtotal"]
                        } for it in calculated_items
                    ],
                    "pricing": {
                        "subtotal": subtotal,
                        "deliveryFee": delivery_fee,
                        "isFreeDelivery": (subtotal >= 500),
                        "grandTotal": grand_total,
                        "currency": "ج.م"
                    },
                    "history": [{"status": "pending", "note": "تم استلام الطلب وتأكيده بنجاح", "timestamp": now_iso}]
                }

                with _orders_json_lock:
                    orders_file_path = os.path.join(branches_config.BASE_DIR, "data", "orders.json")
                    os.makedirs(os.path.dirname(orders_file_path), exist_ok=True)
                    sync_orders = []
                    if os.path.exists(orders_file_path):
                        try:
                            with open(orders_file_path, "r", encoding="utf-8") as f:
                                sync_orders = json.load(f)
                        except Exception:
                            sync_orders = []
                    sync_orders.insert(0, web_order_record)
                    temp_file = f"{orders_file_path}.tmp.{os.getpid()}.{threading.get_ident()}.{time.time_ns()}"
                    try:
                        with open(temp_file, "w", encoding="utf-8") as f:
                            json.dump(sync_orders, f, ensure_ascii=False, indent=2)
                        os.replace(temp_file, orders_file_path)
                    except Exception:
                        pass

                if is_for_this_branch:
                    broadcast_sync({
                        "event": "new_web_order",
                        "order": {
                            "id": web_order_id,
                            "check_number": next_check,
                            "order_type": "delivery",
                            "status": "pending_web",
                            "customer_name": cust_name,
                            "customer_phone": cust_phone,
                            "customer_address": cust_addr,
                            "branch_id": order_branch_id,
                            "branch_name": order_branch,
                            "subtotal": subtotal,
                            "delivery_fee": delivery_fee,
                            "grand_total": grand_total,
                            "notes": cust_notes,
                            "is_web_order": 1,
                            "web_order_id": web_order_id,
                            "items": calculated_items,
                            "created_at": datetime.datetime.now().strftime("%Y-%m-%d %I:%M:%S %p")
                        }
                    })
                elif not body.get("_forwarded"):
                    # Forward non-local branch order to its actual target branch port & Central Hub asynchronously
                    def _forward_foreign_order(payload_copy, target_port):
                        import urllib.request
                        fwd_body = dict(payload_copy)
                        fwd_body["id"] = web_order_id
                        fwd_body["_forwarded"] = True
                        raw_bytes = json.dumps(fwd_body, ensure_ascii=False).encode("utf-8")
                        for f_url in (f"http://127.0.0.1:{target_port}/api/orders", "http://127.0.0.1:3000/api/orders"):
                            try:
                                req = urllib.request.Request(f_url, data=raw_bytes, headers={"Content-Type": "application/json"}, method="POST")
                                urllib.request.urlopen(req, timeout=2)
                            except Exception:
                                pass
                    threading.Thread(target=_forward_foreign_order, args=(body, target_branch_prof["desktop_port"]), daemon=True).start()

                wa_text = f"*طلب دليفري جديد من متجر بن لفازا الرسمي ☕*\n*كود التتبع:* {web_order_id}\n*العميل:* {cust_name}\n*الهاتف:* {cust_phone}\n*العنوان:* {cust_addr}\n*الإجمالي المطلوب:* *{grand_total} ج.م*"
                whatsapp_url = f"https://wa.me/{branches_config.COMPANY_IDENTITY['phone_orders'].replace('0', '20', 1)}?text={urllib.parse.quote(wa_text)}"

                return {
                    "success": True,
                    "orderId": web_order_id,
                    "whatsappUrl": whatsapp_url,
                    "pricing": {"subtotal": subtotal, "deliveryFee": delivery_fee, "isFreeDelivery": (subtotal >= 500), "grandTotal": grand_total, "currency": "ج.م"}
                }

            # CASE B: Request from Branch POS Desktop Workstation
            order = CreateOrderModel(**body)
            c.execute("SELECT COALESCE(MAX(check_number), 100) FROM orders WHERE shift_id = ?", (shift_id,))
            next_check = c.fetchone()[0] + 1
            now_str = datetime.datetime.now().strftime("%y%m%d")
            b_tag = database.BRANCH_PROFILE["num"]
            order_id = f"LAV-B{b_tag}-{now_str}-{next_check:04d}"
            c.execute("SELECT 1 FROM orders WHERE id = ?", (order_id,))
            if c.fetchone():
                order_id = f"{order_id}-{uuid.uuid4().hex[:4].upper()}"

            if order.order_type == "delivery":
                status = "preparing"
            elif order.order_type == "dine_in":
                has_payment = (order.paid_cash > 0) or (order.paid_card > 0) or (order.paid_wallet > 0)
                status = "completed" if has_payment else "preparing"
            else:
                status = "completed"

            courier_name = order.courier_name or ""
            courier_phone = order.courier_phone or ""
            if order.courier_id and (not courier_name or not courier_phone):
                c.execute("SELECT name, phone FROM couriers WHERE id = ?", (order.courier_id,))
                crow = c.fetchone()
                if crow:
                    courier_name = courier_name or crow["name"]
                    courier_phone = courier_phone or crow["phone"]

            c.execute("""
                INSERT INTO orders (
                    id, check_number, order_type, status, table_id,
                    customer_name, customer_phone, customer_address,
                    courier_id, courier_name, courier_phone, shift_id, cashier_name, branch_id, branch_name,
                    subtotal, discount, delivery_fee, tax, grand_total,
                    paid_cash, paid_card, paid_wallet, change_due,
                    payment_method, notes, items_count
                ) VALUES (
                    ?, ?, ?, ?, ?,
                    ?, ?, ?,
                    ?, ?, ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?,
                    ?, ?, ?, ?,
                    ?, ?, ?
                )
            """, (
                order_id, next_check, order.order_type, status, order.table_id,
                order.customer_name, order.customer_phone, order.customer_address,
                order.courier_id, courier_name, courier_phone, shift_id, cashier, branch_id, branch,
                order.subtotal, order.discount, order.delivery_fee, order.tax, order.grand_total,
                order.paid_cash, order.paid_card, order.paid_wallet, order.change_due,
                order.payment_method, order.notes, len(order.items)
            ))

            for item in order.items:
                c.execute("""
                    INSERT INTO order_items (
                        order_id, product_id, product_name, unit_price, quantity,
                        subtotal, weight, weight_label, grind, seasoning, modifiers, notes
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    order_id, item.product_id, item.product_name, item.unit_price, item.quantity,
                    item.subtotal, item.weight or "", item.weight_label or "",
                    item.grind or "", item.seasoning or "", item.modifiers or "", item.notes or ""
                ))

            if order.order_type == "dine_in" and order.table_id:
                if status != "completed":
                    c.execute("UPDATE tables_hall SET status = 'occupied', current_order_id = ?, seated_at = CURRENT_TIMESTAMP WHERE id = ?", (order_id, order.table_id))
                else:
                    c.execute("UPDATE tables_hall SET status = 'available', current_order_id = NULL, seated_at = NULL WHERE id = ?", (order.table_id,))

            if order.customer_phone:
                c.execute("""
                    INSERT INTO customers (phone, name, address, notes, orders_count)
                    VALUES (?, ?, ?, ?, 1)
                    ON CONFLICT(phone) DO UPDATE SET
                        name = excluded.name,
                        address = excluded.address,
                        notes = excluded.notes,
                        orders_count = customers.orders_count + 1,
                        updated_at = CURRENT_TIMESTAMP
                """, (order.customer_phone, order.customer_name or "عميل", order.customer_address or "", order.notes or ""))

            if status == "completed":
                _record_order_in_shift(c, order_id)

            if order.discount > 0:
                database.log_audit(c, cashier, session_user["role"] if session_user else "cashier", "DISCOUNT_APPLIED", f"خصم {order.discount:.2f} ج.م على شيك #{next_check}")

            c.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
            created_order = dict_from_row(c.fetchone())
            c.execute("SELECT * FROM order_items WHERE order_id = ?", (order_id,))
            created_order["items"] = [dict(r) for r in c.fetchall()]

            database.enqueue_sync_event(
                c,
                "order_completed" if status == "completed" else "order_created",
                {"order": created_order},
                branch_id=branch_id
            )
            c.execute("COMMIT")
            conn.close()

            sync_worker.trigger_flush()
            return {
                "status": "success",
                "order": created_order,
                "message": f"تم تسجيل الفاتورة بنجاح #{next_check}"
            }

        except Exception as e:
            try:
                c.execute("ROLLBACK")
            except Exception:
                pass
            conn.close()
            raise e


@app.post("/api/orders")
async def create_order_endpoint(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_pos_token: Optional[str] = Header(default=None)
):
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload")
    user = _extract_session_user(authorization, x_pos_token)
    return _execute_create_order(body, session_user=user)


@app.get("/api/orders")
def list_orders(limit: int = 80, order_type: Optional[str] = None, search: Optional[str] = None):
    conn = database.get_db()
    c = conn.cursor()
    query = """
        SELECT o.*, COALESCE(NULLIF(o.courier_phone, ''), cr.phone, '') as courier_phone
        FROM orders o
        LEFT JOIN couriers cr ON cr.id = o.courier_id
    """
    conditions = []
    params: List[Any] = []
    if order_type:
        conditions.append("o.order_type = ?")
        params.append(order_type)
    if search and search.strip():
        s = f"%{search.strip()}%"
        conditions.append("(o.id LIKE ? OR CAST(o.check_number AS TEXT) LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)")
        params.extend([s, s, s, s])
    if conditions:
        query += " WHERE " + " AND ".join(conditions)
    query += " ORDER BY o.created_at DESC LIMIT ?"
    params.append(limit)

    c.execute(query, params)
    orders = [dict(r) for r in c.fetchall()]
    for o in orders:
        c.execute("SELECT * FROM order_items WHERE order_id = ?", (o["id"],))
        o["items"] = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"orders": orders, "total": len(orders)}


@app.get("/api/orders/{order_id}")
def get_order(order_id: str):
    conn = database.get_db()
    c = conn.cursor()
    c.execute("""
        SELECT o.*, COALESCE(NULLIF(o.courier_phone, ''), cr.phone, '') as courier_phone
        FROM orders o
        LEFT JOIN couriers cr ON cr.id = o.courier_id
        WHERE o.id = ? OR o.web_order_id = ?
    """, (order_id, order_id))
    order = dict_from_row(c.fetchone())
    if not order:
        conn.close()
        raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")
    c.execute("SELECT * FROM order_items WHERE order_id = ?", (order["id"],))
    order["items"] = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"order": order}


@app.put("/api/orders/{order_id}")
def update_table_order(order_id: str, data: UpdateTableOrderModel):
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("BEGIN IMMEDIATE")
        try:
            c.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
            existing = dict_from_row(c.fetchone())
            if not existing:
                conn.close()
                raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")

            new_status = "completed" if data.settle else "preparing"
            c.execute("""
                UPDATE orders SET
                    subtotal = ?, discount = ?, tax = ?, grand_total = ?,
                    paid_cash = ?, paid_card = ?, paid_wallet = ?, change_due = ?,
                    payment_method = ?, notes = ?, items_count = ?, status = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            """, (
                data.subtotal, data.discount, data.tax, data.grand_total,
                data.paid_cash, data.paid_card, data.paid_wallet, data.change_due,
                data.payment_method, data.notes or "", len(data.items), new_status,
                order_id
            ))

            c.execute("DELETE FROM order_items WHERE order_id = ?", (order_id,))
            for item in data.items:
                c.execute("""
                    INSERT INTO order_items (
                        order_id, product_id, product_name, unit_price, quantity,
                        subtotal, weight, weight_label, grind, seasoning, modifiers, notes
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    order_id, item.product_id, item.product_name, item.unit_price, item.quantity,
                    item.subtotal, item.weight or "", item.weight_label or "",
                    item.grind or "", item.seasoning or "", item.modifiers or "", item.notes or ""
                ))

            if existing["order_type"] == "dine_in" and existing["table_id"]:
                if data.settle:
                    c.execute("UPDATE tables_hall SET status = 'available', current_order_id = NULL, seated_at = NULL WHERE id = ?", (existing["table_id"],))
                else:
                    c.execute("UPDATE tables_hall SET status = 'occupied', current_order_id = ? WHERE id = ?", (order_id, existing["table_id"]))

            if data.settle:
                _record_order_in_shift(c, order_id)

            c.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
            updated = dict_from_row(c.fetchone())
            c.execute("SELECT * FROM order_items WHERE order_id = ?", (order_id,))
            updated["items"] = [dict(r) for r in c.fetchall()]

            if data.settle:
                database.enqueue_sync_event(c, "order_completed", {"order": updated})

            c.execute("COMMIT")
            conn.close()
            if data.settle:
                sync_worker.trigger_flush()
            return {
                "status": "success",
                "order": updated,
                "message": "تم سداد وإغلاق حساب الطاولة بنجاح" if data.settle else "تم تحديث طلب الطاولة وحفظه"
            }
        except HTTPException:
            try:
                c.execute("ROLLBACK")
            except Exception:
                pass
            raise
        except Exception as e:
            try:
                c.execute("ROLLBACK")
            except Exception:
                pass
            conn.close()
            raise e


@app.post("/api/orders/{order_id}/cancel")
def cancel_order(
    order_id: str,
    data: Optional[CancelOrderModel] = Body(default=None),
    authorization: Optional[str] = Header(default=None),
    x_pos_token: Optional[str] = Header(default=None)
):
    actor = _extract_session_user(authorization, x_pos_token)
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
        ord_row = dict_from_row(c.fetchone())
        if not ord_row:
            conn.close()
            raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")

        reason = (data.reason if data and data.reason else "إلغاء / مرتجع")
        c.execute("BEGIN IMMEDIATE")
        c.execute("UPDATE orders SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?", (order_id,))
        if ord_row.get("order_type") == "dine_in" and ord_row.get("table_id"):
            c.execute("UPDATE tables_hall SET status = 'available', current_order_id = NULL, seated_at = NULL WHERE current_order_id = ?", (order_id,))
        if ord_row.get("courier_id"):
            c.execute("SELECT COUNT(*) FROM orders WHERE courier_id = ? AND status = 'delivering' AND id != ?", (ord_row["courier_id"], order_id))
            if c.fetchone()[0] == 0:
                c.execute("UPDATE couriers SET status = 'available' WHERE id = ?", (ord_row["courier_id"],))

        actor_name = actor["full_name"] if actor else (ord_row.get("cashier_name") or "كاشير")
        actor_role = actor["role"] if actor else "cashier"
        database.log_audit(c, actor_name, actor_role, "CANCEL_ORDER", f"إلغاء الطلب {order_id} ({ord_row['grand_total']} ج.م) - {reason}", "warning")
        database.enqueue_sync_event(c, "order_cancelled", {"orderId": order_id, "reason": reason, "actor": actor_name, "role": actor_role})
        if ord_row.get("is_web_order") and ord_row.get("web_order_id"):
            database.enqueue_sync_event(c, "web_order_status", {"webOrderId": ord_row["web_order_id"], "orderId": order_id, "status": "cancelled", "note": f"تم إلغاء الطلب: {reason}"})
        c.execute("COMMIT")
        conn.close()

    if ord_row.get("is_web_order") and ord_row.get("web_order_id"):
        sync_worker.update_web_order_status(ord_row["web_order_id"], "cancelled")

    sync_worker.trigger_flush()
    broadcast_sync({"event": "web_order_updated", "order_id": order_id})
    return {"status": "success", "message": "تم إلغاء الطلب وتسجيله بسجل الرقابة والمرتجعات"}


# ----------------- Tables Management -----------------
@app.get("/api/tables")
def get_tables():
    conn = database.get_db()
    c = conn.cursor()
    c.execute("SELECT * FROM tables_hall ORDER BY section, id")
    tables = [dict(r) for r in c.fetchall()]

    for t in tables:
        if t["current_order_id"]:
            c.execute("SELECT * FROM orders WHERE id = ?", (t["current_order_id"],))
            ord_row = dict_from_row(c.fetchone())
            if ord_row:
                c.execute("SELECT * FROM order_items WHERE order_id = ?", (t["current_order_id"],))
                ord_row["items"] = [dict(r) for r in c.fetchall()]
                t["active_order"] = ord_row
            else:
                t["active_order"] = None
        else:
            t["active_order"] = None

    conn.close()
    return {"tables": tables}


@app.post("/api/tables/transfer")
def transfer_table(data: TableTransferModel):
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT * FROM tables_hall WHERE id = ?", (data.from_table_id,))
        from_tbl = dict_from_row(c.fetchone())
        c.execute("SELECT * FROM tables_hall WHERE id = ?", (data.to_table_id,))
        to_tbl = dict_from_row(c.fetchone())

        if not from_tbl or not from_tbl["current_order_id"]:
            conn.close()
            raise HTTPException(status_code=400, detail="الطاولة الأصلية غير مشغولة أو غير موجودة")
        if to_tbl and to_tbl["status"] == "occupied":
            conn.close()
            raise HTTPException(status_code=400, detail="الطاولة المحول إليها مشغولة بالفعل")

        order_id = from_tbl["current_order_id"]
        seated_at = from_tbl["seated_at"]

        c.execute("BEGIN IMMEDIATE")
        c.execute("UPDATE orders SET table_id = ? WHERE id = ?", (data.to_table_id, order_id))
        c.execute("UPDATE tables_hall SET status = 'available', current_order_id = NULL, seated_at = NULL WHERE id = ?", (data.from_table_id,))
        c.execute("UPDATE tables_hall SET status = 'occupied', current_order_id = ?, seated_at = ? WHERE id = ?", (order_id, seated_at, data.to_table_id))
        c.execute("COMMIT")
        conn.close()
    return {"status": "success", "message": f"تم تحويل الطلب من {from_tbl['name']} إلى {to_tbl['name']}"}


# ----------------- Couriers & Delivery Tracking -----------------
@app.get("/api/couriers")
def get_couriers():
    conn = database.get_db()
    c = conn.cursor()
    c.execute("""
        SELECT c.*,
            (SELECT COUNT(*) FROM orders o WHERE o.courier_id = c.id AND o.status = 'delivering') as active_orders_count
        FROM couriers c
        WHERE c.is_active = 1
        ORDER BY c.id ASC
    """)
    couriers = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"couriers": couriers}


@app.post("/api/couriers")
def create_courier(data: CourierModel):
    name, phone = data.name.strip(), data.phone.strip()
    if not name or not phone:
        raise HTTPException(status_code=400, detail="يرجى إدخال اسم الطيار ورقم التليفون")
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT COUNT(*) FROM couriers")
        cnt = c.fetchone()[0] + 1
        cid = f"C-{cnt:02d}-{uuid.uuid4().hex[:3].upper()}"
        c.execute("BEGIN IMMEDIATE")
        c.execute("INSERT INTO couriers (id, name, phone, status, is_active) VALUES (?, ?, ?, ?, 1)", (cid, name, phone, data.status or "available"))
        c.execute("COMMIT")
        c.execute("SELECT * FROM couriers WHERE id = ?", (cid,))
        created = dict_from_row(c.fetchone())
        conn.close()
    return {"status": "success", "courier": created, "message": f"تم إضافة الطيار {name} بنجاح"}


@app.put("/api/couriers/{courier_id}")
def update_courier(courier_id: str, data: CourierModel):
    name, phone = data.name.strip(), data.phone.strip()
    if not name or not phone:
        raise HTTPException(status_code=400, detail="يرجى إدخال اسم الطيار ورقم التليفون")
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT id FROM couriers WHERE id = ?", (courier_id,))
        if not c.fetchone():
            conn.close()
            raise HTTPException(status_code=404, detail="الطيار غير موجود")
        c.execute("BEGIN IMMEDIATE")
        c.execute("UPDATE couriers SET name = ?, phone = ?, status = ? WHERE id = ?", (name, phone, data.status or "available", courier_id))
        c.execute("UPDATE orders SET courier_name = ?, courier_phone = ? WHERE courier_id = ? AND status != 'completed'", (name, phone, courier_id))
        c.execute("COMMIT")
        c.execute("SELECT * FROM couriers WHERE id = ?", (courier_id,))
        updated = dict_from_row(c.fetchone())
        conn.close()
    return {"status": "success", "courier": updated, "message": f"تم تحديث بيانات الطيار {name}"}


@app.delete("/api/couriers/{courier_id}")
def delete_courier(courier_id: str):
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("BEGIN IMMEDIATE")
        c.execute("UPDATE couriers SET is_active = 0 WHERE id = ?", (courier_id,))
        c.execute("COMMIT")
        conn.close()
    return {"status": "success", "message": "تم حذف الطيار من القائمة النشطة"}


@app.get("/api/delivery/orders")
def get_delivery_orders():
    conn = database.get_db()
    c = conn.cursor()
    c.execute("""
        SELECT o.*, COALESCE(NULLIF(o.courier_phone, ''), cr.phone, '') as courier_phone
        FROM orders o
        LEFT JOIN couriers cr ON cr.id = o.courier_id
        WHERE o.order_type = 'delivery' AND (
            o.status IN ('pending_web', 'pending', 'preparing', 'ready', 'delivering')
            OR (o.status = 'completed' AND DATE(o.updated_at) = DATE('now'))
        )
        ORDER BY o.created_at DESC
        LIMIT 80
    """)
    orders = [dict(r) for r in c.fetchall()]
    for o in orders:
        c.execute("SELECT * FROM order_items WHERE order_id = ?", (o["id"],))
        o["items"] = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"orders": orders, "total": len(orders)}


@app.post("/api/delivery/ready/{order_id}")
def mark_delivery_ready(order_id: str):
    ready_note = f"تم تجهيز الطلب في {database.BRANCH_PROFILE['name']} وبانتظار خروج كابتن التوصيل 📦"
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT is_web_order, web_order_id FROM orders WHERE id = ?", (order_id,))
        ord_info = c.fetchone()
        if not ord_info:
            conn.close()
            raise HTTPException(status_code=404, detail="الطلب غير موجود")
        c.execute("BEGIN IMMEDIATE")
        c.execute("UPDATE orders SET status = 'ready', updated_at = CURRENT_TIMESTAMP WHERE id = ?", (order_id,))
        c.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
        ready_ord = dict_from_row(c.fetchone())
        c.execute("SELECT * FROM order_items WHERE order_id = ?", (order_id,))
        ready_ord["items"] = [dict(r) for r in c.fetchall()]
        database.enqueue_sync_event(c, "order_updated", {"order": ready_ord})
        if ord_info["is_web_order"] and ord_info["web_order_id"]:
            database.enqueue_sync_event(c, "web_order_status", {
                "webOrderId": ord_info["web_order_id"],
                "orderId": order_id,
                "status": "ready",
                "note": ready_note
            })
        c.execute("COMMIT")
        conn.close()

    if ord_info["is_web_order"] and ord_info["web_order_id"]:
        sync_worker.update_web_order_status(ord_info["web_order_id"], "ready", ready_note)
    sync_worker.trigger_flush()
    broadcast_sync({"event": "web_order_updated", "order_id": order_id})
    return {"status": "success", "message": "الطلب جاهز الآن بانتظار خروج الطيار"}


@app.post("/api/delivery/dispatch")
def dispatch_courier(data: DispatchCourierModel):
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT name, phone FROM couriers WHERE id = ?", (data.courier_id,))
        courier_row = c.fetchone()
        courier_name = courier_row["name"] if courier_row else "غير محدد"
        courier_phone = courier_row["phone"] if courier_row else ""
        dispatch_note = f"خرج الطلب الآن مع {courier_name} ({courier_phone}) 🛵"

        web_updates = []
        c.execute("BEGIN IMMEDIATE")
        for oid in data.order_ids:
            c.execute("""
                UPDATE orders
                SET status = 'delivering', courier_id = ?, courier_name = ?, courier_phone = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            """, (data.courier_id, courier_name, courier_phone, oid))
            c.execute("SELECT * FROM orders WHERE id = ?", (oid,))
            disp_ord = dict_from_row(c.fetchone())
            if disp_ord:
                c.execute("SELECT * FROM order_items WHERE order_id = ?", (oid,))
                disp_ord["items"] = [dict(r) for r in c.fetchall()]
                database.enqueue_sync_event(c, "order_updated", {"order": disp_ord})
                if disp_ord.get("is_web_order") and disp_ord.get("web_order_id"):
                    web_updates.append(disp_ord["web_order_id"])
                    database.enqueue_sync_event(c, "web_order_status", {
                        "webOrderId": disp_ord["web_order_id"],
                        "orderId": oid,
                        "status": "delivering",
                        "note": dispatch_note,
                        "courierName": courier_name,
                        "courierPhone": courier_phone,
                    })

        c.execute("UPDATE couriers SET status = 'delivering' WHERE id = ?", (data.courier_id,))
        c.execute("COMMIT")
        conn.close()

    for web_id in web_updates:
        sync_worker.update_web_order_status(web_id, "delivering", dispatch_note)
    sync_worker.trigger_flush()
    broadcast_sync({"event": "courier_dispatched", "order_ids": data.order_ids, "courier_id": data.courier_id})
    return {"status": "success", "message": f"تم تسليم {len(data.order_ids)} طلب للطيار {courier_name}"}


@app.post("/api/delivery/complete/{order_id}")
def complete_delivery_order(order_id: str):
    complete_note = f"تم تسليم الطلب بنجاح من {database.BRANCH_PROFILE['name']}. بالهناء والشفاء ✨"
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT courier_id, is_web_order, web_order_id FROM orders WHERE id = ?", (order_id,))
        ord_row = c.fetchone()
        if not ord_row:
            conn.close()
            raise HTTPException(status_code=404, detail="الطلب غير موجود")

        courier_id = ord_row["courier_id"]
        is_web = ord_row["is_web_order"]
        web_id = ord_row["web_order_id"]

        c.execute("BEGIN IMMEDIATE")
        c.execute("UPDATE orders SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?", (order_id,))
        _record_order_in_shift(c, order_id)

        if courier_id:
            c.execute("SELECT COUNT(*) FROM orders WHERE courier_id = ? AND status = 'delivering'", (courier_id,))
            if c.fetchone()[0] == 0:
                c.execute("UPDATE couriers SET status = 'available' WHERE id = ?", (courier_id,))

        c.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
        completed_ord = dict_from_row(c.fetchone())
        c.execute("SELECT * FROM order_items WHERE order_id = ?", (order_id,))
        completed_ord["items"] = [dict(r) for r in c.fetchall()]

        database.enqueue_sync_event(c, "order_completed", {"order": completed_ord})
        if is_web and web_id:
            database.enqueue_sync_event(c, "web_order_status", {
                "webOrderId": web_id,
                "orderId": order_id,
                "status": "completed",
                "note": complete_note,
                "courierName": completed_ord.get("courier_name") or "",
                "courierPhone": completed_ord.get("courier_phone") or "",
            })
        c.execute("COMMIT")
        conn.close()

    if is_web and web_id:
        sync_worker.update_web_order_status(web_id, "completed", complete_note)
    sync_worker.trigger_flush()
    broadcast_sync({"event": "delivery_completed", "order_id": order_id})
    return {"status": "success", "message": "تم تحصيل وتوصيل الطلب بنجاح"}


@app.get("/api/customers/lookup")
def lookup_customer(phone: str = Query(...)):
    conn = database.get_db()
    c = conn.cursor()
    c.execute("SELECT * FROM customers WHERE phone LIKE ? LIMIT 5", (f"%{phone}%",))
    customers = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"customers": customers}


# ----------------- Shift, Expenses, Deposits & Safe Drops -----------------
@app.post("/api/shift/expense")
def add_shift_expense(
    data: ShiftExpenseModel,
    authorization: Optional[str] = Header(default=None),
    x_pos_token: Optional[str] = Header(default=None)
):
    actor = _extract_session_user(authorization, x_pos_token)
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT id, shift_number, cashier_name FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1")
        shift = c.fetchone()
        if not shift:
            conn.close()
            raise HTTPException(status_code=400, detail="لا يوجد شيفت مفتوح حالياً")

        shift_id = shift["id"]
        shift_num = shift["shift_number"]
        cashier = actor["full_name"] if actor else shift["cashier_name"]

        c.execute("BEGIN IMMEDIATE")
        c.execute("""
            INSERT INTO shift_expenses (shift_id, type, title, amount, notes)
            VALUES (?, ?, ?, ?, ?)
        """, (shift_id, data.type, data.title, data.amount, data.notes or ""))

        if data.type in ("expense", "safe_drop"):
            c.execute("UPDATE shifts SET total_expenses = total_expenses + ? WHERE id = ?", (data.amount, shift_id))
        elif data.type == "deposit":
            c.execute("UPDATE shifts SET opening_cash = opening_cash + ? WHERE id = ?", (data.amount, shift_id))

        database.enqueue_sync_event(c, "cash_movement", {
            "type": data.type,
            "title": data.title,
            "amount": data.amount,
            "cashierName": cashier,
            "shiftNumber": shift_num,
        })
        database.log_audit(c, cashier, actor["role"] if actor else "cashier", f"SHIFT_{data.type.upper()}", f"{data.title}: {data.amount} ج.م")
        c.execute("COMMIT")
        conn.close()

    sync_worker.trigger_flush()
    return {"status": "success", "message": f"تم تسجيل {data.title} بقيمة {data.amount} ج.م"}


@app.get("/api/shift/current")
def get_current_shift():
    conn = database.get_db()
    c = conn.cursor()
    c.execute("SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1")
    shift = dict_from_row(c.fetchone())
    if not shift:
        c.execute("SELECT COALESCE(MAX(shift_number), 0) + 1 FROM shifts")
        next_num = c.fetchone()[0]
        conn.close()
        return {"shift": None, "next_shift_number": next_num}

    shift_id = shift["id"]
    c.execute("SELECT * FROM shift_expenses WHERE shift_id = ? ORDER BY created_at DESC", (shift_id,))
    expenses = [dict(r) for r in c.fetchall()]

    c.execute("""
        SELECT COALESCE(SUM(CASE WHEN payment_method = 'wallet' THEN grand_total ELSE paid_wallet END), 0)
        FROM orders WHERE shift_id = ? AND status = 'completed'
    """, (shift_id,))
    total_wallet = float(c.fetchone()[0] or 0.0)

    expected_cash = (shift["opening_cash"] + shift["total_cash"]) - shift["total_expenses"]
    shift["expected_cash_drawer"] = expected_cash
    shift["total_wallet"] = total_wallet
    shift["expenses_list"] = expenses

    c.execute("""
        SELECT order_type, COUNT(*) as count, COALESCE(SUM(grand_total), 0) as total
        FROM orders WHERE shift_id = ? AND status != 'cancelled'
        GROUP BY order_type
    """, (shift_id,))
    shift["sales_breakdown"] = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"shift": shift}


@app.post("/api/shift/close")
def close_shift(
    data: CloseShiftModel,
    authorization: Optional[str] = Header(default=None),
    x_pos_token: Optional[str] = Header(default=None)
):
    actor = _extract_session_user(authorization, x_pos_token)
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1")
        shift = dict_from_row(c.fetchone())
        if not shift:
            conn.close()
            raise HTTPException(status_code=400, detail="لا يوجد شيفت مفتوح لإغلاقه")

        shift_id = shift["id"]
        expected_cash = (shift["opening_cash"] + shift["total_cash"]) - shift["total_expenses"]
        diff = data.closing_cash_actual - expected_cash

        c.execute("BEGIN IMMEDIATE")
        c.execute("""
            UPDATE shifts SET
                status = 'closed',
                closed_at = CURRENT_TIMESTAMP,
                closing_cash_system = ?,
                closing_cash_actual = ?,
                cash_difference = ?,
                notes = ?
            WHERE id = ?
        """, (expected_cash, data.closing_cash_actual, diff, data.notes or "", shift_id))

        c.execute("SELECT * FROM shifts WHERE id = ?", (shift_id,))
        closed = dict_from_row(c.fetchone())
        database.enqueue_sync_event(c, "shift_closed", {"shift": closed})
        database.log_audit(
            c,
            actor["full_name"] if actor else closed["cashier_name"],
            actor["role"] if actor else "cashier",
            "SHIFT_CLOSED",
            f"تقفيل شيفت #{closed['shift_number']} | المتوقع: {expected_cash:.2f} | الفعلي: {data.closing_cash_actual:.2f} | الفارق: {diff:.2f}"
        )
        c.execute("COMMIT")
        conn.close()

    sync_worker.trigger_flush()
    return {
        "status": "success",
        "shift": closed,
        "message": f"تم تقفيل الشيفت #{closed['shift_number']} بنجاح. الفارق: {diff:.2f} ج.م"
    }


@app.post("/api/shift/open")
def open_shift(
    data: OpenShiftModel,
    authorization: Optional[str] = Header(default=None),
    x_pos_token: Optional[str] = Header(default=None)
):
    actor = _extract_session_user(authorization, x_pos_token)
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("SELECT id FROM shifts WHERE status = 'open'")
        if c.fetchone():
            conn.close()
            raise HTTPException(status_code=400, detail="يوجد شيفت مفتوح بالفعل. يرجى تقفيله أولاً")

        c.execute("BEGIN IMMEDIATE")
        c.execute("""
            INSERT INTO shifts (shift_number, cashier_name, branch_id, branch_name, workstation, opening_cash, status)
            VALUES (?, ?, ?, ?, ?, ?, 'open')
        """, (
            data.shift_number,
            data.cashier_name,
            database.ACTIVE_BRANCH_ID,
            database.BRANCH_PROFILE["name"],
            f"POS-{database.BRANCH_PROFILE['num']}",
            data.opening_cash
        ))
        new_id = c.lastrowid
        c.execute("SELECT * FROM shifts WHERE id = ?", (new_id,))
        new_shift = dict_from_row(c.fetchone())
        database.enqueue_sync_event(c, "shift_opened", {"shift": new_shift})
        database.log_audit(c, actor["full_name"] if actor else data.cashier_name, actor["role"] if actor else "cashier", "SHIFT_OPENED", f"فتح شيفت #{data.shift_number} بعهدة {data.opening_cash} ج.م")
        c.execute("COMMIT")
        conn.close()

    sync_worker.trigger_flush()
    return {"status": "success", "shift": new_shift, "message": f"تم فتح الشيفت #{data.shift_number} بنجاح"}


# ----------------- Audit Logs & Settings -----------------
@app.get("/api/audit-logs")
def get_branch_audit_logs(authorization: Optional[str] = Header(default=None), x_pos_token: Optional[str] = Header(default=None)):
    _require_manager_or_supervisor(authorization, x_pos_token)
    conn = database.get_db()
    c = conn.cursor()
    c.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 120")
    logs = [dict(r) for r in c.fetchall()]
    conn.close()
    return {"logs": logs}


@app.get("/api/settings")
def get_settings():
    conn = database.get_db()
    c = conn.cursor()
    c.execute("SELECT key, value FROM settings")
    raw_settings = {r["key"]: r["value"] for r in c.fetchall()}
    conn.close()
    return {
        "settings": _effective_settings_dict(raw_settings),
        "branch": database.BRANCH_PROFILE,
        "company": branches_config.COMPANY_IDENTITY,
    }


@app.post("/api/settings")
def update_settings(
    data: Dict[str, str] = Body(...),
    authorization: Optional[str] = Header(default=None),
    x_pos_token: Optional[str] = Header(default=None)
):
    actor = _require_manager_or_supervisor(authorization, x_pos_token)
    with _db_write_lock:
        conn = database.get_db()
        c = conn.cursor()
        c.execute("BEGIN IMMEDIATE")
        for k, v in data.items():
            # Enforce immutable Company & Branch Identity: only operational keys may change!
            if k in ALLOWED_SETTING_KEYS:
                c.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (k, str(v)))
        database.log_audit(c, actor["full_name"], actor["role"], "UPDATE_SETTINGS", f"تعديل إعدادات التشغيل في {database.BRANCH_PROFILE['short_name']}")
        c.execute("COMMIT")
        conn.close()
    sync_worker.trigger_flush()
    return {"status": "success", "message": "تم حفظ إعدادات التشغيل والربط بالفرع بنجاح ✓"}


# ----------------- Static Files & UI Mounting -----------------
UI_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ui")
ASSETS_DIR = os.path.join(branches_config.BASE_DIR, "assets")
DESKTOP_ASSETS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets")

os.makedirs(UI_DIR, exist_ok=True)
os.makedirs(DESKTOP_ASSETS_DIR, exist_ok=True)

app.mount("/desktop-assets", StaticFiles(directory=DESKTOP_ASSETS_DIR), name="desktop_assets")
app.mount("/assets", StaticFiles(directory=ASSETS_DIR), name="assets")
app.mount("/ui", StaticFiles(directory=UI_DIR), name="ui")
app.mount("/", StaticFiles(directory=UI_DIR, html=True), name="root_ui")
