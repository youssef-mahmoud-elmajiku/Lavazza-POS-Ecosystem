/**
 * Bon Lavazza - Production RESTful API Router
 */
const express = require('express');
const router = express.Router();
const config = require('../config.js');
const db = require('../database.js');
const catalog = require('../catalog.js');
const { createLimiter } = require('../middleware/rateLimiter.js');
const { validateOrderRequest } = require('../middleware/validator.js');
const { generateAdminToken, requireAdminAuth } = require('../middleware/auth.js');
const hubStore = require('../hubStore.js');

// 1. System Health & Performance Metrics
router.get('/health', (req, res) => {
  const mem = process.memoryUsage();
  res.json({
    status: 'healthy',
    roastery: 'بن لفازا - الفيوم (LAVAZZA)',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    database: {
      totalOrders: db.listOrders().total
    },
    memoryMB: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024)
    }
  });
});

// 2. Authoritative Live Catalog
router.get('/catalog', (req, res) => {
  res.json({
    success: true,
    beansCount: catalog.beans.length,
    toolsCount: catalog.tools.length,
    beans: catalog.beans,
    tools: catalog.tools,
    branchMenu: catalog.branchMenu,
    branches: catalog.branches
  });
});

// 3. Create & Persist Verified Order (Rate-limited, Anti-bot)
const orderLimiter = createLimiter(
  config.RATE_LIMITS.orderCreation.windowMs,
  config.RATE_LIMITS.orderCreation.max,
  'تم إرسال عدة طلبات مؤخراً. يرجى الانتظار بضع دقائق قبل إرسال طلب جديد.'
);

router.post('/orders', orderLimiter, validateOrderRequest, (req, res) => {
  try {
    // 1. Authoritative Server Pricing & Item Validation
    const pricedOrder = catalog.validateOrderPayload({
      items: req.body.items
    });

    // 2. Client Metadata for security logs
    const clientMeta = {
      ip: req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown',
      userAgent: req.headers['user-agent'] || 'unknown'
    };

    // 3. Persist order to database (idempotent when mirroring external IDs)
    const savedOrder = db.createOrder({
      id: req.body.id || req.body.orderId || undefined,
      customer: req.cleanCustomer,
      items: pricedOrder.items,
      pricing: pricedOrder.pricing,
      clientMeta
    });

    // Broadcast instantly to target Branch Desktop & Manager Portal via Hub Bus
    if (!savedOrder._duplicate) {
      try {
        hubStore.hubBus.emit('new_web_order', savedOrder);
      } catch (_) {}
    }

    // 4. Construct Official WhatsApp Message with Order Tracking ID
    let waText = `*طلب دليفري جديد من متجر بن لفازا الرسمي ☕*\n`;
    waText += `*كود التتبع:* ${savedOrder.id}\n`;
    waText += `*العميل:* ${savedOrder.customer.name}\n`;
    waText += `*الهاتف:* ${savedOrder.customer.phone}\n`;
    waText += `*العنوان:* ${savedOrder.customer.address}\n`;
    waText += `*الفرع الأقرب المجهز للطلب:* ${savedOrder.customer.branchName} 🏛️ (لتوصيل أسرع)\n`;
    if (savedOrder.customer.notes) {
      waText += `*ملاحظات إضافية:* ${savedOrder.customer.notes}\n`;
    }
    waText += `\n*المنتجات المطلوبة:*\n`;

    savedOrder.items.forEach((it, idx) => {
      if (it.type === 'bean') {
        waText += `${idx + 1}. *${it.name}* (${it.weightLabel})\n`;
        waText += `   - الطحن: ${it.grind}\n`;
        waText += `   - التحويج: ${it.seasoning}\n`;
        waText += `   - الكمية: ${it.quantity} × ${it.unitPrice} ج = *${it.subtotal} ج.م*\n`;
      } else {
        waText += `${idx + 1}. *${it.name}* (أداة تحضير)\n`;
        waText += `   - الكمية: ${it.quantity} × ${it.unitPrice} ج = *${it.subtotal} ج.م*\n`;
      }
    });

    waText += `\n*الحساب الإجمالي:* ${savedOrder.pricing.subtotal} ج.م\n`;
    waText += `*خدمة التوصيل بالفيوم:* ${savedOrder.pricing.isFreeDelivery ? 'مجاني (طلب أكثر من 500 ج)' : savedOrder.pricing.deliveryFee + ' ج.م'}\n`;
    waText += `*الإجمالي النهائي المطلوب:* *${savedOrder.pricing.grandTotal} ج.م*\n`;
    waText += `\n📍 رابط تتبع الطلب: https://bon-lavazza.vercel.app/order-tracker?id=${savedOrder.id}`;

    const whatsappUrl = `https://wa.me/${config.DISPATCH.whatsapp}?text=${encodeURIComponent(waText)}`;

    res.status(201).json({
      success: true,
      message: 'تم تسجيل طلبك وتجهيزه بنجاح!',
      orderId: savedOrder.id,
      order: savedOrder,
      whatsappUrl
    });
  } catch (err) {
    console.error('[Order Processing Error]', err);
    res.status(400).json({
      success: false,
      error: err.message || 'حدث خطأ أثناء معالجة الطلب، يرجى المحاولة مرة أخرى.'
    });
  }
});

// 4. Customer Order Tracking (Public by ID)
router.get('/orders/:id', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const order = db.getOrderById(req.params.id);
  if (!order) {
    return res.status(404).json({
      success: false,
      error: 'لم نتمكن من العثور على طلب بهذا الكود. يرجى التأكد من الرقم.'
    });
  }

  // Sanitize customer private info for public tracking view
  const publicOrderView = {
    id: order.id,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    branchName: order.customer.branchName,
    courierName: order.courierName || '',
    courierPhone: order.courierPhone || '',
    itemsCount: order.items.length,
    items: order.items.map(it => ({
      name: it.name,
      type: it.type,
      weightLabel: it.weightLabel,
      quantity: it.quantity,
      subtotal: it.subtotal
    })),
    pricing: order.pricing,
    history: order.history
  };

  res.json({
    success: true,
    order: publicOrderView
  });
});

// 5. Customer Order Search (by ID or Phone)
router.get('/track', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const query = String(req.query.query || req.query.id || req.query.phone || '').trim();
  if (!query) {
    return res.status(400).json({
      success: false,
      error: 'يرجى إدخال كود الطلب أو رقم الهاتف للاستعلام عن الطلبات.'
    });
  }

  // 1. Check exact Order ID match
  const order = db.getOrderById(query);
  if (order) {
    const publicOrderView = {
      id: order.id,
      status: order.status,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      branchName: order.customer.branchName,
      courierName: order.courierName || '',
      courierPhone: order.courierPhone || '',
      itemsCount: order.items.length,
      items: order.items.map(it => ({
        name: it.name,
        type: it.type,
        weightLabel: it.weightLabel,
        quantity: it.quantity,
        subtotal: it.subtotal
      })),
      pricing: order.pricing,
      history: order.history
    };
    return res.json({
      success: true,
      order: publicOrderView
    });
  }

  // 2. Check by phone number
  const cleanPhone = query.replace(/[^\d+]/g, '');
  if (cleanPhone.length >= 8) {
    const matches = db.getOrdersByPhone(cleanPhone);
    if (matches && matches.length > 0) {
      return res.json({
        success: true,
        total: matches.length,
        orders: matches.map(o => ({
          id: o.id,
          status: o.status,
          createdAt: o.createdAt,
          grandTotal: o.pricing.grandTotal,
          itemsCount: o.items.length
        }))
      });
    }
  }

  return res.status(404).json({
    success: false,
    error: 'لم نتمكن من العثور على طلب بهذا الكود أو رقم الهاتف. يرجى التأكد من الرقم.'
  });
});

// 6. Admin Authentication Login
const adminAuthLimiter = createLimiter(
  config.RATE_LIMITS.adminAuth.windowMs,
  config.RATE_LIMITS.adminAuth.max,
  'تم تجاوز محاولات تسجيل الدخول المسموحة. يرجى الانتظار 15 دقيقة.'
);

router.post('/admin/login', adminAuthLimiter, (req, res) => {
  const { password } = req.body || {};
  if (!password || String(password).trim() !== config.ADMIN_SECRET) {
    return res.status(401).json({
      success: false,
      error: 'كلمة المرور غير صحيحة.'
    });
  }

  const token = generateAdminToken();
  res.json({
    success: true,
    message: 'تم تسجيل الدخول بنجاح إلى لوحة الإدارة',
    token
  });
});

// 7. Admin Orders List (Filtered, Paginated)
router.get('/admin/orders', requireAdminAuth, (req, res) => {
  const { status, branchId, search, page, limit } = req.query;
  const result = db.listOrders({ status, branchId, search, page, limit });
  res.json({
    success: true,
    ...result
  });
});

// 8. Admin Update Order Status
router.patch('/admin/orders/:id', requireAdminAuth, (req, res) => {
  const { status, note } = req.body || {};
  try {
    const updated = db.updateOrderStatus(req.params.id, status, note);
    hubStore.syncWebStatusInPos(req.params.id, status);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'الطلب غير موجود.' });
    }
    hubStore.hubBus.emit('web_order_updated', updated);
    res.json({
      success: true,
      message: 'تم تحديث حالة الطلب بنجاح',
      order: updated
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 9. Admin Roastery Performance Stats
router.get('/admin/stats', requireAdminAuth, (req, res) => {
  const stats = db.getStats();
  res.json({
    success: true,
    stats
  });
});

// 10. Admin Export Orders to CSV
router.get('/admin/export', requireAdminAuth, (req, res) => {
  const allOrders = db.listOrders({ limit: 10000 }).orders;
  
  // Build UTF-8 BOM CSV
  let csv = '\uFEFF';
  csv += 'كود الطلب,التاريخ,اسم العميل,رقم الهاتف,العنوان,الفرع,الحالة,إجمالي الحساب (ج.م),المنتجات\n';

  for (const o of allOrders) {
    const itemsSummary = o.items.map(i => `${i.name} (x${i.quantity})`).join(' | ').replace(/"/g, '""');
    const safeAddress = o.customer.address.replace(/"/g, '""');
    csv += `"${o.id}","${o.createdAt}","${o.customer.name}","${o.customer.phone}","${safeAddress}","${o.customer.branchName}","${o.status}","${o.pricing.grandTotal}","${itemsSummary}"\n`;
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="lavazza-orders-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

module.exports = router;
