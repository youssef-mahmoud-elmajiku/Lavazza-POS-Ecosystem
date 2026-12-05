<?php
/**
 * Bon Lavazza - Authoritative Product Catalog & Price Engine (PHP)
 * Zero-trust server-side validation against client-side price tampering.
 */

require_once __DIR__ . '/config.php';

class CatalogEngine {
    private static $catalogData = null;
    private static $beansMap = [];
    private static $toolsMap = [];

    public static function loadCatalog() {
        if (self::$catalogData !== null) {
            return self::$catalogData;
        }

        $catalogPath = __DIR__ . '/../catalog.json';
        if (!file_exists($catalogPath)) {
            // Fallback to bon_lavazza_data.json if catalog.json is missing
            $catalogPath = __DIR__ . '/../bon_lavazza_data.json';
        }

        $raw = file_get_contents($catalogPath);
        self::$catalogData = json_decode($raw, true);

        if (isset(self::$catalogData['beans']) && is_array(self::$catalogData['beans'])) {
            foreach (self::$catalogData['beans'] as $b) {
                self::$beansMap[(string)$b['id']] = $b;
            }
        }

        if (isset(self::$catalogData['tools']) && is_array(self::$catalogData['tools'])) {
            foreach (self::$catalogData['tools'] as $t) {
                self::$toolsMap[(string)$t['id']] = $t;
            }
        }

        return self::$catalogData;
    }

    public static function getBeans() {
        self::loadCatalog();
        return self::$catalogData['beans'] ?? [];
    }

    public static function getTools() {
        self::loadCatalog();
        return self::$catalogData['tools'] ?? [];
    }

    public static function getBranches() {
        global $LAVAZZA_BRANCHES;
        return $LAVAZZA_BRANCHES;
    }

    public static function getBranchMenu() {
        self::loadCatalog();
        return self::$catalogData['branchMenu'] ?? [];
    }

    /**
     * Authoritative price verification for an individual item.
     */
    public static function verifyAndPriceItem($item) {
        self::loadCatalog();

        if (!is_array($item)) {
            throw new Exception('بيانات المنتج غير صحيحة');
        }

        $id = (string)($item['id'] ?? '');
        $quantity = max(1, min(50, (int)($item['quantity'] ?? 1)));
        $type = $item['type'] ?? (isset(self::$beansMap[$id]) ? 'bean' : 'tool');

        if ($type === 'bean') {
            if (!isset(self::$beansMap[$id])) {
                throw new Exception("نوع البن المطلوب غير متاح: {$id}");
            }

            $bean = self::$beansMap[$id];
            $weight = in_array($item['weight'] ?? '', ['quarter', 'half', 'kilo']) ? $item['weight'] : 'quarter';

            $unitPrice = 0;
            if (isset($bean['prices']) && is_array($bean['prices'])) {
                $unitPrice = (float)($bean['prices'][$weight] ?? 0);
            } elseif (isset($bean['price_' . $weight])) {
                $unitPrice = (float)$bean['price_' . $weight];
            }

            if ($unitPrice <= 0) {
                throw new Exception("سعر وزن البن غير محدد بدقة: {$weight}");
            }

            $weightLabels = [
                'quarter' => 'ربع كيلو (250 جم)',
                'half'    => 'نصف كيلو (500 جم)',
                'kilo'    => 'كيلو كامل (1000 جم)'
            ];

            $grind = !empty($item['grind']) ? $item['grind'] : 'حبوب بدون طحن (Beans)';
            $seasoning = !empty($item['seasoning']) ? $item['seasoning'] : 'سادة بدون إضافات';

            return [
                'id'          => $bean['id'],
                'name'        => $bean['name'],
                'type'        => 'bean',
                'weight'      => $weight,
                'weightLabel' => $weightLabels[$weight] ?? $weight,
                'grind'       => $grind,
                'seasoning'   => $seasoning,
                'unitPrice'   => $unitPrice,
                'quantity'    => $quantity,
                'subtotal'    => $unitPrice * $quantity,
                'image'       => $bean['image'] ?? 'assets/logo.jpg'
            ];
        } elseif ($type === 'tool') {
            if (!isset(self::$toolsMap[$id])) {
                throw new Exception("الأداة المطلوبة غير متوفرة في المتجر: {$id}");
            }

            $tool = self::$toolsMap[$id];
            $unitPrice = (float)($tool['price'] ?? 0);

            if ($unitPrice <= 0) {
                throw new Exception("سعر الأداة غير صالح");
            }

            return [
                'id'        => $tool['id'],
                'name'      => $tool['name'],
                'type'      => 'tool',
                'category'  => $tool['category'] ?? 'tools',
                'unitPrice' => $unitPrice,
                'quantity'  => $quantity,
                'subtotal'  => $unitPrice * $quantity,
                'image'     => $tool['image'] ?? 'assets/logo.jpg'
            ];
        } else {
            throw new Exception("نوع المنتج غير معروف: {$type}");
        }
    }

    /**
     * Authoritative re-pricing and verification of entire cart.
     */
    public static function validateOrderPayload($orderInput) {
        if (!isset($orderInput['items']) || !is_array($orderInput['items']) || count($orderInput['items']) === 0) {
            throw new Exception('السلة فارغة. يرجى اختيار المنتجات قبل المتابعة.');
        }

        $validatedItems = [];
        $subtotal = 0;

        foreach ($orderInput['items'] as $rawItem) {
            $priced = self::verifyAndPriceItem($rawItem);
            $validatedItems[] = $priced;
            $subtotal += $priced['subtotal'];
        }

        $deliveryFee = ($subtotal >= FREE_DELIVERY_THRESHOLD) ? 0 : DELIVERY_FEE;
        $grandTotal = $subtotal + $deliveryFee;

        return [
            'items' => $validatedItems,
            'pricing' => [
                'subtotal'       => $subtotal,
                'deliveryFee'    => $deliveryFee,
                'isFreeDelivery' => ($deliveryFee === 0),
                'grandTotal'     => $grandTotal,
                'currency'       => CURRENCY
            ]
        ];
    }
}
