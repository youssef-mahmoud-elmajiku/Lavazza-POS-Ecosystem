<?php
/**
 * Bon Lavazza - Production PHP Configuration
 * Centralized settings for MySQL persistence, roastery dispatch, and admin security.
 */

// Production MySQL InfinityFree Credentials
define('DB_HOST', 'sql309.infinityfree.com');
define('DB_NAME', 'if0_39017904_lavazza');
define('DB_USER', 'if0_39017904');
define('DB_PASS', 'cabo1295');
define('DB_PORT', 3306);

// Admin Credentials & HMAC Salt
define('ADMIN_SECRET', 'lavazza@2026#fayoum');
define('ADMIN_SALT', 'lavazza_secret_salt_v2');

// Roastery Dispatch Contacts (Fayoum)
define('DISPATCH_WHATSAPP', '201018215013');
define('DISPATCH_PHONE', '01012706862');
define('DISPATCH_WHOLESALE', '201012706862');
define('CURRENCY', 'ج.م');
define('DELIVERY_FEE', 15);
define('FREE_DELIVERY_THRESHOLD', 500);

// Roastery Branches
$LAVAZZA_BRANCHES = [
    [
        'id' => 'ring-road-1',
        'name' => 'فرع الدائري (دخلة ابشواي)',
        'location' => 'الطريق الدائري - دخلة ابشواي السياحي - الفيوم',
        'phone' => '01012706862'
    ],
    [
        'id' => 'ring-road-2',
        'name' => 'فرع الدائري (كريستال بلاس)',
        'location' => 'الطريق الدائري - قبل قاعة كريستال بلاس - الفيوم',
        'phone' => '01018215013'
    ],
    [
        'id' => 'kayman',
        'name' => 'فرع الكيمان (شارع المدارس)',
        'location' => 'الكيمان - أمام موقف سنهور - الفيوم',
        'phone' => '01012706862'
    ],
    [
        'id' => 'damo',
        'name' => 'فرع دمو (المدخل الرئيسي)',
        'location' => 'دمو - أمام البريد مباشرة - الفيوم',
        'phone' => '01018215013'
    ]
];
