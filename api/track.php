<?php
// Extract ID or phone if passed in PATH_INFO
if (!empty($_SERVER['PATH_INFO'])) {
    $param = trim($_SERVER['PATH_INFO'], '/');
    if (preg_match('/^[0-9+]{8,}$/', $param)) {
        $_GET['phone'] = $param;
    } else {
        $_GET['id'] = $param;
    }
}

$_GET['endpoint'] = 'track';
require_once __DIR__ . '/index.php';
