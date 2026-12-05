/**
 * Bon Lavazza POS - Main Application Logic
 * Engineered by Elmajiku Code (https://elmajiku-code.gt.tc/) - Eng. Youssef Mahmoud
 * Ultra-fast, touch-friendly, offline-first cashier workstation with real-time web sync.
 */

// ================= GLOBAL STATE =================
const API_BASE = window.location.origin;
const TOKEN_STORAGE_KEY = `lavazza_pos_token_${window.location.port || 'default'}`;

function getAuthHeaders(extra = {}) {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  const headers = { ...extra };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

const ROLE_LABELS = {
  owner: 'المالك / الإدارة',
  manager: 'مدير الفرع',
  supervisor: 'مشرف وردية',
  cashier: 'كاشير'
};

const state = {
  activeTab: 'takeaway',
  activeGroup: 'drinks',
  activeSubcat: 'all',
  activeHallSection: 'all',
  searchQuery: '',
  soundEnabled: true,

  // Multi-branch Auth & Identity
  auth: {
    user: null,
    token: localStorage.getItem(TOKEN_STORAGE_KEY) || ''
  },
  branch: null,
  company: null,
  staffUsers: [],

  // Catalog
  categories: [],
  products: [],
  popularProducts: [],

  // Active Current Order
  order: {
    checkNumber: 242,
    activeTableOrderId: null, // Non-null when editing/settling an occupied dine-in table
    orderType: 'takeaway',    // 'takeaway', 'dine_in', 'delivery', 'voucher'
    tableId: null,
    tableName: '',
    customerName: 'زبون نقدي',
    customerPhone: '',
    customerAddress: '',
    courierId: null,
    courierName: '',
    courierPhone: '',
    items: [],
    discountVal: 0,
    discountMode: 'amount',   // 'amount' or 'percent'
    deliveryFee: 0,
    taxRate: 0,
    paymentMethod: 'cash',
    paidCash: 0,
    notes: ''
  },

  // Parked / Held orders
  heldOrders: [],

  // Tables & Couriers
  tables: [],
  couriers: [],

  // Shift & Settings
  shift: null,
  nextShiftNumber: 8,
  settings: {},

  // Current Bean Modal selection
  beanModal: {
    product: null,
    weight: 'quarter',
    weightLabel: 'ربع كيلو (250 جم)',
    unitPrice: 0,
    grind: 'تركي ناعم (مع وش)',
    seasoning: 'سادة',
    quantity: 1
  },

  // Numpad display value
  numpadValue: '0',

  // Web Orders Sync
  seenWebOrderIds: new Set(),
  activeWebOrderAlert: null,
  webAlertRingTimer: null,
  wsConnected: false,
  pollingStarted: false
};

// ================= PURE JS QR CODE GENERATOR (SVG, VERSION 1-4, ECC-L) =================
const QRGen = (() => {
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGenerator(ecCount);
    const res = new Array(data.length + ecCount).fill(0);
    for (let i = 0; i < data.length; i++) res[i] = data[i];
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  // Version specs for ECC-L (1 block for V1..V4)
  const VERSIONS = [
    { ver: 1, size: 21, dataCap: 19, ecCap: 7, align: [] },
    { ver: 2, size: 25, dataCap: 34, ecCap: 10, align: [18] },
    { ver: 3, size: 29, dataCap: 55, ecCap: 15, align: [22] },
    { ver: 4, size: 33, dataCap: 80, ecCap: 20, align: [26] }
  ];

  function makeMatrix(size) {
    return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  }

  function placeFinder(mat, row, col) {
    const size = mat.length;
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = row + r, cc = col + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          mat[rr][cc] = 0;
        } else if (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)) {
          mat[rr][cc] = 1;
        } else {
          mat[rr][cc] = 0;
        }
      }
    }
  }

  function placeAlignment(mat, centerR, centerC) {
    for (let r = -2; r <= 2; r++) {
      for (let c = -2; c <= 2; c++) {
        const v = (Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0)) ? 1 : 0;
        mat[centerR + r][centerC + c] = v;
      }
    }
  }

  function encode(text) {
    const bytes = new TextEncoder().encode(String(text || 'https://elmajiku-code.gt.tc/'));
    // Truncate safely if longer than V4 capacity (78 bytes)
    const clipped = bytes.slice(0, 78);
    const spec = VERSIONS.find(v => clipped.length + 2 <= v.dataCap) || VERSIONS[VERSIONS.length - 1];
    const size = spec.size;

    // Build bit stream: Mode (0100) + Length (8 bits) + Bytes + Terminator
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(clipped.length, 8);
    for (const b of clipped) pushBits(b, 8);
    const maxBits = spec.dataCap * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      dataBytes.push(byte);
    }
    const pads = [0xec, 0x11];
    let pIdx = 0;
    while (dataBytes.length < spec.dataCap) {
      dataBytes.push(pads[pIdx % 2]);
      pIdx++;
    }

    const ecBytes = rsEncode(dataBytes, spec.ecCap);
    const allBytes = dataBytes.concat(ecBytes);
    const bitStream = [];
    for (const b of allBytes) {
      for (let i = 7; i >= 0; i--) bitStream.push((b >> i) & 1);
    }

    const mat = makeMatrix(size);
    const fixed = makeMatrix(size);

    placeFinder(mat, 0, 0);
    placeFinder(mat, 0, size - 7);
    placeFinder(mat, size - 7, 0);

    for (const a of spec.align) {
      placeAlignment(mat, a, a);
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      const bit = i % 2 === 0 ? 1 : 0;
      if (mat[6][i] === -1) mat[6][i] = bit;
      if (mat[i][6] === -1) mat[i][6] = bit;
    }

    // Dark module
    mat[4 * spec.ver + 9][8] = 1;

    // Reserve format areas
    for (let i = 0; i < 9; i++) {
      if (mat[8][i] === -1) mat[8][i] = 0;
      if (mat[i][8] === -1) mat[i][8] = 0;
    }
    for (let i = size - 8; i < size; i++) {
      if (mat[8][i] === -1) mat[8][i] = 0;
      if (mat[i][8] === -1) mat[i][8] = 0;
    }

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        fixed[r][c] = mat[r][c] !== -1 ? 1 : 0;
      }
    }

    // Place data bits (mask 0: (r + c) % 2 === 0)
    let bitIdx = 0;
    let up = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < size; step++) {
        const r = up ? size - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (!fixed[r][c]) {
            let b = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
            if ((r + c) % 2 === 0) b ^= 1; // Mask pattern 0
            mat[r][c] = b;
          }
        }
      }
      up = !up;
    }

    // Format info for ECC-L (01) + Mask 0 (000) -> 01000 -> precomputed 15-bit BCH XOR 0x5412 = 0x77C4 (111011111000100)
    const fmt = 0b111011111000100;
    const fmtBits = [];
    for (let i = 14; i >= 0; i--) fmtBits.push((fmt >> i) & 1);

    // Place format bits
    const topLeftRows = [8, 8, 8, 8, 8, 8, 8, 8, 7, 5, 4, 3, 2, 1, 0];
    const topLeftCols = [0, 1, 2, 3, 4, 5, 7, 8, 8, 8, 8, 8, 8, 8, 8];
    for (let i = 0; i < 15; i++) {
      mat[topLeftRows[i]][topLeftCols[i]] = fmtBits[i];
    }
    for (let i = 0; i < 7; i++) {
      mat[size - 1 - i][8] = fmtBits[i];
    }
    for (let i = 7; i < 15; i++) {
      mat[8][size - 15 + i] = fmtBits[i];
    }

    return mat;
  }

  function toSvg(text, px = 88) {
    const mat = encode(text);
    const n = mat.length;
    let rects = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c] === 1) {
          rects += `<rect x="${c + 2}" y="${r + 2}" width="1" height="1"/>`;
        }
      }
    }
    const vb = n + 4;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${vb} ${vb}" shape-rendering="crispEdges"><rect width="${vb}" height="${vb}" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
  }

  return { toSvg };
})();

// ================= HIGH-GAIN AUDIO ENGINE + WINDOWS NATIVE WAV CHIME =================
const AudioFX = {
  ctx: null,
  masterGain: null,
  init() {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioContext();
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
      compressor.knee.setValueAtTime(10, this.ctx.currentTime);
      compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
      compressor.release.setValueAtTime(0.15, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.95, this.ctx.currentTime);
      compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.compressor = compressor;
    } catch (e) {
      console.warn('Web Audio not supported:', e);
    }
  },
  play(freq = 440, type = 'sine', duration = 0.1, volume = 0.5) {
    if (!state.soundEnabled) return;
    if (!this.ctx) this.init();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
      gain.gain.setValueAtTime(volume, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(this.compressor || this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + duration);
    } catch (err) {}
  },
  tap() { this.play(760, 'sine', 0.045, 0.25); },
  add() { this.play(920, 'triangle', 0.08, 0.35); },
  success() {
    if (!state.soundEnabled) return;
    this.play(523.25, 'triangle', 0.12, 0.55);
    setTimeout(() => this.play(659.25, 'triangle', 0.12, 0.55), 80);
    setTimeout(() => this.play(783.99, 'triangle', 0.22, 0.65), 160);
  },
  alert() {
    if (!state.soundEnabled) return;
    this.play(260, 'sawtooth', 0.18, 0.55);
  },
  webOrderChime() {
    if (!state.soundEnabled) return;
    // 1. Trigger Windows native loud WAV chime asynchronously
    fetch(`${API_BASE}/api/sound/alert`, { method: 'POST' }).catch(() => {});
    // 2. Also play high-gain Web Audio multi-harmonic bell sequence
    this.play(783.99, 'triangle', 0.22, 0.85);
    this.play(1567.98, 'sine', 0.22, 0.45);
    setTimeout(() => {
      this.play(987.77, 'triangle', 0.22, 0.85);
      this.play(1975.53, 'sine', 0.22, 0.45);
    }, 140);
    setTimeout(() => {
      this.play(1174.66, 'triangle', 0.32, 0.90);
      this.play(2349.32, 'sine', 0.32, 0.50);
    }, 280);
    setTimeout(() => {
      this.play(1567.98, 'triangle', 0.50, 0.95);
    }, 450);
  }
};

function startWebOrderRingLoop() {
  stopWebOrderRingLoop();
  AudioFX.webOrderChime();
  state.webAlertRingTimer = setInterval(() => {
    const modal = document.getElementById('modalWebOrderAlert');
    const soundSetting = state.settings.sound_web_orders !== undefined ? state.settings.sound_web_orders : '1';
    if (modal && !modal.classList.contains('hidden') && state.soundEnabled && soundSetting === '1') {
      AudioFX.webOrderChime();
    } else if (!modal || modal.classList.contains('hidden')) {
      stopWebOrderRingLoop();
    }
  }, 4200);
}

function stopWebOrderRingLoop() {
  if (state.webAlertRingTimer) {
    clearInterval(state.webAlertRingTimer);
    state.webAlertRingTimer = null;
  }
}

// ================= INITIALIZATION =================
document.addEventListener('DOMContentLoaded', () => {
  initClock();
  initEventListeners();
  initPosAuthSystem();
  initKeyboardShortcuts();
  initBarcodeScanner();
  bootAuthenticatedPos();
});

function initClock() {
  function update() {
    const now = new Date();
    const timeEl = document.getElementById('digitalClockTime');
    const dateEl = document.getElementById('digitalClockDate');
    if (timeEl) {
      timeEl.textContent = now.toLocaleTimeString('ar-EG', { hour12: true, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    if (dateEl) {
      dateEl.textContent = now.toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' });
    }
  }
  update();
  setInterval(update, 1000);
}

// ================= API CALLS =================
async function loadInitialData() {
  try {
    const [statusRes, catalogRes, tablesRes, couriersRes] = await Promise.all([
      fetch(`${API_BASE}/api/status`).then(r => r.json()).catch(() => null),
      fetch(`${API_BASE}/api/catalog`).then(r => r.json()).catch(() => null),
      fetch(`${API_BASE}/api/tables`).then(r => r.json()).catch(() => null),
      fetch(`${API_BASE}/api/couriers`).then(r => r.json()).catch(() => null)
    ]);

    if (statusRes) {
      state.shift = statusRes.shift;
      state.settings = statusRes.settings || {};
      if (statusRes.branch) state.branch = statusRes.branch;
      if (statusRes.company) state.company = statusRes.company;
      updateHeaderShift(statusRes.shift);
      applySettingsToUI();
      if (statusRes.stats && typeof statusRes.stats.pending_web_orders === 'number') {
        updateWebOrdersPillCount(statusRes.stats.pending_web_orders);
      }
    }

    if (catalogRes) {
      state.categories = catalogRes.categories || [];
      state.products = catalogRes.products || [];
      state.popularProducts = state.products.filter(p => p.is_popular == 1);
      renderSubcategories();
      renderProducts();
    }

    if (tablesRes) {
      state.tables = tablesRes.tables || [];
      renderTables(state.activeHallSection);
    }

    if (couriersRes) {
      state.couriers = couriersRes.couriers || [];
      renderCouriers();
    }

    await fetchNextCheckNumber();

    // Start real-time sync ONCE (never duplicate on checkout!)
    if (!state.wsConnected) initWebSocket();
    if (!state.pollingStarted) initWebOrdersPolling();
    if (!state.syncStatusTimer) {
      refreshSyncStatus();
      state.syncStatusTimer = setInterval(refreshSyncStatus, 8000);
    }
  } catch (err) {
    console.error('Error loading initial data:', err);
  }
}

async function refreshOperationalData() {
  try {
    const [statusRes, tablesRes, couriersRes] = await Promise.all([
      fetch(`${API_BASE}/api/status`).then(r => r.json()).catch(() => null),
      fetch(`${API_BASE}/api/tables`).then(r => r.json()).catch(() => null),
      fetch(`${API_BASE}/api/couriers`).then(r => r.json()).catch(() => null)
    ]);

    if (statusRes) {
      state.shift = statusRes.shift;
      state.settings = statusRes.settings || {};
      updateHeaderShift(statusRes.shift);
      if (statusRes.stats && typeof statusRes.stats.pending_web_orders === 'number') {
        updateWebOrdersPillCount(statusRes.stats.pending_web_orders);
      }
    }
    if (tablesRes) {
      state.tables = tablesRes.tables || [];
      renderTables(state.activeHallSection);
    }
    if (couriersRes) {
      state.couriers = couriersRes.couriers || [];
      renderCouriers();
    }
    await fetchNextCheckNumber();
  } catch (err) {
    console.error('Refresh error:', err);
  }
}

async function applySettingsToUI() {
  const s = state.settings || {};
  const b = state.branch || {};
  const c = state.company || {};
  const setVal = (id, key, fallback = '') => {
    const el = document.getElementById(id);
    if (el && s[key] !== undefined) el.value = s[key];
    else if (el && fallback !== '' && !el.value) el.value = fallback;
  };
  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt || '---';
  };

  // Read-only Website Branch & Core Identity card
  setText('roBranchName', b.name || s.branch_name || 'فرع بن لفازا');
  setText('roBranchId', b.id || s.branch_id || '-');
  setText('roBranchAddress', b.address || s.branch_address || '-');
  setText('roBranchPhone', `${b.phone || s.phone_orders || '-'}  •  ${b.hours || ''}`);
  setText('headerBranch', b.short_name || b.name || s.branch_name || 'فرع بن لفازا');
  setText('loginBranchTitle', b.name ? `بوابة ${b.name}` : 'بوابة فرع بن لفازا');
  setText('loginBranchAddress', `${b.address || ''} ${b.hours ? '• ' + b.hours : ''}`);

  // Operational & Hub Sync editable preferences
  setVal('setDeliveryDefaultFee', 'delivery_default_fee', '15');
  setVal('setVatRate', 'vat_rate', '0');
  setVal('setPrinterType', 'printer_type', '80mm');
  setVal('setAutoPrint', 'auto_print', '1');
  setVal('setCashDrawer', 'cash_drawer', '1');
  setVal('setAutoPrintWeb', 'auto_print_web_orders', '0');
  setVal('setSoundWeb', 'sound_web_orders', '1');
  setVal('setReceiptFooter', 'receipt_footer');
  setVal('setWebSyncEnabled', 'web_sync_enabled', '1');
  setVal('setCentralHubUrl', 'central_hub_url', 'http://127.0.0.1:3000');
  setVal('setHubSyncKey', 'hub_sync_key', '');

  // Update tax & default delivery fee in state
  state.order.taxRate = parseFloat(s.vat_rate || '0') || 0;
  const delivFeeInput = document.getElementById('delivFeeInput');
  if (delivFeeInput && s.delivery_default_fee) {
    delivFeeInput.value = s.delivery_default_fee;
  }

  // Immutable Core Brand badges
  const hdrComp = document.getElementById('headerCompanyBrand');
  if (hdrComp) hdrComp.textContent = c.store_name || 'بن لفازا LAVAZZA';

  // Sync sound toggle with settings
  if (s.sound_effects === '0') {
    state.soundEnabled = false;
    const icon = document.getElementById('soundIcon');
    if (icon) icon.textContent = '🔇';
  }
}

async function fetchNextCheckNumber() {
  try {
    const ordersRes = await fetch(`${API_BASE}/api/orders?limit=1`).then(r => r.json());
    if (ordersRes && ordersRes.orders && ordersRes.orders.length > 0) {
      state.order.checkNumber = (ordersRes.orders[0].check_number || 241) + 1;
    } else {
      state.order.checkNumber = 242;
    }
    if (!state.order.activeTableOrderId) {
      document.getElementById('activeCheckNumber').textContent = `#${state.order.checkNumber}`;
    }
  } catch (e) {}
}

function updateHeaderShift(shift) {
  const dot = document.getElementById('shiftStatusDot');
  const branchTitle = state.branch?.short_name || state.branch?.name || state.settings?.branch_name || 'فرع بن لفازا';
  const activeUserName = state.auth?.user?.full_name || (shift ? shift.cashier_name : '') || 'غير مسجل';
  document.getElementById('headerBranch').textContent = branchTitle;
  document.getElementById('headerCashierName').textContent = activeUserName;

  if (!shift) {
    document.getElementById('headerShiftNum').textContent = 'مغلق';
    if (dot) dot.classList.remove('active');
    return;
  }
  if (dot) dot.classList.add('active');
  document.getElementById('headerShiftNum').textContent = `#${shift.shift_number}`;
  document.getElementById('headerStation').textContent = shift.workstation || 'WS-01';
}

// ================= CATALOG & PRODUCTS RENDERING =================
function renderSubcategories() {
  const container = document.getElementById('subcategoriesBar');
  if (!container) return;

  const currentGroup = state.activeGroup;
  if (currentGroup === 'favorites') {
    container.innerHTML = `<button class="subcat-pill active" data-subcat="all">⭐ الأصناف الأكثر طلباً ومبيعاً</button>`;
    return;
  }

  const relevantCats = state.categories.filter(c => c.parent_group === currentGroup);

  let html = `<button class="subcat-pill ${state.activeSubcat === 'all' ? 'active' : ''}" data-subcat="all">عرض الكل (${relevantCats.length})</button>`;
  relevantCats.forEach(cat => {
    html += `
      <button class="subcat-pill ${state.activeSubcat === cat.id ? 'active' : ''}" data-subcat="${cat.id}">
        <span>${cat.icon || '☕'}</span>
        <span>${cat.name}</span>
      </button>
    `;
  });
  container.innerHTML = html;

  container.querySelectorAll('.subcat-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      AudioFX.tap();
      container.querySelectorAll('.subcat-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeSubcat = btn.dataset.subcat;
      renderProducts();
    });
  });
}

function renderProducts() {
  const grid = document.getElementById('productsGrid');
  if (!grid) return;

  let filtered = [];
  if (state.searchQuery.trim()) {
    const q = state.searchQuery.toLowerCase();
    filtered = state.products.filter(p =>
      p.name.toLowerCase().includes(q) ||
      (p.barcode && p.barcode.includes(q)) ||
      (p.roast && p.roast.toLowerCase().includes(q))
    );
  } else if (state.activeGroup === 'favorites') {
    filtered = state.popularProducts;
  } else {
    filtered = state.products.filter(p => {
      const matchGroup = p.parent_group === state.activeGroup;
      const matchSub = state.activeSubcat === 'all' || p.category_id === state.activeSubcat;
      return matchGroup && matchSub;
    });
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1/-1; text-align: center; padding: 40px; color: var(--text-muted);">
        <div style="font-size: 2.5rem; margin-bottom: 8px;">🔍</div>
        <h3>لم يتم العثور على أصناف</h3>
        <p>تأكد من كتابة الاسم بشكل صحيح أو امسح الباركود</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(p => {
    const isBean = p.is_bean == 1;
    const priceDisplay = isBean ? `${p.price_quarter} ج.م <span class="card-price-unit">(250g)</span>` : `${p.price} ج.م`;
    const icon = isBean ? '🫘' : (p.parent_group === 'market' ? '🍯' : '☕');
    const badge = isBean ? 'بن ومطاحن' : (p.is_popular ? 'أكثر طلباً' : '');

    return `
      <div class="product-card ${isBean ? 'is-bean' : ''}" data-id="${p.id}">
        <div class="card-top">
          <span class="card-icon">${icon}</span>
          ${badge ? `<span class="card-badge">${badge}</span>` : ''}
        </div>
        <div class="product-name">${p.name}</div>
        ${p.roast ? `<div class="product-roast">${p.roast}</div>` : ''}
        <div class="card-bottom">
          <div class="card-price">${priceDisplay}</div>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('.product-card').forEach(card => {
    card.addEventListener('click', () => {
      const pid = card.dataset.id;
      const product = state.products.find(p => p.id === pid);
      if (!product) return;
      if (product.is_bean == 1) {
        openBeanModal(product);
      } else {
        addItemToBill({
          product_id: product.id,
          product_name: product.name,
          unit_price: parseFloat(product.price),
          quantity: 1,
          weight: '',
          weight_label: '',
          grind: '',
          seasoning: '',
          modifiers: '',
          notes: ''
        });
      }
    });
  });
}

// ================= BEAN CUSTOMIZATION MODAL =================
function openBeanModal(product) {
  AudioFX.tap();
  state.beanModal.product = product;
  state.beanModal.weight = 'quarter';
  state.beanModal.weightLabel = 'ربع كيلو (250 جم)';
  state.beanModal.unitPrice = parseFloat(product.price_quarter);
  state.beanModal.grind = 'تركي ناعم (مع وش)';
  state.beanModal.seasoning = 'سادة';
  state.beanModal.quantity = 1;

  document.getElementById('beanModalTitle').textContent = product.name;
  document.getElementById('beanModalRoast').textContent = product.roast ? `تحميص: ${product.roast}` : 'بن وتوليفات لفازا الفاخرة';
  document.getElementById('beanPriceQuarter').textContent = `${product.price_quarter} ج.م`;
  document.getElementById('beanPriceHalf').textContent = `${product.price_half} ج.م`;
  document.getElementById('beanPriceKilo').textContent = `${product.price_kilo} ج.م`;

  document.querySelectorAll('.weight-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('btnWeightQuarter').classList.add('active');

  document.querySelectorAll('#grindOptionsGrid .opt-pill').forEach(b => b.classList.remove('active'));
  document.querySelector('#grindOptionsGrid .opt-pill').classList.add('active');

  document.querySelectorAll('#seasoningOptionsGrid .opt-pill').forEach(b => b.classList.remove('active'));
  document.querySelector('#seasoningOptionsGrid .opt-pill').classList.add('active');

  updateBeanModalSubtotal();
  document.getElementById('modalBeanCustomization').classList.remove('hidden');
}

function updateBeanModalSubtotal() {
  const p = state.beanModal.product;
  if (!p) return;

  if (state.beanModal.weight === 'quarter') {
    state.beanModal.unitPrice = parseFloat(p.price_quarter);
    state.beanModal.weightLabel = 'ربع كيلو (250 جم)';
  } else if (state.beanModal.weight === 'half') {
    state.beanModal.unitPrice = parseFloat(p.price_half);
    state.beanModal.weightLabel = 'نصف كيلو (500 جم)';
  } else if (state.beanModal.weight === 'kilo') {
    state.beanModal.unitPrice = parseFloat(p.price_kilo);
    state.beanModal.weightLabel = 'كيلو كامل (1000 جم)';
  }

  const sub = state.beanModal.unitPrice * state.beanModal.quantity;
  document.getElementById('beanModalQty').textContent = state.beanModal.quantity;
  document.getElementById('beanModalSubtotal').textContent = `${sub.toFixed(2)} ج.م`;
}

// ================= BILL / ORDER CALCULATIONS & OPERATIONS =================
function calculateOrderTotals() {
  const itemsCount = state.order.items.reduce((acc, it) => acc + it.quantity, 0);
  const subtotal = state.order.items.reduce((acc, it) => acc + it.subtotal, 0);

  let discount = 0;
  if (state.order.discountMode === 'percent') {
    discount = (subtotal * state.order.discountVal) / 100;
  } else {
    discount = state.order.discountVal;
  }
  discount = Math.min(discount, subtotal);

  const deliveryFee = (state.order.orderType === 'delivery') ? (parseFloat(state.order.deliveryFee) || 0) : 0;
  const taxRate = parseFloat(state.settings.vat_rate || state.order.taxRate || 0) || 0;
  const tax = (taxRate > 0) ? ((subtotal - discount) * taxRate) / 100 : 0;
  const grandTotal = Math.max(0, subtotal - discount + deliveryFee + tax);

  return { itemsCount, subtotal, discount, deliveryFee, tax, grandTotal };
}

function addItemToBill(item) {
  AudioFX.add();

  const existingIndex = state.order.items.findIndex(it =>
    it.product_id === item.product_id &&
    it.weight === item.weight &&
    it.grind === item.grind &&
    it.seasoning === item.seasoning
  );

  if (existingIndex > -1) {
    state.order.items[existingIndex].quantity += item.quantity;
    state.order.items[existingIndex].subtotal = state.order.items[existingIndex].quantity * state.order.items[existingIndex].unit_price;
  } else {
    item.subtotal = item.quantity * item.unit_price;
    state.order.items.push(item);
  }

  renderBill();
}

window.updateItemQuantity = function(index, delta) {
  if (!state.order.items[index]) return;
  state.order.items[index].quantity += delta;
  if (state.order.items[index].quantity <= 0) {
    state.order.items.splice(index, 1);
  } else {
    state.order.items[index].subtotal = state.order.items[index].quantity * state.order.items[index].unit_price;
  }
  AudioFX.tap();
  renderBill();
};

window.removeItemFromBill = function(index) {
  if (!state.order.items[index]) return;
  state.order.items.splice(index, 1);
  AudioFX.tap();
  renderBill();
};

function resetBillToTakeaway() {
  state.order.activeTableOrderId = null;
  state.order.orderType = 'takeaway';
  state.order.tableId = null;
  state.order.tableName = '';
  state.order.customerName = 'زبون نقدي';
  state.order.customerPhone = '';
  state.order.customerAddress = '';
  state.order.courierId = null;
  state.order.courierName = '';
  state.order.courierPhone = '';
  state.order.items = [];
  state.order.discountVal = 0;
  state.order.deliveryFee = 0;
  state.order.paidCash = 0;
  state.order.notes = '';
  document.getElementById('inputPaidCash').value = '';
  document.getElementById('inputSplitCash').value = '';
  document.getElementById('inputSplitCard').value = '';
  renderBill();
}

function clearBill() {
  AudioFX.tap();
  if (state.order.orderType === 'dine_in' && state.order.activeTableOrderId) {
    // Clearing while editing an occupied table resets back to fresh takeaway without deleting DB order
    resetBillToTakeaway();
    fetchNextCheckNumber();
    return;
  }
  state.order.items = [];
  state.order.discountVal = 0;
  state.order.deliveryFee = (state.order.orderType === 'delivery') ? (parseFloat(state.settings.delivery_default_fee) || 15) : 0;
  state.order.paidCash = 0;
  state.order.notes = '';
  document.getElementById('inputPaidCash').value = '';
  document.getElementById('inputSplitCash').value = '';
  document.getElementById('inputSplitCard').value = '';
  renderBill();
}

function renderBill() {
  const container = document.getElementById('billItemsList');
  const emptyState = document.getElementById('billEmptyState');
  if (!container) return;

  if (state.order.items.length === 0) {
    emptyState.classList.remove('hidden');
    container.innerHTML = '';
  } else {
    emptyState.classList.add('hidden');
    container.innerHTML = state.order.items.map((item, idx) => {
      let modStr = '';
      if (item.weight_label) modStr += item.weight_label;
      if (item.grind) modStr += (modStr ? ' | ' : '') + item.grind;
      if (item.seasoning && item.seasoning !== 'سادة') modStr += (modStr ? ' | ' : '') + item.seasoning;
      if (item.notes) modStr += (modStr ? ' | ' : '') + item.notes;

      return `
        <div class="bill-item-card">
          <div class="bill-item-info">
            <div class="bill-item-name">${item.product_name}</div>
            ${modStr ? `<div class="bill-item-modifiers">${modStr}</div>` : ''}
            <div class="bill-item-price-unit">${item.unit_price.toFixed(2)} ج.م</div>
          </div>
          <div class="bill-item-controls">
            <div class="qty-stepper">
              <button class="stepper-btn" onclick="updateItemQuantity(${idx}, -1)">-</button>
              <span class="stepper-val">${item.quantity}</span>
              <button class="stepper-btn" onclick="updateItemQuantity(${idx}, 1)">+</button>
            </div>
            <div class="bill-item-subtotal">${item.subtotal.toFixed(2)}</div>
            <button class="item-delete-btn" onclick="removeItemFromBill(${idx})" title="حذف">✕</button>
          </div>
        </div>
      `;
    }).join('');
  }

  const { itemsCount, subtotal, discount, deliveryFee, tax, grandTotal } = calculateOrderTotals();

  document.getElementById('sumItemsCount').textContent = itemsCount;
  document.getElementById('sumSubtotal').textContent = subtotal.toFixed(2);
  document.getElementById('sumDiscount').textContent = `-${discount.toFixed(2)}`;
  document.getElementById('sumGrandTotal').textContent = grandTotal.toFixed(2);

  const delivRow = document.getElementById('sumDeliveryRow');
  if (state.order.orderType === 'delivery') {
    delivRow.classList.remove('hidden');
    document.getElementById('sumDelivery').textContent = deliveryFee.toFixed(2);
  } else {
    delivRow.classList.add('hidden');
  }

  const taxRow = document.getElementById('sumTaxRow');
  if (tax > 0) {
    taxRow.classList.remove('hidden');
    document.getElementById('sumTax').textContent = tax.toFixed(2);
  } else {
    taxRow.classList.add('hidden');
  }

  const paidCash = parseFloat(document.getElementById('inputPaidCash').value) || 0;
  const changeDue = Math.max(0, paidCash - grandTotal);
  document.getElementById('textChangeDue').textContent = `${changeDue.toFixed(2)} ج.م`;

  updateOrderTypeBadge();
}

function updateOrderTypeBadge() {
  const badge = document.getElementById('activeOrderTypeBadge');
  const icon = document.getElementById('activeOrderTypeIcon');
  const text = document.getElementById('activeOrderTypeText');
  const metaCust = document.getElementById('billMetaCustomer');
  const metaTable = document.getElementById('billMetaTable');
  const saveTableBtn = document.getElementById('btnSaveTableOrder');
  const checkoutText = document.getElementById('btnCheckoutText');

  badge.className = `bill-type-badge ${state.order.orderType === 'dine_in' ? 'hall' : state.order.orderType}`;
  if (state.order.orderType === 'takeaway') {
    icon.textContent = '☕';
    text.textContent = 'تيك أواي';
    metaCust.classList.remove('hidden');
    metaTable.classList.add('hidden');
    document.getElementById('billCustomerVal').textContent = 'زبون نقدي';
    if (saveTableBtn) saveTableBtn.classList.add('hidden');
    if (checkoutText) checkoutText.textContent = 'دفع وطباعة الفاتورة';
  } else if (state.order.orderType === 'dine_in') {
    icon.textContent = '🍽️';
    text.textContent = 'صالة';
    metaCust.classList.add('hidden');
    metaTable.classList.remove('hidden');
    document.getElementById('billTableVal').textContent = state.order.tableName || 'طاولة غير محددة';
    if (saveTableBtn) saveTableBtn.classList.remove('hidden');
    if (checkoutText) checkoutText.textContent = 'تقفيل الحساب والطباعة';
  } else if (state.order.orderType === 'delivery') {
    icon.textContent = '🛵';
    text.textContent = 'دليفري';
    metaCust.classList.remove('hidden');
    metaTable.classList.add('hidden');
    const drv = state.order.courierName ? ` • الطيار: ${state.order.courierName}` : '';
    document.getElementById('billCustomerVal').textContent = state.order.customerName
      ? `${state.order.customerName} (${state.order.customerPhone})${drv}`
      : 'عميل دليفري';
    if (saveTableBtn) saveTableBtn.classList.add('hidden');
    if (checkoutText) checkoutText.textContent = 'تأكيد الدليفري وطباعة البون';
  } else if (state.order.orderType === 'voucher') {
    icon.textContent = '🔢';
    text.textContent = 'بون سريع';
    metaCust.classList.remove('hidden');
    metaTable.classList.add('hidden');
    document.getElementById('billCustomerVal').textContent = 'بون نقدي سريع';
    if (saveTableBtn) saveTableBtn.classList.add('hidden');
    if (checkoutText) checkoutText.textContent = 'دفع وطباعة الفاتورة';
  }
}

// ================= SAFE PRINT PIPELINE (ZERO GLITCH) =================
function triggerPrintSafely(titleText = 'معاينة بون الفاتورة الحراري', autoPrint = true) {
  const previewModal = document.getElementById('modalReceiptPreview');
  const titleEl = document.getElementById('receiptPreviewTitle');
  const printerType = (state.settings && state.settings.printer_type) || '80mm';
  if (titleEl) titleEl.textContent = `${titleText} (${printerType})`;

  // Ensure web order modal is closed before printing to prevent compositor glitches
  const webModal = document.getElementById('modalWebOrderAlert');
  if (webModal && !webModal.classList.contains('hidden')) {
    webModal.classList.add('hidden');
  }

  if (previewModal) {
    previewModal.classList.remove('hidden');
  }

  if (autoPrint) {
    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
      }, 180);
    });
  }
}

// ================= CHECKOUT & DINE-IN TABLE SAVE =================
async function saveDineInTableOrder() {
  if (state.order.orderType !== 'dine_in' || !state.order.tableId) {
    AudioFX.alert();
    return;
  }
  if (state.order.items.length === 0) {
    AudioFX.alert();
    alert('يرجى إضافة أصناف للطاولة أولاً.');
    return;
  }

  const { subtotal, discount, tax, grandTotal } = calculateOrderTotals();
  try {
    let res;
    if (state.order.activeTableOrderId) {
      res = await fetch(`${API_BASE}/api/orders/${state.order.activeTableOrderId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: state.order.items,
          subtotal,
          discount,
          tax,
          grand_total: grandTotal,
          paid_cash: 0,
          paid_card: 0,
          paid_wallet: 0,
          change_due: 0,
          payment_method: 'cash',
          notes: state.order.notes,
          settle: false
        })
      }).then(r => r.json());
    } else {
      res = await fetch(`${API_BASE}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_type: 'dine_in',
          table_id: state.order.tableId,
          subtotal,
          discount,
          delivery_fee: 0,
          tax,
          grand_total: grandTotal,
          paid_cash: 0,
          paid_card: 0,
          paid_wallet: 0,
          change_due: 0,
          payment_method: 'cash',
          notes: state.order.notes,
          items: state.order.items
        })
      }).then(r => r.json());
    }

    if (res && res.status === 'success') {
      AudioFX.success();
      state.order.activeTableOrderId = res.order.id;
      alert(`تم حفظ الطلب على ${state.order.tableName} (شيك #${res.order.check_number}) بنجاح!`);
      resetBillToTakeaway();
      await refreshOperationalData();
      switchTab('hall');
    } else {
      AudioFX.alert();
      alert('خطأ أثناء حفظ طلب الطاولة: ' + (res?.detail || ''));
    }
  } catch (err) {
    AudioFX.alert();
    alert('تعذر الاتصال بالخادم المحلي');
  }
}

async function executeCheckout() {
  if (state.order.items.length === 0) {
    AudioFX.alert();
    alert('الفاتورة فارغة! يرجى إضافة أصناف أولاً.');
    return;
  }

  const { subtotal, discount, deliveryFee, tax, grandTotal } = calculateOrderTotals();

  let paidCash = 0;
  let paidCard = 0;
  let paidWallet = 0;
  let changeDue = 0;

  if (state.order.paymentMethod === 'cash') {
    const enteredCash = parseFloat(document.getElementById('inputPaidCash').value);
    paidCash = (!isNaN(enteredCash) && enteredCash > 0) ? enteredCash : grandTotal;
    changeDue = Math.max(0, paidCash - grandTotal);
  } else if (state.order.paymentMethod === 'card') {
    paidCard = grandTotal;
  } else if (state.order.paymentMethod === 'wallet') {
    paidWallet = grandTotal;
  } else if (state.order.paymentMethod === 'split') {
    paidCash = parseFloat(document.getElementById('inputSplitCash').value) || 0;
    paidCard = parseFloat(document.getElementById('inputSplitCard').value) || 0;
    if (paidCash + paidCard < grandTotal - 0.01) {
      AudioFX.alert();
      alert(`إجمالي الدفع المجزأ (${(paidCash + paidCard).toFixed(2)}) أقل من المطلوب (${grandTotal.toFixed(2)} ج.م)`);
      return;
    }
    changeDue = Math.max(0, (paidCash + paidCard) - grandTotal);
  }

  try {
    let res;
    if (state.order.orderType === 'dine_in' && state.order.activeTableOrderId) {
      res = await fetch(`${API_BASE}/api/orders/${state.order.activeTableOrderId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: state.order.items,
          subtotal,
          discount,
          tax,
          grand_total: grandTotal,
          paid_cash: paidCash,
          paid_card: paidCard,
          paid_wallet: paidWallet,
          change_due: changeDue,
          payment_method: state.order.paymentMethod,
          notes: state.order.notes,
          settle: true
        })
      }).then(r => r.json());
    } else {
      const payload = {
        order_type: state.order.orderType,
        table_id: state.order.tableId,
        customer_name: state.order.customerName,
        customer_phone: state.order.customerPhone,
        customer_address: state.order.customerAddress,
        courier_id: state.order.courierId,
        courier_name: state.order.courierName,
        courier_phone: state.order.courierPhone,
        subtotal,
        discount,
        delivery_fee: deliveryFee,
        tax,
        grand_total: grandTotal,
        paid_cash: paidCash,
        paid_card: paidCard,
        paid_wallet: paidWallet,
        change_due: changeDue,
        payment_method: state.order.paymentMethod,
        notes: state.order.notes,
        items: state.order.items
      };

      res = await fetch(`${API_BASE}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(r => r.json());
    }

    if (res && res.status === 'success') {
      AudioFX.success();
      renderThermalReceipt(res.order);
      const shouldAutoPrint = (state.settings.auto_print || '1') === '1';
      triggerPrintSafely('معاينة بون الفاتورة الحراري', shouldAutoPrint);

      resetBillToTakeaway();
      await refreshOperationalData();
    } else {
      AudioFX.alert();
      alert('خطأ أثناء حفظ الفاتورة: ' + (res?.detail || 'يرجى المحاولة ثانية'));
    }
  } catch (err) {
    AudioFX.alert();
    console.error('Checkout error:', err);
    alert('تعذر الاتصال بقاعدة البيانات المحلية');
  }
}

// ================= THERMAL RECEIPT RENDERING (LOGO + PHONES + COURIER + QR + ELMAJIKU CODE) =================
function resolveCourierPhone(order) {
  if (order.courier_phone) return order.courier_phone;
  if (order.courier_id && state.couriers.length) {
    const found = state.couriers.find(c => c.id === order.courier_id);
    if (found) return found.phone;
  }
  return '';
}

function renderThermalReceipt(order, options = {}) {
  const container = document.getElementById('thermalReceiptContent');
  if (!container) return;

  const s = state.settings || {};
  const b = state.branch || {};
  const c = state.company || {};
  const printerType = s.printer_type || '80mm';
  container.className = `thermal-receipt ${printerType === '58mm' ? 'size-58mm' : 'size-80mm'}`;

  const storeName = c.store_name || s.store_name || 'بن لفازا | LAVAZZA';
  const receiptHeader = c.receipt_header || s.receipt_header || 'بن لفازا - ملوك القهوة والتوليفات الفاخرة';
  const branchName = order.branch_name || b.name || s.branch_name || 'بن لفازا';
  const branchAddress = b.address || s.branch_address || 'الفيوم';
  const phoneOrders = b.phone || c.phone_orders || s.phone_orders || '01018215013';
  const phoneWholesale = c.phone_wholesale || s.phone_wholesale || '01012706862';
  const taxNumber = c.tax_number || s.tax_number || '489-321-705';
  const receiptFooter = s.receipt_footer || 'شكراً لزيارتكم بن لفازا - نتشرف بخدمتكم دائماً';

  const companyName = c.company_name || s.company_name || 'شركة ماجيكو كود - Elmajiku Code';
  const companyWebsite = c.company_website || s.company_website || 'https://elmajiku-code.gt.tc/';
  const developerName = c.developer_name || s.developer_name || 'م. يوسف محمود';
  const developerPhone = c.developer_phone || s.developer_phone || '01038760075';

  const now = new Date(order.created_at || Date.now());
  const dateStr = now.toLocaleDateString('ar-EG');
  const timeStr = now.toLocaleTimeString('ar-EG', { hour12: true });

  const isGuestCheck = !!options.guestCheck;
  const typeLabels = {
    takeaway: 'تيك أواي / استلام',
    dine_in: `صالة - ${order.table_id || 'طاولة'}`,
    delivery: 'طلب دليفري منزلي',
    voucher: 'بون سريع'
  };

  const payLabels = {
    cash: 'نقداً (كاش)',
    card: 'بطاقة مصرفية (فيزا)',
    wallet: 'محفظة إلكترونية',
    split: 'دفع مجزأ (كاش + فيزا)'
  };

  const courierPhone = resolveCourierPhone(order);
  const itemsHtml = (order.items || []).map(it => {
    const pName = it.product_name || it.name || 'صنف';
    const uPrice = parseFloat(it.unit_price !== undefined ? it.unit_price : (it.unitPrice || 0));
    const qty = parseFloat(it.quantity || 1);
    const subtotal = parseFloat(it.subtotal !== undefined ? it.subtotal : (uPrice * qty));
    const wLabel = it.weight_label || it.weightLabel || '';
    const grind = it.grind || '';
    const seasoning = (it.seasoning && it.seasoning !== 'سادة') ? it.seasoning : '';
    const details = [wLabel, grind, seasoning].filter(Boolean).join(' • ');

    return `
      <tr>
        <td>
          <div class="rcpt-item-name">${pName}</div>
          ${details ? `<div class="rcpt-item-sub">${details}</div>` : ''}
          <div class="rcpt-item-calc">${qty} × ${uPrice.toFixed(2)}</div>
        </td>
        <td class="rcpt-item-total">${subtotal.toFixed(2)}</td>
      </tr>
    `;
  }).join('');

  const qrData = `${companyWebsite}`;
  const qrSvg = QRGen.toSvg(qrData, printerType === '58mm' ? 70 : 86);

  container.innerHTML = `
    <div class="rcpt-header">
      <div class="rcpt-logo-wrap">
        <img src="/assets/logo.jpg" alt="Lavazza Logo" class="rcpt-logo" onerror="this.style.display='none'">
      </div>
      <div class="rcpt-brand-name">${storeName}</div>
      <div class="rcpt-brand-sub">${receiptHeader}</div>
      <div class="rcpt-contact-line">${branchName}</div>
      <div class="rcpt-contact-line">${branchAddress}</div>
      <div class="rcpt-phone-highlight">📞 تليفون المحل: ${phoneOrders} | خدمة العملاء: ${phoneWholesale}</div>
      <div class="rcpt-contact-line" style="margin-top: 2px;">الرقم الضريبي: ${taxNumber}</div>
    </div>

    ${isGuestCheck ? `<div style="text-align:center; font-weight:900; font-size:13px; border:1.5px solid #000; padding:3px; margin-bottom:6px;">*** شيك ضيافة / معاينة حساب ***</div>` : ''}

    <div class="rcpt-meta-block">
      <div class="rcpt-meta-row">
        <span>رقم الشيك: <strong class="rcpt-check-highlight">#${order.check_number}</strong></span>
        <span class="rcpt-type-box">${typeLabels[order.order_type] || order.order_type}</span>
      </div>
      <div class="rcpt-meta-row">
        <span>التاريخ: ${dateStr}</span>
        <span>الوقت: ${timeStr}</span>
      </div>
      <div class="rcpt-meta-row">
        <span>الكاشير: ${order.cashier_name || (state.shift ? state.shift.cashier_name : 'علي')}</span>
        <span>فاتورة: ${order.id}</span>
      </div>
      ${order.customer_phone || order.order_type === 'delivery' ? `
      <div class="rcpt-delivery-box">
        <div><strong>العميل:</strong> ${order.customer_name || 'عميل دليفري'}</div>
        ${order.customer_phone ? `<div><strong>تليفون العميل:</strong> <span dir="ltr">${order.customer_phone}</span></div>` : ''}
        ${order.customer_address ? `<div><strong>العنوان:</strong> ${order.customer_address}</div>` : ''}
        ${order.notes ? `<div><strong>ملاحظات:</strong> ${order.notes}</div>` : ''}
      </div>
      ` : ''}
      ${(order.courier_name || courierPhone) ? `
      <div class="rcpt-courier-box">
        <div>🛵 <strong>اسم الدليفري:</strong> ${order.courier_name || 'كابتن التوصيل'}</div>
        ${courierPhone ? `<div>📱 <strong>تليفون الدليفري:</strong> <span dir="ltr">${courierPhone}</span></div>` : ''}
      </div>
      ` : ''}
    </div>

    <table class="rcpt-items-table">
      <thead>
        <tr>
          <th>الصنف والبيان</th>
          <th>الإجمالي</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div class="rcpt-totals-block">
      <div class="rcpt-total-row">
        <span>الإجمالي الفرعي:</span>
        <span>${parseFloat(order.subtotal || 0).toFixed(2)} ج.م</span>
      </div>
      ${parseFloat(order.discount || 0) > 0 ? `
      <div class="rcpt-total-row">
        <span>قيمة الخصم:</span>
        <span>-${parseFloat(order.discount).toFixed(2)} ج.م</span>
      </div>` : ''}
      ${parseFloat(order.delivery_fee || 0) > 0 ? `
      <div class="rcpt-total-row">
        <span>خدمة التوصيل:</span>
        <span>+${parseFloat(order.delivery_fee).toFixed(2)} ج.م</span>
      </div>` : ''}
      ${parseFloat(order.tax || 0) > 0 ? `
      <div class="rcpt-total-row">
        <span>الضريبة المضافة:</span>
        <span>+${parseFloat(order.tax).toFixed(2)} ج.م</span>
      </div>` : ''}
      <div class="rcpt-grand-row">
        <span>الصافي المطلوب:</span>
        <span>${parseFloat(order.grand_total || 0).toFixed(2)} ج.م</span>
      </div>
    </div>

    ${!isGuestCheck ? `
    <div class="rcpt-tender-block">
      <div class="rcpt-total-row">
        <span>طريقة الدفع:</span>
        <strong>${payLabels[order.payment_method] || order.payment_method || 'كاش'}</strong>
      </div>
      ${parseFloat(order.paid_cash || 0) > 0 ? `
      <div class="rcpt-total-row">
        <span>المدفوع نقداً:</span>
        <span>${parseFloat(order.paid_cash).toFixed(2)} ج.م</span>
      </div>
      <div class="rcpt-total-row">
        <span>الباقي للعميل:</span>
        <strong>${parseFloat(order.change_due || 0).toFixed(2)} ج.م</strong>
      </div>` : ''}
      ${parseFloat(order.paid_card || 0) > 0 ? `
      <div class="rcpt-total-row">
        <span>المدفوع فيزا:</span>
        <span>${parseFloat(order.paid_card).toFixed(2)} ج.م</span>
      </div>` : ''}
    </div>
    ` : ''}

    <div class="rcpt-qr-section">
      <div class="rcpt-qr-svg-wrap">${qrSvg}</div>
      <div class="rcpt-qr-caption">امسح الكود لزيارة الشركة المطورة</div>
      <div class="rcpt-barcode">*${order.id}*</div>
    </div>

    <div class="rcpt-footer">
      <strong>${receiptFooter}</strong>
      <div class="rcpt-dev-credit">
        <div class="dev-company">برمجة وتطوير: ${companyName}</div>
        <div>المبرمج: ${developerName} • ت: <span dir="ltr">${developerPhone}</span></div>
        <span class="dev-site">${companyWebsite}</span>
      </div>
    </div>
  `;
}

// Bar Ticket (Kitchen / Barista Slip)
function renderBaristaTicket(order) {
  const container = document.getElementById('thermalReceiptContent');
  if (!container) return;

  const s = state.settings || {};
  const printerType = s.printer_type || '80mm';
  container.className = `thermal-receipt ${printerType === '58mm' ? 'size-58mm' : 'size-80mm'}`;

  const now = new Date(order.created_at || Date.now());
  const timeStr = now.toLocaleTimeString('ar-EG', { hour12: true });

  const itemsHtml = (order.items || []).map(it => {
    const pName = it.product_name || it.name || 'صنف';
    const wLbl = it.weight_label || it.weightLabel || '';
    const grind = it.grind || '';
    const seas = it.seasoning || '';
    const specs = [wLbl, grind, seas].filter(Boolean).join(' | ');
    return `
      <tr style="border-bottom: 2px dashed #000;">
        <td style="padding: 6px 0; text-align: right;">
          <div style="font-size: 14px; font-weight: 900; color: #000;">${pName}</div>
          ${specs ? `<div style="font-size: 11px; font-weight: bold; color: #222; margin-top: 2px;">${specs}</div>` : ''}
          ${it.notes ? `<div style="font-size: 10px; color: #000;">ملاحظة: ${it.notes}</div>` : ''}
        </td>
        <td style="padding: 6px 0; font-size: 18px; font-weight: 900; text-align: center; vertical-align: middle;">
          ×${it.quantity}
        </td>
      </tr>
    `;
  }).join('');

  const typeText = order.order_type === 'delivery'
    ? '🛵 دليفري'
    : (order.table_id ? `🍽️ ${order.table_name || order.table_id}` : '☕ تيك أواي');

  container.innerHTML = `
    <div class="rcpt-header" style="text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px;">
      <div style="font-size: 17px; font-weight: 900; background: #000; color: #fff; padding: 3px 0;">*** بون البار والمطبخ ***</div>
      <div style="font-size: 13px; font-weight: bold; margin-top: 4px;">${s.store_name || 'بن لفازا - LAVAZZA'}</div>
    </div>

    <div style="margin: 8px 0; border-bottom: 2px dashed #000; padding-bottom: 6px; font-size: 13px;">
      <div style="display: flex; justify-content: space-between; font-weight: 900; font-size: 16px;">
        <span>شيك #${order.check_number || '---'}</span>
        <span>${typeText}</span>
      </div>
      <div style="display: flex; justify-content: space-between; margin-top: 4px; font-size: 11px;">
        <span>الوقت: ${timeStr}</span>
        <span>الكاشير: ${order.cashier_name || (state.shift ? state.shift.cashier_name : 'علي')}</span>
      </div>
      ${order.customer_name ? `<div style="font-size:11px; margin-top:2px;">العميل: <strong>${order.customer_name}</strong> (${order.customer_phone || ''})</div>` : ''}
      ${order.notes ? `<div style="margin-top: 4px; padding: 4px; border: 1px solid #000; font-weight: bold; font-size: 11px;">ملاحظات: ${order.notes}</div>` : ''}
    </div>

    <table style="width: 100%; border-collapse: collapse; margin-top: 6px;">
      <thead>
        <tr style="border-bottom: 2px solid #000; font-size: 12px;">
          <th style="text-align: right; padding-bottom: 4px;">الصنف والمواصفات</th>
          <th style="text-align: center; padding-bottom: 4px;">الكمية</th>
        </tr>
      </thead>
      <tbody>${itemsHtml}</tbody>
    </table>

    <div style="text-align: center; margin-top: 12px; font-weight: bold; font-size: 10.5px; border-top: 2px solid #000; padding-top: 6px;">
      *** تجهيز فوري • ${(state.company && state.company.store_name) || 'بن لفازا LAVAZZA'} ***
    </div>
  `;
}

function printBarTicket() {
  if (state.order.items.length === 0) {
    AudioFX.alert();
    alert('لا توجد أصناف في الفاتورة لطباعة بون البار!');
    return;
  }
  AudioFX.tap();
  renderBaristaTicket({
    check_number: state.order.checkNumber,
    order_type: state.order.orderType,
    table_id: state.order.tableId,
    table_name: state.order.tableName,
    customer_name: state.order.orderType === 'delivery' ? state.order.customerName : '',
    customer_phone: state.order.customerPhone,
    notes: state.order.notes,
    items: state.order.items
  });
  triggerPrintSafely('معاينة بون البار والمطبخ', true);
}

function renderZReportReceipt(closedShift) {
  const container = document.getElementById('thermalReceiptContent');
  if (!container || !closedShift) return;
  const s = state.settings || {};
  const b = state.branch || {};
  const c = state.company || {};
  container.className = `thermal-receipt ${(s.printer_type || '80mm') === '58mm' ? 'size-58mm' : 'size-80mm'}`;

  const expected = parseFloat(closedShift.closing_cash_system || 0);
  const actual = parseFloat(closedShift.closing_cash_actual || 0);
  const diff = parseFloat(closedShift.cash_difference || 0);

  container.innerHTML = `
    <div class="rcpt-header">
      <div class="rcpt-logo-wrap">
        <img src="/assets/logo.jpg" alt="Lavazza Logo" class="rcpt-logo" onerror="this.style.display='none'">
      </div>
      <div class="rcpt-brand-name">${c.store_name || s.store_name || 'بن لفازا | LAVAZZA'}</div>
      <div style="font-size: 14px; font-weight: 900; background: #000; color: #fff; padding: 3px; margin: 5px 0;">تقرير تقفيل الشيفت (Z-REPORT)</div>
      <div class="rcpt-contact-line">${closedShift.branch_name || b.name || s.branch_name || ''}</div>
    </div>
    <div class="rcpt-meta-block">
      <div class="rcpt-meta-row"><span>رقم الشيفت:</span><strong>#${closedShift.shift_number}</strong></div>
      <div class="rcpt-meta-row"><span>الكاشير:</span><strong>${closedShift.cashier_name}</strong></div>
      <div class="rcpt-meta-row"><span>وقت الإغلاق:</span><span>${new Date().toLocaleString('ar-EG')}</span></div>
      <div class="rcpt-meta-row"><span>عدد الفواتير:</span><strong>${closedShift.orders_count || 0}</strong></div>
    </div>
    <div class="rcpt-totals-block">
      <div class="rcpt-total-row"><span>رصيد الافتتاح:</span><span>${parseFloat(closedShift.opening_cash || 0).toFixed(2)} ج.م</span></div>
      <div class="rcpt-total-row"><span>مبيعات الكاش:</span><span>+${parseFloat(closedShift.total_cash || 0).toFixed(2)} ج.م</span></div>
      <div class="rcpt-total-row"><span>مبيعات الشبكة (فيزا):</span><span>${parseFloat(closedShift.total_card || 0).toFixed(2)} ج.م</span></div>
      <div class="rcpt-total-row"><span>إجمالي المبيعات:</span><strong>${parseFloat(closedShift.total_sales || 0).toFixed(2)} ج.م</strong></div>
      <div class="rcpt-total-row"><span>إجمالي المصروفات والتسليمات:</span><span>-${parseFloat(closedShift.total_expenses || 0).toFixed(2)} ج.م</span></div>
      <div class="rcpt-grand-row"><span>المتوقع بالدرج:</span><span>${expected.toFixed(2)} ج.م</span></div>
      <div class="rcpt-total-row"><span>الجرد الفعلي:</span><strong>${actual.toFixed(2)} ج.م</strong></div>
      <div class="rcpt-total-row"><span>العجز / الزيادة:</span><strong>${diff >= 0 ? '+' : ''}${diff.toFixed(2)} ج.م</strong></div>
    </div>
    <div class="rcpt-footer">
      <div class="rcpt-dev-credit">
        <div class="dev-company">${c.company_name || 'شركة ماجيكو كود - Elmajiku Code'}</div>
        <div>${c.developer_name || 'م. يوسف محمود'} • <span dir="ltr">${c.developer_phone || '01038760075'}</span></div>
        <span class="dev-site">${c.company_website || 'https://elmajiku-code.gt.tc/'}</span>
      </div>
    </div>
  `;
}

// ================= HELD ORDERS (PARKING BILLS) =================
function holdActiveOrder() {
  if (state.order.items.length === 0) {
    AudioFX.alert();
    alert('الفاتورة فارغة، لا يمكن تعليقها.');
    return;
  }
  AudioFX.tap();

  const snapshot = JSON.parse(JSON.stringify(state.order));
  snapshot.heldAt = new Date().toLocaleTimeString('ar-EG');
  state.heldOrders.push(snapshot);

  updateHeldCountBadge();
  alert(`تم تعليق الفاتورة #${snapshot.checkNumber} بنجاح.`);

  state.order.checkNumber++;
  document.getElementById('activeCheckNumber').textContent = `#${state.order.checkNumber}`;
  resetBillToTakeaway();
}

function updateHeldCountBadge() {
  const badge = document.getElementById('heldCountBadge');
  if (badge) badge.textContent = state.heldOrders.length;
}

function openHeldOrdersModal() {
  AudioFX.tap();
  const list = document.getElementById('heldOrdersList');
  if (state.heldOrders.length === 0) {
    list.innerHTML = `<div class="empty-list-text">لا توجد فواتير معلقة حالياً</div>`;
  } else {
    list.innerHTML = state.heldOrders.map((ord, idx) => {
      const itemsCount = ord.items.reduce((acc, it) => acc + it.quantity, 0);
      const total = ord.items.reduce((acc, it) => acc + it.subtotal, 0);
      return `
        <div class="expense-item" style="margin-bottom: 8px;">
          <div>
            <strong>فاتورة #${ord.checkNumber} (${ord.orderType === 'delivery' ? 'دليفري' : ord.orderType === 'dine_in' ? 'صالة' : 'تيك أواي'})</strong>
            <div style="font-size: 0.75rem; color: var(--text-muted);">${ord.heldAt} • ${itemsCount} أصناف</div>
          </div>
          <div style="display: flex; gap: 8px; align-items: center;">
            <strong style="color: var(--gold-light);">${total.toFixed(2)} ج.م</strong>
            <button class="disp-btn" onclick="restoreHeldOrder(${idx})">استرجاع ➔</button>
          </div>
        </div>
      `;
    }).join('');
  }
  document.getElementById('modalHeldOrders').classList.remove('hidden');
}

window.restoreHeldOrder = function(idx) {
  AudioFX.tap();
  if (!state.heldOrders[idx]) return;
  const restored = state.heldOrders.splice(idx, 1)[0];
  state.order = restored;
  document.getElementById('activeCheckNumber').textContent = `#${state.order.checkNumber}`;
  document.getElementById('modalHeldOrders').classList.add('hidden');
  updateHeldCountBadge();
  renderBill();
};

// ================= TABLES MANAGEMENT =================
function renderTables(sectionFilter = state.activeHallSection || 'all') {
  const grid = document.getElementById('tablesGrid');
  if (!grid) return;

  const filtered = state.tables.filter(t => sectionFilter === 'all' || t.section === sectionFilter);

  grid.innerHTML = filtered.map(t => {
    const isOccupied = t.status === 'occupied';
    const isBilling = t.status === 'billing';
    const statusText = isOccupied ? 'مشغولة' : (isBilling ? 'طلب حساب' : 'خالية');
    const order = t.active_order;
    const amount = order ? `${parseFloat(order.grand_total).toFixed(2)} ج.م` : '0.00 ج.م';
    const itemsCount = order ? `${order.items.length} أصناف` : 'متاحة للجلوس';

    return `
      <div class="table-card ${t.status}" data-table-id="${t.id}">
        <div class="table-top-row">
          <span class="table-num">${t.name}</span>
          <span class="table-status-pill">${statusText}</span>
        </div>
        <div class="table-section-tag">${t.section} • سعة ${t.capacity} أفراد</div>
        <div class="table-bottom-info">
          <span class="table-amount">${isOccupied ? amount : ''}</span>
          <span class="table-duration">${isOccupied ? itemsCount : 'اضغط للبدء'}</span>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('.table-card').forEach(card => {
    card.addEventListener('click', () => handleTableClick(card.dataset.tableId));
  });
}

function handleTableClick(tableId) {
  AudioFX.tap();
  const table = state.tables.find(t => t.id === tableId);
  if (!table) return;

  state.order.orderType = 'dine_in';
  state.order.tableId = table.id;
  state.order.tableName = table.name;
  state.order.deliveryFee = 0;

  if (table.active_order) {
    state.order.activeTableOrderId = table.active_order.id;
    state.order.items = (table.active_order.items || []).map(it => ({
      product_id: it.product_id,
      product_name: it.product_name,
      unit_price: parseFloat(it.unit_price),
      quantity: parseFloat(it.quantity),
      subtotal: parseFloat(it.subtotal),
      weight: it.weight || '',
      weight_label: it.weight_label || '',
      grind: it.grind || '',
      seasoning: it.seasoning || '',
      modifiers: it.modifiers || '',
      notes: it.notes || ''
    }));
    state.order.checkNumber = table.active_order.check_number;
    state.order.discountVal = parseFloat(table.active_order.discount || 0);
    state.order.discountMode = 'amount';
    state.order.notes = table.active_order.notes || '';
  } else {
    state.order.activeTableOrderId = null;
    state.order.items = [];
    state.order.discountVal = 0;
  }

  document.getElementById('activeCheckNumber').textContent = `#${state.order.checkNumber}`;
  switchTab('takeaway');
  renderBill();
}

function openTransferTableModal() {
  AudioFX.tap();
  const occupied = state.tables.filter(t => t.status === 'occupied' && t.current_order_id);
  const available = state.tables.filter(t => t.status === 'available');

  if (occupied.length === 0) {
    AudioFX.alert();
    alert('لا توجد طاولات مشغولة حالياً لتحويلها.');
    return;
  }
  if (available.length === 0) {
    AudioFX.alert();
    alert('لا توجد طاولات خالية للتحويل إليها.');
    return;
  }

  const fromSel = document.getElementById('transferFromSelect');
  const toSel = document.getElementById('transferToSelect');
  fromSel.innerHTML = occupied.map(t => `<option value="${t.id}">${t.name} (${t.section})</option>`).join('');
  toSel.innerHTML = available.map(t => `<option value="${t.id}">${t.name} (${t.section})</option>`).join('');

  document.getElementById('modalTransferTable').classList.remove('hidden');
}

function printGuestCheck() {
  AudioFX.tap();
  let targetOrder = null;
  if (state.order.orderType === 'dine_in' && state.order.items.length > 0) {
    const totals = calculateOrderTotals();
    targetOrder = {
      id: state.order.activeTableOrderId || `GUEST-${state.order.checkNumber}`,
      check_number: state.order.checkNumber,
      order_type: 'dine_in',
      table_id: state.order.tableName || state.order.tableId,
      cashier_name: state.shift ? state.shift.cashier_name : 'علي',
      branch_name: state.settings.branch_name,
      subtotal: totals.subtotal,
      discount: totals.discount,
      delivery_fee: 0,
      tax: totals.tax,
      grand_total: totals.grandTotal,
      items: state.order.items,
      created_at: new Date().toISOString()
    };
  } else {
    const occupied = state.tables.find(t => t.status === 'occupied' && t.active_order);
    if (occupied) targetOrder = occupied.active_order;
  }

  if (!targetOrder) {
    AudioFX.alert();
    alert('اختر طاولة مشغولة أو أضف أصناف للصالة أولاً لطباعة شيك الضيافة.');
    return;
  }

  renderThermalReceipt(targetOrder, { guestCheck: true });
  triggerPrintSafely('معاينة شيك الضيافة', true);
}

// ================= DELIVERY & COURIERS MANAGEMENT =================
function renderCouriers() {
  const container = document.getElementById('couriersQuickPills');
  const select1 = document.getElementById('delivCourierSelect');
  const select2 = document.getElementById('dispatchSelectCourier');
  const select3 = document.getElementById('webAlertCourierSelect');

  if (container) {
    container.innerHTML = state.couriers.map(c => `
      <div class="courier-pill ${c.status === 'delivering' ? 'busy' : ''}" title="${c.phone}">
        <span>🛵</span>
        <strong>${c.name}</strong>
        <span style="color:var(--color-info); font-size:0.72rem;" dir="ltr">${c.phone}</span>
        <span>(${c.active_orders_count || 0})</span>
      </div>
    `).join('');
  }

  const optionsWithEmpty = `<option value="">بدون تعيين حالياً (تجهيز أولاً)</option>` + state.couriers.map(c => `
    <option value="${c.id}">${c.name} (${c.phone})</option>
  `).join('');

  if (select1) select1.innerHTML = optionsWithEmpty;
  if (select3) select3.innerHTML = `<option value="">تعيين لاحقاً عند التجهيز</option>` + state.couriers.map(c => `<option value="${c.id}">${c.name} - ${c.phone}</option>`).join('');
  if (select2) select2.innerHTML = state.couriers.map(c => `<option value="${c.id}">${c.name} — ${c.phone}</option>`).join('');

  renderCouriersManagementList();
}

function renderCouriersManagementList() {
  const listEl = document.getElementById('couriersManageList');
  if (!listEl) return;

  if (!state.couriers || state.couriers.length === 0) {
    listEl.innerHTML = `<div class="empty-list-text">لا يوجد طيارون مسجلون حالياً</div>`;
    return;
  }

  listEl.innerHTML = state.couriers.map(c => `
    <div class="courier-manage-row" data-courier-id="${c.id}">
      <div class="courier-manage-info">
        <span>🛵</span>
        <strong>${c.name}</strong>
        <span class="courier-manage-phone" dir="ltr">${c.phone}</span>
        <span class="card-badge">${c.status === 'delivering' ? 'في توصيل' : 'متاح'}</span>
      </div>
      <div class="courier-manage-actions">
        <button class="disp-btn" onclick="editCourierPrompt('${c.id}')">✏️ تعديل</button>
        <button class="disp-btn" style="color:var(--color-danger);" onclick="deleteCourierItem('${c.id}')">🗑️ حذف</button>
      </div>
    </div>
  `).join('');
}

window.editCourierPrompt = async function(courierId) {
  const c = state.couriers.find(x => x.id === courierId);
  if (!c) return;
  const newName = prompt('اسم الطيار:', c.name);
  if (!newName || !newName.trim()) return;
  const newPhone = prompt('رقم تليفون الدليفري:', c.phone);
  if (!newPhone || !newPhone.trim()) return;

  const res = await fetch(`${API_BASE}/api/couriers/${courierId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName.trim(), phone: newPhone.trim(), status: c.status })
  }).then(r => r.json());

  if (res && res.status === 'success') {
    AudioFX.success();
    await refreshOperationalData();
  }
};

window.deleteCourierItem = async function(courierId) {
  if (!confirm('هل تريد حذف هذا الطيار من القائمة النشطة؟')) return;
  const res = await fetch(`${API_BASE}/api/couriers/${courierId}`, { method: 'DELETE' }).then(r => r.json());
  if (res && res.status === 'success') {
    AudioFX.tap();
    await refreshOperationalData();
  }
};

async function loadDeliveryTrackingOrders() {
  try {
    const res = await fetch(`${API_BASE}/api/delivery/orders`).then(r => r.json());
    if (!res || !res.orders) return;

    const orders = res.orders;
    const activeCount = orders.filter(o => o.status !== 'completed').length;
    document.getElementById('dispatchTotalOrdersBadge').textContent = `${activeCount} طلبات نشطة`;

    const preparing = orders.filter(o => o.status === 'preparing' || o.status === 'pending_web' || o.status === 'pending');
    const ready = orders.filter(o => o.status === 'ready');
    const delivering = orders.filter(o => o.status === 'delivering');
    const completed = orders.filter(o => o.status === 'completed');

    document.getElementById('countLanePreparing').textContent = preparing.length;
    document.getElementById('countLaneReady').textContent = ready.length;
    document.getElementById('countLaneDelivering').textContent = delivering.length;
    document.getElementById('countLaneCompleted').textContent = completed.length;

    const renderCard = (o) => {
      const cPhone = resolveCourierPhone(o);
      const courierBadge = o.courier_name
        ? `<div class="disp-courier-tag">🛵 ${o.courier_name}${cPhone ? ` • <span dir="ltr">${cPhone}</span>` : ''}</div>`
        : '';

      let actionsHtml = '';
      if (o.status === 'pending_web') {
        actionsHtml = `<button class="disp-btn" style="background:linear-gradient(135deg, #0284c7 0%, #0369a1 100%); color:#fff;" onclick="openWebOrderModal('${o.id}')">معاينة وقبول 🖨️</button>`;
      } else if (o.status === 'preparing' || o.status === 'pending') {
        actionsHtml = `
          <div class="disp-actions-group">
            <button class="disp-btn" onclick="markOrderReady('${o.id}')" title="نقل لخانة جاهز بانتظار الطيار">جاهز ✓</button>
            <button class="disp-btn" onclick="openDispatchModal('${o.id}')">طيار 🛵</button>
          </div>`;
      } else if (o.status === 'ready') {
        actionsHtml = `
          <div class="disp-actions-group">
            <button class="disp-btn" onclick="reprintOrder('${o.id}')" title="طباعة">🖨️</button>
            <button class="disp-btn" style="background:var(--gold-primary); color:#000; font-weight:700;" onclick="openDispatchModal('${o.id}')">تسليم للطيار 🛵</button>
          </div>`;
      } else if (o.status === 'delivering') {
        actionsHtml = `
          <div class="disp-actions-group">
            <button class="disp-btn" onclick="reprintOrder('${o.id}')" title="طباعة">🖨️</button>
            <button class="disp-btn" style="background: var(--color-success); color:#fff;" onclick="completeDelivery('${o.id}')">تم التوصيل ✓</button>
          </div>`;
      } else {
        actionsHtml = `<button class="disp-btn" onclick="reprintOrder('${o.id}')">🖨️ إعادة طباعة</button>`;
      }

      return `
        <div class="dispatch-card ${o.is_web_order ? 'is-web-order' : ''}" data-order-id="${o.id}">
          <div class="disp-card-top">
            <span class="disp-check">#${o.check_number}</span>
            ${(o.is_web_order || o.status === 'pending_web') ? '<span class="disp-web-badge" style="background:#0284c7; color:#fff; font-size:10px; padding:2px 6px; border-radius:4px; font-weight:bold;">🌐 طلب موقع</span>' : ''}
            <span class="disp-time">${new Date(o.created_at).toLocaleTimeString('ar-EG')}</span>
          </div>
          <div class="disp-cust-name">${o.customer_name || 'عميل دليفري'}</div>
          <div class="disp-cust-phone" dir="ltr" style="text-align:right;">${o.customer_phone || ''}</div>
          <div class="disp-cust-addr">${o.customer_address || 'العنوان غير مسجل'}</div>
          ${courierBadge}
          <div class="disp-card-bottom">
            <span class="disp-amount">${parseFloat(o.grand_total).toFixed(2)} ج.م</span>
            ${actionsHtml}
          </div>
        </div>
      `;
    };

    document.getElementById('laneListPreparing').innerHTML = preparing.map(renderCard).join('') || '<div class="empty-list-text" style="padding:18px; text-align:center; color:var(--text-muted); font-size:0.8rem;">لا توجد طلبات</div>';
    document.getElementById('laneListReady').innerHTML = ready.map(renderCard).join('') || '<div class="empty-list-text" style="padding:18px; text-align:center; color:var(--text-muted); font-size:0.8rem;">لا توجد طلبات</div>';
    document.getElementById('laneListDelivering').innerHTML = delivering.map(renderCard).join('') || '<div class="empty-list-text" style="padding:18px; text-align:center; color:var(--text-muted); font-size:0.8rem;">لا توجد طلبات</div>';
    document.getElementById('laneListCompleted').innerHTML = completed.map(renderCard).join('') || '<div class="empty-list-text" style="padding:18px; text-align:center; color:var(--text-muted); font-size:0.8rem;">لا توجد طلبات اليوم</div>';
  } catch (err) {}
}

window.markOrderReady = async function(orderId) {
  AudioFX.tap();
  await fetch(`${API_BASE}/api/delivery/ready/${orderId}`, { method: 'POST' });
  loadDeliveryTrackingOrders();
};

window.openDispatchModal = function(orderId) {
  AudioFX.tap();
  document.getElementById('modalCourierDispatch').dataset.targetOrderId = orderId;
  document.getElementById('modalCourierDispatch').classList.remove('hidden');
};

window.completeDelivery = async function(orderId) {
  AudioFX.success();
  await fetch(`${API_BASE}/api/delivery/complete/${orderId}`, { method: 'POST' });
  await loadDeliveryTrackingOrders();
  await refreshOperationalData();
};

// ================= NUMPAD (VOUCHER) VIEW =================
function handleNumpadKey(key) {
  AudioFX.tap();
  const display = document.getElementById('numpadDisplay');

  if (key === 'clear') {
    state.numpadValue = '0';
  } else if (key === 'back') {
    state.numpadValue = state.numpadValue.length > 1 ? state.numpadValue.slice(0, -1) : '0';
  } else if (key === 'enter') {
    const val = parseFloat(state.numpadValue) || 0;
    if (val <= 0) {
      AudioFX.alert();
      return;
    }
    const note = document.getElementById('numpadItemName').value || 'بون نقدي سريع';
    addItemToBill({
      product_id: 'voucher-' + Date.now(),
      product_name: note,
      unit_price: val,
      quantity: 1,
      weight: '',
      weight_label: '',
      grind: '',
      seasoning: '',
      modifiers: '',
      notes: ''
    });
    state.numpadValue = '0';
    document.getElementById('numpadItemName').value = '';
    display.textContent = '0';
    switchTab('takeaway');
    return;
  } else {
    if (state.numpadValue === '0' && key !== '.') {
      state.numpadValue = key;
    } else {
      if (key === '.' && state.numpadValue.includes('.')) return;
      state.numpadValue += key;
    }
  }

  display.textContent = state.numpadValue;
}

// ================= SHIFT DASHBOARD =================
async function loadShiftDetails() {
  try {
    const res = await fetch(`${API_BASE}/api/shift/current`).then(r => r.json());
    const btnRecExp = document.getElementById('btnRecordExpense');
    const btnClose = document.getElementById('btnCloseShiftModal');
    const btnOpen = document.getElementById('btnOpenShiftModal');

    if (!res || !res.shift) {
      state.shift = null;
      if (res && res.next_shift_number) state.nextShiftNumber = res.next_shift_number;
      updateHeaderShift(null);
      document.getElementById('shiftViewNum').textContent = 'مغلق';
      document.getElementById('shiftViewCashier').textContent = '-';
      document.getElementById('shiftViewOpenedAt').textContent = '-';
      document.getElementById('shiftViewOrdersCount').textContent = '0';
      document.getElementById('shiftViewOpeningCash').textContent = '0.00 ج.م';
      document.getElementById('shiftViewCashSales').textContent = '0.00 ج.م';
      document.getElementById('shiftViewCardSales').textContent = '0.00 ج.م';
      document.getElementById('shiftViewWalletSales').textContent = '0.00 ج.م';
      document.getElementById('shiftViewExpenses').textContent = '0.00 ج.م';
      document.getElementById('shiftViewExpectedCash').textContent = '0.00 ج.م';
      document.getElementById('shiftExpensesList').innerHTML = `<div class="empty-list-text">الشيفت مغلق حالياً. اضغط على "فتح شيفت جديد" للبدء.</div>`;

      if (btnRecExp) btnRecExp.classList.add('hidden');
      if (btnClose) btnClose.classList.add('hidden');
      if (btnOpen) btnOpen.classList.remove('hidden');
      return;
    }

    if (btnRecExp) btnRecExp.classList.remove('hidden');
    if (btnClose) btnClose.classList.remove('hidden');
    if (btnOpen) btnOpen.classList.add('hidden');

    const s = res.shift;
    state.shift = s;
    updateHeaderShift(s);

    document.getElementById('shiftViewNum').textContent = `#${s.shift_number}`;
    document.getElementById('shiftViewCashier').textContent = s.cashier_name;
    document.getElementById('shiftViewOpenedAt').textContent = s.opened_at ? new Date(s.opened_at).toLocaleTimeString('ar-EG') : '--:--';
    document.getElementById('shiftViewOrdersCount').textContent = s.orders_count || 0;
    document.getElementById('shiftViewOpeningCash').textContent = `${parseFloat(s.opening_cash || 0).toFixed(2)} ج.م`;
    document.getElementById('shiftViewCashSales').textContent = `+${parseFloat(s.total_cash || 0).toFixed(2)} ج.م`;
    document.getElementById('shiftViewCardSales').textContent = `${parseFloat(s.total_card || 0).toFixed(2)} ج.م`;
    document.getElementById('shiftViewWalletSales').textContent = `${parseFloat(s.total_wallet || 0).toFixed(2)} ج.م`;
    document.getElementById('shiftViewExpenses').textContent = `-${parseFloat(s.total_expenses || 0).toFixed(2)} ج.م`;
    document.getElementById('shiftViewExpectedCash').textContent = `${parseFloat(s.expected_cash_drawer || 0).toFixed(2)} ج.م`;

    const expList = document.getElementById('shiftExpensesList');
    if (s.expenses_list && s.expenses_list.length > 0) {
      expList.innerHTML = s.expenses_list.map(e => {
        const isDep = e.type === 'deposit';
        const icon = isDep ? '💰 ' : (e.type === 'safe_drop' ? '🏦 ' : '💸 ');
        return `
        <div class="expense-item">
          <div>
            <strong>${icon}${e.title}</strong>
            <div style="font-size: 0.72rem; color: var(--text-muted);">${new Date(e.created_at).toLocaleTimeString('ar-EG')}</div>
          </div>
          <strong class="${isDep ? 'text-success' : 'text-danger'}">${isDep ? '+' : '-'}${parseFloat(e.amount).toFixed(2)} ج.م</strong>
        </div>
      `;
      }).join('');
    } else {
      expList.innerHTML = `<div class="empty-list-text">لا توجد مصروفات أو إيداعات مسجلة في هذا الشيفت</div>`;
    }
  } catch (err) {}
}

// ================= HISTORY / ORDERS LOG =================
async function loadHistoryOrders() {
  try {
    const filter = document.getElementById('historyFilterType').value;
    const search = (document.getElementById('historySearchInput')?.value || '').trim();
    const params = new URLSearchParams();
    if (filter) params.set('order_type', filter);
    if (search) params.set('search', search);
    const url = `${API_BASE}/api/orders${params.toString() ? '?' + params.toString() : ''}`;

    const res = await fetch(url).then(r => r.json());
    if (!res || !res.orders) return;

    const typeAr = { takeaway: 'تيك أواي', dine_in: 'صالة', delivery: 'دليفري', voucher: 'بون سريع' };
    const payAr = { cash: 'كاش', card: 'فيزا', wallet: 'محفظة', split: 'مجزأ' };
    const statusAr = {
      completed: { lbl: 'مكتمل', color: 'var(--color-success)' },
      preparing: { lbl: 'تجهيز', color: 'var(--color-warning)' },
      ready: { lbl: 'جاهز', color: '#f97316' },
      delivering: { lbl: 'مع الطيار', color: 'var(--color-info)' },
      pending_web: { lbl: 'ويب معلق', color: '#38bdf8' },
      cancelled: { lbl: 'ملغي', color: 'var(--color-danger)' }
    };

    const orders = res.orders;
    document.getElementById('historyOrdersCount').textContent = `${orders.length} فواتير مسجلة`;

    const tbody = document.getElementById('historyTableBody');
    tbody.innerHTML = orders.map(o => {
      const st = statusAr[o.status] || { lbl: o.status, color: '#999' };
      const who = o.customer_name
        ? `${o.customer_name}${o.courier_name ? ` (🛵 ${o.courier_name})` : ''}`
        : (o.table_id || 'نقدي');
      return `
        <tr>
          <td><strong>#${o.check_number}</strong> <small style="color:var(--text-muted); display:block;">${o.id}</small></td>
          <td>${new Date(o.created_at).toLocaleString('ar-EG')}</td>
          <td>${typeAr[o.order_type] || o.order_type}</td>
          <td>${who}</td>
          <td>${o.items_count} أصناف</td>
          <td>${payAr[o.payment_method] || o.payment_method}</td>
          <td><strong>${parseFloat(o.grand_total).toFixed(2)} ج.م</strong></td>
          <td><span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${st.color}; margin-left:4px;"></span>${st.lbl}</td>
          <td>
            <div class="disp-actions-group">
              <button class="disp-btn" onclick="reprintOrder('${o.id}')" title="طباعة الفاتورة">🖨️ فاتورة</button>
              <button class="disp-btn" onclick="reprintBarTicket('${o.id}')" title="بون البار">☕</button>
              ${o.status !== 'cancelled' ? `<button class="disp-btn" style="color:var(--color-danger);" onclick="cancelHistoryOrder('${o.id}')" title="إلغاء">✕</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  } catch (err) {}
}

window.reprintOrder = async function(orderId) {
  AudioFX.tap();
  const res = await fetch(`${API_BASE}/api/orders/${orderId}`).then(r => r.json());
  if (res && res.order) {
    renderThermalReceipt(res.order);
    triggerPrintSafely('إعادة طباعة الفاتورة', false);
  }
};

window.reprintBarTicket = async function(orderId) {
  AudioFX.tap();
  const res = await fetch(`${API_BASE}/api/orders/${orderId}`).then(r => r.json());
  if (res && res.order) {
    renderBaristaTicket(res.order);
    triggerPrintSafely('إعادة طباعة بون البار', true);
  }
};

window.cancelHistoryOrder = async function(orderId) {
  let managerPin = null;
  const userRole = state.auth?.user?.role || 'cashier';
  if (userRole === 'cashier') {
    const auth = await requestManagerPin(`إلغاء الفاتورة ${orderId} يتطلب موافقة المدير أو مشرف الفرع.`);
    if (!auth) return;
    managerPin = auth.pin;
  } else {
    if (!confirm(`هل أنت متأكد من إلغاء الطلب ${orderId} وتسجيله في سجل الرقابة؟`)) return;
  }
  const res = await fetch(`${API_BASE}/api/orders/${orderId}/cancel`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ reason: 'إلغاء / مرتجع من شاشة الكاشير', manager_pin: managerPin })
  }).then(r => r.json());
  if (res && res.status === 'success') {
    AudioFX.tap();
    loadHistoryOrders();
    refreshOperationalData();
  } else {
    AudioFX.alert();
    alert(res?.detail || 'تعذر إلغاء الطلب');
  }
};

// ================= KEYBOARD SHORTCUTS & BARCODE SCANNER =================
function initKeyboardShortcuts() {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      stopWebOrderRingLoop();
      document.querySelectorAll('.pos-modal-overlay').forEach(m => m.classList.add('hidden'));
      return;
    }

    // Enter accepts active web order alert when open (if not typing inside select/input)
    const webModal = document.getElementById('modalWebOrderAlert');
    if (e.key === 'Enter' && webModal && !webModal.classList.contains('hidden')) {
      if (!['SELECT', 'INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        e.preventDefault();
        document.getElementById('btnAcceptAndPrintWebOrder')?.click();
        return;
      }
    }

    if (e.key === 'F1') { e.preventDefault(); switchTab('takeaway'); }
    else if (e.key === 'F2') { e.preventDefault(); switchTab('hall'); }
    else if (e.key === 'F3') { e.preventDefault(); switchTab('delivery'); }
    else if (e.key === 'F4') { e.preventDefault(); switchTab('delivery-tracking'); }
    else if (e.key === 'F5') { e.preventDefault(); switchTab('quick-numpad'); }
    else if (e.key === 'F6') { e.preventDefault(); holdActiveOrder(); }
    else if (e.key === 'F7') { e.preventDefault(); openHeldOrdersModal(); }
    else if (e.key === 'F8') { e.preventDefault(); setPaymentMethod('cash'); }
    else if (e.key === 'F9') { e.preventDefault(); setPaymentMethod('card'); }
    else if (e.key === 'F10') { e.preventDefault(); printBarTicket(); }
    else if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); }
    else if (e.key === 'F12') { e.preventDefault(); executeCheckout(); }
    else if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName))) {
      const search = document.getElementById('inputProductSearch');
      if (search && document.activeElement !== search) {
        e.preventDefault();
        switchTab('takeaway');
        search.focus();
        search.select();
      }
    }
  });
}

function initBarcodeScanner() {
  let barcodeBuffer = '';
  let lastKeyTime = Date.now();

  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
      return;
    }

    const now = Date.now();
    if (now - lastKeyTime > 100) barcodeBuffer = '';
    lastKeyTime = now;

    if (e.key === 'Enter') {
      if (barcodeBuffer.length > 3) {
        lookupAndAddBarcode(barcodeBuffer.trim());
      }
      barcodeBuffer = '';
    } else if (e.key.length === 1) {
      barcodeBuffer += e.key;
    }
  });
}

function lookupAndAddBarcode(code) {
  const product = state.products.find(p => p.barcode === code || p.id === code);
  if (product) {
    AudioFX.success();
    addItemToBill({
      product_id: product.id,
      product_name: product.name,
      unit_price: parseFloat(product.price),
      quantity: 1,
      weight: '',
      weight_label: '',
      grind: '',
      seasoning: '',
      modifiers: '',
      notes: ''
    });
  } else {
    AudioFX.alert();
  }
}

function switchTab(tabId) {
  if (tabId === 'settings' && state.auth?.user?.role === 'cashier') {
    AudioFX.alert();
    alert('صفحة إعدادات التشغيل وطاقم العمل متاحة فقط للمدير أو مشرف الفرع.\nاستخدم زر "🔒 تبديل" في الأعلى للدخول بحساب المدير.');
    return;
  }
  AudioFX.tap();
  state.activeTab = tabId;

  document.querySelectorAll('.nav-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === tabId);
  });

  document.querySelectorAll('.tab-pane').forEach(p => {
    p.classList.toggle('active', p.id === `pane-${tabId}`);
  });

  if (tabId === 'hall') renderTables(state.activeHallSection);
  if (tabId === 'delivery-tracking') loadDeliveryTrackingOrders();
  if (tabId === 'shift-mgr') loadShiftDetails();
  if (tabId === 'history') loadHistoryOrders();
  if (tabId === 'settings') {
    refreshSyncStatus();
    loadStaffUsers();
  }
}

function setPaymentMethod(method) {
  AudioFX.tap();
  state.order.paymentMethod = method;
  document.querySelectorAll('.pay-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.method === method);
  });
  const splitBox = document.getElementById('splitPaymentBox');
  if (splitBox) {
    splitBox.classList.toggle('hidden', method !== 'split');
    if (method === 'split') {
      const { grandTotal } = calculateOrderTotals();
      const splitCash = document.getElementById('inputSplitCash');
      const splitCard = document.getElementById('inputSplitCard');
      if (splitCash && !splitCash.value) splitCash.value = (grandTotal / 2).toFixed(2);
      if (splitCard && !splitCard.value) splitCard.value = (grandTotal / 2).toFixed(2);
    }
  }
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    if (document.exitFullscreen) document.exitFullscreen();
  }
}

async function refreshSyncStatus() {
  const el = document.getElementById('syncStatusIndicator');
  const dot = document.getElementById('hubHeaderDot');
  const hdrTxt = document.getElementById('hubHeaderText');
  const outboxMini = document.getElementById('hubOutboxMini');
  try {
    const res = await fetch(`${API_BASE}/api/sync/status`).then(r => r.json());
    const r = res.remote || {};
    const pendingOutbox = Number(r.pending_outbox || 0);
    const isConnected = r.state === 'connected';

    if (dot) {
      dot.classList.toggle('online', isConnected);
      dot.classList.toggle('offline', !isConnected);
    }
    if (hdrTxt) {
      hdrTxt.textContent = isConnected
        ? (r.sse_active ? 'متصل لحظياً بالمركز' : 'متصل بالمركز')
        : (r.state === 'auth_error' ? 'خطأ مفتاح الربط' : 'وضع الأوفلاين (طابور أمان)');
    }
    if (outboxMini) {
      outboxMini.textContent = `${pendingOutbox}`;
      outboxMini.classList.toggle('hidden', pendingOutbox <= 0);
    }

    if (el) {
      const stateLabels = {
        connected: `✅ متصل بنجاح مع المركز الرئيسي ${r.sse_active ? '(بث لحظي SSE نشط)' : '(مزامنة مجدولة)'}`,
        blocked_antibot: '⚠️ رابط الاستضافة محمي ببوابة متصفح — يُنصح بالربط على سيرفر المركز الرئيسي',
        auth_error: '❌ مفتاح ربط المركز (Hub Sync Key) غير متطابق',
        unreachable: '⏳ المركز الرئيسي غير متاح الآن — يتم حفظ كل المبيعات والحركات في طابور Outbox للترحيل فور الاتصال',
        idle: '🟢 جاري تهيئة الاتصال بالمركز الرئيسي...'
      };
      el.innerHTML = `<strong>${stateLabels[r.state] || r.message}</strong>${pendingOutbox > 0 ? ` <span class="outbox-mini">بانتظار الترحيل: ${pendingOutbox}</span>` : ''}${r.last_checked ? ` <small style="color:var(--text-muted);">(آخر فحص: ${r.last_checked})</small>` : ''}`;
    }
  } catch (e) {}
}

// ================= REAL-TIME WEB ORDERS & AUTO-PRINT HUB =================
let posWs = null;
let wsReconnectTimer = null;

function updateWebOrdersPillCount(count) {
  const pill = document.getElementById('webOrdersPill');
  const badge = document.getElementById('webOrdersCountBadge');
  if (!pill || !badge) return;
  badge.textContent = count;
  pill.classList.toggle('hidden', count <= 0);
}

function initWebSocket() {
  if (state.wsConnected) return;
  state.wsConnected = true;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws/pos`;

  const connect = () => {
    try {
      posWs = new WebSocket(wsUrl);
      posWs.onopen = () => {
        if (wsReconnectTimer) {
          clearTimeout(wsReconnectTimer);
          wsReconnectTimer = null;
        }
      };
      posWs.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.event === 'new_web_order' && data.order) {
            handleIncomingWebOrder(data.order, false);
          } else if (['web_order_accepted', 'web_order_updated', 'courier_dispatched', 'delivery_completed'].includes(data.event)) {
            if (state.activeTab === 'delivery-tracking') {
              loadDeliveryTrackingOrders();
            }
          }
        } catch (err) {
          console.error('[WS Message Error]', err);
        }
      };
      posWs.onerror = () => {};
      posWs.onclose = () => {
        if (!wsReconnectTimer) {
          wsReconnectTimer = setTimeout(connect, 3500);
        }
      };
    } catch (e) {
      if (!wsReconnectTimer) {
        wsReconnectTimer = setTimeout(connect, 4500);
      }
    }
  };

  connect();
}

function initWebOrdersPolling() {
  if (state.pollingStarted) return;
  state.pollingStarted = true;

  const pollOnce = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/web-orders/pending`);
      if (!res.ok) return;
      const data = await res.json();
      if (data && Array.isArray(data.orders)) {
        updateWebOrdersPillCount(data.total);
        const modalOpen = !document.getElementById('modalWebOrderAlert')?.classList.contains('hidden');
        if (!modalOpen) {
          for (const ord of data.orders) {
            if (!state.seenWebOrderIds.has(ord.id)) {
              handleIncomingWebOrder(ord, false);
              break;
            }
          }
        }
      }
    } catch (e) {}
  };

  pollOnce();
  setInterval(pollOnce, 3500);
}

function handleIncomingWebOrder(order, manualOpen = false) {
  if (!order || !order.id) return;
  if (!manualOpen && state.seenWebOrderIds.has(order.id)) return;

  state.seenWebOrderIds.add(order.id);
  state.activeWebOrderAlert = order;

  // Start loud repeating ring loop if sound enabled
  const soundSetting = state.settings.sound_web_orders !== undefined ? state.settings.sound_web_orders : '1';
  if (soundSetting === '1' || soundSetting === 1 || soundSetting === true) {
    startWebOrderRingLoop();
  }

  // Populate Chic Modal Fields
  const codeEl = document.getElementById('webAlertOrderCode');
  if (codeEl) codeEl.textContent = `${order.id} | شيك #${order.check_number || 'جديد'}`;

  const branchEl = document.getElementById('webAlertBranch');
  if (branchEl) branchEl.textContent = order.branch_name || state.settings.branch_name || 'الفرع الرئيسي';

  const timeEl = document.getElementById('webAlertTime');
  if (timeEl) {
    const dt = order.created_at ? new Date(order.created_at) : new Date();
    timeEl.textContent = isNaN(dt.getTime()) ? (order.created_at || '') : dt.toLocaleTimeString('ar-EG', { hour12: true });
  }

  const nameEl = document.getElementById('webAlertCustName');
  if (nameEl) nameEl.textContent = order.customer_name || 'عميل المتجر الإلكتروني';

  const phoneEl = document.getElementById('webAlertCustPhone');
  if (phoneEl) phoneEl.textContent = order.customer_phone || '-';

  const addrEl = document.getElementById('webAlertCustAddress');
  if (addrEl) addrEl.textContent = order.customer_address || 'استلام من الفرع';

  const notesRow = document.getElementById('webAlertNotesRow');
  const notesEl = document.getElementById('webAlertCustNotes');
  if (order.notes && order.notes.trim()) {
    if (notesEl) notesEl.textContent = order.notes;
    if (notesRow) notesRow.classList.remove('hidden');
  } else {
    if (notesRow) notesRow.classList.add('hidden');
  }

  const itemsContainer = document.getElementById('webAlertItemsList');
  if (itemsContainer) {
    itemsContainer.innerHTML = '';
    const items = order.items || [];
    items.forEach(it => {
      const row = document.createElement('div');
      row.className = 'web-item-preview-row';
      const wLbl = it.weight_label || it.weightLabel || '';
      const subDesc = [wLbl, it.grind, it.seasoning].filter(Boolean).join(' • ');
      const pName = it.product_name || it.name || 'صنف';
      const uPrice = parseFloat(it.unit_price !== undefined ? it.unit_price : (it.unitPrice || 0));
      const sub = parseFloat(it.subtotal || (uPrice * (it.quantity || 1)));
      row.innerHTML = `
        <div class="web-item-info">
          <strong>${pName}</strong>
          ${subDesc ? `<small>${subDesc}</small>` : ''}
        </div>
        <div class="web-item-qty">×${it.quantity}</div>
        <div class="web-item-price">${sub.toFixed(2)} ج.م</div>
      `;
      itemsContainer.appendChild(row);
    });
  }

  const subtotalVal = parseFloat(order.subtotal || 0);
  const deliveryVal = parseFloat(order.delivery_fee || 0);
  const grandTotal = parseFloat(order.grand_total || (subtotalVal + deliveryVal));

  const subEl = document.getElementById('webAlertSubtotal');
  if (subEl) subEl.textContent = `${subtotalVal.toFixed(2)} ج.م`;
  const delivEl = document.getElementById('webAlertDeliveryFee');
  if (delivEl) delivEl.textContent = deliveryVal === 0 ? 'مجاني' : `${deliveryVal.toFixed(2)} ج.م`;
  const totEl = document.getElementById('webAlertGrandTotal');
  if (totEl) totEl.textContent = `${grandTotal.toFixed(2)} ج.م`;

  // Reset courier dropdown inside web modal
  const courierSel = document.getElementById('webAlertCourierSelect');
  if (courierSel) courierSel.value = order.courier_id || '';

  // Show Chic Modal cleanly without colliding print calls
  const modal = document.getElementById('modalWebOrderAlert');
  if (modal) modal.classList.remove('hidden');

  // Optional auto-print when explicitly enabled in settings (delayed safely after modal renders)
  const autoPrintWeb = state.settings.auto_print_web_orders === '1';
  if (autoPrintWeb && !manualOpen) {
    renderThermalReceipt(order);
    setTimeout(() => {
      window.print();
    }, 350);
  }

  if (state.activeTab === 'delivery-tracking') {
    loadDeliveryTrackingOrders();
  }
}

window.openWebOrderModal = function(orderId) {
  fetch(`${API_BASE}/api/orders/${orderId}`)
    .then(r => r.json())
    .then(res => {
      if (res && res.order) {
        handleIncomingWebOrder(res.order, true);
      }
    });
};

// ================= DOM EVENT LISTENERS =================
function initEventListeners() {
  // Navigation Tabs
  document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  // Catalog Group Buttons
  document.querySelectorAll('.group-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      AudioFX.tap();
      document.querySelectorAll('.group-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeGroup = btn.dataset.group;
      state.activeSubcat = 'all';
      renderSubcategories();
      renderProducts();
    });
  });

  // Search input
  const searchInput = document.getElementById('inputProductSearch');
  searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderProducts();
  });
  document.getElementById('btnClearSearch').addEventListener('click', () => {
    searchInput.value = '';
    state.searchQuery = '';
    renderProducts();
  });

  // Header Buttons
  document.getElementById('btnHeldOrders').addEventListener('click', openHeldOrdersModal);
  document.getElementById('btnToggleSound').addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    document.getElementById('soundIcon').textContent = state.soundEnabled ? '🔊' : '🔇';
    if (!state.soundEnabled) stopWebOrderRingLoop();
  });
  document.getElementById('btnToggleFullscreen').addEventListener('click', toggleFullscreen);

  // Bill Actions
  document.getElementById('btnClearBill').addEventListener('click', clearBill);
  document.getElementById('btnCheckout').addEventListener('click', executeCheckout);
  document.getElementById('btnSaveTableOrder').addEventListener('click', saveDineInTableOrder);
  document.getElementById('btnPrintBarTicket').addEventListener('click', printBarTicket);
  document.getElementById('btnHoldBill').addEventListener('click', holdActiveOrder);

  // Payment Tabs & Split Sync
  document.querySelectorAll('.pay-tab').forEach(tab => {
    tab.addEventListener('click', () => setPaymentMethod(tab.dataset.method));
  });
  document.getElementById('inputSplitCash')?.addEventListener('input', (e) => {
    const { grandTotal } = calculateOrderTotals();
    const cashVal = parseFloat(e.target.value) || 0;
    const rem = Math.max(0, grandTotal - cashVal);
    document.getElementById('inputSplitCard').value = rem.toFixed(2);
  });

  // Tender Input & Quick Chips (fixed exact calculation!)
  const tenderInput = document.getElementById('inputPaidCash');
  tenderInput.addEventListener('input', () => renderBill());
  document.querySelectorAll('.cash-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      AudioFX.tap();
      const val = chip.dataset.val;
      const { grandTotal } = calculateOrderTotals();
      if (val === 'exact') {
        tenderInput.value = grandTotal.toFixed(2);
      } else {
        tenderInput.value = parseFloat(val).toFixed(2);
      }
      renderBill();
    });
  });

  // Hall & Tables Actions (Section Filter + Transfer + Guest Check)
  document.querySelectorAll('#hallSectionsFilter .section-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      AudioFX.tap();
      document.querySelectorAll('#hallSectionsFilter .section-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      state.activeHallSection = chip.dataset.section;
      renderTables(state.activeHallSection);
    });
  });
  document.getElementById('btnTransferTable').addEventListener('click', openTransferTableModal);
  document.getElementById('btnGuestCheck').addEventListener('click', printGuestCheck);
  document.getElementById('btnConfirmTransfer').addEventListener('click', async () => {
    const fromId = document.getElementById('transferFromSelect').value;
    const toId = document.getElementById('transferToSelect').value;
    if (!fromId || !toId) return;
    try {
      const res = await fetch(`${API_BASE}/api/tables/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from_table_id: fromId, to_table_id: toId })
      }).then(r => r.json());
      if (res && res.status === 'success') {
        AudioFX.success();
        alert(res.message);
        document.getElementById('modalTransferTable').classList.add('hidden');
        await refreshOperationalData();
      } else {
        AudioFX.alert();
        alert(res?.detail || 'فشل تحويل الطاولة');
      }
    } catch (e) {
      AudioFX.alert();
    }
  });

  // Bean Modal Controls
  document.querySelectorAll('.weight-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      AudioFX.tap();
      document.querySelectorAll('.weight-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.beanModal.weight = btn.dataset.weight;
      updateBeanModalSubtotal();
    });
  });
  document.querySelectorAll('#grindOptionsGrid .opt-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      AudioFX.tap();
      document.querySelectorAll('#grindOptionsGrid .opt-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.beanModal.grind = btn.dataset.grind;
    });
  });
  document.querySelectorAll('#seasoningOptionsGrid .opt-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      AudioFX.tap();
      document.querySelectorAll('#seasoningOptionsGrid .opt-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.beanModal.seasoning = btn.dataset.seasoning;
    });
  });
  document.getElementById('btnBeanQtyMinus').addEventListener('click', () => {
    if (state.beanModal.quantity > 1) {
      AudioFX.tap();
      state.beanModal.quantity--;
      updateBeanModalSubtotal();
    }
  });
  document.getElementById('btnBeanQtyPlus').addEventListener('click', () => {
    AudioFX.tap();
    state.beanModal.quantity++;
    updateBeanModalSubtotal();
  });
  document.getElementById('btnConfirmAddBean').addEventListener('click', () => {
    const p = state.beanModal.product;
    if (!p) return;
    addItemToBill({
      product_id: p.id,
      product_name: p.name,
      unit_price: state.beanModal.unitPrice,
      quantity: state.beanModal.quantity,
      weight: state.beanModal.weight,
      weight_label: state.beanModal.weightLabel,
      grind: state.beanModal.grind,
      seasoning: state.beanModal.seasoning,
      modifiers: '',
      notes: ''
    });
    document.getElementById('modalBeanCustomization').classList.add('hidden');
  });

  // Modal Closers
  const closeModals = () => {
    stopWebOrderRingLoop();
    document.querySelectorAll('.pos-modal-overlay').forEach(m => m.classList.add('hidden'));
  };
  [
    'btnCloseBeanModal', 'btnCancelBean',
    'btnCloseDiscountModal', 'btnCancelDiscount',
    'btnCloseExpenseModal', 'btnCancelExpense',
    'btnCloseShiftCloseModal', 'btnCancelCloseShift',
    'btnCloseOpenShiftModal', 'btnCancelOpenShift',
    'btnCloseTransferModal', 'btnCancelTransfer',
    'btnCloseCourierModal', 'btnCancelCourierDispatch',
    'btnCloseHeldModal', 'btnCloseReceiptPreview', 'btnCloseReceiptBtn'
  ].forEach(id => {
    document.getElementById(id)?.addEventListener('click', closeModals);
  });
  document.getElementById('btnPrintReceiptBtn').addEventListener('click', () => window.print());

  // Discount Modal (Mode Switch + Apply)
  document.getElementById('btnOpenDiscount').addEventListener('click', () => {
    AudioFX.tap();
    document.getElementById('inputDiscountVal').value = state.order.discountVal || '';
    document.getElementById('modalDiscount').classList.remove('hidden');
  });
  document.querySelectorAll('.disc-mode').forEach(btn => {
    btn.addEventListener('click', () => {
      AudioFX.tap();
      document.querySelectorAll('.disc-mode').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.order.discountMode = btn.dataset.mode;
    });
  });
  document.getElementById('btnApplyDiscount').addEventListener('click', () => {
    AudioFX.tap();
    state.order.discountVal = Math.max(0, parseFloat(document.getElementById('inputDiscountVal').value) || 0);
    closeModals();
    renderBill();
  });

  // Delivery Customer Form & Autocomplete & Courier Selection
  const phoneInput = document.getElementById('delivCustomerPhone');
  const sugList = document.getElementById('custSuggestionsList');
  let lookupTimer = null;

  phoneInput.addEventListener('input', () => {
    clearTimeout(lookupTimer);
    const val = phoneInput.value.trim();
    if (val.length < 4) {
      sugList.classList.add('hidden');
      return;
    }
    lookupTimer = setTimeout(async () => {
      try {
        const res = await fetch(`${API_BASE}/api/customers/lookup?phone=${encodeURIComponent(val)}`).then(r => r.json());
        if (res && res.customers && res.customers.length > 0) {
          sugList.innerHTML = res.customers.map(c => `
            <div class="cust-suggestion-item" data-phone="${c.phone}" data-name="${c.name}" data-addr="${c.address}" data-notes="${c.notes || ''}">
              <strong>${c.name}</strong> — <span dir="ltr">${c.phone}</span>
              <div style="font-size:0.75rem; color:var(--text-muted);">${c.address}</div>
            </div>
          `).join('');
          sugList.classList.remove('hidden');
          sugList.querySelectorAll('.cust-suggestion-item').forEach(item => {
            item.addEventListener('click', () => {
              phoneInput.value = item.dataset.phone;
              document.getElementById('delivCustomerName').value = item.dataset.name;
              document.getElementById('delivCustomerAddress').value = item.dataset.addr;
              document.getElementById('delivNotes').value = item.dataset.notes;
              sugList.classList.add('hidden');
              AudioFX.tap();
            });
          });
        } else {
          sugList.classList.add('hidden');
        }
      } catch (e) {}
    }, 250);
  });

  document.getElementById('btnLookupPhone').addEventListener('click', async () => {
    const phone = phoneInput.value.trim();
    if (!phone) return;
    try {
      const res = await fetch(`${API_BASE}/api/customers/lookup?phone=${encodeURIComponent(phone)}`).then(r => r.json());
      if (res && res.customers && res.customers.length > 0) {
        const c = res.customers[0];
        document.getElementById('delivCustomerName').value = c.name;
        document.getElementById('delivCustomerAddress').value = c.address;
        document.getElementById('delivNotes').value = c.notes || '';
        sugList.classList.add('hidden');
        AudioFX.success();
      } else {
        alert('عميل جديد غير مسجل مسبقاً');
      }
    } catch (e) {}
  });

  document.getElementById('delivZoneSelect').addEventListener('change', (e) => {
    const val = e.target.value;
    if (val !== 'custom') document.getElementById('delivFeeInput').value = val;
  });

  document.getElementById('btnStartDeliveryOrder').addEventListener('click', () => {
    const phone = phoneInput.value.trim();
    const name = document.getElementById('delivCustomerName').value.trim();
    const addr = document.getElementById('delivCustomerAddress').value.trim();
    const fee = parseFloat(document.getElementById('delivFeeInput').value) || 0;
    const notes = document.getElementById('delivNotes').value.trim();
    const courierId = document.getElementById('delivCourierSelect').value || null;

    if (!phone) {
      AudioFX.alert();
      alert('يرجى إدخال رقم موبايل العميل');
      return;
    }

    const courier = courierId ? state.couriers.find(c => c.id === courierId) : null;

    state.order.activeTableOrderId = null;
    state.order.tableId = null;
    state.order.tableName = '';
    state.order.orderType = 'delivery';
    state.order.customerPhone = phone;
    state.order.customerName = name || 'عميل دليفري';
    state.order.customerAddress = addr;
    state.order.deliveryFee = fee;
    state.order.notes = notes;
    state.order.courierId = courier ? courier.id : null;
    state.order.courierName = courier ? courier.name : '';
    state.order.courierPhone = courier ? courier.phone : '';

    sugList.classList.add('hidden');
    switchTab('takeaway');
    renderBill();
  });

  // Courier Dispatch Modal Confirm
  document.getElementById('btnConfirmCourierDispatch').addEventListener('click', async () => {
    const modal = document.getElementById('modalCourierDispatch');
    const orderId = modal.dataset.targetOrderId;
    const courierId = document.getElementById('dispatchSelectCourier').value;
    if (!orderId || !courierId) {
      AudioFX.alert();
      alert('يرجى اختيار الطيار أولاً');
      return;
    }
    const res = await fetch(`${API_BASE}/api/delivery/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_ids: [orderId], courier_id: courierId })
    }).then(r => r.json());

    if (res && res.status === 'success') {
      AudioFX.success();
      modal.classList.add('hidden');
      await loadDeliveryTrackingOrders();
      await refreshOperationalData();
    } else {
      AudioFX.alert();
      alert(res?.detail || 'تعذر تسليم الطلب للطيار');
    }
  });

  // Numpad Keys
  document.querySelectorAll('.num-key').forEach(key => {
    key.addEventListener('click', () => handleNumpadKey(key.dataset.key));
  });
  document.querySelectorAll('.numpad-preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      AudioFX.tap();
      state.numpadValue = btn.dataset.val;
      document.getElementById('numpadDisplay').textContent = state.numpadValue;
    });
  });

  // Shift Expense / Deposit
  document.getElementById('btnRecordExpense').addEventListener('click', () => {
    AudioFX.tap();
    document.getElementById('inputExpenseAmount').value = '';
    document.getElementById('inputExpenseTitle').value = '';
    document.getElementById('modalExpense').classList.remove('hidden');
  });
  document.getElementById('btnConfirmExpense').addEventListener('click', async () => {
    const type = document.getElementById('inputExpenseType').value || 'expense';
    const amount = parseFloat(document.getElementById('inputExpenseAmount').value) || 0;
    const title = document.getElementById('inputExpenseTitle').value.trim();
    if (amount <= 0 || !title) {
      AudioFX.alert();
      alert('يرجى إدخال المبلغ والبيان');
      return;
    }
    await fetch(`${API_BASE}/api/shift/expense`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ title, amount, type })
    });
    AudioFX.success();
    closeModals();
    loadShiftDetails();
  });

  // Shift Close (Z-Report)
  document.getElementById('btnCloseShiftModal').addEventListener('click', () => {
    AudioFX.tap();
    const expected = document.getElementById('shiftViewExpectedCash').textContent;
    document.getElementById('zSystemCash').textContent = expected;
    document.getElementById('inputActualCash').value = '';
    document.getElementById('zDiffAmount').textContent = '0.00 ج.م';
    document.getElementById('modalCloseShift').classList.remove('hidden');
  });
  document.getElementById('inputActualCash').addEventListener('input', (e) => {
    const actual = parseFloat(e.target.value) || 0;
    const sys = parseFloat(document.getElementById('shiftViewExpectedCash').textContent) || 0;
    const diff = actual - sys;
    document.getElementById('zDiffAmount').textContent = `${diff >= 0 ? '+' : ''}${diff.toFixed(2)} ج.م`;
  });
  document.getElementById('btnConfirmCloseShift').addEventListener('click', async () => {
    const actual = parseFloat(document.getElementById('inputActualCash').value) || 0;
    const res = await fetch(`${API_BASE}/api/shift/close`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ closing_cash_actual: actual })
    }).then(r => r.json());

    if (res && res.status === 'success') {
      AudioFX.success();
      closeModals();
      renderZReportReceipt(res.shift);
      triggerPrintSafely('تقرير تقفيل الشيفت (Z-Report)', true);
      await loadShiftDetails();
    } else {
      AudioFX.alert();
      alert(res?.detail || 'تعذر إغلاق الشيفت');
    }
  });

  // Open New Shift Modal
  document.getElementById('btnOpenShiftModal').addEventListener('click', () => {
    AudioFX.tap();
    document.getElementById('openShiftNumber').value = state.nextShiftNumber || 8;
    document.getElementById('openShiftCashier').value = state.auth?.user?.full_name || 'كاشير الفرع';
    document.getElementById('openShiftBranch').value = state.branch?.name || state.settings?.branch_name || 'فرع بن لفازا';
    document.getElementById('modalOpenShift').classList.remove('hidden');
  });
  document.getElementById('btnConfirmOpenShift').addEventListener('click', async () => {
    const shift_number = parseInt(document.getElementById('openShiftNumber').value, 10) || 1;
    const cashier_name = document.getElementById('openShiftCashier').value.trim() || state.auth?.user?.full_name || 'كاشير الفرع';
    const opening_cash = parseFloat(document.getElementById('openShiftOpeningCash').value) || 0;

    const res = await fetch(`${API_BASE}/api/shift/open`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ shift_number, cashier_name, opening_cash })
    }).then(r => r.json());

    if (res && res.status === 'success') {
      AudioFX.success();
      closeModals();
      await loadShiftDetails();
      await refreshOperationalData();
    } else {
      AudioFX.alert();
      alert(res?.detail || 'تعذر فتح الشيفت');
    }
  });

  // Web Order Alert Actions (Zero Glitch Sequence!)
  document.getElementById('btnAcceptAndPrintWebOrder')?.addEventListener('click', async () => {
    if (!state.activeWebOrderAlert) return;
    const ord = state.activeWebOrderAlert;
    const chosenCourierId = document.getElementById('webAlertCourierSelect')?.value || null;
    stopWebOrderRingLoop();
    AudioFX.success();

    let acceptedOrder = ord;
    try {
      const res = await fetch(`${API_BASE}/api/web-orders/${ord.id}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courier_id: chosenCourierId })
      }).then(r => r.json());
      if (res && res.order) acceptedOrder = res.order;
    } catch (e) {}

    // Close Web Alert modal cleanly FIRST, clear active state, THEN open receipt & print
    document.getElementById('modalWebOrderAlert').classList.add('hidden');
    state.activeWebOrderAlert = null;

    renderThermalReceipt(acceptedOrder);
    triggerPrintSafely('فاتورة طلب الموقع الإلكتروني', true);

    await refreshOperationalData();
    if (state.activeTab === 'delivery-tracking') {
      loadDeliveryTrackingOrders();
    }
  });

  document.getElementById('btnRejectWebOrder')?.addEventListener('click', async () => {
    if (!state.activeWebOrderAlert) return;
    const ord = state.activeWebOrderAlert;
    if (!confirm(`هل أنت متأكد من رفض وإلغاء طلب الموقع ${ord.id}؟`)) return;
    stopWebOrderRingLoop();
    await fetch(`${API_BASE}/api/web-orders/${ord.id}/reject`, { method: 'POST' });
    document.getElementById('modalWebOrderAlert').classList.add('hidden');
    state.activeWebOrderAlert = null;
    await refreshOperationalData();
    if (state.activeTab === 'delivery-tracking') loadDeliveryTrackingOrders();
  });

  document.getElementById('btnPrintWebBarTicket')?.addEventListener('click', () => {
    if (!state.activeWebOrderAlert) return;
    stopWebOrderRingLoop();
    AudioFX.tap();
    renderBaristaTicket(state.activeWebOrderAlert);
    triggerPrintSafely('بون البار لطلب الموقع', true);
  });

  document.getElementById('btnDismissWebOrder')?.addEventListener('click', () => {
    stopWebOrderRingLoop();
    AudioFX.tap();
    document.getElementById('modalWebOrderAlert').classList.add('hidden');
  });

  document.getElementById('btnCloseWebAlert')?.addEventListener('click', () => {
    stopWebOrderRingLoop();
    AudioFX.tap();
    document.getElementById('modalWebOrderAlert').classList.add('hidden');
  });

  document.getElementById('webOrdersPill')?.addEventListener('click', () => {
    AudioFX.tap();
    if (state.activeWebOrderAlert) {
      handleIncomingWebOrder(state.activeWebOrderAlert, true);
    } else {
      switchTab('delivery-tracking');
    }
  });

  // Settings Save & Drivers Add & Test Sound/Print
  document.getElementById('btnSaveSettings').addEventListener('click', async () => {
    AudioFX.tap();
    const settings = {
      delivery_default_fee: document.getElementById('setDeliveryDefaultFee').value,
      vat_rate: document.getElementById('setVatRate').value,
      printer_type: document.getElementById('setPrinterType').value,
      auto_print: document.getElementById('setAutoPrint').value,
      cash_drawer: document.getElementById('setCashDrawer').value,
      auto_print_web_orders: document.getElementById('setAutoPrintWeb').value,
      sound_web_orders: document.getElementById('setSoundWeb').value,
      receipt_footer: document.getElementById('setReceiptFooter').value,
      web_sync_enabled: document.getElementById('setWebSyncEnabled').value,
      central_hub_url: document.getElementById('setCentralHubUrl').value.trim() || 'http://127.0.0.1:3000',
      hub_sync_key: document.getElementById('setHubSyncKey').value.trim()
    };
    const resp = await fetch(`${API_BASE}/api/settings`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(settings)
    });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      AudioFX.alert();
      alert(res?.detail || 'غير مصرح بتعديل الإعدادات');
      return;
    }
    AudioFX.success();
    state.settings = { ...state.settings, ...settings };
    applySettingsToUI();
    await refreshSyncStatus();
    alert(res.message || 'تم حفظ إعدادات التشغيل والربط بالمركز بنجاح ✓');
  });

  document.getElementById('btnTriggerManualSync')?.addEventListener('click', async () => {
    AudioFX.tap();
    await fetch(`${API_BASE}/api/sync/trigger`, { method: 'POST', headers: getAuthHeaders() });
    await refreshSyncStatus();
    await refreshOperationalData();
  });

  document.getElementById('btnTestLoudSound')?.addEventListener('click', () => {
    state.soundEnabled = true;
    document.getElementById('soundIcon').textContent = '🔊';
    AudioFX.webOrderChime();
  });

  document.getElementById('btnAddCourier')?.addEventListener('click', async () => {
    const name = document.getElementById('newCourierName').value.trim();
    const phone = document.getElementById('newCourierPhone').value.trim();
    if (!name || !phone) {
      AudioFX.alert();
      alert('يرجى كتابة اسم الطيار ورقم الموبايل');
      return;
    }
    const res = await fetch(`${API_BASE}/api/couriers`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name, phone })
    }).then(r => r.json());

    if (res && res.status === 'success') {
      AudioFX.success();
      document.getElementById('newCourierName').value = '';
      document.getElementById('newCourierPhone').value = '';
      await refreshOperationalData();
    } else {
      AudioFX.alert();
      alert(res?.detail || 'فشل إضافة الطيار');
    }
  });

  document.getElementById('btnTestPrint').addEventListener('click', () => {
    AudioFX.tap();
    const sampleCourier = state.couriers[0] || { name: 'محمود كمال (طيار 1)', phone: '01023456781' };
    renderThermalReceipt({
      id: 'LAV-TEST-0001',
      check_number: 999,
      order_type: 'delivery',
      cashier_name: state.auth?.user?.full_name || (state.shift ? state.shift.cashier_name : 'كاشير'),
      branch_name: state.branch?.name || state.settings?.branch_name || 'فرع بن لفازا',
      customer_name: 'أحمد محمود (تجربة)',
      customer_phone: '01012345678',
      customer_address: state.branch?.address || 'الفيوم',
      courier_name: sampleCourier.name,
      courier_phone: sampleCourier.phone,
      created_at: new Date().toISOString(),
      items: [
        { product_name: 'اسبريسو ايطالي دبل', quantity: 1, unit_price: 35, subtotal: 35 },
        { product_name: 'بن كولومبي فاخر', quantity: 1, unit_price: 240, subtotal: 240, weight_label: 'ربع كيلو (250g)', grind: 'طحن تركي' }
      ],
      subtotal: 275,
      discount: 0,
      delivery_fee: 15,
      grand_total: 290,
      paid_cash: 300,
      change_due: 10,
      payment_method: 'cash'
    });
    triggerPrintSafely('معاينة بون التجربة الحراري', false);
  });

  // History Refresh & Search
  document.getElementById('btnRefreshHistory').addEventListener('click', loadHistoryOrders);
  document.getElementById('historyFilterType').addEventListener('change', loadHistoryOrders);
  document.getElementById('historySearchInput')?.addEventListener('input', loadHistoryOrders);
}

// ================= AUTHENTICATION, RBAC, STAFF & AUDIT LOGS =================
let pendingManagerPinResolver = null;

async function bootAuthenticatedPos() {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  await loadQuickUsers();

  if (token) {
    try {
      const resp = await fetch(`${API_BASE}/api/auth/me`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.user) {
          state.auth.user = data.user;
          state.auth.token = token;
          if (data.branch) state.branch = data.branch;
          if (data.company) state.company = data.company;
          hidePosLoginOverlay();
          applyRolePermissions();
          await loadInitialData();
          return;
        }
      }
    } catch (e) {}
  }
  showPosLoginOverlay();
}

function showPosLoginOverlay() {
  const overlay = document.getElementById('posLoginOverlay');
  if (overlay) overlay.classList.remove('hidden');
  loadQuickUsers();
  setTimeout(() => document.getElementById('loginSecretInput')?.focus(), 100);
}

function hidePosLoginOverlay() {
  const overlay = document.getElementById('posLoginOverlay');
  if (overlay) overlay.classList.add('hidden');
  const errEl = document.getElementById('loginErrorMsg');
  if (errEl) errEl.classList.add('hidden');
  const secInput = document.getElementById('loginSecretInput');
  if (secInput) secInput.value = '';
}

async function loadQuickUsers() {
  try {
    const res = await fetch(`${API_BASE}/api/auth/quick-users`).then(r => r.json());
    if (res.branch) state.branch = res.branch;
    if (res.company) state.company = res.company;
    applySettingsToUI();

    const container = document.getElementById('loginQuickUsers');
    if (!container) return;
    const users = res.users || [];
    if (!users.length) {
      container.innerHTML = `<div class="text-muted">لا توجد حسابات نشطة مسجلة</div>`;
      return;
    }

    container.innerHTML = users.map((u, idx) => `
      <button type="button" class="quick-user-card ${idx === 0 ? 'selected' : ''}" data-username="${u.username}" data-fullname="${u.full_name}" data-role="${u.role}">
        <span class="quick-user-name">${u.full_name}</span>
        <span class="quick-user-meta">
          <span class="role-badge-pill role-${u.role}">${ROLE_LABELS[u.role] || u.role}</span>
          <span dir="ltr">@${u.username}</span>
        </span>
      </button>
    `).join('');

    const selectCard = (btn) => {
      container.querySelectorAll('.quick-user-card').forEach(c => c.classList.remove('selected'));
      btn.classList.add('selected');
      const unameInput = document.getElementById('loginUsernameInput');
      if (unameInput) unameInput.value = btn.dataset.username || '';
      const label = document.getElementById('loginSelectedUserLabel');
      if (label) label.textContent = `دخول الحساب: ${btn.dataset.fullname || btn.dataset.username}`;
      document.getElementById('loginSecretInput')?.focus();
    };

    container.querySelectorAll('.quick-user-card').forEach(btn => {
      btn.addEventListener('click', () => {
        AudioFX.tap();
        selectCard(btn);
      });
    });

    const firstCard = container.querySelector('.quick-user-card');
    if (firstCard && !document.getElementById('loginUsernameInput')?.value) {
      selectCard(firstCard);
    }
  } catch (e) {}
}

async function submitPosLogin() {
  const username = (document.getElementById('loginUsernameInput')?.value || '').trim();
  const password = (document.getElementById('loginSecretInput')?.value || '').trim();
  const errEl = document.getElementById('loginErrorMsg');

  if (!username || !password) {
    if (errEl) {
      errEl.textContent = 'يرجى اختيار الحساب وإدخال كلمة المرور أو رمز الدخول السريع PIN.';
      errEl.classList.remove('hidden');
    }
    return;
  }

  try {
    const resp = await fetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.token) {
      AudioFX.alert();
      if (errEl) {
        errEl.textContent = data.detail || 'بيانات الدخول غير صحيحة';
        errEl.classList.remove('hidden');
      }
      return;
    }

    localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
    state.auth.token = data.token;
    state.auth.user = data.user;
    if (data.branch) state.branch = data.branch;
    if (data.company) state.company = data.company;
    AudioFX.success();
    hidePosLoginOverlay();
    applyRolePermissions();
    await loadInitialData();
  } catch (e) {
    if (errEl) {
      errEl.textContent = 'تعذر الاتصال بسيرفر الفرع';
      errEl.classList.remove('hidden');
    }
  }
}

async function lockPosScreen() {
  AudioFX.tap();
  try {
    await fetch(`${API_BASE}/api/auth/logout`, {
      method: 'POST',
      headers: getAuthHeaders()
    });
  } catch (e) {}
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  state.auth.token = '';
  state.auth.user = null;
  if (state.activeTab === 'settings') switchTab('takeaway');
  showPosLoginOverlay();
}

function applyRolePermissions() {
  const u = state.auth.user;
  const role = u?.role || 'cashier';
  const isMgr = ['owner', 'manager', 'supervisor'].includes(role);

  const nameEl = document.getElementById('headerCashierName');
  if (nameEl) nameEl.textContent = u?.full_name || 'كاشير';

  const roleEl = document.getElementById('headerUserRole');
  if (roleEl) {
    roleEl.textContent = ROLE_LABELS[role] || role;
    roleEl.className = `role-badge-pill role-${role}`;
  }

  const auditBtn = document.getElementById('btnOpenAuditModal');
  if (auditBtn) auditBtn.classList.toggle('hidden', !isMgr);

  const settingsTab = document.querySelector('.nav-tab[data-tab="settings"]');
  if (settingsTab) settingsTab.classList.toggle('rbac-hidden', !isMgr);

  const staffCard = document.getElementById('staffManageCard');
  if (staffCard) staffCard.classList.toggle('rbac-hidden', !isMgr);
}

function requestManagerPin(reasonText) {
  return new Promise((resolve) => {
    pendingManagerPinResolver = resolve;
    const modal = document.getElementById('modalManagerPin');
    const reasonEl = document.getElementById('managerPinReason');
    const inputEl = document.getElementById('inputManagerPin');
    const errEl = document.getElementById('managerPinError');
    if (reasonEl) reasonEl.textContent = reasonText || 'يتطلب هذا الإجراء تفويض المدير أو المشرف.';
    if (errEl) errEl.classList.add('hidden');
    if (inputEl) inputEl.value = '';
    if (modal) {
      modal.classList.remove('hidden');
      setTimeout(() => inputEl?.focus(), 80);
    } else {
      resolve(null);
    }
  });
}

function resolveManagerPinModal(result) {
  const modal = document.getElementById('modalManagerPin');
  if (modal) modal.classList.add('hidden');
  if (pendingManagerPinResolver) {
    const fn = pendingManagerPinResolver;
    pendingManagerPinResolver = null;
    fn(result);
  }
}

async function loadStaffUsers() {
  const listEl = document.getElementById('staffManageList');
  if (!listEl) return;
  try {
    const resp = await fetch(`${API_BASE}/api/users`, { headers: getAuthHeaders() });
    if (!resp.ok) {
      listEl.innerHTML = `<div class="text-muted">غير مصرح بعرض قائمة الطاقم</div>`;
      return;
    }
    const res = await resp.json();
    const users = res.users || [];
    listEl.innerHTML = users.filter(u => u.is_active !== 0).map(u => `
      <div class="staff-item-row">
        <div class="staff-item-info">
          <strong>${u.full_name} <span class="role-badge-pill role-${u.role}">${ROLE_LABELS[u.role] || u.role}</span></strong>
          <small dir="ltr">@${u.username} • ${u.id}</small>
        </div>
        ${['usr-owner', 'usr-mgr'].includes(u.id)
          ? '<span class="text-muted" style="font-size:0.75rem;">حساب أساسي</span>'
          : `<button type="button" class="disp-btn" style="color:var(--color-danger);" onclick="removeStaffUser('${u.id}')">تعطيل</button>`}
      </div>
    `).join('');
  } catch (e) {}
}

window.removeStaffUser = async function(userId) {
  if (!confirm('هل تريد تعطيل هذا الحساب ومنعه من الدخول؟')) return;
  const resp = await fetch(`${API_BASE}/api/users/${userId}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  });
  if (resp.ok) {
    AudioFX.tap();
    loadStaffUsers();
    loadQuickUsers();
  }
};

async function openAuditLogsModal() {
  const modal = document.getElementById('modalAuditLogs');
  const listEl = document.getElementById('auditLogsList');
  if (modal) modal.classList.remove('hidden');
  if (!listEl) return;
  listEl.innerHTML = `<div class="text-muted">جاري تحميل سجل الرقابة...</div>`;
  try {
    const resp = await fetch(`${API_BASE}/api/audit-logs`, { headers: getAuthHeaders() });
    if (!resp.ok) {
      listEl.innerHTML = `<div class="login-error-msg">هذه الصفحة متاحة فقط للمدير أو مشرف الفرع</div>`;
      return;
    }
    const data = await resp.json();
    const logs = data.logs || [];
    if (!logs.length) {
      listEl.innerHTML = `<div class="text-muted">لا توجد أحداث مسجلة بعد</div>`;
      return;
    }
    listEl.innerHTML = logs.map(l => `
      <div class="audit-log-row ${l.severity === 'warning' ? 'sev-warning' : ''}">
        <div class="audit-log-main">
          <strong>${l.action} • ${l.actor_name} (${ROLE_LABELS[l.actor_role] || l.actor_role})</strong>
          <span>${l.details || ''}</span>
        </div>
        <div class="audit-log-meta" dir="ltr">${l.created_at || ''}</div>
      </div>
    `).join('');
  } catch (e) {
    listEl.innerHTML = `<div class="login-error-msg">تعذر تحميل السجل</div>`;
  }
}

function initPosAuthSystem() {
  document.getElementById('btnSubmitPosLogin')?.addEventListener('click', submitPosLogin);
  document.getElementById('loginSecretInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitPosLogin();
  });

  document.getElementById('loginPinPad')?.addEventListener('click', (e) => {
    const keyBtn = e.target.closest('.pin-key');
    if (!keyBtn) return;
    AudioFX.tap();
    const input = document.getElementById('loginSecretInput');
    if (!input) return;
    const val = keyBtn.dataset.pin;
    if (val === 'clear') input.value = '';
    else if (val === 'back') input.value = input.value.slice(0, -1);
    else input.value += val;
    input.focus();
  });

  document.getElementById('btnLockPos')?.addEventListener('click', lockPosScreen);
  document.getElementById('btnOpenAuditModal')?.addEventListener('click', openAuditLogsModal);
  document.getElementById('btnCloseAuditLogs')?.addEventListener('click', () => document.getElementById('modalAuditLogs')?.classList.add('hidden'));
  document.getElementById('btnRefreshAuditLogs')?.addEventListener('click', openAuditLogsModal);

  // Manager PIN modal controls
  document.getElementById('btnCloseManagerPin')?.addEventListener('click', () => resolveManagerPinModal(null));
  document.getElementById('btnCancelManagerPin')?.addEventListener('click', () => resolveManagerPinModal(null));
  document.getElementById('btnConfirmManagerPin')?.addEventListener('click', async () => {
    const pin = (document.getElementById('inputManagerPin')?.value || '').trim();
    const errEl = document.getElementById('managerPinError');
    if (!pin) return;
    const resp = await fetch(`${API_BASE}/api/auth/verify-manager-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      AudioFX.alert();
      if (errEl) {
        errEl.textContent = data.detail || 'رمز غير صحيح';
        errEl.classList.remove('hidden');
      }
      return;
    }
    AudioFX.success();
    resolveManagerPinModal({ pin, authorizer: data.authorizer, role: data.role });
  });

  // Staff creation in settings
  document.getElementById('btnAddStaff')?.addEventListener('click', async () => {
    const full_name = (document.getElementById('newStaffFullName')?.value || '').trim();
    const username = (document.getElementById('newStaffUsername')?.value || '').trim();
    const role = document.getElementById('newStaffRole')?.value || 'cashier';
    const password = (document.getElementById('newStaffPassword')?.value || '').trim();
    const pin = (document.getElementById('newStaffPin')?.value || '').trim();
    if (!full_name || !username || password.length < 4) {
      AudioFX.alert();
      alert('يرجى إدخال الاسم واسم المستخدم وكلمة مرور لا تقل عن 4 أحرف/أرقام');
      return;
    }
    const resp = await fetch(`${API_BASE}/api/users`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ full_name, username, role, password, pin: pin || password })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      AudioFX.alert();
      alert(data.detail || 'تعذر إضافة الموظف');
      return;
    }
    AudioFX.success();
    document.getElementById('newStaffFullName').value = '';
    document.getElementById('newStaffUsername').value = '';
    document.getElementById('newStaffPassword').value = '';
    document.getElementById('newStaffPin').value = '';
    await loadStaffUsers();
    await loadQuickUsers();
    alert(data.message || 'تم إضافة الموظف بنجاح ✓');
  });
}
