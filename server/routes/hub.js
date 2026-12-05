/**
 * Bon Lavazza - Central Multi-Branch Hub & Auth API Router
 * Unifies all 4 branch Desktop POS instances with the Customer Web Store & Executive Manager Portal.
 */
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const router = express.Router();
const config = require('../config.js');
const db = require('../database.js');
const hubStore = require('../hubStore.js');
const {
  generateUserToken,
  requireAdminAuth,
  requireManagerRole,
  requireHubSyncKey
} = require('../middleware/auth.js');
const { createLimiter } = require('../middleware/rateLimiter.js');

const authLimiter = createLimiter(
  config.RATE_LIMITS.adminAuth.windowMs,
  config.RATE_LIMITS.adminAuth.max,
  'تم تجاوز عدد محاولات تسجيل الدخول المسموح بها. يرجى الانتظار قليلاً.'
);

// 1. Public Company & Official Branches Discovery (Synced 1:1 with Desktop App Builders)
router.get('/hub/branches', (req, res) => {
  res.json({
    success: true,
    company: config.COMPANY_IDENTITY,
    branches: config.BRANCHES
  });
});

// 2. Role-Based Login (Owner, Manager, Branch Supervisor, Cashier)
router.post('/auth/login', authLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const user = hubStore.authenticateUser(username || 'admin', password);
  if (!user) {
    hubStore.appendAuditLog({
      branchId: 'central',
      actor: username || 'unknown',
      role: 'anonymous',
      action: 'LOGIN_FAILED',
      details: 'محاولة تسجيل دخول فاشلة لبوابة الإدارة المركزية',
      severity: 'warning'
    });
    return res.status(401).json({
      success: false,
      error: 'اسم المستخدم أو كلمة المرور غير صحيحة.'
    });
  }

  const token = generateUserToken(user);
  hubStore.appendAuditLog({
    branchId: 'central',
    actor: user.fullName,
    role: user.role,
    action: 'LOGIN_SUCCESS',
    details: `تسجيل دخول ناجح (${user.username}) إلى المنظومة المركزية`,
    severity: 'info'
  });

  res.json({
    success: true,
    message: `أهلاً بك يا ${user.fullName}`,
    token,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      allowedBranches: user.allowedBranches
    }
  });
});

router.get('/auth/me', requireAdminAuth, (req, res) => {
  res.json({
    success: true,
    user: req.user,
    company: config.COMPANY_IDENTITY,
    branches: config.BRANCHES
  });
});

// 3. Real-Time Server-Sent Events (SSE) Stream for Branch Desktops & Manager Portal
router.get('/hub/stream', (req, res) => {
  const branchParam = req.query.branchId || 'all';
  const branchId = branchParam === 'all' ? 'all' : hubStore.resolveBranchId(branchParam);
  const hubKey = req.query.hub_key || req.headers['x-hub-key'];
  const adminToken = req.query.admin_token;

  if (
    hubKey !== config.HUB_SYNC_KEY &&
    hubKey !== config.ADMIN_SECRET &&
    !adminToken
  ) {
    return res.status(401).json({ success: false, error: 'Unauthorized SSE stream' });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (eventName, data) => {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent('connected', { branchId, timestamp: new Date().toISOString() });

  const onNewWebOrder = (order) => {
    const targetBranch = hubStore.resolveBranchId(order.customer?.branchId, order.customer?.branchName);
    if (branchId === 'all' || targetBranch === branchId) {
      sendEvent('new_web_order', order);
    }
  };

  const onOrderUpdated = (order) => {
    const targetBranch = hubStore.resolveBranchId(order.customer?.branchId, order.customer?.branchName);
    if (branchId === 'all' || targetBranch === branchId) {
      sendEvent('web_order_updated', order);
    }
  };

  const onBranchSync = (info) => {
    if (branchId === 'all') {
      sendEvent('branch_sync', info);
    }
  };

  const onHeartbeat = (hb) => {
    if (branchId === 'all') {
      sendEvent('branch_heartbeat', hb);
    }
  };

  hubStore.hubBus.on('new_web_order', onNewWebOrder);
  hubStore.hubBus.on('web_order_updated', onOrderUpdated);
  hubStore.hubBus.on('branch_sync', onBranchSync);
  hubStore.hubBus.on('branch_heartbeat', onHeartbeat);

  const keepAlive = setInterval(() => {
    res.write(`: keepalive ${Date.now()}\n\n`);
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    hubStore.hubBus.off('new_web_order', onNewWebOrder);
    hubStore.hubBus.off('web_order_updated', onOrderUpdated);
    hubStore.hubBus.off('branch_sync', onBranchSync);
    hubStore.hubBus.off('branch_heartbeat', onHeartbeat);
  });
});

// 4. Branch Desktop Sync Endpoints (Protected with HUB_SYNC_KEY)
router.get('/hub/pending-orders', requireHubSyncKey, (req, res) => {
  const branchId = req.query.branchId || 'all';
  const orders = hubStore.getPendingWebOrdersForBranch(branchId);
  res.json({
    success: true,
    branchId,
    total: orders.length,
    orders
  });
});

router.post('/hub/heartbeat', requireHubSyncKey, (req, res) => {
  const payload = req.body || {};
  const hb = hubStore.recordHeartbeat(payload.branchId || req.query.branchId, payload);
  res.json({ success: true, heartbeat: hb });
});

router.post('/hub/sync-events', requireHubSyncKey, (req, res) => {
  const { branchId, events } = req.body || {};
  try {
    const result = hubStore.ingestSyncEvents(branchId || req.query.branchId, events || []);
    res.json({
      success: true,
      acceptedCount: result.acceptedIds.length,
      acceptedIds: result.acceptedIds
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.patch('/hub/orders/:id/status', requireHubSyncKey, (req, res) => {
  const { status, note, courierName, courierPhone } = req.body || {};
  try {
    const updated = db.updateOrderStatus(req.params.id, status, note, { courierName, courierPhone });
    hubStore.syncWebStatusInPos(req.params.id, status, { courierName });
    if (!updated) {
      return res.json({ success: true, note: 'pos_status_synced_only' });
    }
    hubStore.hubBus.emit('web_order_updated', updated);
    res.json({ success: true, order: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 5. Executive Manager Dashboard API (Protected by Login Token)
router.get('/hub/overview', requireAdminAuth, (req, res) => {
  const { branchId, date, fromDate, toDate, direction } = req.query;
  // Supervisors are scoped to their allowedBranches if not '*'
  let effectiveBranch = branchId || 'all';
  if (Array.isArray(req.user.branches) && !req.user.branches.includes('*')) {
    effectiveBranch = req.user.branches[0];
  }
  const overview = hubStore.getExecutiveOverview({
    branchId: effectiveBranch,
    date: date || 'today',
    fromDate: fromDate || '',
    toDate: toDate || '',
    direction: direction || 'all'
  });
  res.json({
    success: true,
    user: req.user,
    ...overview
  });
});

router.post('/hub/cashflow', requireManagerRole, (req, res) => {
  try {
    const entry = hubStore.addManualCashflowEntry({
      ...(req.body || {}),
      actor: req.user.name,
      role: req.user.role
    });
    res.status(201).json({
      success: true,
      message: entry.direction === 'in' ? 'تم تسجيل الوارد في الخزينة بنجاح ✓' : 'تم تسجيل المنصرف في الخزينة بنجاح ✓',
      entry
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/hub/remote-access', requireAdminAuth, (req, res) => {
  const ifaces = os.networkInterfaces();
  const lanUrls = [];
  for (const list of Object.values(ifaces)) {
    for (const info of list || []) {
      if (info && info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
        lanUrls.push(`http://${info.address}:${config.PORT}/manager`);
      }
    }
  }

  let publicUrl = '';
  let publicUpdatedAt = null;
  const liveUrlPath = path.join(__dirname, '..', '..', 'LIVE_URL.txt');
  try {
    if (fs.existsSync(liveUrlPath)) {
      const raw = fs.readFileSync(liveUrlPath, 'utf-8').trim();
      const st = fs.statSync(liveUrlPath);
      if (raw && raw.startsWith('http')) {
        publicUrl = `${raw.replace(/\/$/, '')}/manager`;
        publicUpdatedAt = st.mtime.toISOString();
      }
    }
  } catch (_) {}

  res.json({
    success: true,
    localUrl: `http://127.0.0.1:${config.PORT}/manager`,
    lanUrls,
    publicUrl,
    publicUpdatedAt
  });
});

router.post('/hub/orders/:id/reassign', requireManagerRole, (req, res) => {
  const requestedBranchId = req.body?.branchId || req.body?.targetBranchId;
  if (!requestedBranchId || !config.BRANCHES.some(b => b.id === requestedBranchId)) {
    return res.status(400).json({ success: false, error: 'يرجى تحديد فرع صحيح من الفروع المعتمدة' });
  }
  try {
    const updated = hubStore.reassignOrderBranch(req.params.id, requestedBranchId, req.user.name);
    res.json({
      success: true,
      targetBranchId: updated.customer.branchId,
      message: `تم تحويل توجيه الطلب إلى ${updated.customer.branchName}`,
      order: updated
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/hub/ledger/export', requireAdminAuth, (req, res) => {
  const { branchId, date, fromDate, toDate, direction } = req.query;
  let effectiveBranch = branchId || 'all';
  if (Array.isArray(req.user.branches) && !req.user.branches.includes('*')) {
    effectiveBranch = req.user.branches[0];
  }
  const overview = hubStore.getExecutiveOverview({
    branchId: effectiveBranch,
    date: date || 'all',
    fromDate: fromDate || '',
    toDate: toDate || '',
    direction: direction || 'all'
  });

  let csv = '\uFEFF';
  csv += 'رقم العملية,التاريخ والوقت,الفرع,الاتجاه,التصنيف,المبلغ (ج.م),رقم المرجع,المسؤول/الكاشير,البيان\n';
  const dirLabel = { in: 'وارد (+)', out: 'منصرف (-)' };
  const catLabel = {
    sale_cash: 'مبيعات كاش',
    sale_card: 'مبيعات فيزا',
    sale_wallet: 'محفظة إلكترونية',
    opening_cash: 'عهدة افتتاح',
    deposit: 'إيداع / توريد',
    central_in: 'وارد إداري بالخزينة',
    expense: 'مصروف نثري',
    refund: 'مرتجع / إلغاء',
    safe_drop: 'تسليم خزنة',
    supplier_payment: 'سداد مورد بن وخامات',
    salary: 'رواتب ومكافآت',
    rent: 'إيجار وفواتير كهرباء/مياه',
    central_out: 'منصرف إداري عام'
  };

  for (const row of overview.ledger) {
    const safeNote = String(row.note || '').replace(/"/g, '""');
    csv += `"${row.id}","${row.timestamp}","${row.branchName}","${dirLabel[row.direction] || row.direction}","${catLabel[row.category] || row.category}","${row.amount}","${row.referenceId}","${row.cashierName}","${safeNote}"\n`;
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="lavazza-cashflow-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

// 6. Staff / Users Management (Owner & Manager Only)
router.get('/hub/users', requireManagerRole, (req, res) => {
  res.json({ success: true, users: hubStore.listUsersPublic() });
});

router.post('/hub/users', requireManagerRole, (req, res) => {
  try {
    const created = hubStore.createUser(req.body || {});
    hubStore.appendAuditLog({
      branchId: 'central',
      actor: req.user.name,
      role: req.user.role,
      action: 'CREATE_USER',
      details: `إنشاء حساب جديد: ${created.fullName} (${created.username}) - الصلاحية: ${created.role}`,
      severity: 'info'
    });
    res.status(201).json({ success: true, user: created });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/hub/users/:id', requireManagerRole, (req, res) => {
  try {
    const updated = hubStore.updateUser(req.params.id, req.body || {});
    hubStore.appendAuditLog({
      branchId: 'central',
      actor: req.user.name,
      role: req.user.role,
      action: 'UPDATE_USER',
      details: `تحديث بيانات المستخدم ${updated.username}`,
      severity: 'info'
    });
    res.json({ success: true, user: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/hub/users/:id', requireManagerRole, (req, res) => {
  try {
    hubStore.deleteUser(req.params.id);
    hubStore.appendAuditLog({
      branchId: 'central',
      actor: req.user.name,
      role: req.user.role,
      action: 'DELETE_USER',
      details: `حذف المستخدم ${req.params.id}`,
      severity: 'warning'
    });
    res.json({ success: true, message: 'تم حذف الحساب بنجاح' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

module.exports = router;
