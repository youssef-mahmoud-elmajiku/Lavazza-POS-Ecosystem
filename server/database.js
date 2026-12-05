/**
 * Bon Lavazza - High-Reliability Orders Persistence Engine
 * Atomic writes, in-memory indexing, and zero-corrupt crash resilience.
 */
const fs = require('fs');
const path = require('path');
const config = require('./config.js');

let orders = [];
let isWriting = false;
let pendingWrite = false;

// Ensure directories exist
function ensureDirs() {
  if (!fs.existsSync(config.DATA_DIR)) {
    fs.mkdirSync(config.DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(config.BACKUP_DIR)) {
    fs.mkdirSync(config.BACKUP_DIR, { recursive: true });
  }
}

// Load existing orders on startup
function init() {
  ensureDirs();
  try {
    if (fs.existsSync(config.ORDERS_FILE)) {
      const raw = fs.readFileSync(config.ORDERS_FILE, 'utf-8');
      orders = JSON.parse(raw);
      if (!Array.isArray(orders)) orders = [];
      console.log(`[Database] Loaded ${orders.length} orders successfully.`);
    } else {
      orders = [];
      persistToDisk();
      console.log('[Database] Initialized new orders database file.');
    }
  } catch (err) {
    console.error('[Database Error] Failed to read orders file. Creating backup:', err);
    if (fs.existsSync(config.ORDERS_FILE)) {
      const backupPath = path.join(config.BACKUP_DIR, `orders-corrupt-${Date.now()}.json`);
      fs.copyFileSync(config.ORDERS_FILE, backupPath);
    }
    orders = [];
  }
}

// Atomic file save (write to temp file then rename)
function persistToDisk() {
  if (isWriting) {
    pendingWrite = true;
    return;
  }

  isWriting = true;
  ensureDirs();

  const tempFile = `${config.ORDERS_FILE}.tmp.${Date.now()}`;
  const dataString = JSON.stringify(orders, null, 2);

  fs.writeFile(tempFile, dataString, 'utf-8', (err) => {
    if (err) {
      console.error('[Database Error] Failed to write temp file:', err);
      isWriting = false;
      return;
    }

    fs.rename(tempFile, config.ORDERS_FILE, (renameErr) => {
      isWriting = false;
      if (renameErr) {
        console.error('[Database Error] Atomic rename failed:', renameErr);
      }
      if (pendingWrite) {
        pendingWrite = false;
        persistToDisk();
      }
    });
  });
}

// Generate unique, customer-friendly Order ID (e.g. LAV-7291)
function generateOrderId() {
  const datePrefix = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `LAV-${datePrefix}-${randomSuffix}`;
}

/**
 * Create and persist a new verified order
 */
function createOrder(orderPayload) {
  const customId = orderPayload.id ? String(orderPayload.id).trim().toUpperCase() : '';
  if (customId) {
    const existing = orders.find(o => o.id === customId);
    if (existing) {
      return { ...existing, _duplicate: true };
    }
  }
  const orderId = customId || generateOrderId();
  const now = new Date().toISOString();

  const orderRecord = {
    id: orderId,
    status: 'pending', // pending | preparing | delivering | completed | cancelled
    createdAt: now,
    updatedAt: now,
    customer: {
      name: String(orderPayload.customer.name || '').trim(),
      phone: String(orderPayload.customer.phone || '').trim(),
      address: String(orderPayload.customer.address || '').trim(),
      branchId: orderPayload.customer.branchId || 'ring-road-1',
      branchName: orderPayload.customer.branchName || 'فرع الدائري (دخلة ابشواي)',
      notes: String(orderPayload.customer.notes || '').trim()
    },
    items: orderPayload.items,
    pricing: orderPayload.pricing,
    clientMeta: {
      ip: orderPayload.clientMeta?.ip || 'anonymous',
      userAgent: orderPayload.clientMeta?.userAgent || 'unknown'
    },
    history: [
      { status: 'pending', note: 'تم استلام الطلب وتأكيده من المتجر', timestamp: now }
    ]
  };

  // Prepend to array so newest orders appear first
  orders.unshift(orderRecord);
  persistToDisk();

  return orderRecord;
}

let lastKnownDiskMtime = 0;

function mergeNewOrdersFromDisk() {
  try {
    if (!fs.existsSync(config.ORDERS_FILE)) return;
    const st = fs.statSync(config.ORDERS_FILE);
    if (st.mtimeMs === lastKnownDiskMtime) return;
    lastKnownDiskMtime = st.mtimeMs;
    const diskArr = JSON.parse(fs.readFileSync(config.ORDERS_FILE, 'utf-8'));
    if (!Array.isArray(diskArr)) return;
    const memMap = new Map(orders.map(o => [o.id, o]));
    for (const dOrd of diskArr) {
      if (dOrd && dOrd.id && !memMap.has(dOrd.id)) {
        orders.unshift(dOrd);
        memMap.set(dOrd.id, dOrd);
      }
    }
  } catch (_) {}
}

/**
 * Lookup order by ID
 */
function getOrderById(id) {
  if (!id) return null;
  const searchId = String(id).trim().toUpperCase();
  let found = orders.find(o => o.id === searchId);
  if (!found) {
    mergeNewOrdersFromDisk();
    found = orders.find(o => o.id === searchId);
  }
  return found || null;
}

/**
 * Lookup orders by phone number
 */
function getOrdersByPhone(phone) {
  if (!phone) return [];
  mergeNewOrdersFromDisk();
  const cleanPhone = String(phone).replace(/[^0-9]/g, '');
  return orders.filter(o => o.customer.phone.replace(/[^0-9]/g, '').includes(cleanPhone));
}

/**
 * List orders with pagination & filters
 */
function listOrders(filters = {}) {
  let result = orders;

  if (filters.status && filters.status !== 'all') {
    result = result.filter(o => o.status === filters.status);
  }

  if (filters.branchId && filters.branchId !== 'all') {
    result = result.filter(o => o.customer.branchId === filters.branchId);
  }

  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    result = result.filter(o =>
      o.id.toLowerCase().includes(q) ||
      o.customer.name.toLowerCase().includes(q) ||
      o.customer.phone.includes(q) ||
      o.customer.address.toLowerCase().includes(q)
    );
  }

  const total = result.length;
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.max(1, Math.min(100, parseInt(filters.limit, 10) || 25));
  const offset = (page - 1) * limit;

  return {
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    orders: result.slice(offset, offset + limit)
  };
}

/**
 * Update order status with audit log
 */
function updateOrderStatus(id, newStatus, note = '', extra = {}) {
  const order = getOrderById(id);
  if (!order) return null;

  const validStatuses = ['pending', 'preparing', 'ready', 'delivering', 'completed', 'cancelled'];
  if (!validStatuses.includes(newStatus)) {
    throw new Error(`حالة الطلب غير صالحة: ${newStatus}`);
  }

  const now = new Date().toISOString();
  const statusChanged = order.status !== newStatus;
  order.status = newStatus;
  order.updatedAt = now;
  if (extra.courierName) order.courierName = extra.courierName;
  if (extra.courierPhone) order.courierPhone = extra.courierPhone;

  const defaultNotes = {
    preparing: 'جاري التحميص والتجهيز بالفرع ☕',
    ready: 'الطلب جاهز وبانتظار كابتن التوصيل 📦',
    delivering: 'خرج الطلب الآن مع مندوب التوصيل 🛵',
    completed: 'تم تسليم الطلب بنجاح. بالهناء والشفاء ✨',
    cancelled: 'تم إلغاء الطلب'
  };
  const finalNote = note || defaultNotes[newStatus] || `تم تحديث حالة الطلب إلى: ${newStatus}`;
  const lastHist = order.history && order.history[order.history.length - 1];
  if (statusChanged || !lastHist || lastHist.note !== finalNote) {
    order.history = order.history || [];
    order.history.push({
      status: newStatus,
      note: finalNote,
      timestamp: now
    });
  }

  persistToDisk();
  return order;
}

/**
 * Get Roastery Metrics & Live Statistics
 */
function getStats() {
  const todayStr = new Date().toISOString().slice(0, 10);
  
  let todayOrders = 0;
  let todayRevenue = 0;
  let pendingCount = 0;
  let deliveringCount = 0;
  let completedCount = 0;

  const branchCounts = {};
  const beanCounts = {};

  for (const o of orders) {
    const orderDate = o.createdAt.slice(0, 10);
    const isToday = orderDate === todayStr;

    if (isToday) {
      todayOrders++;
      if (o.status !== 'cancelled') {
        todayRevenue += (o.pricing?.grandTotal || 0);
      }
    }

    if (o.status === 'pending') pendingCount++;
    if (o.status === 'delivering') deliveringCount++;
    if (o.status === 'completed') completedCount++;

    // Branch metrics
    const bName = o.customer.branchName || 'غير محدد';
    branchCounts[bName] = (branchCounts[bName] || 0) + 1;

    // Bean popularity metrics
    if (Array.isArray(o.items)) {
      for (const item of o.items) {
        if (item.type === 'bean') {
          beanCounts[item.name] = (beanCounts[item.name] || 0) + (item.quantity || 1);
        }
      }
    }
  }

  // Top 5 beans
  const topBeans = Object.entries(beanCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, qty]) => ({ name, qty }));

  return {
    totalOrdersAllTime: orders.length,
    todayOrders,
    todayRevenue,
    pendingCount,
    deliveringCount,
    completedCount,
    branchCounts,
    topBeans
  };
}

module.exports = {
  init,
  createOrder,
  getOrderById,
  getOrdersByPhone,
  listOrders,
  updateOrderStatus,
  getStats,
  persistExternalOrders: persistToDisk
};
