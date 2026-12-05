/**
 * Bon Lavazza - Multi-Branch Enterprise Hub Persistence & Cashflow Store
 * Aggregates live orders, Money IN/OUT ledger, Shifts (Z-Reports), Branch Heartbeats,
 * Security Audit Logs, and RBAC Users across all 4 branches.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const EventEmitter = require('events');
const config = require('./config.js');
const db = require('./database.js');

const hubBus = new EventEmitter();
hubBus.setMaxListeners(100);

const FILES = {
  users: path.join(config.HUB_DIR, 'users.json'),
  posOrders: path.join(config.HUB_DIR, 'pos_orders.json'),
  cashflow: path.join(config.HUB_DIR, 'cashflow.json'),
  shifts: path.join(config.HUB_DIR, 'shifts.json'),
  heartbeats: path.join(config.HUB_DIR, 'branches_live.json'),
  auditLogs: path.join(config.HUB_DIR, 'audit_logs.json'),
  processedEvents: path.join(config.HUB_DIR, 'processed_events.json')
};

const state = {
  users: [],
  posOrders: [],
  cashflow: [],
  shifts: [],
  heartbeats: {},
  auditLogs: [],
  processedIds: new Set()
};

const branchLookup = new Map();
for (const b of config.BRANCHES) {
  branchLookup.set(b.id, b);
}

function toLocalDayKey(ts) {
  if (!ts) return '';
  const raw = String(ts).trim();
  // SQLite CURRENT_TIMESTAMP comes as "YYYY-MM-DD HH:MM:SS" (UTC)
  let d;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)) {
    d = new Date(raw.replace(' ', 'T') + 'Z');
  } else {
    d = new Date(raw);
  }
  if (isNaN(d.getTime())) {
    return raw.slice(0, 10);
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getLocalTodayKey(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function matchesDateScope(ts, filterDate, fromDate = '', toDate = '') {
  if (fromDate || toDate) {
    const day = toLocalDayKey(ts);
    if (!day) return false;
    if (fromDate && day < fromDate) return false;
    if (toDate && day > toDate) return false;
    return true;
  }
  if (!filterDate || filterDate === 'all') return true;
  const day = toLocalDayKey(ts);
  if (!day) return false;
  if (filterDate === 'today') return day === getLocalTodayKey(0);
  if (filterDate === 'week' || filterDate === '7d') return day >= getLocalDayKey(-6);
  if (filterDate === 'month' || filterDate === '30d') return day >= getLocalDayKey(-29);
  return day === filterDate;
}

function ensureHubDir() {
  if (!fs.existsSync(config.HUB_DIR)) {
    fs.mkdirSync(config.HUB_DIR, { recursive: true });
  }
}

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      return parsed;
    }
  } catch (err) {
    console.error(`[HubStore] Failed reading ${path.basename(filePath)}:`, err.message);
  }
  return fallback;
}

function writeJsonAtomic(filePath, data) {
  ensureHubDir();
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${Math.floor(Math.random() * 10000)}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error(`[HubStore] Atomic write failed for ${path.basename(filePath)}:`, err.message);
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {}
  }
}

function hashPassword(secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(secret), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(secret, storedHash) {
  if (!storedHash || !secret) return false;
  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, originalHash] = parts;
    const derived = crypto.scryptSync(String(secret), salt, 64).toString('hex');
    if (derived.length !== originalHash.length) return false;
    return crypto.timingSafeEqual(Buffer.from(derived), Buffer.from(originalHash));
  }
  return false;
}

function resolveBranchId(branchId, branchName = '') {
  if (branchId && branchLookup.has(branchId)) return branchId;
  const bn = String(branchName || '').trim();
  for (const b of config.BRANCHES) {
    if (bn.includes(b.shortName) || bn === b.name || bn.includes(b.id)) {
      return b.id;
    }
  }
  if (bn.includes('ابشواي')) return 'ring-road-1';
  if (bn.includes('كريستال') || bn.includes('المسلة')) return 'ring-road-2';
  if (bn.includes('كيمان') || bn.includes('الكيمان')) return 'kayman';
  if (bn.includes('دمو')) return 'damo';
  return 'ring-road-1';
}

function seedDefaultUsersIfEmpty() {
  if (Array.isArray(state.users) && state.users.length > 0) return;

  state.users = [
    {
      id: 'usr-owner',
      username: 'admin',
      fullName: 'المدير العام / المالك',
      role: 'owner',
      allowedBranches: ['*'],
      passwordHash: hashPassword(config.ADMIN_SECRET),
      pinHash: hashPassword('2026'),
      active: true,
      createdAt: new Date().toISOString()
    },
    {
      id: 'usr-mgr',
      username: 'manager',
      fullName: 'مدير الفروع والتشغيل',
      role: 'manager',
      allowedBranches: ['*'],
      passwordHash: hashPassword('lavazza@mgr2026'),
      pinHash: hashPassword('1010'),
      active: true,
      createdAt: new Date().toISOString()
    },
    {
      id: 'usr-sup-1',
      username: 'sup_ibshaway',
      fullName: 'مشرف فرع الدائري (ابشواي)',
      role: 'supervisor',
      allowedBranches: ['ring-road-1'],
      passwordHash: hashPassword('112233'),
      pinHash: hashPassword('1111'),
      active: true,
      createdAt: new Date().toISOString()
    },
    {
      id: 'usr-sup-2',
      username: 'sup_crystal',
      fullName: 'مشرف فرع الدائري (كريستال)',
      role: 'supervisor',
      allowedBranches: ['ring-road-2'],
      passwordHash: hashPassword('112233'),
      pinHash: hashPassword('2222'),
      active: true,
      createdAt: new Date().toISOString()
    },
    {
      id: 'usr-sup-3',
      username: 'sup_kayman',
      fullName: 'مشرف فرع الكيمان',
      role: 'supervisor',
      allowedBranches: ['kayman'],
      passwordHash: hashPassword('112233'),
      pinHash: hashPassword('3333'),
      active: true,
      createdAt: new Date().toISOString()
    },
    {
      id: 'usr-sup-4',
      username: 'sup_damo',
      fullName: 'مشرف فرع دمو',
      role: 'supervisor',
      allowedBranches: ['damo'],
      passwordHash: hashPassword('112233'),
      pinHash: hashPassword('4444'),
      active: true,
      createdAt: new Date().toISOString()
    }
  ];
  writeJsonAtomic(FILES.users, state.users);
}

function init() {
  ensureHubDir();
  state.users = readJsonSafe(FILES.users, []);
  state.posOrders = readJsonSafe(FILES.posOrders, []);
  state.cashflow = readJsonSafe(FILES.cashflow, []);
  state.shifts = readJsonSafe(FILES.shifts, []);
  state.heartbeats = readJsonSafe(FILES.heartbeats, {});
  state.auditLogs = readJsonSafe(FILES.auditLogs, []);
  const processedArr = readJsonSafe(FILES.processedEvents, []);
  state.processedIds = new Set(Array.isArray(processedArr) ? processedArr : []);

  seedDefaultUsersIfEmpty();

  // Initialize default offline heartbeat slots for the 4 official website branches
  let hbDirty = false;
  for (const b of config.BRANCHES) {
    if (!state.heartbeats[b.id]) {
      state.heartbeats[b.id] = {
        branchId: b.id,
        branchName: b.name,
        shortName: b.shortName,
        location: b.location,
        phone: b.phone,
        desktopPort: b.desktopPort,
        lastSeen: null,
        activeCashier: '-',
        activeShiftNumber: null,
        drawerExpectedCash: 0,
        todayOrders: 0,
        todaySales: 0,
        pendingOutboxCount: 0
      };
      hbDirty = true;
    }
  }
  if (hbDirty) writeJsonAtomic(FILES.heartbeats, state.heartbeats);

  console.log(`[HubStore] Initialized Multi-Branch Hub (${config.BRANCHES.length} branches, ${state.posOrders.length} POS orders, ${state.cashflow.length} ledger rows).`);
}

function authenticateUser(username, password) {
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanPass = String(password || '').trim();
  if (!cleanPass) return null;

  // Allow password-only login for root owner if username omitted or 'admin'
  if (!cleanUser || cleanUser === 'admin' || cleanUser === 'owner') {
    const owner = state.users.find(u => u.username === 'admin' && u.active);
    if (owner && (verifyPassword(cleanPass, owner.passwordHash) || cleanPass === config.ADMIN_SECRET)) {
      return owner;
    }
  }

  const user = state.users.find(u => u.username.toLowerCase() === cleanUser && u.active);
  if (!user) return null;
  if (verifyPassword(cleanPass, user.passwordHash) || verifyPassword(cleanPass, user.pinHash)) {
    return user;
  }
  return null;
}

function listUsersPublic() {
  return state.users.map(u => ({
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    role: u.role,
    allowedBranches: u.allowedBranches,
    active: u.active,
    createdAt: u.createdAt
  }));
}

function createUser({ username, fullName, role, password, pin, allowedBranches }) {
  const uname = String(username || '').trim().toLowerCase();
  if (!uname || uname.length < 3) throw new Error('اسم المستخدم يجب أن يكون 3 أحرف على الأقل');
  if (state.users.some(u => u.username.toLowerCase() === uname)) {
    throw new Error('اسم المستخدم مسجل بالفعل');
  }
  const newUser = {
    id: `usr-${crypto.randomBytes(4).toString('hex')}`,
    username: uname,
    fullName: String(fullName || uname).trim(),
    role: ['owner', 'manager', 'supervisor', 'cashier'].includes(role) ? role : 'cashier',
    allowedBranches: Array.isArray(allowedBranches) && allowedBranches.length ? allowedBranches : ['ring-road-1'],
    passwordHash: hashPassword(password || pin || '123456'),
    pinHash: hashPassword(pin || password || '1234'),
    active: true,
    createdAt: new Date().toISOString()
  };
  state.users.push(newUser);
  writeJsonAtomic(FILES.users, state.users);
  return listUsersPublic().find(x => x.id === newUser.id);
}

function updateUser(userId, patch) {
  const idx = state.users.findIndex(u => u.id === userId);
  if (idx === -1) throw new Error('المستخدم غير موجود');
  const u = state.users[idx];
  if (patch.fullName !== undefined) u.fullName = String(patch.fullName).trim();
  if (patch.role && ['owner', 'manager', 'supervisor', 'cashier'].includes(patch.role)) u.role = patch.role;
  if (Array.isArray(patch.allowedBranches)) u.allowedBranches = patch.allowedBranches;
  if (patch.active !== undefined) u.active = Boolean(patch.active);
  if (patch.password && String(patch.password).trim().length >= 4) {
    u.passwordHash = hashPassword(patch.password.trim());
  }
  if (patch.pin && String(patch.pin).trim().length >= 4) {
    u.pinHash = hashPassword(patch.pin.trim());
  }
  writeJsonAtomic(FILES.users, state.users);
  return listUsersPublic().find(x => x.id === userId);
}

function deleteUser(userId) {
  if (userId === 'usr-owner') throw new Error('لا يمكن حذف حساب المالك الرئيسي');
  const idx = state.users.findIndex(u => u.id === userId);
  if (idx === -1) throw new Error('المستخدم غير موجود');
  state.users.splice(idx, 1);
  writeJsonAtomic(FILES.users, state.users);
  return true;
}

function appendAuditLog({ branchId = 'central', actor = 'system', role = 'system', action, details = '', severity = 'info' }) {
  const entry = {
    id: `aud-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    timestamp: new Date().toISOString(),
    branchId: branchId || 'central',
    branchName: branchLookup.get(branchId)?.shortName || 'النظام المركزي',
    actor,
    role,
    action,
    details,
    severity
  };
  state.auditLogs.unshift(entry);
  if (state.auditLogs.length > 2000) state.auditLogs.length = 2000;
  writeJsonAtomic(FILES.auditLogs, state.auditLogs);
  return entry;
}

function addCashflowEntry(entry) {
  const bInfo = branchLookup.get(entry.branchId) || { name: entry.branchName || entry.branchId, shortName: entry.branchName || entry.branchId };
  const record = {
    id: entry.id || `cf-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: entry.timestamp || new Date().toISOString(),
    branchId: entry.branchId,
    branchName: bInfo.shortName || bInfo.name,
    direction: entry.direction === 'out' ? 'out' : 'in',
    category: entry.category || 'sale_cash',
    amount: Math.abs(Number(entry.amount) || 0),
    referenceId: entry.referenceId || '',
    cashierName: entry.cashierName || '-',
    shiftNumber: entry.shiftNumber || null,
    note: entry.note || ''
  };
  if (record.amount <= 0) return null;
  state.cashflow.unshift(record);
  if (state.cashflow.length > 10000) state.cashflow.length = 10000;
  return record;
}

function recordHeartbeat(rawBranchId, payload = {}) {
  const branchId = resolveBranchId(rawBranchId, payload.branchName);
  const bInfo = branchLookup.get(branchId);
  const prev = state.heartbeats[branchId] || {};
  state.heartbeats[branchId] = {
    ...prev,
    branchId,
    branchName: bInfo ? bInfo.name : (payload.branchName || branchId),
    shortName: bInfo ? bInfo.shortName : branchId,
    location: bInfo ? bInfo.location : '',
    phone: bInfo ? bInfo.phone : '',
    desktopPort: payload.port || (bInfo ? bInfo.desktopPort : 8080),
    lastSeen: new Date().toISOString(),
    activeCashier: payload.activeCashier || prev.activeCashier || '-',
    activeRole: payload.activeRole || prev.activeRole || 'cashier',
    activeShiftNumber: payload.activeShiftNumber ?? prev.activeShiftNumber ?? null,
    drawerExpectedCash: Number(payload.drawerExpectedCash ?? prev.drawerExpectedCash ?? 0),
    todayOrders: Number(payload.todayOrders ?? prev.todayOrders ?? 0),
    todaySales: Number(payload.todaySales ?? prev.todaySales ?? 0),
    pendingOutboxCount: Number(payload.pendingOutboxCount ?? 0),
    workstation: payload.workstation || 'POS-01'
  };
  writeJsonAtomic(FILES.heartbeats, state.heartbeats);
  hubBus.emit('branch_heartbeat', state.heartbeats[branchId]);
  return state.heartbeats[branchId];
}

function ingestSyncEvents(rawBranchId, events = []) {
  if (!Array.isArray(events)) throw new Error('صيغة الأحداث غير صحيحة');
  const branchId = resolveBranchId(rawBranchId);
  const bInfo = branchLookup.get(branchId);
  const branchName = bInfo ? bInfo.name : branchId;

  const acceptedIds = [];
  let ordersDirty = false;
  let cashflowDirty = false;
  let shiftsDirty = false;
  let auditDirty = false;

  for (const ev of events) {
    const evId = String(ev.eventId || ev.id || '');
    if (!evId) continue;

    if (state.processedIds.has(evId)) {
      acceptedIds.push(evId);
      continue;
    }

    const type = ev.eventType || ev.type;
    const p = ev.payload || {};
    const evBranchId = resolveBranchId(ev.branchId || branchId, p.branch_name);
    const ts = ev.createdAt || new Date().toISOString();

    try {
      if (type === 'order_completed' || type === 'order_created' || type === 'order_updated') {
        const ord = p.order || p;
        if (ord && ord.id) {
          const existingIdx = state.posOrders.findIndex(o => o.id === ord.id);
          const normalizedOrder = {
            id: ord.id,
            checkNumber: ord.check_number || ord.checkNumber,
            branchId: evBranchId,
            branchName: branchLookup.get(evBranchId)?.shortName || ord.branch_name || branchName,
            orderType: ord.order_type || 'takeaway',
            status: ord.status || 'completed',
            tableId: ord.table_id || null,
            customerName: ord.customer_name || '',
            customerPhone: ord.customer_phone || '',
            customerAddress: ord.customer_address || '',
            courierName: ord.courier_name || '',
            cashierName: ord.cashier_name || '-',
            shiftId: ord.shift_id,
            subtotal: Number(ord.subtotal || 0),
            discount: Number(ord.discount || 0),
            deliveryFee: Number(ord.delivery_fee || 0),
            tax: Number(ord.tax || 0),
            grandTotal: Number(ord.grand_total || 0),
            paidCash: Number(ord.paid_cash || 0),
            paidCard: Number(ord.paid_card || 0),
            paidWallet: Number(ord.paid_wallet || 0),
            changeDue: Number(ord.change_due || 0),
            paymentMethod: ord.payment_method || 'cash',
            isWebOrder: Boolean(ord.is_web_order),
            items: Array.isArray(ord.items) ? ord.items : [],
            createdAt: ord.created_at || ts,
            syncedAt: new Date().toISOString()
          };

          if (existingIdx >= 0) {
            state.posOrders[existingIdx] = normalizedOrder;
          } else {
            state.posOrders.unshift(normalizedOrder);
            if (state.posOrders.length > 5000) state.posOrders.length = 5000;
          }
          ordersDirty = true;

          // Keep Storefront Web Tracker (data/orders.json) synchronized with POS updates
          if (normalizedOrder.isWebOrder || ord.web_order_id) {
            const targetWebId = ord.web_order_id || ord.id;
            const mappedStatus = normalizedOrder.status === 'pending_web' ? 'pending' : normalizedOrder.status;
            const webOrd = db.getOrderById(targetWebId);
            if (webOrd && webOrd.status !== mappedStatus && ['pending', 'preparing', 'ready', 'delivering', 'completed', 'cancelled'].includes(mappedStatus)) {
              const courierNote = normalizedOrder.courierName
                ? (mappedStatus === 'delivering' ? `خرج الطلب الآن مع ${normalizedOrder.courierName}${ord.courier_phone ? ' (' + ord.courier_phone + ')' : ''} 🛵` : '')
                : '';
              const updatedWeb = db.updateOrderStatus(targetWebId, mappedStatus, courierNote, {
                courierName: normalizedOrder.courierName,
                courierPhone: ord.courier_phone || ''
              });
              if (updatedWeb) hubBus.emit('web_order_updated', updatedWeb);
            }
          }

          // Record Money IN into cashflow ledger when completed & not previously credited
          if (normalizedOrder.status === 'completed') {
            const alreadyCredited = state.cashflow.some(
              cf => cf.referenceId === normalizedOrder.id && cf.direction === 'in' && cf.category.startsWith('sale_')
            );
            if (!alreadyCredited) {
              const method = normalizedOrder.paymentMethod;
              if (method === 'cash') {
                const netCash = normalizedOrder.paidCash > 0
                  ? Math.max(0, normalizedOrder.paidCash - normalizedOrder.changeDue)
                  : normalizedOrder.grandTotal;
                if (addCashflowEntry({
                  branchId: evBranchId,
                  direction: 'in',
                  category: 'sale_cash',
                  amount: netCash,
                  referenceId: normalizedOrder.id,
                  cashierName: normalizedOrder.cashierName,
                  note: `مبيعات كاش شيك #${normalizedOrder.checkNumber} (${normalizedOrder.orderType})`
                })) cashflowDirty = true;
              } else if (method === 'card') {
                const cardAmt = normalizedOrder.paidCard > 0 ? normalizedOrder.paidCard : normalizedOrder.grandTotal;
                if (addCashflowEntry({
                  branchId: evBranchId,
                  direction: 'in',
                  category: 'sale_card',
                  amount: cardAmt,
                  referenceId: normalizedOrder.id,
                  cashierName: normalizedOrder.cashierName,
                  note: `مبيعات فيزا شيك #${normalizedOrder.checkNumber}`
                })) cashflowDirty = true;
              } else if (method === 'wallet') {
                const wAmt = normalizedOrder.paidWallet > 0 ? normalizedOrder.paidWallet : normalizedOrder.grandTotal;
                if (addCashflowEntry({
                  branchId: evBranchId,
                  direction: 'in',
                  category: 'sale_wallet',
                  amount: wAmt,
                  referenceId: normalizedOrder.id,
                  cashierName: normalizedOrder.cashierName,
                  note: `مبيعات محفظة إلكترونية شيك #${normalizedOrder.checkNumber}`
                })) cashflowDirty = true;
              } else if (method === 'split') {
                const netCash = Math.max(0, normalizedOrder.paidCash - normalizedOrder.changeDue);
                if (netCash > 0 && addCashflowEntry({
                  branchId: evBranchId,
                  direction: 'in',
                  category: 'sale_cash',
                  amount: netCash,
                  referenceId: normalizedOrder.id,
                  cashierName: normalizedOrder.cashierName,
                  note: `مبيعات كاش (دفع مجزأ) شيك #${normalizedOrder.checkNumber}`
                })) cashflowDirty = true;
                if (normalizedOrder.paidCard > 0 && addCashflowEntry({
                  branchId: evBranchId,
                  direction: 'in',
                  category: 'sale_card',
                  amount: normalizedOrder.paidCard,
                  referenceId: normalizedOrder.id,
                  cashierName: normalizedOrder.cashierName,
                  note: `مبيعات فيزا (دفع مجزأ) شيك #${normalizedOrder.checkNumber}`
                })) cashflowDirty = true;
              }
            }
          }
        }
      } else if (type === 'web_order_status') {
        const targetWebId = p.webOrderId || p.orderId;
        const nextSt = String(p.status || '').trim();
        if (targetWebId && ['pending', 'preparing', 'ready', 'delivering', 'completed', 'cancelled'].includes(nextSt)) {
          const updatedWeb = db.updateOrderStatus(targetWebId, nextSt, p.note || '', {
            courierName: p.courierName || '',
            courierPhone: p.courierPhone || ''
          });
          if (updatedWeb) {
            hubBus.emit('web_order_updated', updatedWeb);
          }
        }
        const posIdx = state.posOrders.findIndex(o => o.id === p.orderId || o.id === targetWebId);
        if (posIdx >= 0 && nextSt) {
          state.posOrders[posIdx].status = nextSt;
          if (p.courierName) state.posOrders[posIdx].courierName = p.courierName;
          state.posOrders[posIdx].syncedAt = new Date().toISOString();
          ordersDirty = true;
        }
      } else if (type === 'order_cancelled') {
        const oid = p.orderId || p.id;
        const idx = state.posOrders.findIndex(o => o.id === oid);
        if (idx >= 0) {
          const prevStatus = state.posOrders[idx].status;
          state.posOrders[idx].status = 'cancelled';
          ordersDirty = true;
          if (prevStatus === 'completed' && state.posOrders[idx].grandTotal > 0) {
            if (addCashflowEntry({
              branchId: evBranchId,
              direction: 'out',
              category: 'refund',
              amount: state.posOrders[idx].grandTotal,
              referenceId: oid,
              cashierName: p.actor || state.posOrders[idx].cashierName,
              note: `إلغاء / مرتجع فاتورة #${state.posOrders[idx].checkNumber} (${p.reason || 'بدون سبب'})`
            })) cashflowDirty = true;
          }
        }
        state.auditLogs.unshift({
          id: `aud-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: ts,
          branchId: evBranchId,
          branchName: branchLookup.get(evBranchId)?.shortName || branchName,
          actor: p.actor || 'كاشير',
          role: p.role || 'cashier',
          action: 'CANCEL_ORDER',
          details: `إلغاء الطلب ${oid} — السبب: ${p.reason || 'غير محدد'}`,
          severity: 'warning'
        });
        auditDirty = true;
      } else if (type === 'cash_movement') {
        const movType = p.type || 'expense'; // expense | deposit | safe_drop | refund
        const direction = movType === 'deposit' ? 'in' : 'out';
        if (addCashflowEntry({
          branchId: evBranchId,
          direction,
          category: movType,
          amount: p.amount,
          referenceId: p.referenceId || `SHIFT-${p.shiftNumber || ''}`,
          cashierName: p.cashierName || '-',
          shiftNumber: p.shiftNumber,
          timestamp: ts,
          note: p.title || movType
        })) cashflowDirty = true;
      } else if (type === 'shift_opened' || type === 'shift_closed') {
        const s = p.shift || p;
        const shiftKey = `${evBranchId}#${s.shift_number || s.id}`;
        const existingIdx = state.shifts.findIndex(x => x.shiftKey === shiftKey);
        const shiftRecord = {
          shiftKey,
          branchId: evBranchId,
          branchName: branchLookup.get(evBranchId)?.shortName || branchName,
          shiftNumber: s.shift_number,
          cashierName: s.cashier_name,
          status: s.status || (type === 'shift_closed' ? 'closed' : 'open'),
          openedAt: s.opened_at || ts,
          closedAt: s.closed_at || (type === 'shift_closed' ? ts : null),
          openingCash: Number(s.opening_cash || 0),
          totalSales: Number(s.total_sales || 0),
          totalCash: Number(s.total_cash || 0),
          totalCard: Number(s.total_card || 0),
          totalDelivery: Number(s.total_delivery || 0),
          totalExpenses: Number(s.total_expenses || 0),
          closingCashSystem: Number(s.closing_cash_system || 0),
          closingCashActual: Number(s.closing_cash_actual || 0),
          cashDifference: Number(s.cash_difference || 0),
          ordersCount: Number(s.orders_count || 0),
          notes: s.notes || ''
        };
        if (existingIdx >= 0) {
          state.shifts[existingIdx] = shiftRecord;
        } else {
          state.shifts.unshift(shiftRecord);
          if (state.shifts.length > 1000) state.shifts.length = 1000;
        }
        shiftsDirty = true;

        if (type === 'shift_opened' && shiftRecord.openingCash > 0) {
          const alreadyOpening = state.cashflow.some(c => c.referenceId === shiftKey && c.category === 'opening_cash');
          if (!alreadyOpening && addCashflowEntry({
            branchId: evBranchId,
            direction: 'in',
            category: 'opening_cash',
            amount: shiftRecord.openingCash,
            referenceId: shiftKey,
            cashierName: shiftRecord.cashierName,
            shiftNumber: shiftRecord.shiftNumber,
            timestamp: ts,
            note: `عهدة افتتاح شيفت #${shiftRecord.shiftNumber}`
          })) cashflowDirty = true;
        }
      } else if (type === 'audit_log') {
        state.auditLogs.unshift({
          id: `aud-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: ts,
          branchId: evBranchId,
          branchName: branchLookup.get(evBranchId)?.shortName || branchName,
          actor: p.actor || 'system',
          role: p.role || 'cashier',
          action: p.action || 'ACTION',
          details: p.details || '',
          severity: p.severity || 'info'
        });
        if (state.auditLogs.length > 2000) state.auditLogs.length = 2000;
        auditDirty = true;
      }

      state.processedIds.add(evId);
      acceptedIds.push(evId);
    } catch (err) {
      console.error(`[HubStore] Error applying sync event ${evId}:`, err);
    }
  }

  if (ordersDirty) writeJsonAtomic(FILES.posOrders, state.posOrders);
  if (cashflowDirty) writeJsonAtomic(FILES.cashflow, state.cashflow);
  if (shiftsDirty) writeJsonAtomic(FILES.shifts, state.shifts);
  if (auditDirty) writeJsonAtomic(FILES.auditLogs, state.auditLogs);
  if (acceptedIds.length > 0) {
    const arr = Array.from(state.processedIds).slice(-15000);
    writeJsonAtomic(FILES.processedEvents, arr);
    hubBus.emit('branch_sync', { branchId, count: acceptedIds.length });
  }

  return { acceptedIds };
}

function getPendingWebOrdersForBranch(rawBranchId) {
  const targetBranch = rawBranchId && rawBranchId !== 'all' ? resolveBranchId(rawBranchId) : null;
  const allWeb = db.listOrders({ limit: 150 }).orders || [];
  return allWeb.filter(o => {
    const isPending = o.status === 'pending' || o.status === 'pending_web';
    if (!isPending) return false;
    if (!targetBranch) return true;
    const ob = resolveBranchId(o.customer?.branchId, o.customer?.branchName);
    return ob === targetBranch;
  });
}

function reassignOrderBranch(orderId, newBranchId, actor = 'المدير العام') {
  const resolved = resolveBranchId(newBranchId);
  const bInfo = branchLookup.get(resolved);
  if (!bInfo) throw new Error('الفرع غير موجود');
  const order = db.getOrderById(orderId);
  if (!order) throw new Error('الطلب غير موجود');

  const oldBranch = order.customer.branchName;
  order.customer.branchId = bInfo.id;
  order.customer.branchName = bInfo.name;
  order.updatedAt = new Date().toISOString();
  order.history = order.history || [];
  order.history.push({
    status: order.status,
    note: `تم تحويل توجيه الطلب إدارياً من [${oldBranch}] إلى [${bInfo.name}] بواسطة ${actor}`,
    timestamp: order.updatedAt
  });

  // Trigger persist via updateOrderStatus side-effect or clean overwrite:
  db.persistExternalOrders && db.persistExternalOrders();
  appendAuditLog({
    branchId: bInfo.id,
    actor,
    role: 'owner',
    action: 'REASSIGN_ORDER_BRANCH',
    details: `تحويل أونلاين أوردر ${orderId} من (${oldBranch}) إلى (${bInfo.name})`,
    severity: 'info'
  });
  hubBus.emit('new_web_order', order);
  return order;
}

function addManualCashflowEntry({ branchId = 'central', direction = 'out', category = 'central_out', amount, note = '', actor = 'المدير العام', role = 'owner' }) {
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    throw new Error('يرجى إدخال مبلغ صحيح أكبر من صفر');
  }
  const cleanDir = direction === 'in' ? 'in' : 'out';
  const targetBranch = branchId === 'central' ? 'central' : resolveBranchId(branchId);
  const bInfo = branchLookup.get(targetBranch);
  const branchName = targetBranch === 'central' ? 'الإدارة المركزية' : (bInfo ? bInfo.shortName : targetBranch);
  const ts = new Date().toISOString();

  const entry = {
    id: `CF-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    branchId: targetBranch,
    branchName,
    direction: cleanDir,
    category: String(category || (cleanDir === 'in' ? 'central_in' : 'central_out')),
    amount: Number(numAmount.toFixed(2)),
    referenceId: `EXEC-${Date.now().toString().slice(-6)}`,
    cashierName: actor,
    shiftNumber: null,
    timestamp: ts,
    note: String(note || '').trim() || (cleanDir === 'in' ? 'إيداع إداري بالخزينة' : 'مصروف / سداد إداري')
  };

  state.cashflow.unshift(entry);
  if (state.cashflow.length > 5000) state.cashflow.length = 5000;
  writeJsonAtomic(FILES.cashflow, state.cashflow);

  appendAuditLog({
    branchId: targetBranch,
    actor,
    role,
    action: cleanDir === 'in' ? 'EXEC_CASH_IN' : 'EXEC_CASH_OUT',
    details: `${entry.note} (${entry.amount} ج.م - ${branchName})`,
    severity: cleanDir === 'out' ? 'warning' : 'info'
  });

  hubBus.emit('branch_sync', { branchId: targetBranch, type: 'manual_cashflow', entry });
  return entry;
}

function getExecutiveOverview(filters = {}) {
  const filterBranch = filters.branchId && filters.branchId !== 'all' ? filters.branchId : null;
  const filterDate = filters.date || getLocalTodayKey(0);
  const fromDate = filters.fromDate || '';
  const toDate = filters.toDate || '';
  const filterDir = filters.direction && filters.direction !== 'all' ? filters.direction : null;

  const nowMs = Date.now();
  let totalDrawerCash = 0;

  const branchesStatus = config.BRANCHES.map(b => {
    const hb = state.heartbeats[b.id] || {};
    const lastSeenMs = hb.lastSeen ? new Date(hb.lastSeen).getTime() : 0;
    const isOnline = (nowMs - lastSeenMs) < 35000;
    const drawerCash = Number(hb.drawerExpectedCash || 0);
    if (isOnline) totalDrawerCash += drawerCash;

    let branchIn = 0;
    let branchOut = 0;
    let branchCashIn = 0;
    let branchCardIn = 0;
    let branchWalletIn = 0;
    let branchExpenses = 0;
    let branchSafeDrops = 0;

    for (const cf of state.cashflow) {
      if (cf.branchId !== b.id) continue;
      if (!matchesDateScope(cf.timestamp, filterDate, fromDate, toDate)) continue;
      if (cf.direction === 'in') {
        branchIn += cf.amount;
        if (cf.category === 'sale_cash') branchCashIn += cf.amount;
        else if (cf.category === 'sale_card') branchCardIn += cf.amount;
        else if (cf.category === 'sale_wallet') branchWalletIn += cf.amount;
      } else {
        branchOut += cf.amount;
        if (['expense', 'supplier_payment', 'salary', 'rent', 'central_out'].includes(cf.category)) branchExpenses += cf.amount;
        if (cf.category === 'safe_drop') branchSafeDrops += cf.amount;
      }
    }

    const posOrdersCount = state.posOrders.filter(o =>
      o.branchId === b.id &&
      o.status !== 'cancelled' &&
      matchesDateScope(o.createdAt, filterDate, fromDate, toDate)
    ).length;

    const webPendingCount = getPendingWebOrdersForBranch(b.id).length;

    return {
      ...b,
      online: isOnline,
      lastSeen: hb.lastSeen || null,
      activeCashier: hb.activeCashier || '-',
      activeShiftNumber: hb.activeShiftNumber ?? null,
      drawerExpectedCash: drawerCash,
      pendingOutboxCount: Number(hb.pendingOutboxCount || 0),
      moneyIn: Number(branchIn.toFixed(2)),
      moneyOut: Number(branchOut.toFixed(2)),
      netCashflow: Number((branchIn - branchOut).toFixed(2)),
      cashSales: Number(branchCashIn.toFixed(2)),
      cardSales: Number(branchCardIn.toFixed(2)),
      walletSales: Number(branchWalletIn.toFixed(2)),
      expenses: Number(branchExpenses.toFixed(2)),
      safeDrops: Number(branchSafeDrops.toFixed(2)),
      posOrdersCount,
      webPendingCount
    };
  });

  // Filtered Cashflow Ledger (Branches + Central Executive)
  const ledger = state.cashflow.filter(cf => {
    if (filterBranch && cf.branchId !== filterBranch) return false;
    if (filterDir && cf.direction !== filterDir) return false;
    if (!matchesDateScope(cf.timestamp, filterDate, fromDate, toDate)) return false;
    return true;
  });

  let totalIn = 0;
  let totalOut = 0;
  let totalSalesRevenue = 0;
  let totalExpenses = 0;
  let totalRefunds = 0;
  let totalSafeDrops = 0;
  let totalDeposits = 0;
  const inByCategory = { sale_cash: 0, sale_card: 0, sale_wallet: 0, opening_cash: 0, deposit: 0, central_in: 0 };
  const outByCategory = { expense: 0, safe_drop: 0, refund: 0, supplier_payment: 0, salary: 0, rent: 0, central_out: 0 };

  for (const cf of ledger) {
    if (cf.direction === 'in') {
      totalIn += cf.amount;
      if (cf.category.startsWith('sale_')) totalSalesRevenue += cf.amount;
      if (cf.category === 'deposit' || cf.category === 'central_in') totalDeposits += cf.amount;
      inByCategory[cf.category] = Number(((inByCategory[cf.category] || 0) + cf.amount).toFixed(2));
    } else {
      totalOut += cf.amount;
      if (cf.category === 'refund') totalRefunds += cf.amount;
      else if (cf.category === 'safe_drop') totalSafeDrops += cf.amount;
      else totalExpenses += cf.amount;
      outByCategory[cf.category] = Number(((outByCategory[cf.category] || 0) + cf.amount).toFixed(2));
    }
  }

  // Last 7 days daily IN/OUT series
  const dailyMap = new Map();
  for (let i = 6; i >= 0; i--) {
    const dk = getLocalTodayKey(-i);
    const dObj = new Date(dk + 'T12:00:00');
    const lbl = dObj.toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric' });
    dailyMap.set(dk, { date: dk, label: lbl, moneyIn: 0, moneyOut: 0, net: 0 });
  }
  for (const cf of state.cashflow) {
    if (filterBranch && cf.branchId !== filterBranch) continue;
    const dk = toLocalDayKey(cf.timestamp);
    if (!dailyMap.has(dk)) continue;
    const slot = dailyMap.get(dk);
    if (cf.direction === 'in') slot.moneyIn += cf.amount;
    else slot.moneyOut += cf.amount;
    slot.net = Number((slot.moneyIn - slot.moneyOut).toFixed(2));
  }
  const dailySeries = Array.from(dailyMap.values()).map(d => ({
    ...d,
    moneyIn: Number(d.moneyIn.toFixed(2)),
    moneyOut: Number(d.moneyOut.toFixed(2)),
    net: Number((d.moneyIn - d.moneyOut).toFixed(2))
  }));

  // Merge Web Orders + Branch POS Orders into unified feed
  const webOrders = (db.listOrders({ limit: 200 }).orders || []).map(o => ({
    source: 'web',
    id: o.id,
    checkNumber: null,
    branchId: resolveBranchId(o.customer?.branchId, o.customer?.branchName),
    branchName: o.customer?.branchName || '-',
    orderType: 'web_delivery',
    status: o.status,
    customerName: o.customer?.name || '-',
    customerPhone: o.customer?.phone || '',
    customerAddress: o.customer?.address || '',
    cashierName: 'المتجر الإلكتروني 🌐',
    paymentMethod: 'cash',
    grandTotal: Number(o.pricing?.grandTotal || 0),
    items: o.items || [],
    createdAt: o.createdAt,
    raw: o
  }));

  const posOrders = state.posOrders.map(o => ({
    source: o.isWebOrder ? 'web_pos' : 'pos',
    id: o.id,
    checkNumber: o.checkNumber,
    branchId: o.branchId,
    branchName: o.branchName,
    orderType: o.orderType,
    status: o.status,
    customerName: o.customerName || (o.tableId ? `طاولة ${o.tableId}` : 'زبون نقدي'),
    customerPhone: o.customerPhone || '',
    customerAddress: o.customerAddress || '',
    courierName: o.courierName || '',
    cashierName: o.cashierName || '-',
    paymentMethod: o.paymentMethod || 'cash',
    grandTotal: Number(o.grandTotal || 0),
    items: o.items || [],
    createdAt: o.createdAt,
    raw: o
  }));

  // Deduplicate where posOrders has imported web order
  const posIds = new Set(posOrders.map(p => p.id));
  const combinedOrders = [...posOrders, ...webOrders.filter(w => !posIds.has(w.id))]
    .filter(o => !filterBranch || o.branchId === filterBranch)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 150);

  // Shifts & Z-Reports filtered
  const shifts = state.shifts.filter(s => !filterBranch || s.branchId === filterBranch).slice(0, 100);

  // Audit Logs filtered
  const auditLogs = state.auditLogs.filter(a => !filterBranch || a.branchId === filterBranch).slice(0, 150);

  // Top Selling Products across combined non-cancelled orders
  const prodStats = {};
  for (const ord of combinedOrders) {
    if (ord.status === 'cancelled') continue;
    if (!matchesDateScope(ord.createdAt, filterDate, fromDate, toDate)) continue;
    for (const it of ord.items || []) {
      const name = it.product_name || it.name || 'صنف';
      const qty = Number(it.quantity || 1);
      const rev = Number(it.subtotal || 0);
      if (!prodStats[name]) prodStats[name] = { name, qty: 0, revenue: 0 };
      prodStats[name].qty += qty;
      prodStats[name].revenue += rev;
    }
  }
  const topProducts = Object.values(prodStats).sort((a, b) => b.revenue - a.revenue).slice(0, 10);

  const webStats = db.getStats();

  return {
    company: config.COMPANY_IDENTITY,
    branches: branchesStatus,
    summary: {
      totalIn: Number(totalIn.toFixed(2)),
      totalOut: Number(totalOut.toFixed(2)),
      netBalance: Number((totalIn - totalOut).toFixed(2)),
      totalSalesRevenue: Number(totalSalesRevenue.toFixed(2)),
      totalExpenses: Number(totalExpenses.toFixed(2)),
      totalRefunds: Number(totalRefunds.toFixed(2)),
      totalSafeDrops: Number(totalSafeDrops.toFixed(2)),
      totalDeposits: Number(totalDeposits.toFixed(2)),
      totalDrawerCash: Number(totalDrawerCash.toFixed(2)),
      inByCategory,
      outByCategory,
      onlineBranchesCount: branchesStatus.filter(b => b.online).length,
      totalBranchesCount: branchesStatus.length,
      webPendingCount: webStats.pendingCount || 0,
      webDeliveringCount: webStats.deliveringCount || 0
    },
    dailySeries,
    ledger: ledger.slice(0, 400),
    unifiedOrders: combinedOrders,
    shifts,
    auditLogs,
    topProducts
  };
}

function syncWebStatusInPos(orderId, status, extra = {}) {
  if (!orderId || !status) return;
  const idx = state.posOrders.findIndex(o => o.id === orderId);
  if (idx >= 0) {
    state.posOrders[idx].status = status;
    if (extra.courierName) state.posOrders[idx].courierName = extra.courierName;
    state.posOrders[idx].syncedAt = new Date().toISOString();
    writeJsonAtomic(FILES.posOrders, state.posOrders);
  }
}

module.exports = {
  init,
  hubBus,
  resolveBranchId,
  authenticateUser,
  listUsersPublic,
  createUser,
  updateUser,
  deleteUser,
  appendAuditLog,
  recordHeartbeat,
  ingestSyncEvents,
  addManualCashflowEntry,
  getPendingWebOrdersForBranch,
  reassignOrderBranch,
  syncWebStatusInPos,
  getExecutiveOverview,
  getAllPosOrders: () => state.posOrders
};
