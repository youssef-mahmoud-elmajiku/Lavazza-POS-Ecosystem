import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fastapi.testclient import TestClient
from api import app

client = TestClient(app)

endpoints = [
    ('/', 200, 'HTML root'),
    ('/pos.css', 200, 'CSS stylesheet'),
    ('/pos.js', 200, 'JS application code'),
    ('/receipt.css', 200, 'Thermal receipt CSS'),
    ('/api/status', 200, 'System status & active shift'),
    ('/api/catalog', 200, 'Full 203 product catalog'),
    ('/api/tables', 200, '17 Hall tables'),
    ('/api/couriers', 200, 'Delivery couriers'),
    ('/api/web-orders/pending', 200, 'Pending web orders endpoint'),
    ('/api/delivery/orders', 200, 'Delivery dispatch orders'),
    ('/api/settings', 200, 'Store & printer settings')
]

all_ok = True
print("=== VERIFYING ALL CORE POS ENDPOINTS & ASSETS ===")
for path, expected_status, label in endpoints:
    resp = client.get(path)
    ok = (resp.status_code == expected_status)
    if not ok: all_ok = False
    print(f"[{'✓' if ok else '✗'}] {path.ljust(25)} -> HTTP {resp.status_code} ({label})")

assert all_ok, "Some endpoints failed!"
print("\n>>> ALL SYSTEM ENDPOINTS AND ASSETS ARE 100% OPERATIONAL! <<<")
