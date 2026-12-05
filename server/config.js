/**
 * Bon Lavazza - Production Configuration
 * Centralized settings for Multi-Branch Central Hub, Web Store, Security & Operations.
 */
const path = require('path');

module.exports = {
  PORT: process.env.PORT || 3000,
  NODE_ENV: process.env.NODE_ENV || 'production',

  // Immutable Brand & Developer Identity (Core Device / System Constants)
  COMPANY_IDENTITY: {
    brandName: 'بن لفازا | LAVAZZA',
    brandSubtitle: 'ملوك القهوة والتوليفات الإيطالية الفاخرة',
    phoneOrders: '01018215013',
    phoneWholesale: '01012706862',
    taxNumber: '489-321-705',
    commercialReg: '184920',
    receiptHeader: 'بن لفازا - ملوك القهوة والتوليفات الفاخرة',
    developerCompany: 'شركة ماجيكو كود - Elmajiku Code',
    developerWebsite: 'https://elmajiku-code.gt.tc/',
    developerName: 'م. يوسف محمود',
    developerPhone: '01038760075'
  },

  // Security & Auth Secrets
  ADMIN_SECRET: process.env.ADMIN_SECRET || 'lavazza@2026#fayoum',
  HUB_SYNC_KEY: process.env.HUB_SYNC_KEY || 'LVZ-HUB-SYNC-2026-SECURE',
  ADMIN_TOKEN_SALT: process.env.ADMIN_TOKEN_SALT || 'lavazza_secret_salt_v2',

  // Storage Paths
  DATA_DIR: path.join(__dirname, '..', 'data'),
  HUB_DIR: path.join(__dirname, '..', 'data', 'hub'),
  ORDERS_FILE: path.join(__dirname, '..', 'data', 'orders.json'),
  BACKUP_DIR: path.join(__dirname, '..', 'data', 'backups'),

  // Roastery Dispatch Contacts (Fayoum)
  DISPATCH: {
    whatsapp: '201018215013',
    customerCare: '01012706862',
    wholesale: '201012706862',
    currency: 'ج.م',
    deliveryFee: 15, // Fixed standard Fayoum delivery fee (Free >= 500 EGP)
    freeDeliveryThreshold: 500
  },

  // Authoritative 4 Fayoum Roastery Branches (Synced 1:1 with Website & Branch Desktops)
  BRANCHES: [
    {
      id: 'ring-road-1',
      num: '01',
      shortName: 'الدائري (ابشواي)',
      name: 'فرع الدائري (دخلة ابشواي)',
      location: 'الطريق الدائري - دخلة ابشواي السياحي - الفيوم',
      phone: '01012706862',
      hours: '7:00 ص - 2:00 ص',
      desktopPort: 8081,
      coverage: 'غرب الفيوم، سنورس، الطريق السياحي'
    },
    {
      id: 'ring-road-2',
      num: '02',
      shortName: 'الدائري (كريستال)',
      name: 'فرع الدائري (كريستال بلاس)',
      location: 'الطريق الدائري - قبل قاعة كريستال بلاس - الفيوم',
      phone: '01018215013',
      hours: '7:00 ص - 2:00 ص',
      desktopPort: 8082,
      coverage: 'المسلة، قحافة، قاعة كريستال، الدائري الشرقي'
    },
    {
      id: 'kayman',
      num: '03',
      shortName: 'الكيمان',
      name: 'فرع الكيمان (شارع المدارس)',
      location: 'الكيمان - أمام موقف سنهور - الفيوم',
      phone: '01012706862',
      hours: '6:30 ص - 2:00 ص',
      desktopPort: 8083,
      coverage: 'الكيمان، الجامعة، وسط البلد، باغوص، الحواتم'
    },
    {
      id: 'damo',
      num: '04',
      shortName: 'دمو',
      name: 'فرع دمو (أمام البريد)',
      location: 'دمو - أمام البريد مباشرة - الفيوم',
      phone: '01018215013',
      hours: '7:00 ص - 1:30 ص',
      desktopPort: 8084,
      coverage: 'دمو، مساكن دمو، اللاهون، الصالحية'
    }
  ],

  // Rate Limiting & High-Load Protection
  RATE_LIMITS: {
    general: { windowMs: 60 * 1000, max: 600 }, // Higher ceiling for multi-branch heartbeats + polling
    orderCreation: { windowMs: 10 * 60 * 1000, max: 30 },
    adminAuth: { windowMs: 15 * 60 * 1000, max: 20 }
  }
};
