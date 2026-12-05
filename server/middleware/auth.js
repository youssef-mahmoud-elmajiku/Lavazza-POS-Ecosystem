/**
 * Bon Lavazza - Enterprise Auth, RBAC & Hub Sync Middleware
 */
const crypto = require('crypto');
const config = require('../config.js');

function generateUserToken(user) {
  const payloadObj = {
    sub: user?.username || 'admin',
    name: user?.fullName || 'المدير العام',
    role: user?.role || 'owner',
    branches: Array.isArray(user?.allowedBranches) ? user.allowedBranches : ['*'],
    iat: Date.now()
  };
  const payloadStr = JSON.stringify(payloadObj);
  const hmac = crypto.createHmac('sha256', config.ADMIN_TOKEN_SALT).update(payloadStr).digest('hex');
  return `${Buffer.from(payloadStr, 'utf-8').toString('base64url')}.${hmac}`;
}

function generateAdminToken() {
  return generateUserToken({
    username: 'admin',
    fullName: 'المدير العام',
    role: 'owner',
    allowedBranches: ['*']
  });
}

function decodeAndVerifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64, providedHmac] = parts;
  let payloadStr = '';
  try {
    // Support both base64url (new) and base64 (legacy)
    payloadStr = Buffer.from(payloadB64, 'base64url').toString('utf-8');
    if (!payloadStr.startsWith('{') && !payloadStr.startsWith('lavazza_admin_')) {
      payloadStr = Buffer.from(payloadB64, 'base64').toString('utf-8');
    }
  } catch (e) {
    return null;
  }

  const expectedHmac = crypto.createHmac('sha256', config.ADMIN_TOKEN_SALT).update(payloadStr).digest('hex');
  if (providedHmac.length !== expectedHmac.length) return null;
  const valid = crypto.timingSafeEqual(Buffer.from(providedHmac), Buffer.from(expectedHmac));
  if (!valid) return null;

  if (payloadStr.startsWith('lavazza_admin_')) {
    return { sub: 'admin', name: 'المدير العام', role: 'owner', branches: ['*'] };
  }

  try {
    return JSON.parse(payloadStr);
  } catch (e) {
    return null;
  }
}

function verifyAdminToken(token) {
  return decodeAndVerifyToken(token) !== null;
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.query && req.query.admin_token) {
    return String(req.query.admin_token).trim();
  }
  return null;
}

function requireAdminAuth(req, res, next) {
  const token = extractToken(req);
  const claims = decodeAndVerifyToken(token);
  if (!claims) {
    return res.status(401).json({
      success: false,
      error: 'غير مصرح لك بالوصول. يرجى تسجيل الدخول بحساب الإدارة.'
    });
  }
  req.user = claims;
  next();
}

function requireManagerRole(req, res, next) {
  requireAdminAuth(req, res, () => {
    const allowedRoles = ['owner', 'manager'];
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: 'هذا الإجراء متاح فقط للمدير العام أو المالك.'
      });
    }
    next();
  });
}

function requireHubSyncKey(req, res, next) {
  const key = req.headers['x-hub-key'] || req.query.hub_key || req.body?.hubKey;
  const token = extractToken(req);
  if (key && String(key).trim() === config.HUB_SYNC_KEY) {
    return next();
  }
  if (key && String(key).trim() === config.ADMIN_SECRET) {
    return next();
  }
  if (token && verifyAdminToken(token)) {
    return next();
  }
  return res.status(401).json({
    success: false,
    error: 'مفتاح مزامنة الفرع غير صالح (Unauthorized Hub Sync).'
  });
}

module.exports = {
  generateAdminToken,
  generateUserToken,
  verifyAdminToken,
  decodeAndVerifyToken,
  requireAdminAuth,
  requireManagerRole,
  requireHubSyncKey
};
