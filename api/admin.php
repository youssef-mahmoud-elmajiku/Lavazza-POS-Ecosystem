<?php
// Extract action from PATH_INFO, query, or URI
$action = $_GET['action'] ?? ($_GET['endpoint'] ?? '');

if (empty($action) && !empty($_SERVER['PATH_INFO'])) {
    $action = trim($_SERVER['PATH_INFO'], '/');
}

if (empty($action)) {
    $uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
    if (preg_match('#(?:/api)?/admin(?:\\.php)?/([a-z_]+)#', $uriPath, $m)) {
        $action = $m[1];
    }
}

// Map action to endpoint
if ($action === 'login') {
    $_GET['endpoint'] = 'admin/login';
} elseif ($action === 'stats') {
    $_GET['endpoint'] = 'admin/stats';
} elseif ($action === 'orders' || strpos($action, 'orders') === 0) {
    $_GET['endpoint'] = 'admin/orders';
    // If order ID is in path: /admin/orders/LVZ-123
    if (preg_match('#orders/([A-Za-z0-9_-]+)#', $action, $m)) {
        $_GET['id'] = $m[1];
    }
} elseif ($action === 'export') {
    $_GET['endpoint'] = 'admin/export';
} elseif (!empty($action)) {
    $_GET['endpoint'] = 'admin/' . $action;
} else {
    $_GET['endpoint'] = 'admin/orders';
}

require_once __DIR__ . '/index.php';
