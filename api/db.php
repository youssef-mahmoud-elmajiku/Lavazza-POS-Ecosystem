<?php
/**
 * Bon Lavazza - Production MySQL Database Handler
 * Provides persistent PDO connection with auto-table schema creation.
 */

require_once __DIR__ . '/config.php';

function getDB() {
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }

    $dsn = sprintf(
        'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
        DB_HOST,
        DB_PORT,
        DB_NAME
    );

    $options = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::MYSQL_ATTR_INIT_COMMAND => "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci"
    ];

    try {
        $pdo = new PDO($dsn, DB_USER, DB_PASS, $options);
    } catch (PDOException $e) {
        error_log('[Lavazza DB Connection Error] ' . $e->getMessage());
        throw new Exception('تعذر الاتصال بقاعدة بيانات المتجر. يرجى مراجعة إعدادات الخادم.');
    }

    // Auto-create orders table if not present
    $createSql = "CREATE TABLE IF NOT EXISTS `orders` (
      `id` VARCHAR(32) NOT NULL,
      `status` VARCHAR(32) NOT NULL DEFAULT 'pending',
      `customer_name` VARCHAR(150) NOT NULL,
      `customer_phone` VARCHAR(32) NOT NULL,
      `customer_address` TEXT NOT NULL,
      `branch_id` VARCHAR(64) NOT NULL,
      `branch_name` VARCHAR(150) NOT NULL,
      `notes` TEXT DEFAULT NULL,
      `items_json` LONGTEXT NOT NULL,
      `pricing_json` LONGTEXT NOT NULL,
      `history_json` LONGTEXT DEFAULT NULL,
      `client_ip` VARCHAR(64) DEFAULT NULL,
      `user_agent` TEXT DEFAULT NULL,
      `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (`id`),
      KEY `idx_customer_phone` (`customer_phone`),
      KEY `idx_status` (`status`),
      KEY `idx_branch_id` (`branch_id`),
      KEY `idx_created_at` (`created_at`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";

    try {
        $pdo->exec($createSql);
    } catch (PDOException $e) {
        // Table may already exist or user lacks CREATE TABLE; continue
        error_log('[Lavazza Schema Check] ' . $e->getMessage());
    }

    return $pdo;
}
