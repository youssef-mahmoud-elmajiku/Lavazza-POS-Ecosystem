"""
Lavazza Desktop POS - Multi-Branch Isolated SQLite Database & Data Layer
Supports 1 isolated SQLite WAL database per official website branch,
RBAC authentication (Manager / Supervisor / Cashier), Security Audit Logs,
and an Offline-First Sync Outbox queued for the Central Web Hub.
"""

import sqlite3
import json
import os
import datetime
import hashlib
import hmac
import secrets
import uuid

import branches_config

CATALOG_PATH = branches_config.CATALOG_PATH
BON_DATA_PATH = os.path.join(branches_config.BASE_DIR, "bon_lavazza_data.json")

ACTIVE_BRANCH_ID = branches_config.get_active_branch_id()
BRANCH_PROFILE = branches_config.get_branch_profile(ACTIVE_BRANCH_ID)
DB_PATH = BRANCH_PROFILE["db_path"]


def set_active_branch(branch_id: str):
    """Switch runtime database target cleanly to the specified branch profile."""
    global ACTIVE_BRANCH_ID, BRANCH_PROFILE, DB_PATH
    BRANCH_PROFILE = branches_config.get_branch_profile(branch_id)
    ACTIVE_BRANCH_ID = BRANCH_PROFILE["id"]
    DB_PATH = BRANCH_PROFILE["db_path"]
    return BRANCH_PROFILE


def get_db():
    conn = sqlite3.connect(DB_PATH, timeout=30.0, check_same_thread=False)
    conn.isolation_level = None  # Autocommit mode: readers never hold deferred locks
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA busy_timeout = 30000;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def hash_secret(secret: str) -> str:
    """Salted PBKDF2-HMAC-SHA256 hash for passwords and PINs."""
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", str(secret).encode("utf-8"), salt.encode("utf-8"), 120000)
    return f"pbkdf2${salt}${dk.hex()}"


def verify_secret(secret: str, stored_hash: str) -> bool:
    if not secret or not stored_hash:
        return False
    if stored_hash.startswith("pbkdf2$"):
        parts = stored_hash.split("$")
        if len(parts) != 3:
            return False
        _, salt, expected_hex = parts
        dk = hashlib.pbkdf2_hmac("sha256", str(secret).encode("utf-8"), salt.encode("utf-8"), 120000)
        return hmac.compare_digest(dk.hex(), expected_hex)
    return False


def enqueue_sync_event(cursor, event_type: str, payload: dict, branch_id: str = None):
    """Queue an immutable sync event inside the caller's transaction for guaranteed offline-first delivery."""
    ev_id = f"EV-{ACTIVE_BRANCH_ID}-{uuid.uuid4().hex[:12]}"
    cursor.execute("""
        INSERT INTO sync_outbox (event_id, branch_id, event_type, payload_json, status)
        VALUES (?, ?, ?, ?, 'pending')
    """, (
        ev_id,
        branch_id or ACTIVE_BRANCH_ID,
        event_type,
        json.dumps(payload, ensure_ascii=False)
    ))
    return ev_id


def log_audit(cursor, actor: str, role: str, action: str, details: str = "", severity: str = "info"):
    """Record security/operational action locally AND queue to Central Web Hub."""
    cursor.execute("""
        INSERT INTO audit_logs (actor, role, action, details, severity)
        VALUES (?, ?, ?, ?, ?)
    """, (actor or "system", role or "system", action, details, severity))
    enqueue_sync_event(cursor, "audit_log", {
        "actor": actor or "system",
        "role": role or "system",
        "action": action,
        "details": details,
        "severity": severity,
        "branch_name": BRANCH_PROFILE["name"]
    })


def init_database():
    """Create all tables, run migrations, and seed branch-specific defaults."""
    conn = get_db()
    cursor = conn.cursor()

    cursor.executescript("""
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        parent_group TEXT NOT NULL,
        icon TEXT DEFAULT '☕',
        sort_order INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category_id TEXT NOT NULL,
        parent_group TEXT NOT NULL,
        price REAL NOT NULL DEFAULT 0.0,
        roast TEXT DEFAULT '',
        price_quarter REAL DEFAULT 0.0,
        price_half REAL DEFAULT 0.0,
        price_kilo REAL DEFAULT 0.0,
        is_bean INTEGER DEFAULT 0,
        barcode TEXT DEFAULT '',
        image TEXT DEFAULT '',
        is_popular INTEGER DEFAULT 0,
        is_active INTEGER DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS tables_hall (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        section TEXT NOT NULL DEFAULT 'الصالة الرئيسية',
        capacity INTEGER DEFAULT 4,
        status TEXT DEFAULT 'available',
        current_order_id TEXT DEFAULT NULL,
        seated_at TIMESTAMP DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS couriers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        status TEXT DEFAULT 'available',
        is_active INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'cashier', -- 'owner' | 'manager' | 'supervisor' | 'cashier'
        password_hash TEXT NOT NULL,
        pin_hash TEXT NOT NULL,
        is_active INTEGER DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor TEXT NOT NULL,
        role TEXT NOT NULL,
        action TEXT NOT NULL,
        details TEXT DEFAULT '',
        severity TEXT DEFAULT 'info',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sync_outbox (
        event_id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT DEFAULT 'pending',
        retry_count INTEGER DEFAULT 0,
        last_error TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        sent_at TIMESTAMP DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS shifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift_number INTEGER NOT NULL,
        cashier_name TEXT NOT NULL,
        branch_id TEXT NOT NULL DEFAULT 'ring-road-1',
        branch_name TEXT NOT NULL DEFAULT 'فرع الدائري (دخلة ابشواي)',
        workstation TEXT NOT NULL DEFAULT 'WS-01',
        opened_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        closed_at TIMESTAMP DEFAULT NULL,
        opening_cash REAL NOT NULL DEFAULT 0.0,
        closing_cash_system REAL DEFAULT 0.0,
        closing_cash_actual REAL DEFAULT 0.0,
        cash_difference REAL DEFAULT 0.0,
        total_sales REAL DEFAULT 0.0,
        total_cash REAL DEFAULT 0.0,
        total_card REAL DEFAULT 0.0,
        total_delivery REAL DEFAULT 0.0,
        total_expenses REAL DEFAULT 0.0,
        orders_count INTEGER DEFAULT 0,
        status TEXT DEFAULT 'open',
        notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS shift_expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift_id INTEGER NOT NULL,
        type TEXT NOT NULL DEFAULT 'expense', -- 'expense' | 'deposit' | 'safe_drop'
        title TEXT NOT NULL,
        amount REAL NOT NULL,
        notes TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (shift_id) REFERENCES shifts(id)
    );

    CREATE TABLE IF NOT EXISTS customers (
        phone TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        landmark TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        orders_count INTEGER DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        check_number INTEGER NOT NULL,
        order_type TEXT NOT NULL,
        status TEXT DEFAULT 'completed',
        table_id TEXT DEFAULT NULL,
        customer_name TEXT DEFAULT '',
        customer_phone TEXT DEFAULT '',
        customer_address TEXT DEFAULT '',
        courier_id TEXT DEFAULT NULL,
        courier_name TEXT DEFAULT '',
        courier_phone TEXT DEFAULT '',
        shift_id INTEGER DEFAULT 1,
        cashier_name TEXT NOT NULL DEFAULT 'كاشير الفرع',
        branch_id TEXT NOT NULL DEFAULT 'ring-road-1',
        branch_name TEXT NOT NULL DEFAULT 'فرع الدائري (دخلة ابشواي)',
        subtotal REAL NOT NULL DEFAULT 0.0,
        discount REAL DEFAULT 0.0,
        delivery_fee REAL DEFAULT 0.0,
        tax REAL DEFAULT 0.0,
        grand_total REAL NOT NULL DEFAULT 0.0,
        paid_cash REAL DEFAULT 0.0,
        paid_card REAL DEFAULT 0.0,
        paid_wallet REAL DEFAULT 0.0,
        change_due REAL DEFAULT 0.0,
        payment_method TEXT DEFAULT 'cash',
        notes TEXT DEFAULT '',
        items_count INTEGER DEFAULT 0,
        is_web_order INTEGER DEFAULT 0,
        web_order_id TEXT DEFAULT '',
        printed_at TIMESTAMP DEFAULT NULL,
        auto_accepted INTEGER DEFAULT 0,
        shift_recorded INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS order_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        unit_price REAL NOT NULL,
        quantity REAL NOT NULL DEFAULT 1,
        subtotal REAL NOT NULL,
        weight TEXT DEFAULT '',
        weight_label TEXT DEFAULT '',
        grind TEXT DEFAULT '',
        seasoning TEXT DEFAULT '',
        modifiers TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    """)

    migrate_schema(conn)
    seed_if_empty(conn)
    conn.close()


def migrate_schema(conn):
    cursor = conn.cursor()
    cursor.execute("PRAGMA table_info(orders);")
    columns = [row[1] for row in cursor.fetchall()]
    new_cols = [
        ("is_web_order", "INTEGER DEFAULT 0"),
        ("web_order_id", "TEXT DEFAULT ''"),
        ("printed_at", "TIMESTAMP DEFAULT NULL"),
        ("auto_accepted", "INTEGER DEFAULT 0"),
        ("courier_phone", "TEXT DEFAULT ''"),
        ("shift_recorded", "INTEGER DEFAULT 0"),
        ("branch_id", f"TEXT NOT NULL DEFAULT '{ACTIVE_BRANCH_ID}'"),
    ]
    for col_name, col_type in new_cols:
        if col_name not in columns:
            try:
                cursor.execute(f"ALTER TABLE orders ADD COLUMN {col_name} {col_type};")
            except Exception:
                pass

    cursor.execute("PRAGMA table_info(shifts);")
    shift_cols = [row[1] for row in cursor.fetchall()]
    if "branch_id" not in shift_cols:
        try:
            cursor.execute(f"ALTER TABLE shifts ADD COLUMN branch_id TEXT NOT NULL DEFAULT '{ACTIVE_BRANCH_ID}';")
        except Exception:
            pass

    try:
        cursor.execute("UPDATE orders SET shift_recorded = 1 WHERE status = 'completed' AND shift_recorded = 0;")
    except Exception:
        pass

    try:
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_orders_web ON orders(is_web_order, status);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_orders_web_id ON orders(web_order_id);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_orders_shift ON orders(shift_id, status);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_outbox_status ON sync_outbox(status, created_at);")
    except Exception:
        pass

    # Remove deprecated editable company/developer settings keys so they stay immutable system constants
    deprecated_keys = (
        "company_name", "company_website", "developer_name", "developer_phone",
        "store_name", "tax_number", "commercial_reg", "receipt_header",
        "phone_orders", "phone_wholesale", "remote_sync_url", "remote_sync_secret"
    )
    cursor.execute(f"DELETE FROM settings WHERE key IN ({','.join('?' * len(deprecated_keys))})", deprecated_keys)

    # Operational defaults per branch device
    branch_defaults = {
        "branch_id": BRANCH_PROFILE["id"],
        "branch_name": BRANCH_PROFILE["name"],
        "branch_address": BRANCH_PROFILE["address"],
        "branch_phone": BRANCH_PROFILE["phone"],
        "printer_type": "80mm",
        "vat_rate": "0",
        "delivery_default_fee": "15",
        "receipt_footer": "شكراً لزيارتكم بن لفازا - نتشرف بخدمتكم دائماً",
        "auto_print": "1",
        "sound_effects": "1",
        "cash_drawer": "1",
        "auto_print_web_orders": "1",
        "sound_web_orders": "1",
        "web_sync_enabled": "1",
        "central_hub_url": "http://127.0.0.1:3000",
        "hub_sync_key": "LVZ-HUB-SYNC-2026-SECURE",
    }
    for k, v in branch_defaults.items():
        if k.startswith("branch_"):
            # Keep branch identity strictly aligned with the branch executable profile
            cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (k, v))
        else:
            cursor.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))


def seed_if_empty(conn):
    cursor = conn.cursor()

    cursor.execute("SELECT COUNT(*) FROM products")
    if cursor.fetchone()[0] == 0:
        seed_catalog_data(cursor)

    cursor.execute("SELECT COUNT(*) FROM tables_hall")
    if cursor.fetchone()[0] == 0:
        seed_tables_data(cursor)

    cursor.execute("SELECT COUNT(*) FROM couriers")
    if cursor.fetchone()[0] == 0:
        seed_couriers_data(cursor)

    cursor.execute("SELECT COUNT(*) FROM users")
    if cursor.fetchone()[0] == 0:
        seed_users_data(cursor)

    cursor.execute("SELECT COUNT(*) FROM settings")
    if cursor.fetchone()[0] == 0:
        migrate_schema(conn)

    # Ensure an active open shift exists for this branch
    cursor.execute("SELECT COUNT(*) FROM shifts WHERE status = 'open'")
    if cursor.fetchone()[0] == 0:
        cursor.execute("""
            INSERT INTO shifts (shift_number, cashier_name, branch_id, branch_name, workstation, opening_cash, status)
            VALUES (1, ?, ?, ?, ?, 500.0, 'open')
        """, (
            f"كاشير {BRANCH_PROFILE['short_name']}",
            BRANCH_PROFILE["id"],
            BRANCH_PROFILE["name"],
            f"POS-{BRANCH_PROFILE['num']}"
        ))


def seed_users_data(cursor):
    users = [
        ("usr-owner", "admin", "المدير العام / المالك", "owner", "lavazza@2026#fayoum", "2026"),
        ("usr-mgr", "manager", "مدير التشغيل", "manager", "lavazza@mgr2026", "1010"),
        ("usr-sup", f"sup_{BRANCH_PROFILE['id'].replace('-', '')}", f"مشرف {BRANCH_PROFILE['short_name']}", "supervisor", "112233", "5555"),
        ("usr-cashier", "cashier", f"كاشير {BRANCH_PROFILE['short_name']}", "cashier", "1234", "1234"),
    ]
    for uid, uname, fname, role, pw, pin in users:
        cursor.execute("""
            INSERT OR IGNORE INTO users (id, username, full_name, role, password_hash, pin_hash, is_active)
            VALUES (?, ?, ?, ?, ?, ?, 1)
        """, (uid, uname, fname, role, hash_secret(pw), hash_secret(pin)))


def seed_tables_data(cursor):
    tables = [
        ("T-01", "طاولة 1", "الصالة الرئيسية", 4),
        ("T-02", "طاولة 2", "الصالة الرئيسية", 4),
        ("T-03", "طاولة 3", "الصالة الرئيسية", 2),
        ("T-04", "طاولة 4", "الصالة الرئيسية", 6),
        ("T-05", "طاولة 5", "الصالة الرئيسية", 4),
        ("T-06", "طاولة 6", "الصالة الرئيسية", 4),
        ("T-07", "طاولة 7", "الصالة الرئيسية", 2),
        ("T-08", "طاولة 8", "الصالة الرئيسية", 4),
        ("T-A", "طاولة A", "الصالة العلوية", 4),
        ("T-B", "طاولة B", "الصالة العلوية", 6),
        ("T-C", "طاولة C", "الصالة العلوية", 4),
        ("TER-01", "تراس 1", "التراس الخارجي", 4),
        ("TER-02", "تراس 2", "التراس الخارجي", 4),
        ("TER-03", "تراس 3", "التراس الخارجي", 2),
        ("TER-04", "تراس 4", "التراس الخارجي", 4),
        ("VIP-01", "صالون VIP 1", "ركن VIP", 8),
        ("VIP-02", "صالون VIP 2", "ركن VIP", 6),
    ]
    for tid, name, sec, cap in tables:
        cursor.execute(
            "INSERT OR IGNORE INTO tables_hall (id, name, section, capacity, status) VALUES (?, ?, ?, ?, 'available')",
            (tid, name, sec, cap)
        )


def seed_couriers_data(cursor):
    couriers = [
        ("C-01", f"كابتن محمود ({BRANCH_PROFILE['short_name']})", "01023456781"),
        ("C-02", f"كابتن أحمد ({BRANCH_PROFILE['short_name']})", "01134567892"),
        ("C-03", "كابتن كريم عثمان", "01245678903"),
        ("C-04", "كابتن مصطفى سيد", "01556789014"),
    ]
    for cid, name, phone in couriers:
        cursor.execute(
            "INSERT OR IGNORE INTO couriers (id, name, phone, status) VALUES (?, ?, ?, 'available')",
            (cid, name, phone)
        )


def seed_catalog_data(cursor):
    if not os.path.exists(CATALOG_PATH):
        print("Warning: catalog.json not found!")
        return

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    main_categories = [
        ("cat-hot-coffee", "قهوة ساخنة واسبريسو", "drinks", "☕", 1),
        ("cat-iced-coffee", "آيس كوفي ومثلجات", "drinks", "🧊", 2),
        ("cat-mojito", "موهيتو وريد بول", "drinks", "🍹", 3),
        ("cat-smoothie", "سموزي وفواكه", "drinks", "🥤", 4),
        ("cat-milkshake", "ميلك شيك", "drinks", "🥛", 5),
        ("cat-yogurt", "زبادي مثلج وبارفيه", "drinks", "🍦", 6),
        ("cat-fresh-juice", "عصائر طبيعية فريش", "drinks", "🍊", 7),
        ("cat-tea", "شاي ومشروبات دافئة", "drinks", "🫖", 8),
        ("cat-sodas", "مشروبات غازية وكانز", "drinks", "🥫", 9),
        ("cat-beans-signature", "توليفات لفازا الخاصة", "beans", "🫘", 10),
        ("cat-beans-origins", "بن أحادي المنشأ", "beans", "🌍", 11),
        ("cat-beans-flavored", "بن النكهات والفرنساوي", "beans", "🍫", 12),
        ("cat-beans-espresso", "خلطات الإسبريسو الفاخر", "beans", "⚡", 13),
        ("cat-market-tools", "سبرتايات وأدوات القهوة", "market", "⚗️", 20),
        ("cat-market-honey", "تمور وعسل وزيوت طبيعية", "market", "🍯", 21),
        ("cat-market-snacks", "سناكس وبسكويت وشاي جاف", "market", "🍪", 22),
    ]

    for cid, name, parent, icon, sort in main_categories:
        cursor.execute(
            "INSERT OR REPLACE INTO categories (id, name, parent_group, icon, sort_order) VALUES (?, ?, ?, ?, ?)",
            (cid, name, parent, icon, sort)
        )

    for b in catalog.get("beans", []):
        bid = b.get("id") or f"bean-{b.get('name')}"
        name = b.get("name", "")
        roast = b.get("roast") or b.get("roastLevel") or ""
        prices = b.get("prices") or {}
        p_q = float(b.get("price_quarter") or prices.get("quarter") or 0)
        p_h = float(b.get("price_half") or prices.get("half") or (p_q * 2))
        p_k = float(b.get("price_kilo") or prices.get("kilo") or (p_q * 4))
        img = b.get("image", "")

        if "لفازا" in name or "العريس" in name or "العميد" in name:
            cat_id = "cat-beans-signature"
        elif "اسبريسو" in name:
            cat_id = "cat-beans-espresso"
        elif "بندق" in name or "فرنساوي" in name or "شوكولاته" in name:
            cat_id = "cat-beans-flavored"
        else:
            cat_id = "cat-beans-origins"

        cursor.execute("""
            INSERT OR REPLACE INTO products (
                id, name, category_id, parent_group, price, roast,
                price_quarter, price_half, price_kilo, is_bean, image, is_popular
            ) VALUES (?, ?, ?, 'beans', ?, ?, ?, ?, ?, 1, ?, 1)
        """, (bid, name, cat_id, p_q, roast, p_q, p_h, p_k, img))

    menu_cats = catalog.get("menuCategories") or catalog.get("branchMenu") or []
    for mc in menu_cats:
        cname = mc.get("name", "")
        if "القهوة الساخنة" in cname:
            cat_id, parent = "cat-hot-coffee", "drinks"
        elif "آيس كوفي" in cname:
            cat_id, parent = "cat-iced-coffee", "drinks"
        elif "موخيتو" in cname or "موهيتو" in cname:
            cat_id, parent = "cat-mojito", "drinks"
        elif "سموزي" in cname:
            cat_id, parent = "cat-smoothie", "drinks"
        elif "ميلك شيك" in cname:
            cat_id, parent = "cat-milkshake", "drinks"
        elif "زبادي" in cname:
            cat_id, parent = "cat-yogurt", "drinks"
        elif "عصائر" in cname:
            cat_id, parent = "cat-fresh-juice", "drinks"
        elif "شاي" in cname:
            cat_id, parent = "cat-tea", "drinks"
        elif "غازية" in cname:
            cat_id, parent = "cat-sodas", "drinks"
        elif "تمور وعسل" in cname:
            cat_id, parent = "cat-market-honey", "market"
        elif "سناكس" in cname:
            cat_id, parent = "cat-market-snacks", "market"
        else:
            cat_id, parent = "cat-hot-coffee", "drinks"

        for item in mc.get("items", []):
            item_id = item.get("id") or f"item-{item.get('name')}"
            item_name = item.get("name", "")
            price = float(item.get("price", 0))
            is_pop = 1 if any(k in item_name for k in ("اسبريسو", "تركي", "لاتيه", "موكا")) else 0

            cursor.execute("""
                INSERT OR REPLACE INTO products (
                    id, name, category_id, parent_group, price, roast,
                    price_quarter, price_half, price_kilo, is_bean, image, is_popular
                ) VALUES (?, ?, ?, ?, ?, '', 0, 0, 0, 0, '', ?)
            """, (item_id, item_name, cat_id, parent, price, is_pop))

    for t in catalog.get("tools", []):
        tid = t.get("id") or f"tool-{t.get('name')}"
        tname = t.get("name", "")
        tprice = float(t.get("price", 0))
        timg = t.get("image", "")

        cursor.execute("""
            INSERT OR REPLACE INTO products (
                id, name, category_id, parent_group, price, roast,
                price_quarter, price_half, price_kilo, is_bean, image, is_popular
            ) VALUES (?, ?, 'cat-market-tools', 'market', ?, '', 0, 0, 0, 0, ?, 0)
        """, (tid, tname, tprice, timg))

    print(f"[{BRANCH_PROFILE['id']}] Branch database populated cleanly!")
