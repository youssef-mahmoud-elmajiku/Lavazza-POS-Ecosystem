<?php
/**
 * Bon Lavazza - Production RESTful API Router (PHP)
 * Full MySQL persistence and 100% feature parity with Node backend.
 */

error_reporting(E_ALL);
ini_set('display_errors', '0');

// Global Headers for JSON, UTF-8 and CORS
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PATCH, OPTIONS, HEAD');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');

// Handle CORS Preflight
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/catalog.php';
require_once __DIR__ . '/auth.php';

// Parse Route and Method
$method = $_SERVER['REQUEST_METHOD'];

// Extract route path from query or REQUEST_URI
$route = '';
if (!empty($_GET['endpoint'])) {
    $route = trim($_GET['endpoint'], '/');
} else {
    $uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    // Remove base directory or /api prefix
    $pos = strpos($uri, '/api');
    if ($pos !== false) {
        $route = trim(substr($uri, $pos + 4), '/');
    }
}
// Normalize route by stripping any .php extension (e.g. admin.php/orders -> admin/orders)
$route = str_replace('.php', '', $route);

// Helper to read JSON request body
function getJsonInput() {
    $raw = file_get_contents('php://input');
    if (empty($raw)) return [];
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

try {
    // -------------------------------------------------------------
    // 1. System Health Check
    // -------------------------------------------------------------
    if ($route === 'health' && $method === 'GET') {
        $db = getDB();
        $stmt = $db->query("SELECT COUNT(*) AS total FROM `orders`");
        $totalOrders = (int)$stmt->fetchColumn();

        echo json_encode([
            'status' => 'healthy',
            'roastery' => 'بن لفازا - الفيوم (LAVAZZA)',
            'backend' => 'PHP/MySQL (InfinityFree Production)',
            'timestamp' => date('c'),
            'database' => [
                'connected' => true,
                'totalOrders' => $totalOrders
            ]
        ], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
        exit;
    }

    // -------------------------------------------------------------
    // 2. Authoritative Live Catalog
    // -------------------------------------------------------------
    if ($route === 'catalog' && $method === 'GET') {
        $beans = CatalogEngine::getBeans();
        $tools = CatalogEngine::getTools();
        $branches = CatalogEngine::getBranches();
        $branchMenu = CatalogEngine::getBranchMenu();

        echo json_encode([
            'success' => true,
            'beansCount' => count($beans),
            'toolsCount' => count($tools),
            'beans' => $beans,
            'tools' => $tools,
            'branchMenu' => $branchMenu,
            'branches' => $branches
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // -------------------------------------------------------------
    // 3. Create Verified Order (POST /api/orders)
    // -------------------------------------------------------------
    if ($route === 'orders' && $method === 'POST') {
        $body = getJsonInput();

        // Bot Honeypot Check
        if (!empty($body['website'])) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'تم رفض الطلب بواسطة نظام الحماية التلقائي.']);
            exit;
        }

        // Validate Customer Data
        $cust = $body['customer'] ?? [];
        $name = trim($cust['name'] ?? '');
        $phone = trim($cust['phone'] ?? '');
        $address = trim($cust['address'] ?? '');
        $branchId = trim($cust['branchId'] ?? 'ring-road-1');
        $branchName = trim($cust['branchName'] ?? 'فرع الدائري (دخلة ابشواي)');
        $notes = trim($cust['notes'] ?? '');

        if (mb_strlen($name) < 3) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'يرجى إدخال اسم العميل بشكل صحيح (3 أحرف على الأقل).'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // Clean Egyptian phone numbers
        $cleanPhone = preg_replace('/[^\d+]/', '', $phone);
        if (mb_strlen($cleanPhone) < 10) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'يرجى إدخال رقم هاتف محمول صالح للتواصل.'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        if (mb_strlen($address) < 5) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'يرجى كتابة عنوان التوصيل بالتفصيل داخل محافظة الفيوم.'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // Authoritative Server-side Price Calculation
        $pricedOrder = CatalogEngine::validateOrderPayload($body);

        // Generate Order ID: LVZ-<timestamp>-<rand>
        $orderId = 'LVZ-' . time() . '-' . strtoupper(substr(bin2hex(random_bytes(2)), 0, 4));

        $clientIp = $_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['HTTP_X_FORWARDED_FOR'] ?? $_SERVER['REMOTE_ADDR'] ?? 'unknown';
        $userAgent = $_SERVER['HTTP_USER_AGENT'] ?? 'unknown';

        $history = [
            [
                'status' => 'pending',
                'timestamp' => date('c'),
                'note' => 'تم استلام الطلب بنجاح عبر المتجر الإلكتروني'
            ]
        ];

        // Save into MySQL
        $db = getDB();
        $stmt = $db->prepare("
            INSERT INTO `orders` (
                `id`, `status`, `customer_name`, `customer_phone`, `customer_address`,
                `branch_id`, `branch_name`, `notes`, `items_json`, `pricing_json`,
                `history_json`, `client_ip`, `user_agent`, `created_at`, `updated_at`
            ) VALUES (
                :id, 'pending', :name, :phone, :address,
                :branch_id, :branch_name, :notes, :items, :pricing,
                :history, :ip, :ua, NOW(), NOW()
            )
        ");

        $stmt->execute([
            ':id'          => $orderId,
            ':name'        => $name,
            ':phone'       => $cleanPhone,
            ':address'     => $address,
            ':branch_id'   => $branchId,
            ':branch_name' => $branchName,
            ':notes'       => $notes,
            ':items'       => json_encode($pricedOrder['items'], JSON_UNESCAPED_UNICODE),
            ':pricing'     => json_encode($pricedOrder['pricing'], JSON_UNESCAPED_UNICODE),
            ':history'     => json_encode($history, JSON_UNESCAPED_UNICODE),
            ':ip'          => $clientIp,
            ':ua'          => substr($userAgent, 0, 250)
        ]);

        // Construct Official WhatsApp Message
        $waText = "*طلب دليفري جديد من متجر بن لفازا الرسمي ☕*\n";
        $waText .= "*كود التتبع:* {$orderId}\n";
        $waText .= "*العميل:* {$name}\n";
        $waText .= "*الهاتف:* {$cleanPhone}\n";
        $waText .= "*العنوان:* {$address}\n";
        $waText .= "*الفرع الأقرب المجهز للطلب:* {$branchName} 🏛️ (لتوصيل أسرع)\n";
        if (!empty($notes)) {
            $waText .= "*ملاحظات إضافية:* {$notes}\n";
        }
        $waText .= "\n*المنتجات المطلوبة:*\n";

        foreach ($pricedOrder['items'] as $idx => $it) {
            $num = $idx + 1;
            if ($it['type'] === 'bean') {
                $waText .= "{$num}. *{$it['name']}* ({$it['weightLabel']})\n";
                $waText .= "   - الطحن: {$it['grind']}\n";
                $waText .= "   - التحويج: {$it['seasoning']}\n";
                $waText .= "   - الكمية: {$it['quantity']} × {$it['unitPrice']} ج = *{$it['subtotal']} ج.م*\n";
            } else {
                $waText .= "{$num}. *{$it['name']}* (أداة تحضير)\n";
                $waText .= "   - الكمية: {$it['quantity']} × {$it['unitPrice']} ج = *{$it['subtotal']} ج.م*\n";
            }
        }

        $waText .= "\n*الحساب الإجمالي:* {$pricedOrder['pricing']['subtotal']} ج.م\n";
        $waText .= "*خدمة التوصيل بالفيوم:* " . ($pricedOrder['pricing']['isFreeDelivery'] ? 'مجاني (طلب أكثر من 500 ج)' : $pricedOrder['pricing']['deliveryFee'] . ' ج.م') . "\n";
        $waText .= "*الإجمالي النهائي المطلوب:* *{$pricedOrder['pricing']['grandTotal']} ج.م*\n";
        $waText .= "\n📍 تتبع حالة طلبك لحظياً: https://lavazza.ct.ws/index.html#track={$orderId}";

        $whatsappUrl = 'https://wa.me/' . DISPATCH_WHATSAPP . '?text=' . rawurlencode($waText);

        $savedOrder = [
            'id' => $orderId,
            'status' => 'pending',
            'customer' => [
                'name' => $name,
                'phone' => $cleanPhone,
                'address' => $address,
                'branchId' => $branchId,
                'branchName' => $branchName,
                'notes' => $notes
            ],
            'items' => $pricedOrder['items'],
            'pricing' => $pricedOrder['pricing'],
            'createdAt' => date('c'),
            'history' => $history
        ];

        http_response_code(201);
        echo json_encode([
            'success' => true,
            'message' => 'تم تسجيل طلبك وتجهيزه بنجاح!',
            'orderId' => $orderId,
            'order' => $savedOrder,
            'whatsappUrl' => $whatsappUrl
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // -------------------------------------------------------------
    // 4 & 5. Customer Order Tracking (By Order ID or Phone Number)
    // -------------------------------------------------------------
    $isTrackingRoute = ($route === 'track' || $route === 'orders' || strpos($route, 'orders/') === 0 || strpos($route, 'track/') === 0);

    if ($isTrackingRoute && $method === 'GET') {
        // Universal Search Query Extractor (Supports ID, Phone, Query, URI, PATH_INFO)
        $searchQuery = trim($_GET['id'] ?? ($_GET['query'] ?? ($_GET['phone'] ?? ($_GET['order_id'] ?? ''))));
        
        if (empty($searchQuery) && !empty($_SERVER['PATH_INFO'])) {
            $searchQuery = trim($_SERVER['PATH_INFO'], '/');
        }
        
        if (empty($searchQuery)) {
            $uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
            if (preg_match('#(?:/api)?/(?:orders|track)(?:\\.php)?/([A-Za-z0-9_-]+)#', $uriPath, $m)) {
                $searchQuery = $m[1];
            } elseif (preg_match('#^(?:orders|track)/([A-Za-z0-9_-]+)$#', $route, $m)) {
                $searchQuery = $m[1];
            }
        }

        if (empty($searchQuery)) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'error' => 'يرجى إدخال كود الطلب أو رقم الهاتف للاستعلام عن الطلبات.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $db = getDB();

        // 1. First, attempt exact Order ID lookup
        $stmt = $db->prepare("SELECT * FROM `orders` WHERE `id` = :id LIMIT 1");
        $stmt->execute([':id' => $searchQuery]);
        $row = $stmt->fetch();

        if ($row) {
            $items = json_decode($row['items_json'], true) ?: [];
            $pricing = json_decode($row['pricing_json'], true) ?: [];
            $history = json_decode($row['history_json'], true) ?: [];

            $publicView = [
                'id' => $row['id'],
                'status' => $row['status'],
                'createdAt' => $row['created_at'],
                'updatedAt' => $row['updated_at'],
                'branchName' => $row['branch_name'],
                'itemsCount' => count($items),
                'items' => array_map(function($it) {
                    return [
                        'name' => $it['name'] ?? '',
                        'type' => $it['type'] ?? 'bean',
                        'weightLabel' => $it['weightLabel'] ?? '',
                        'quantity' => $it['quantity'] ?? 1,
                        'subtotal' => $it['subtotal'] ?? 0
                    ];
                }, $items),
                'pricing' => $pricing,
                'history' => $history
            ];

            echo json_encode([
                'success' => true,
                'order' => $publicView
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // 2. Second, attempt Phone number lookup
        $cleanPhone = preg_replace('/[^\d+]/', '', $searchQuery);
        if (mb_strlen($cleanPhone) >= 8) {
            $stmtPhone = $db->prepare("SELECT * FROM `orders` WHERE `customer_phone` LIKE :phone ORDER BY `created_at` DESC LIMIT 20");
            $stmtPhone->execute([':phone' => '%' . substr($cleanPhone, -8) . '%']);
            $rows = $stmtPhone->fetchAll();

            if (count($rows) > 0) {
                $orders = [];
                foreach ($rows as $r) {
                    $items = json_decode($r['items_json'], true) ?: [];
                    $pricing = json_decode($r['pricing_json'], true) ?: [];
                    $orders[] = [
                        'id' => $r['id'],
                        'status' => $r['status'],
                        'createdAt' => $r['created_at'],
                        'grandTotal' => $pricing['grandTotal'] ?? 0,
                        'itemsCount' => count($items)
                    ];
                }

                echo json_encode([
                    'success' => true,
                    'total' => count($orders),
                    'orders' => $orders
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }
        }

        // Not found
        http_response_code(404);
        echo json_encode([
            'success' => false,
            'error' => 'لم نتمكن من العثور على طلب بهذا الكود أو رقم الهاتف. يرجى التأكد من الرقم.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // -------------------------------------------------------------
    // 6. Admin Login (POST /api/admin/login)
    // -------------------------------------------------------------
    if (($route === 'admin/login' || $route === 'admin_login') && $method === 'POST') {
        $body = getJsonInput();
        $password = trim($body['password'] ?? '');

        if ($password !== ADMIN_SECRET) {
            http_response_code(401);
            echo json_encode([
                'success' => false,
                'error' => 'كلمة المرور غير صحيحة.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $token = generateAdminToken();
        echo json_encode([
            'success' => true,
            'message' => 'تم تسجيل الدخول بنجاح إلى لوحة الإدارة',
            'token' => $token
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // -------------------------------------------------------------
    // 7. Admin Orders List (GET /api/admin/orders)
    // -------------------------------------------------------------
    if (($route === 'admin/orders' || $route === 'admin_orders') && $method === 'GET' && empty($orderIdParam)) {
        checkAdminAuthOrExit();

        $status = $_GET['status'] ?? 'all';
        $branchId = $_GET['branchId'] ?? 'all';
        $search = trim($_GET['search'] ?? '');
        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = max(1, min(100, (int)($_GET['limit'] ?? 50)));
        $offset = ($page - 1) * $limit;

        $conditions = [];
        $params = [];

        if ($status !== 'all' && !empty($status)) {
            $conditions[] = "`status` = :status";
            $params[':status'] = $status;
        }

        if ($branchId !== 'all' && !empty($branchId)) {
            $conditions[] = "`branch_id` = :branchId";
            $params[':branchId'] = $branchId;
        }

        if (!empty($search)) {
            $conditions[] = "(`id` LIKE :search OR `customer_name` LIKE :search OR `customer_phone` LIKE :search)";
            $params[':search'] = '%' . $search . '%';
        }

        $whereClause = count($conditions) > 0 ? 'WHERE ' . implode(' AND ', $conditions) : '';

        $db = getDB();
        // Count total
        $countStmt = $db->prepare("SELECT COUNT(*) FROM `orders` {$whereClause}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        // Fetch paginated
        $sql = "SELECT * FROM `orders` {$whereClause} ORDER BY `created_at` DESC LIMIT {$limit} OFFSET {$offset}";
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $orders = [];
        foreach ($rows as $r) {
            $orders[] = [
                'id' => $r['id'],
                'status' => $r['status'],
                'customer' => [
                    'name' => $r['customer_name'],
                    'phone' => $r['customer_phone'],
                    'address' => $r['customer_address'],
                    'branchId' => $r['branch_id'],
                    'branchName' => $r['branch_name'],
                    'notes' => $r['notes']
                ],
                'items' => json_decode($r['items_json'], true) ?: [],
                'pricing' => json_decode($r['pricing_json'], true) ?: [],
                'history' => json_decode($r['history_json'], true) ?: [],
                'clientMeta' => [
                    'ip' => $r['client_ip'],
                    'userAgent' => $r['user_agent']
                ],
                'createdAt' => $r['created_at'],
                'updatedAt' => $r['updated_at']
            ];
        }

        echo json_encode([
            'success' => true,
            'total' => $total,
            'page' => $page,
            'limit' => $limit,
            'orders' => $orders
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // -------------------------------------------------------------
    // 8. Admin Update Order Status (PATCH or POST /api/admin/orders/:id)
    // -------------------------------------------------------------
    $adminUpdateId = $_GET['id'] ?? '';
    if (empty($adminUpdateId) && preg_match('#^admin/orders/([A-Za-z0-9_-]+)$#', $route, $m)) {
        $adminUpdateId = $m[1];
    }
    if (empty($adminUpdateId) && !empty($_SERVER['PATH_INFO'])) {
        if (preg_match('#orders/([A-Za-z0-9_-]+)#', $_SERVER['PATH_INFO'], $m)) {
            $adminUpdateId = $m[1];
        }
    }
    if (empty($adminUpdateId)) {
        $uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
        if (preg_match('#(?:/api)?/admin(?:\\.php)?/orders/([A-Za-z0-9_-]+)#', $uriPath, $m)) {
            $adminUpdateId = $m[1];
        }
    }

    if (!empty($adminUpdateId) && (strpos($route, 'admin/orders') === 0 || $route === 'admin_order_update' || $route === 'admin_order') && ($method === 'PATCH' || $method === 'POST')) {
        checkAdminAuthOrExit();

        $body = getJsonInput();
        $newStatus = trim($body['status'] ?? '');
        $note = trim($body['note'] ?? '');

        $validStatuses = ['pending', 'preparing', 'delivering', 'completed', 'cancelled'];
        if (!in_array($newStatus, $validStatuses)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => "حالة الطلب غير صالحة: {$newStatus}"], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $db = getDB();
        $stmt = $db->prepare("SELECT * FROM `orders` WHERE `id` = :id LIMIT 1");
        $stmt->execute([':id' => $adminUpdateId]);
        $order = $stmt->fetch();

        if (!$order) {
            http_response_code(404);
            echo json_encode(['success' => false, 'error' => 'الطلب غير موجود.'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $history = json_decode($order['history_json'], true) ?: [];
        $statusLabels = [
            'pending' => 'قيد المراجعة',
            'preparing' => 'جاري التحميص والتجهيز بالفرع',
            'delivering' => 'خرج مع المندوب للتوصيل',
            'completed' => 'تم التسليم بنجاح للعميل',
            'cancelled' => 'تم إلغاء الطلب'
        ];

        $history[] = [
            'status' => $newStatus,
            'timestamp' => date('c'),
            'note' => $note ?: ($statusLabels[$newStatus] ?? $newStatus)
        ];

        $updateStmt = $db->prepare("
            UPDATE `orders` 
            SET `status` = :st, `history_json` = :hist, `updated_at` = NOW() 
            WHERE `id` = :id
        ");
        $updateStmt->execute([
            ':st' => $newStatus,
            ':hist' => json_encode($history, JSON_UNESCAPED_UNICODE),
            ':id' => $adminUpdateId
        ]);

        echo json_encode([
            'success' => true,
            'message' => 'تم تحديث حالة الطلب بنجاح',
            'order' => [
                'id' => $adminUpdateId,
                'status' => $newStatus,
                'history' => $history
            ]
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // -------------------------------------------------------------
    // 9. Admin Stats (GET /api/admin/stats)
    // -------------------------------------------------------------
    if (($route === 'admin/stats' || $route === 'admin_stats') && $method === 'GET') {
        checkAdminAuthOrExit();

        $db = getDB();

        // 1. Total orders
        $totalOrders = (int)$db->query("SELECT COUNT(*) FROM `orders`")->fetchColumn();

        // 2. Today's orders
        $todayOrders = (int)$db->query("SELECT COUNT(*) FROM `orders` WHERE DATE(`created_at`) = CURDATE()")->fetchColumn();

        // 3. Counts by status
        $statusRows = $db->query("SELECT `status`, COUNT(*) as cnt FROM `orders` GROUP BY `status`")->fetchAll();
        $byStatus = [
            'pending' => 0,
            'preparing' => 0,
            'delivering' => 0,
            'completed' => 0,
            'cancelled' => 0
        ];
        foreach ($statusRows as $sr) {
            $byStatus[$sr['status']] = (int)$sr['cnt'];
        }

        // 4. Today's estimated revenue
        $todayOrdersRows = $db->query("SELECT `pricing_json` FROM `orders` WHERE DATE(`created_at`) = CURDATE() AND `status` != 'cancelled'")->fetchAll();
        $todayRevenue = 0;
        foreach ($todayOrdersRows as $tor) {
            $p = json_decode($tor['pricing_json'], true);
            if (!empty($p['grandTotal'])) {
                $todayRevenue += (float)$p['grandTotal'];
            }
        }

        // 5. Total revenue
        $allCompletedRows = $db->query("SELECT `pricing_json` FROM `orders` WHERE `status` = 'completed'")->fetchAll();
        $totalRevenue = 0;
        foreach ($allCompletedRows as $acr) {
            $p = json_decode($acr['pricing_json'], true);
            if (!empty($p['grandTotal'])) {
                $totalRevenue += (float)$p['grandTotal'];
            }
        }

        echo json_encode([
            'success' => true,
            'stats' => [
                'todayOrders' => $todayOrders,
                'todayRevenue' => round($todayRevenue, 2),
                'totalRevenue' => round($totalRevenue, 2),
                'totalOrders' => $totalOrders,
                'pending' => $byStatus['pending'],
                'pendingCount' => $byStatus['pending'],
                'preparing' => $byStatus['preparing'],
                'preparingCount' => $byStatus['preparing'],
                'delivering' => $byStatus['delivering'],
                'deliveringCount' => $byStatus['delivering'],
                'completed' => $byStatus['completed'],
                'completedCount' => $byStatus['completed'],
                'cancelled' => $byStatus['cancelled'],
                'cancelledCount' => $byStatus['cancelled']
            ]
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // -------------------------------------------------------------
    // 10. Admin Export CSV (GET /api/admin/export)
    // -------------------------------------------------------------
    if (($route === 'admin/export' || $route === 'admin_export') && $method === 'GET') {
        checkAdminAuthOrExit();

        $db = getDB();
        $stmt = $db->query("SELECT * FROM `orders` ORDER BY `created_at` DESC LIMIT 10000");
        $allOrders = $stmt->fetchAll();

        // UTF-8 BOM for Excel
        $csv = "\xEF\xBB\xBF";
        $csv .= "كود الطلب,التاريخ,اسم العميل,رقم الهاتف,العنوان,الفرع,الحالة,إجمالي الحساب (ج.م),المنتجات\n";

        foreach ($allOrders as $o) {
            $items = json_decode($o['items_json'], true) ?: [];
            $pricing = json_decode($o['pricing_json'], true) ?: [];

            $itemsSummary = [];
            foreach ($items as $it) {
                $itemsSummary[] = ($it['name'] ?? '') . ' (x' . ($it['quantity'] ?? 1) . ')';
            }
            $itemsSummaryStr = str_replace('"', '""', implode(' | ', $itemsSummary));
            $safeAddress = str_replace('"', '""', $o['customer_address']);
            $grandTotal = $pricing['grandTotal'] ?? 0;

            $csv .= sprintf(
                "\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\"\n",
                $o['id'],
                $o['created_at'],
                $o['customer_name'],
                $o['customer_phone'],
                $safeAddress,
                $o['branch_name'],
                $o['status'],
                $grandTotal,
                $itemsSummaryStr
            );
        }

        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="lavazza-orders-' . date('Y-m-d') . '.csv"');
        echo $csv;
        exit;
    }

    // Route not found
    http_response_code(404);
    echo json_encode([
        'success' => false,
        'error' => "المسار المطلوب غير موجود: {$route}"
    ], JSON_UNESCAPED_UNICODE);

} catch (Exception $e) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'error' => $e->getMessage()
    ], JSON_UNESCAPED_UNICODE);
}
