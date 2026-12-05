<?php
// Extract ID from PATH_INFO or URI (e.g. /api/orders.php/LVZ-123 or /api/orders/LVZ-123)
if (empty($_GET['id']) && !empty($_SERVER['PATH_INFO'])) {
    $_GET['id'] = trim($_SERVER['PATH_INFO'], '/');
}
if (empty($_GET['id'])) {
    $uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
    if (preg_match('#(?:/api)?/orders(?:\\.php)?/([A-Za-z0-9_-]+)#', $uriPath, $m)) {
        $_GET['id'] = $m[1];
    }
}

$_GET['endpoint'] = 'orders';
require_once __DIR__ . '/index.php';
