/**
 * Bon Lavazza - Executive Multi-Branch Central Hub Client Engine
 * Real-Time Monitoring for All 4 Fayoum Branches (Money IN/OUT, Orders, Shifts, Audits & Staff)
 */

const STATE = {
  token: localStorage.getItem('lavazza_admin_token') || null,
  user: JSON.parse(localStorage.getItem('lavazza_admin_user') || 'null'),
  branchId: 'all',
  date: 'today',
  fromDate: '',
  toDate: '',
  filterStatus: 'all',
  filterSource: 'all',
  filterDirection: 'all',
  filterCashCategory: 'all',
  searchQuery: '',
  cashSearch: '',
  activeTab: 'cashflow',
  soundEnabled: true,
  overview: null,
  ordersCache: new Map(),
  sseSource: null,
  refreshTimer: null,
  lastWebPendingCount: null
};

const DOM = {};

function initAdmin() {
  cacheDOM();
  attachEvents();

  if (!STATE.token) {
    showLoginModal();
  } else {
    verifyAndEnter();
  }
}

function cacheDOM() {
  DOM.loginModal = document.getElementById('loginModal');
  DOM.loginForm = document.getElementById('loginForm');
  DOM.adminUsernameInput = document.getElementById('adminUsernameInput');
  DOM.adminPasswordInput = document.getElementById('adminPasswordInput');
  DOM.loginErrorMsg = document.getElementById('loginErrorMsg');
  DOM.btnToggleLoginPass = document.getElementById('btnToggleLoginPass');

  DOM.activeUserName = document.getElementById('activeUserName');
  DOM.activeUserRoleIcon = document.getElementById('activeUserRoleIcon');
  DOM.liveStreamPill = document.getElementById('liveStreamPill');
  DOM.liveStreamText = document.getElementById('liveStreamText');

  DOM.globalBranchFilter = document.getElementById('globalBranchFilter');
  DOM.fromDateFilter = document.getElementById('fromDateFilter');
  DOM.toDateFilter = document.getElementById('toDateFilter');
  DOM.lastSyncMeta = document.getElementById('lastSyncMeta');

  DOM.kpiTotalIn = document.getElementById('kpiTotalIn');
  DOM.kpiTotalOut = document.getElementById('kpiTotalOut');
  DOM.kpiNetBalance = document.getElementById('kpiNetBalance');
  DOM.kpiNetSub = document.getElementById('kpiNetSub');
  DOM.kpiTotalDrawerCash = document.getElementById('kpiTotalDrawerCash');
  DOM.kpiOnlineBranches = document.getElementById('kpiOnlineBranches');
  DOM.kpiSalesSub = document.getElementById('kpiSalesSub');
  DOM.kpiOutSub = document.getElementById('kpiOutSub');
  DOM.kpiOnlineBranchesSub = document.getElementById('kpiOnlineBranchesSub');

  DOM.branchComparisonChart = document.getElementById('branchComparisonChart');
  DOM.dailyCashflowChart = document.getElementById('dailyCashflowChart');
  DOM.branchesFleetGrid = document.getElementById('branchesFleetGrid');
  DOM.ordersTableBody = document.getElementById('ordersTableBody');
  DOM.cashflowTableBody = document.getElementById('cashflowTableBody');
  DOM.cashLedgerCount = document.getElementById('cashLedgerCount');
  DOM.shiftsTableBody = document.getElementById('shiftsTableBody');
  DOM.topProductsContainer = document.getElementById('topProductsContainer');
  DOM.auditTableBody = document.getElementById('auditTableBody');
  DOM.usersTableBody = document.getElementById('usersTableBody');

  DOM.filterStatus = document.getElementById('filterStatus');
  DOM.filterSource = document.getElementById('filterSource');
  DOM.filterCashDirection = document.getElementById('filterCashDirection');
  DOM.filterCashCategory = document.getElementById('filterCashCategory');
  DOM.searchInput = document.getElementById('searchInput');
  DOM.cashSearchInput = document.getElementById('cashSearchInput');
  DOM.refreshBtn = document.getElementById('refreshBtn');
  DOM.soundToggleBtn = document.getElementById('soundToggleBtn');
  DOM.logoutBtn = document.getElementById('logoutBtn');
  DOM.btnExportCashflow = document.getElementById('btnExportCashflow');
  DOM.btnOpenManualCashflow = document.getElementById('btnOpenManualCashflow');
  DOM.btnRemoteAccess = document.getElementById('btnRemoteAccess');
  DOM.btnPrintFinanceReport = document.getElementById('btnPrintFinanceReport');
  DOM.manualCashflowForm = document.getElementById('manualCashflowForm');
  DOM.createUserForm = document.getElementById('createUserForm');
  DOM.printTicketSection = document.getElementById('printTicketSection');
}

function switchHubTab(tab) {
  if (!tab) return;
  STATE.activeTab = tab;
  document.querySelectorAll('.hub-tab').forEach(b => b.classList.toggle('active', b.dataset.hubtab === tab));
  document.querySelectorAll('.m-nav-btn[data-hubtab]').forEach(b => b.classList.toggle('active', b.dataset.hubtab === tab));
  document.querySelectorAll('.hub-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${tab}`));
  if (tab === 'users') loadUsersList();
}

function attachEvents() {
  DOM.loginForm?.addEventListener('submit', handleLogin);
  DOM.btnToggleLoginPass?.addEventListener('click', () => {
    if (!DOM.adminPasswordInput) return;
    DOM.adminPasswordInput.type = DOM.adminPasswordInput.type === 'password' ? 'text' : 'password';
  });

  DOM.globalBranchFilter?.addEventListener('change', () => {
    STATE.branchId = DOM.globalBranchFilter.value;
    loadDashboard();
  });

  document.querySelectorAll('#periodPillsGroup .period-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#periodPillsGroup .period-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      STATE.date = pill.dataset.period || 'today';
      STATE.fromDate = '';
      STATE.toDate = '';
      if (DOM.fromDateFilter) DOM.fromDateFilter.value = '';
      if (DOM.toDateFilter) DOM.toDateFilter.value = '';
      loadDashboard();
    });
  });

  const onRangeChange = () => {
    STATE.fromDate = DOM.fromDateFilter?.value || '';
    STATE.toDate = DOM.toDateFilter?.value || '';
    if (STATE.fromDate || STATE.toDate) {
      document.querySelectorAll('#periodPillsGroup .period-pill').forEach(p => p.classList.remove('active'));
    }
    loadDashboard();
  };
  DOM.fromDateFilter?.addEventListener('change', onRangeChange);
  DOM.toDateFilter?.addEventListener('change', onRangeChange);

  DOM.filterStatus?.addEventListener('change', () => {
    STATE.filterStatus = DOM.filterStatus.value;
    renderOrdersTable();
  });

  DOM.filterSource?.addEventListener('change', () => {
    STATE.filterSource = DOM.filterSource.value;
    renderOrdersTable();
  });

  DOM.filterCashDirection?.addEventListener('change', () => {
    STATE.filterDirection = DOM.filterCashDirection.value;
    loadDashboard();
  });

  DOM.filterCashCategory?.addEventListener('change', () => {
    STATE.filterCashCategory = DOM.filterCashCategory.value;
    renderCashflowTable();
  });

  DOM.searchInput?.addEventListener('input', () => {
    STATE.searchQuery = DOM.searchInput.value.trim().toLowerCase();
    renderOrdersTable();
  });

  DOM.cashSearchInput?.addEventListener('input', () => {
    STATE.cashSearch = DOM.cashSearchInput.value.trim().toLowerCase();
    renderCashflowTable();
  });

  document.querySelectorAll('.hub-tab').forEach(btn => {
    btn.addEventListener('click', () => switchHubTab(btn.dataset.hubtab));
  });
  document.querySelectorAll('.m-nav-btn[data-hubtab]').forEach(btn => {
    btn.addEventListener('click', () => switchHubTab(btn.dataset.hubtab));
  });

  DOM.refreshBtn?.addEventListener('click', loadDashboard);
  DOM.soundToggleBtn?.addEventListener('click', () => {
    STATE.soundEnabled = !STATE.soundEnabled;
    DOM.soundToggleBtn.textContent = STATE.soundEnabled ? '🔔' : '🔕';
  });
  DOM.logoutBtn?.addEventListener('click', handleLogout);

  DOM.btnExportCashflow?.addEventListener('click', () => {
    if (!STATE.token) return;
    const qs = new URLSearchParams({
      branchId: STATE.branchId,
      date: STATE.date,
      fromDate: STATE.fromDate,
      toDate: STATE.toDate,
      direction: STATE.filterDirection,
      admin_token: STATE.token
    });
    window.open(`/api/hub/ledger/export?${qs.toString()}`, '_blank');
  });

  DOM.btnOpenManualCashflow?.addEventListener('click', () => {
    const modal = document.getElementById('manualCashflowModal');
    if (modal) modal.style.display = 'flex';
  });
  DOM.manualCashflowForm?.addEventListener('submit', handleManualCashflowSubmit);
  DOM.btnRemoteAccess?.addEventListener('click', openRemoteAccessModal);
  document.getElementById('mobileBtnRemote')?.addEventListener('click', openRemoteAccessModal);
  DOM.btnPrintFinanceReport?.addEventListener('click', printFinancialSummaryReport);

  DOM.createUserForm?.addEventListener('submit', handleCreateUser);
}

async function adminFetch(endpoint, options = {}) {
  const token = STATE.token;
  const headers = Object.assign({
    'Accept': 'application/json',
    'Content-Type': 'application/json'
  }, options.headers || {});
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const cleanEndpoint = endpoint.replace(/^\//, '');
  const sep = cleanEndpoint.includes('?') ? '&' : '?';
  const tokenParam = token ? `${sep}admin_token=${encodeURIComponent(token)}` : '';
  const candidateUrls = [`/${cleanEndpoint}${tokenParam}`];

  if (cleanEndpoint.startsWith('api/admin/')) {
    const sub = cleanEndpoint.replace('api/admin/', '');
    const action = sub.split('?')[0].split('/')[0];
    const query = sub.includes('?') ? '&' + sub.split('?')[1] : '';
    candidateUrls.push(`/api/admin.php?action=${action}${query}${token ? '&admin_token=' + encodeURIComponent(token) : ''}`);
  }

  let lastRes = null;
  for (const u of candidateUrls) {
    try {
      const res = await fetch(u, { ...options, headers });
      if (res.ok || res.status === 401 || res.status === 403 || res.status === 400) {
        return res;
      }
      lastRes = res;
    } catch (_) {}
  }
  return lastRes || new Response(JSON.stringify({ success: false, error: 'تعذر الاتصال بالخادم المركزي' }), { status: 500 });
}

async function verifyAndEnter() {
  try {
    const res = await adminFetch('api/auth/me');
    if (res.status === 401) {
      handleLogout();
      return;
    }
    const data = await res.json();
    if (data && data.success && data.user) {
      STATE.user = data.user;
      localStorage.setItem('lavazza_admin_user', JSON.stringify(data.user));
    }
  } catch (_) {}
  applyUserToHeader();
  hideLoginModal();
  await loadDashboard();
  connectRealTimeStream();
  startAutoRefresh();
}

function applyUserToHeader() {
  const u = STATE.user || { name: 'المدير العام', role: 'owner', branches: ['*'] };
  const roleIcons = { owner: '👑', manager: '🛡️', supervisor: '👔', cashier: '💻' };
  const roleLabels = { owner: 'المالك / المدير العام', manager: 'مدير التشغيل', supervisor: 'مشرف فرع', cashier: 'كاشير' };
  if (DOM.activeUserName) DOM.activeUserName.textContent = `${u.name || u.fullName || 'مدير'} (${roleLabels[u.role] || u.role})`;
  if (DOM.activeUserRoleIcon) DOM.activeUserRoleIcon.textContent = roleIcons[u.role] || '👤';

  const isManager = ['owner', 'manager'].includes(u.role);
  document.getElementById('hubTabUsers')?.classList.toggle('hidden', !isManager);
  if (DOM.btnOpenManualCashflow) DOM.btnOpenManualCashflow.style.display = isManager ? 'inline-flex' : 'none';
  if (Array.isArray(u.branches) && !u.branches.includes('*') && DOM.globalBranchFilter) {
    STATE.branchId = u.branches[0];
    DOM.globalBranchFilter.value = STATE.branchId;
    DOM.globalBranchFilter.disabled = true;
  } else if (DOM.globalBranchFilter) {
    DOM.globalBranchFilter.disabled = false;
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const username = (DOM.adminUsernameInput?.value || 'admin').trim();
  const password = (DOM.adminPasswordInput?.value || '').trim();
  if (!password) return;
  if (DOM.loginErrorMsg) DOM.loginErrorMsg.style.display = 'none';

  try {
    let res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    }).catch(() => null);

    if (!res || res.status === 404) {
      res = await adminFetch('api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password })
      });
    }

    const data = await res.json();
    if (data.success && data.token) {
      STATE.token = data.token;
      STATE.user = data.user || { name: 'المدير العام', role: 'owner', branches: ['*'] };
      localStorage.setItem('lavazza_admin_token', data.token);
      localStorage.setItem('lavazza_admin_user', JSON.stringify(STATE.user));
      applyUserToHeader();
      hideLoginModal();
      await loadDashboard();
      connectRealTimeStream();
      startAutoRefresh();
    } else {
      if (DOM.loginErrorMsg) {
        DOM.loginErrorMsg.textContent = data.error || 'بيانات الدخول غير صحيحة';
        DOM.loginErrorMsg.style.display = 'block';
      }
    }
  } catch (err) {
    if (DOM.loginErrorMsg) {
      DOM.loginErrorMsg.textContent = 'تعذر الاتصال بالسيرفر المركزي';
      DOM.loginErrorMsg.style.display = 'block';
    }
  }
}

function handleLogout() {
  STATE.token = null;
  STATE.user = null;
  localStorage.removeItem('lavazza_admin_token');
  localStorage.removeItem('lavazza_admin_user');
  stopAutoRefresh();
  if (STATE.sseSource) {
    STATE.sseSource.close();
    STATE.sseSource = null;
  }
  showLoginModal();
}

function showLoginModal() {
  if (DOM.loginModal) DOM.loginModal.style.display = 'flex';
}
function hideLoginModal() {
  if (DOM.loginModal) DOM.loginModal.style.display = 'none';
}

function connectRealTimeStream() {
  if (!STATE.token) return;
  if (STATE.sseSource) {
    STATE.sseSource.close();
    STATE.sseSource = null;
  }
  try {
    const sseUrl = `/api/hub/stream?branchId=all&admin_token=${encodeURIComponent(STATE.token)}`;
    const es = new EventSource(sseUrl);
    STATE.sseSource = es;

    es.addEventListener('connected', () => {
      DOM.liveStreamPill?.classList.remove('offline');
      if (DOM.liveStreamText) DOM.liveStreamText.textContent = 'بث مباشر لحظي ⚡';
    });

    es.addEventListener('new_web_order', () => {
      if (STATE.soundEnabled) playOrderChime();
      loadDashboard();
    });

    es.addEventListener('web_order_updated', () => loadDashboard());
    es.addEventListener('branch_sync', () => loadDashboard());
    es.addEventListener('branch_heartbeat', () => loadDashboard());

    es.onerror = () => {
      DOM.liveStreamPill?.classList.add('offline');
      if (DOM.liveStreamText) DOM.liveStreamText.textContent = 'إعادة ربط البث...';
    };
  } catch (_) {}
}

async function loadDashboard() {
  try {
    const params = new URLSearchParams();
    params.set('branchId', STATE.branchId);
    params.set('date', STATE.date);
    if (STATE.fromDate) params.set('fromDate', STATE.fromDate);
    if (STATE.toDate) params.set('toDate', STATE.toDate);
    params.set('direction', STATE.filterDirection);

    const res = await adminFetch(`api/hub/overview?${params.toString()}`);
    if (res.status === 401) return handleLogout();

    const data = await res.json();
    if (!data || !data.success) return;

    STATE.overview = data;

    // Alert if web pending count grew
    const newPending = data.summary?.webPendingCount || 0;
    if (STATE.lastWebPendingCount !== null && newPending > STATE.lastWebPendingCount && STATE.soundEnabled) {
      playOrderChime();
    }
    STATE.lastWebPendingCount = newPending;

    populateBranchFilter(data.branches || []);
    renderSummaryKPIs(data.summary || {});
    renderFinanceCharts(data);
    renderBranchesFleet(data.branches || []);
    renderOrdersTable();
    renderCashflowTable();
    renderShiftsTable();
    renderTopProducts();
    renderAuditLogs();

    if (DOM.lastSyncMeta) {
      DOM.lastSyncMeta.textContent = `⚡ آخر مزامنة مركزية: ${new Date().toLocaleTimeString('ar-EG')}`;
    }
  } catch (err) {
    console.error('[Hub Dashboard Load Error]', err);
  }
}

function populateBranchFilter(branches) {
  if (!DOM.globalBranchFilter) return;
  const current = STATE.branchId;
  const opts = [`<option value="all">جميع فروع الفيوم (${branches.length} + الإدارة)</option>`]
    .concat(branches.map(b => `<option value="${b.id}">${b.num}. ${b.name}</option>`))
    .concat([`<option value="central">🏛️ الإدارة المركزية فقط</option>`]);
  DOM.globalBranchFilter.innerHTML = opts.join('');
  DOM.globalBranchFilter.value = current;
}

function renderSummaryKPIs(s) {
  const inCat = s.inByCategory || {};
  const outCat = s.outByCategory || {};
  if (DOM.kpiTotalIn) DOM.kpiTotalIn.textContent = `+${Number(s.totalIn || 0).toFixed(2)} ج.م`;
  if (DOM.kpiTotalOut) DOM.kpiTotalOut.textContent = `-${Number(s.totalOut || 0).toFixed(2)} ج.م`;
  if (DOM.kpiNetBalance) {
    const net = Number(s.netBalance || 0);
    DOM.kpiNetBalance.textContent = `${net >= 0 ? '+' : ''}${net.toFixed(2)} ج.م`;
    DOM.kpiNetBalance.className = `stat-value ${net >= 0 ? 'dir-in' : 'dir-out'}`;
  }
  if (DOM.kpiTotalDrawerCash) DOM.kpiTotalDrawerCash.textContent = `${Number(s.totalDrawerCash || 0).toFixed(2)} ج.م`;
  if (DOM.kpiOnlineBranches) DOM.kpiOnlineBranches.textContent = `${s.onlineBranchesCount || 0} / ${s.totalBranchesCount || 4} متصل الآن`;
  if (DOM.kpiSalesSub) {
    DOM.kpiSalesSub.textContent = `كاش: ${Number(inCat.sale_cash || 0).toFixed(0)} ج • فيزا: ${Number(inCat.sale_card || 0).toFixed(0)} ج • محفظة: ${Number(inCat.sale_wallet || 0).toFixed(0)} ج • عهد/إيداع: ${Number((inCat.opening_cash || 0) + (inCat.deposit || 0) + (inCat.central_in || 0)).toFixed(0)} ج`;
  }
  if (DOM.kpiOutSub) {
    const opsOut = Number((outCat.expense || 0) + (outCat.supplier_payment || 0) + (outCat.salary || 0) + (outCat.rent || 0) + (outCat.central_out || 0));
    DOM.kpiOutSub.textContent = `مصروفات/موردين: ${opsOut.toFixed(0)} ج • تسليم خزنة: ${Number(s.totalSafeDrops || outCat.safe_drop || 0).toFixed(0)} ج • مرتجعات: ${Number(s.totalRefunds || 0).toFixed(0)} ج`;
  }
  if (DOM.kpiNetSub) {
    const pct = s.totalIn > 0 ? Math.round(((s.totalIn - s.totalOut) / s.totalIn) * 100) : 0;
    DOM.kpiNetSub.textContent = `صافي التدفق المتاح (${pct}% من إجمالي الوارد)`;
  }
  if (DOM.kpiOnlineBranchesSub) {
    DOM.kpiOnlineBranchesSub.textContent = `${s.onlineBranchesCount || 0} / ${s.totalBranchesCount || 4} فرع متصل • ${s.webPendingCount || 0} ويب معلق • ${s.webDeliveringCount || 0} مع الطيار`;
  }
}

function renderFinanceCharts(data) {
  const branches = data.branches || [];
  if (DOM.branchComparisonChart) {
    const maxVal = Math.max(100, ...branches.flatMap(b => [b.moneyIn || 0, b.moneyOut || 0]));
    DOM.branchComparisonChart.innerHTML = branches.map(b => {
      const inPct = Math.min(100, Math.round(((b.moneyIn || 0) / maxVal) * 100));
      const outPct = Math.min(100, Math.round(((b.moneyOut || 0) / maxVal) * 100));
      const net = Number(b.netCashflow || 0);
      return `
        <div class="branch-bar-row" onclick="selectBranchCard('${b.id}')">
          <div class="branch-bar-top">
            <b>${b.num}. ${escapeHtml(b.shortName || b.name)}</b>
            <span class="${net >= 0 ? 'dir-in' : 'dir-out'}" style="font-weight:900;">الصافي: ${net >= 0 ? '+' : ''}${net.toFixed(0)} ج</span>
          </div>
          <div class="dual-bar-track">
            <div class="bar-line-wrap">
              <span class="bar-lbl">داخل</span>
              <div class="bar-track"><div class="bar-fill-in" style="width:${inPct}%"></div></div>
              <span class="bar-amt dir-in">+${Number(b.moneyIn || 0).toFixed(0)} ج</span>
            </div>
            <div class="bar-line-wrap">
              <span class="bar-lbl">خارج</span>
              <div class="bar-track"><div class="bar-fill-out" style="width:${outPct}%"></div></div>
              <span class="bar-amt dir-out">-${Number(b.moneyOut || 0).toFixed(0)} ج</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  if (DOM.dailyCashflowChart) {
    const series = data.dailySeries || [];
    const maxDay = Math.max(100, ...series.flatMap(d => [d.moneyIn || 0, d.moneyOut || 0]));
    DOM.dailyCashflowChart.innerHTML = series.map(d => {
      const inH = Math.max(4, Math.round(((d.moneyIn || 0) / maxDay) * 125));
      const outH = Math.max(4, Math.round(((d.moneyOut || 0) / maxDay) * 125));
      return `
        <div class="daily-col" title="${d.date}: وارد ${d.moneyIn} ج | منصرف ${d.moneyOut} ج | صافي ${d.net} ج">
          <div class="daily-col-val">${d.net >= 0 ? '+' : ''}${Math.round(d.net)}</div>
          <div class="daily-bars-pair">
            <div class="d-bar-in" style="height:${inH}px"></div>
            <div class="d-bar-out" style="height:${outH}px"></div>
          </div>
          <div class="daily-col-lbl">${escapeHtml(d.label)}</div>
        </div>
      `;
    }).join('');
  }
}

function renderBranchesFleet(branches) {
  if (!DOM.branchesFleetGrid) return;
  DOM.branchesFleetGrid.innerHTML = branches.map(b => {
    const selected = STATE.branchId === b.id ? 'selected' : '';
    const lastSeenStr = b.lastSeen ? new Date(b.lastSeen).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'لم يتصل بعد';
    return `
      <div class="branch-fleet-card ${selected}" onclick="selectBranchCard('${b.id}')">
        <div class="fleet-card-top">
          <div>
            <div class="fleet-branch-name">${b.num}. ${escapeHtml(b.name)}</div>
            <div class="fleet-branch-sub">📍 ${escapeHtml(b.location)} • منفذ ${b.desktopPort}</div>
          </div>
          <span class="fleet-status-badge ${b.online ? 'online' : 'offline'}">
            ${b.online ? '🟢 متصل الآن' : '⚪ غير متصل'}
          </span>
        </div>

        <div class="fleet-cashier-line">
          <span>👤 الكاشير: <b>${escapeHtml(b.activeCashier || '-')}</b> ${b.activeShiftNumber ? `(شيفت #${b.activeShiftNumber})` : ''}</span>
          <span>⏱️ ${lastSeenStr}</span>
        </div>

        <div class="fleet-metrics-row">
          <div class="fleet-metric">
            <span>الوارد (+)</span>
            <strong class="dir-in">${b.moneyIn.toFixed(0)} ج</strong>
          </div>
          <div class="fleet-metric">
            <span>المنصرف (-)</span>
            <strong class="dir-out">${b.moneyOut.toFixed(0)} ج</strong>
          </div>
          <div class="fleet-metric">
            <span>الرصيد بالدرج</span>
            <strong style="color: var(--gold-light);">${b.drawerExpectedCash.toFixed(0)} ج</strong>
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; font-size:11px; color:var(--text-dim); margin-top:8px;">
          <span>🧾 الفواتير: <b style="color:#fff;">${b.posOrdersCount}</b></span>
          <span>🌐 ويب بانتظار: <b style="color:${b.webPendingCount > 0 ? '#38bdf8' : '#aaa'};">${b.webPendingCount}</b></span>
        </div>
      </div>
    `;
  }).join('');
}

window.selectBranchCard = function(branchId) {
  STATE.branchId = (STATE.branchId === branchId) ? 'all' : branchId;
  if (DOM.globalBranchFilter) DOM.globalBranchFilter.value = STATE.branchId;
  loadDashboard();
};

function renderOrdersTable() {
  if (!DOM.ordersTableBody || !STATE.overview) return;
  let orders = STATE.overview.unifiedOrders || [];

  if (STATE.filterSource === 'web') {
    orders = orders.filter(o => o.source === 'web' || o.source === 'web_pos');
  } else if (STATE.filterSource === 'pos') {
    orders = orders.filter(o => o.source === 'pos');
  }

  if (STATE.filterStatus !== 'all') {
    orders = orders.filter(o => o.status === STATE.filterStatus);
  }

  if (STATE.searchQuery) {
    orders = orders.filter(o =>
      String(o.id).toLowerCase().includes(STATE.searchQuery) ||
      String(o.checkNumber || '').includes(STATE.searchQuery) ||
      String(o.customerName || '').toLowerCase().includes(STATE.searchQuery) ||
      String(o.customerPhone || '').includes(STATE.searchQuery)
    );
  }

  if (orders.length === 0) {
    DOM.ordersTableBody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; padding:36px; color:var(--text-muted);">
          لا توجد طلبات مطابقة للتصفية المختارة
        </td>
      </tr>
    `;
    return;
  }

  const branches = STATE.overview.branches || [];
  const isManager = ['owner', 'manager'].includes(STATE.user?.role);

  DOM.ordersTableBody.innerHTML = orders.map(o => {
    STATE.ordersCache.set(o.id, o.raw || o);
    const cleanPhone = String(o.customerPhone || '').replace(/[^0-9]/g, '');
    const isWeb = o.source === 'web' || o.source === 'web_pos';
    const srcBadge = isWeb
      ? `<span class="status-badge" style="background:rgba(56,189,248,0.16); color:#38bdf8; border:1px solid rgba(56,189,248,0.35);">🌐 طلب موقع</span>`
      : `<span class="status-badge badge-completed">🖥️ كاشير فرع</span>`;

    const typeLabels = { takeaway: 'تيك أواي', dine_in: 'صالة', delivery: 'دليفري', voucher: 'بون سريع', web_delivery: 'ويب دليفري' };
    const dateStr = o.createdAt ? new Date(o.createdAt).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }) : '';

    const itemsHtml = (o.items || []).slice(0, 6).map(it => {
      const name = it.product_name || it.name || 'صنف';
      const wLbl = it.weight_label || it.weightLabel || '';
      return `<div class="order-item-pill"><b>${escapeHtml(name)}</b> × ${it.quantity} ${wLbl ? `<small>(${escapeHtml(wLbl)})</small>` : ''}</div>`;
    }).join('');

    const statusBadgeMap = {
      pending: '⏳ مراجعة',
      pending_web: '🔔 بانتظار قبول الفرع',
      preparing: '☕ قيد التجهيز',
      ready: '📦 جاهز للطيار',
      delivering: '🛵 في الطريق',
      completed: '✅ مكتمل',
      cancelled: '❌ ملغي'
    };

    const statusControl = isWeb ? `
      <select class="select-status-inline" onchange="changeOrderStatus('${o.id}', this.value)">
        <option value="pending" ${o.status === 'pending' || o.status === 'pending_web' ? 'selected' : ''}>⏳ مراجعة</option>
        <option value="preparing" ${o.status === 'preparing' ? 'selected' : ''}>☕ قيد التحضير</option>
        <option value="ready" ${o.status === 'ready' ? 'selected' : ''}>📦 جاهز للطيار</option>
        <option value="delivering" ${o.status === 'delivering' ? 'selected' : ''}>🛵 مع الطيار</option>
        <option value="completed" ${o.status === 'completed' ? 'selected' : ''}>✅ تم التسليم</option>
        <option value="cancelled" ${o.status === 'cancelled' ? 'selected' : ''}>❌ ملغي</option>
      </select>
      ${o.courierName ? `<div style="font-size:11px; color:#67e8f9; margin-top:4px;">🛵 ${escapeHtml(o.courierName)}</div>` : ''}
    ` : `<span class="status-badge badge-${o.status === 'cancelled' ? 'cancelled' : (o.status === 'completed' ? 'completed' : 'preparing')}">${statusBadgeMap[o.status] || o.status}</span>${o.courierName ? `<div style="font-size:11px; color:#67e8f9; margin-top:4px;">🛵 ${escapeHtml(o.courierName)}</div>` : ''}`;

    const reassignHtml = (isWeb && isManager && o.status !== 'completed' && o.status !== 'cancelled') ? `
      <select class="select-status-inline" style="margin-top:6px; width:100%;" onchange="reassignOrderBranch('${o.id}', this.value)" title="تحويل توجيه الطلب لفرع آخر">
        <option value="">🔄 تحويل لفرع آخر...</option>
        ${branches.map(b => `<option value="${b.id}" ${b.id === o.branchId ? 'disabled' : ''}>${b.shortName}</option>`).join('')}
      </select>
    ` : '';

    return `
      <tr>
        <td>
          ${srcBadge}
          <div style="margin-top:4px;"><b style="color:var(--gold-primary); font-family:monospace;">${escapeHtml(o.id)}</b> ${o.checkNumber ? `<span>(#${o.checkNumber})</span>` : ''}</div>
          <div style="font-size:11px; color:var(--text-dim); margin-top:2px;">⏰ ${dateStr} • ${typeLabels[o.orderType] || o.orderType}</div>
        </td>
        <td>
          <b>${escapeHtml(o.customerName)}</b>
          ${o.customerPhone ? `<div style="font-size:12px; color:var(--info);" dir="ltr">${escapeHtml(o.customerPhone)}</div>` : ''}
          ${o.customerAddress ? `<div style="font-size:11px; color:var(--text-muted);">📍 ${escapeHtml(o.customerAddress)}</div>` : ''}
          <div style="font-size:11px; color:var(--text-dim);">👤 ${escapeHtml(o.cashierName || '-')}</div>
        </td>
        <td>
          <span style="font-weight:800; color:var(--gold-light);">🏛️ ${escapeHtml(o.branchName)}</span>
          ${reassignHtml}
        </td>
        <td><div class="order-items-list">${itemsHtml || '-'}</div></td>
        <td><b style="font-size:15px; color:var(--gold-primary);">${Number(o.grandTotal || 0).toFixed(2)} ج.م</b></td>
        <td>${statusControl}</td>
        <td>
          <div class="table-actions">
            ${cleanPhone ? `<a href="tel:${cleanPhone}" class="btn-action-icon" title="اتصال">📞</a>` : ''}
            ${cleanPhone ? `<a href="https://wa.me/2${cleanPhone}" target="_blank" class="btn-action-icon btn-action-wa" title="واتساب">💬</a>` : ''}
            <button class="btn-action-icon" onclick="printReceipt('${o.id}')" title="طباعة بون">🖨️</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

window.reassignOrderBranch = async function(orderId, newBranchId) {
  if (!newBranchId) return;
  try {
    const res = await adminFetch(`api/hub/orders/${encodeURIComponent(orderId)}/reassign`, {
      method: 'POST',
      body: JSON.stringify({ branchId: newBranchId })
    });
    const data = await res.json();
    if (data.success) {
      loadDashboard();
    } else {
      alert(data.error || 'تعذر تحويل الطلب');
    }
  } catch (_) {
    alert('خطأ في الاتصال بالخادم');
  }
};

window.changeOrderStatus = async function(orderId, newStatus) {
  try {
    const res = await adminFetch(`api/admin/orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus })
    });
    const data = await res.json();
    if (data.success) loadDashboard();
    else alert(data.error || 'فشل تحديث الحالة');
  } catch (_) {
    alert('تعذر الاتصال بالخادم');
  }
};

function renderCashflowTable() {
  if (!DOM.cashflowTableBody || !STATE.overview) return;
  let ledger = STATE.overview.ledger || [];
  if (STATE.filterCashCategory !== 'all') {
    ledger = ledger.filter(cf => cf.category === STATE.filterCashCategory);
  }
  if (STATE.cashSearch) {
    ledger = ledger.filter(cf =>
      String(cf.note || '').toLowerCase().includes(STATE.cashSearch) ||
      String(cf.cashierName || '').toLowerCase().includes(STATE.cashSearch) ||
      String(cf.referenceId || '').toLowerCase().includes(STATE.cashSearch) ||
      String(cf.branchName || '').toLowerCase().includes(STATE.cashSearch)
    );
  }
  if (DOM.cashLedgerCount) DOM.cashLedgerCount.textContent = `${ledger.length} عملية مالية مسجلة`;

  if (ledger.length === 0) {
    DOM.cashflowTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:32px; color:var(--text-muted);">لا توجد حركات مالية مسجلة في هذا النطاق</td></tr>`;
    return;
  }

  const catLabels = {
    sale_cash: '💵 مبيعات كاش',
    sale_card: '💳 مبيعات فيزا',
    sale_wallet: '📱 محفظة إلكترونية',
    opening_cash: '🔓 عهدة افتتاح',
    deposit: '💰 توريد / إيداع بالدرج',
    central_in: '🏦 وارد إداري للخزينة',
    expense: '💸 مصروف نثري',
    refund: '↩️ مرتجع / إلغاء فاتورة',
    safe_drop: '🏦 تسليم خزنة رئيسية',
    supplier_payment: '🚚 سداد مورد بن وخامات',
    salary: '👥 رواتب ومكافآت',
    rent: '🏢 إيجار وفواتير',
    central_out: '📤 منصرف إداري'
  };

  DOM.cashflowTableBody.innerHTML = ledger.map(cf => `
    <tr>
      <td>${new Date(cf.timestamp).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</td>
      <td><b>🏛️ ${escapeHtml(cf.branchName)}</b></td>
      <td>${cf.direction === 'in' ? '<span class="dir-in">🟢 وارد (+)</span>' : '<span class="dir-out">🔴 منصرف (-)</span>'}</td>
      <td>${catLabels[cf.category] || cf.category}</td>
      <td><strong class="${cf.direction === 'in' ? 'dir-in' : 'dir-out'}">${cf.direction === 'in' ? '+' : '-'}${Number(cf.amount).toFixed(2)} ج.م</strong></td>
      <td>${escapeHtml(cf.cashierName || '-')}<div style="font-size:11px; color:var(--text-dim); font-family:monospace;">${escapeHtml(cf.referenceId)}</div></td>
      <td>${escapeHtml(cf.note || '-')}</td>
    </tr>
  `).join('');
}

function renderShiftsTable() {
  if (!DOM.shiftsTableBody || !STATE.overview) return;
  const shifts = STATE.overview.shifts || [];
  if (shifts.length === 0) {
    DOM.shiftsTableBody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:32px; color:var(--text-muted);">لا توجد تقارير شيفتات مزامنة بعد</td></tr>`;
    return;
  }

  DOM.shiftsTableBody.innerHTML = shifts.map(s => {
    const diff = Number(s.cashDifference || 0);
    const diffColor = diff < 0 ? 'var(--danger)' : (diff > 0 ? 'var(--success)' : 'var(--text-muted)');
    return `
      <tr>
        <td><b>${escapeHtml(s.branchName)}</b><div style="font-size:11px; color:var(--gold-primary);">شيفت #${s.shiftNumber}</div></td>
        <td><b>${escapeHtml(s.cashierName)}</b><div style="font-size:11px; color:var(--text-dim);">${s.ordersCount || 0} فاتورة</div></td>
        <td>${Number(s.openingCash).toFixed(2)} ج</td>
        <td class="dir-in">+${Number(s.totalCash).toFixed(2)} ج</td>
        <td>${Number(s.totalCard).toFixed(2)} ج</td>
        <td class="dir-out">-${Number(s.totalExpenses).toFixed(2)} ج</td>
        <td><b style="color:var(--gold-light);">${Number(s.closingCashSystem || ((s.openingCash + s.totalCash) - s.totalExpenses)).toFixed(2)} ج</b></td>
        <td>
          ${s.status === 'closed' ? `
            <b>فعلي: ${Number(s.closingCashActual).toFixed(2)} ج</b>
            <div style="font-size:11px; font-weight:800; color:${diffColor};">الفارق: ${diff >= 0 ? '+' : ''}${diff.toFixed(2)} ج</div>
          ` : '<span style="color:var(--text-dim);">جاري العمل</span>'}
        </td>
        <td>${s.status === 'open' ? '<span class="status-badge badge-pending">🟢 مفتوح</span>' : '<span class="status-badge badge-completed">🔒 مقفول</span>'}</td>
      </tr>
    `;
  }).join('');
}

function renderTopProducts() {
  if (!DOM.topProductsContainer || !STATE.overview) return;
  const list = STATE.overview.topProducts || [];
  if (list.length === 0) {
    DOM.topProductsContainer.innerHTML = `<div style="color:var(--text-muted);">لا توجد مبيعات مسجلة في هذا التاريخ</div>`;
    return;
  }
  DOM.topProductsContainer.innerHTML = list.map((p, idx) => `
    <div class="top-prod-card">
      <div>
        <div style="font-size:13px; font-weight:800; color:#fff;">${idx + 1}. ${escapeHtml(p.name)}</div>
        <div style="font-size:11px; color:var(--text-muted);">الكمية المباعة: ×${p.qty}</div>
      </div>
      <strong style="color:var(--gold-primary); font-size:15px;">${Number(p.revenue).toFixed(0)} ج.م</strong>
    </div>
  `).join('');
}

function renderAuditLogs() {
  if (!DOM.auditTableBody || !STATE.overview) return;
  const logs = STATE.overview.auditLogs || [];
  if (logs.length === 0) {
    DOM.auditTableBody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:32px; color:var(--text-muted);">سجل الرقابة نظيف حالياً</td></tr>`;
    return;
  }
  DOM.auditTableBody.innerHTML = logs.map(l => `
    <tr>
      <td>${new Date(l.timestamp).toLocaleString('ar-EG')}</td>
      <td><b>${escapeHtml(l.branchName)}</b></td>
      <td>${escapeHtml(l.actor)} <small style="color:var(--text-dim);">(${escapeHtml(l.role)})</small></td>
      <td><span class="status-badge ${l.severity === 'warning' ? 'badge-cancelled' : 'badge-preparing'}">${escapeHtml(l.action)}</span></td>
      <td>${escapeHtml(l.details)}</td>
    </tr>
  `).join('');
}

async function loadUsersList() {
  if (!DOM.usersTableBody) return;
  try {
    const res = await adminFetch('api/hub/users');
    const data = await res.json();
    if (!data.success) return;
    const roleNames = { owner: '👑 مالك', manager: '🛡️ مدير تشغيل', supervisor: '👔 مشرف فرع', cashier: '💻 كاشير' };
    DOM.usersTableBody.innerHTML = (data.users || []).map(u => `
      <tr>
        <td dir="ltr" style="font-family:monospace; text-align:right;"><b>${escapeHtml(u.username)}</b></td>
        <td><b>${escapeHtml(u.fullName)}</b></td>
        <td>${roleNames[u.role] || u.role}</td>
        <td>${(u.allowedBranches || []).includes('*') ? 'كل الفروع (4)' : escapeHtml((u.allowedBranches || []).join(', '))}</td>
        <td>${u.active ? '<span class="dir-in">نشط ✓</span>' : '<span class="dir-out">معطل</span>'}</td>
        <td>
          ${u.username !== 'admin' ? `<button class="btn-admin" style="padding:4px 10px; font-size:11px; color:var(--danger);" onclick="deleteHubUser('${u.id}')">حذف</button>` : '-'}
        </td>
      </tr>
    `).join('');
  } catch (_) {}
}

async function handleCreateUser(e) {
  e.preventDefault();
  const payload = {
    username: document.getElementById('newUsername').value.trim(),
    fullName: document.getElementById('newFullName').value.trim(),
    role: document.getElementById('newUserRole').value,
    allowedBranches: [document.getElementById('newUserBranch').value],
    password: document.getElementById('newUserPassword').value
  };
  const res = await adminFetch('api/hub/users', { method: 'POST', body: JSON.stringify(payload) });
  const data = await res.json();
  if (data.success) {
    DOM.createUserForm.reset();
    loadUsersList();
  } else {
    alert(data.error || 'فشل إنشاء المستخدم');
  }
}

window.deleteHubUser = async function(uid) {
  if (!confirm('هل تريد حذف هذا الحساب؟')) return;
  const res = await adminFetch(`api/hub/users/${uid}`, { method: 'DELETE' });
  const data = await res.json();
  if (data.success) loadUsersList();
  else alert(data.error || 'تعذر الحذف');
};

window.printReceipt = async function(orderId) {
  let o = STATE.ordersCache.get(orderId);
  if (!o) return;
  const ticketBox = DOM.printTicketSection || document.getElementById('printTicketSection');
  if (!ticketBox) return;

  const cust = o.customer || {
    name: o.customerName || o.customer_name,
    phone: o.customerPhone || o.customer_phone,
    address: o.customerAddress || o.customer_address,
    branchName: o.branchName || o.branch_name,
    notes: o.notes
  };
  const items = o.items || [];
  const grandTotal = o.pricing?.grandTotal ?? o.grandTotal ?? o.grand_total ?? 0;

  ticketBox.innerHTML = `
    <div style="text-align: center; border-bottom: 2px dashed #000; padding-bottom: 8px; margin-bottom: 8px;">
      <h2 style="font-size: 17px; margin: 0; font-weight: 900;">بن لفازا | LAVAZZA</h2>
      <div style="font-size: 11px; font-weight: bold;">بون متابعة المركز الرئيسي</div>
      <div style="font-size: 14px; font-weight: 900; margin-top: 5px; padding: 2px 8px; border: 2px solid #000; display: inline-block;">
        ${escapeHtml(o.id)}
      </div>
    </div>
    <div style="font-size: 11px; margin-bottom: 8px; line-height: 1.6; border-bottom: 1px dashed #000; padding-bottom: 6px;">
      <div><b>الفرع:</b> ${escapeHtml(cust.branchName || 'بن لفازا')}</div>
      ${cust.name ? `<div><b>العميل:</b> ${escapeHtml(cust.name)}</div>` : ''}
      ${cust.phone ? `<div><b>الهاتف:</b> <span dir="ltr">${escapeHtml(cust.phone)}</span></div>` : ''}
      ${cust.address ? `<div><b>العنوان:</b> ${escapeHtml(cust.address)}</div>` : ''}
    </div>
    <div style="border-bottom: 2px dashed #000; padding-bottom: 8px; margin-bottom: 8px;">
      ${items.map(it => `
        <div style="display:flex; justify-content:space-between; font-size:11px; font-weight:bold; margin-bottom:4px;">
          <span>• ${escapeHtml(it.product_name || it.name)} ×${it.quantity}</span>
          <span>${it.subtotal || 0} ج</span>
        </div>
      `).join('')}
    </div>
    <div style="display:flex; justify-content:space-between; font-size:14px; font-weight:900;">
      <span>الإجمالي:</span>
      <span>${grandTotal} ج.م</span>
    </div>
  `;
  setTimeout(() => window.print(), 60);
};

window.exportOrdersCSV = function() {
  if (!STATE.token) return;
  window.open(`/api/admin/export?admin_token=${encodeURIComponent(STATE.token)}`, '_blank');
};

function startAutoRefresh() {
  stopAutoRefresh();
  STATE.refreshTimer = setInterval(loadDashboard, 10000);
}

function stopAutoRefresh() {
  if (STATE.refreshTimer) clearInterval(STATE.refreshTimer);
}

function playOrderChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(659.25, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.35, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.45);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch (_) {}
}

function closeModalById(id) {
  const el = document.getElementById(id);
  if (el) el.style.display = 'none';
}
window.closeModalById = closeModalById;

async function handleManualCashflowSubmit(e) {
  e.preventDefault();
  const dirEl = document.querySelector('input[name="cfDirection"]:checked');
  const direction = dirEl ? dirEl.value : 'out';
  const branchId = document.getElementById('cfBranchId')?.value || 'central';
  const category = document.getElementById('cfCategory')?.value || (direction === 'in' ? 'central_in' : 'central_out');
  const amount = parseFloat(document.getElementById('cfAmount')?.value || '0');
  const note = (document.getElementById('cfNote')?.value || '').trim();

  const res = await adminFetch('api/hub/cashflow', {
    method: 'POST',
    body: JSON.stringify({ branchId, direction, category, amount, note })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    alert(data.error || 'تعذر تسجيل الحركة المالية');
    return;
  }
  DOM.manualCashflowForm?.reset();
  closeModalById('manualCashflowModal');
  await loadDashboard();
}

async function openRemoteAccessModal() {
  const modal = document.getElementById('remoteAccessModal');
  const body = document.getElementById('remoteAccessBody');
  if (modal) modal.style.display = 'flex';
  if (!body) return;
  body.innerHTML = `<div style="color:var(--text-muted);">جاري فحص عناوين الدخول عن بُعد...</div>`;

  try {
    const res = await adminFetch('api/hub/remote-access');
    const data = await res.json();
    const renderUrlCard = (title, desc, url) => `
      <div class="remote-link-card">
        <h4>${title}</h4>
        <div style="font-size:11px; color:var(--text-muted);">${desc}</div>
        <div class="remote-url-row">
          <div class="remote-url-code">${escapeHtml(url)}</div>
          <button type="button" class="btn-admin" style="padding:6px 10px; font-size:11px;" onclick="navigator.clipboard?.writeText('${escapeHtml(url)}'); this.textContent='تم النسخ ✓';">نسخ</button>
          <a href="https://wa.me/?text=${encodeURIComponent('رابط لوحة المدير والماليات - بن لفازا:\n' + url)}" target="_blank" class="btn-admin btn-admin-gold" style="padding:6px 10px; font-size:11px;">واتساب</a>
        </div>
      </div>
    `;

    let html = '';
    if (data.publicUrl) {
      html += renderUrlCard('🌍 رابط الإنترنت العام (من أي مكان عبر 4G / خارج المحل)', 'شغّل تشغيل_نشر_الموقع_أونلاين.bat في أي وقت لتنشيط النفق العام وتحديث الرابط:', data.publicUrl);
    } else {
      html += `<div class="remote-link-card"><h4>🌍 للوصول من أي مكان عبر الإنترنت</h4><p style="font-size:12px; color:var(--text-muted);">شغّل ملف <b>تشغيل_نشر_الموقع_أونلاين.bat</b> في مجلد النظام، أو ارفع <code>server.js</code> على استضافة Node ليظهر رابط HTTPS دائم هنا.</p></div>`;
    }
    if (Array.isArray(data.lanUrls) && data.lanUrls.length > 0) {
      data.lanUrls.forEach(u => {
        html += renderUrlCard('📶 رابط الواي فاي المحلي (موبايلك داخل المكان)', 'افتحه مباشرة على متصفح الموبايل المتصل بنفس شبكة الواي فاي، ثم اختر "إضافة للشاشة الرئيسية":', u);
      });
    }
    if (data.localUrl) {
      html += renderUrlCard('💻 رابط هذا الكمبيوتر المباشر', 'للمراجعة السريعة من جهاز الإدارة الرئيسي:', data.localUrl);
    }
    body.innerHTML = html;
  } catch (_) {
    body.innerHTML = `<div style="color:var(--danger);">تعذر قراءة بيانات الاتصال</div>`;
  }
}

function printFinancialSummaryReport() {
  if (!STATE.overview) return;
  const ticketBox = DOM.printTicketSection || document.getElementById('printTicketSection');
  if (!ticketBox) return;
  const s = STATE.overview.summary || {};
  const branches = STATE.overview.branches || [];
  const ledger = (STATE.overview.ledger || []).slice(0, 35);

  ticketBox.innerHTML = `
    <div style="text-align:center; border-bottom:2px dashed #000; padding-bottom:8px; margin-bottom:8px;">
      <h2 style="font-size:17px; margin:0; font-weight:900;">بن لفازا | LAVAZZA</h2>
      <div style="font-size:12px; font-weight:900;">التقرير المالي التنفيذي (الداخل والخارج)</div>
      <div style="font-size:10px;">${new Date().toLocaleString('ar-EG')} • النطاق: ${escapeHtml(STATE.fromDate || STATE.date)}</div>
    </div>
    <div style="font-size:12px; border-bottom:1.5px solid #000; padding-bottom:6px; margin-bottom:6px;">
      <div style="display:flex; justify-content:space-between;"><span>إجمالي الداخل (+):</span><b>+${Number(s.totalIn || 0).toFixed(2)} ج</b></div>
      <div style="display:flex; justify-content:space-between;"><span>إجمالي الخارج (-):</span><b>-${Number(s.totalOut || 0).toFixed(2)} ج</b></div>
      <div style="display:flex; justify-content:space-between; font-size:13px; margin-top:4px;"><span>الصافي:</span><b>${Number(s.netBalance || 0).toFixed(2)} ج</b></div>
      <div style="display:flex; justify-content:space-between;"><span>رصيد الأدراج الحالي:</span><b>${Number(s.totalDrawerCash || 0).toFixed(2)} ج</b></div>
    </div>
    <div style="border-bottom:1px dashed #000; padding-bottom:6px; margin-bottom:6px; font-size:11px;">
      <b>ملخص الفروع:</b>
      ${branches.map(b => `<div style="display:flex; justify-content:space-between; margin-top:2px;"><span>${escapeHtml(b.shortName || b.name)}</span><span>+${Number(b.moneyIn).toFixed(0)} / -${Number(b.moneyOut).toFixed(0)}</span></div>`).join('')}
    </div>
    <div style="font-size:10px;">
      <b>آخر الحركات المالية:</b>
      ${ledger.map(cf => `<div style="display:flex; justify-content:space-between; margin-top:2px;"><span>${escapeHtml(cf.note)}</span><b>${cf.direction === 'in' ? '+' : '-'}${Number(cf.amount).toFixed(0)} ج</b></div>`).join('')}
    </div>
  `;
  setTimeout(() => window.print(), 60);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

document.addEventListener('DOMContentLoaded', initAdmin);
