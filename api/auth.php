<?php
/**
 * Bon Lavazza - Admin Security & Authentication Handler (PHP)
 */

require_once __DIR__ . '/config.php';

function generateAdminToken() {
    $payload = 'lavazza_admin_' . round(microtime(true) * 1000);
    $hmac = hash_hmac('sha256', $payload, ADMIN_SALT);
    return base64_encode($payload) . '.' . $hmac;
}

function verifyAdminToken($token) {
    if (!$token || !is_string($token)) {
        return false;
    }

    $parts = explode('.', $token);
    if (count($parts) !== 2) {
        return false;
    }

    $payload = base64_decode($parts[0], true);
    if ($payload === false) {
        return false;
    }

    $expectedHmac = hash_hmac('sha256', $payload, ADMIN_SALT);
    return hash_equals($expectedHmac, $parts[1]);
}

function getRequestHeaders() {
    if (function_exists('getallheaders')) {
        $h = @getallheaders();
        if ($h !== false && is_array($h)) {
            return $h;
        }
    }
    if (function_exists('apache_request_headers')) {
        $h = @apache_request_headers();
        if ($h !== false && is_array($h)) {
            return $h;
        }
    }
    $headers = [];
    foreach ($_SERVER as $name => $value) {
        if (substr($name, 0, 5) === 'HTTP_') {
            $header = str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($name, 5)))));
            $headers[$header] = $value;
        }
    }
    return $headers;
}

function checkAdminAuthOrExit() {
    $token = null;

    // 1. Check $_GET and $_POST first (most robust on shared hosting / proxies)
    if (!empty($_GET['admin_token'])) {
        $token = trim((string)$_GET['admin_token']);
    } elseif (!empty($_POST['admin_token'])) {
        $token = trim((string)$_POST['admin_token']);
    }

    // 2. Check $_SERVER directly for Authorization header
    if (!$token) {
        $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
        if (strpos($auth, 'Bearer ') === 0) {
            $token = trim(substr($auth, 7));
        }
    }

    // 3. Fallback to header inspection
    if (!$token) {
        $headers = getRequestHeaders();
        foreach ($headers as $k => $v) {
            if (strtolower($k) === 'authorization' && strpos($v, 'Bearer ') === 0) {
                $token = trim(substr($v, 7));
                break;
            }
        }
    }

    if (!$token || !verifyAdminToken($token)) {
        http_response_code(401);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'success' => false,
            'error'   => 'غير مصرح لك بالوصول. يرجى تسجيل الدخول إلى لوحة إدارة المحمصة.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    return true;
}
