-- =====================================================================
-- Bon Lavazza - Production MySQL Database Schema
-- Database: if0_39017904_lavazza
-- Host: sql309.infinityfree.com
-- =====================================================================

SET NAMES utf8mb4;
SET time_zone = '+02:00';

CREATE TABLE IF NOT EXISTS `orders` (
  `id` VARCHAR(32) NOT NULL,
  `status` ENUM('pending', 'preparing', 'delivering', 'completed', 'cancelled') NOT NULL DEFAULT 'pending',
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Optional Audit / Rate-limit table (optional persistence)
CREATE TABLE IF NOT EXISTS `activity_logs` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `ip` VARCHAR(64) NOT NULL,
  `action` VARCHAR(64) NOT NULL,
  `details` TEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY `idx_ip_action` (`ip`, `action`),
  KEY `idx_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
