/**
 * Bon Lavazza - Application Controller (Luxury Spatial Edition)
 * Handles UI interactions, cart management, Sommelier Mood Matcher,
 * real-time catalogue filtering, and WhatsApp checkout generation.
 */

// Global State
const state = {
  cart: [],
  beanCategoryFilter: 'all',
  beanSearchQuery: '',
  activeMenuCategory: 'hot-coffee',
  menuSearchQuery: '',
  selectedWeights: {}, // Map bean.id -> 'quarter' | 'half' | 'kilo'
  customizingBean: null,
  activeMood: 'energy',
  branchManuallyChosen: false
};

// DOM Elements Cache
const DOM = {
  // Beans
  beansGrid: document.getElementById('beansGrid'),
  beanFilterTabs: document.getElementById('beanFilterTabs'),
  beanSearchInput: document.getElementById('beanSearchInput'),

  // Tools
  toolsGrid: document.getElementById('toolsGrid'),

  // Menu
  menuTabs: document.getElementById('menuTabs'),
  menuGrid: document.getElementById('menuGrid'),
  menuSearchInput: document.getElementById('menuSearchInput'),
  currentMenuTitle: document.getElementById('currentMenuTitle'),

  // Branches
  branchesGrid: document.getElementById('branchesGrid'),

  // Cart Drawer
  cartDrawer: document.getElementById('cartDrawer'),
  cartOverlay: document.getElementById('cartOverlay'),
  cartItemsList: document.getElementById('cartItemsList'),
  cartCountBadge: document.getElementById('cartCountBadge'),
  cartTotalHeader: document.getElementById('cartTotalHeader'),
  cartSubtotal: document.getElementById('cartSubtotal'),
  cartFinalTotal: document.getElementById('cartFinalTotal'),
  mobileCartBadge: document.getElementById('mobileCartBadge'),

  // Checkout inputs
  custName: document.getElementById('custName'),
  custPhone: document.getElementById('custPhone'),
  custArea: document.getElementById('custArea'),
  custAddress: document.getElementById('custAddress'),
  custNotes: document.getElementById('custNotes'),

  // Modals
  customizerModal: document.getElementById('customizerModal'),
  branchesModal: document.getElementById('branchesModal'),
  wholesaleModal: document.getElementById('wholesaleModal'),

  // Toast
  toastContainer: document.getElementById('toastContainer'),

  // Sommelier
  sommelierImg: document.getElementById('sommelierImg'),
  sommelierBeanTitle: document.getElementById('sommelierBeanTitle'),
  sommelierBeanDesc: document.getElementById('sommelierBeanDesc'),
  sommelierAddBtn: document.getElementById('sommelierAddBtn'),
  moodSelectorGrid: document.getElementById('moodSelectorGrid')
};

// ==========================================================================
// Initialization
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
  initThemeUI();
  loadCartFromStorage();
  initDefaultWeights();
  renderBeans();
  renderTools();
  renderMenu();
  renderBranches();
  updateCartUI();
  setupEventListeners();
  initSommelier();
});

// ==========================================================================
// Theme Management (Light & Dark)
// ==========================================================================
function initThemeUI() {
  const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  const themeIcon = document.getElementById('themeIcon');
  const themeText = document.getElementById('themeText');
  const mobileThemeIcon = document.getElementById('mobileThemeIcon');

  if (currentTheme === 'light') {
    if (themeIcon) themeIcon.textContent = '🌙';
    if (themeText) themeText.textContent = 'الداكن';
    if (mobileThemeIcon) mobileThemeIcon.textContent = '🌙';
  } else {
    if (themeIcon) themeIcon.textContent = '☀️';
    if (themeText) themeText.textContent = 'الفاتح';
    if (mobileThemeIcon) mobileThemeIcon.textContent = '☀️';
  }
}

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

  document.documentElement.setAttribute('data-theme', newTheme);
  localStorage.setItem('bon_lavazza_theme', newTheme);
  initThemeUI();
  playAddToCartChime();

  const msg = newTheme === 'light' 
    ? 'تم التبديل إلى المظهر الفاتح (Italian Pearl & Foam) ☀️' 
    : 'تم التبديل إلى المظهر الداكن (Dark Espresso & Gold) 🌙';
  showToast(msg, newTheme === 'light' ? '☀️' : '🌙');
}

function initDefaultWeights() {
  BON_LAVAZZA_DATA.beans.forEach(bean => {
    state.selectedWeights[bean.id] = 'quarter';
  });
}

function loadCartFromStorage() {
  try {
    const saved = localStorage.getItem('bon_lavazza_cart_v2');
    if (saved) {
      state.cart = JSON.parse(saved);
    }
  } catch (e) {
    state.cart = [];
  }
}

function saveCartToStorage() {
  try {
    localStorage.setItem('bon_lavazza_cart_v2', JSON.stringify(state.cart));
  } catch (e) {
    console.error('Failed to save cart', e);
  }
}

// ==========================================================================
// Web Audio API Sound Chime
// ==========================================================================
function playAddToCartChime() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12); // A5

    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch (e) {
    // restricted before user interaction
  }
}

// ==========================================================================
// Toast Notifications
// ==========================================================================
function showToast(message, icon = '☕') {
  if (!DOM.toastContainer) return;
  const toast = document.createElement('div');
  toast.className = 'toast-msg';
  toast.innerHTML = `<span style="color: var(--gold-bright); font-size: 18px;">${icon}</span> <span>${message}</span>`;
  DOM.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(15px)';
    toast.style.transition = '0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 2800);
}

// ==========================================================================
// Interactive Coffee Sommelier ("مستشار المزاج الذكي")
// ==========================================================================
const MOOD_DATA = {
  energy: {
    beanId: 'lavazza-espresso',
    title: 'لفازا اسبريسو إيطالي (الأعلى كافيين وتركيز)',
    desc: 'توليفة إيطالية أصلية ذات رغوة مخملية ومذاق قوي ينعش الحواس ويبدأ يومك بطاقة هائلة.',
    img: 'assets/products/lavazza-espresso.jpg'
  },
  relax: {
    beanId: 'colombian-coffee',
    title: 'بن كولومبي سوبريمو 100% أرابيكا (للهدوء والروقان)',
    desc: 'حبوب جبلية معتدلة الحموضة ذات إيحاءات الكراميل والفاكهة الخفيفة لتصفية الذهن واسترخاء المساء.',
    img: 'assets/products/colombian-coffee.jpg'
  },
  gathering: {
    beanId: 'al-arees-coffee',
    title: 'بن العريس الفاخر (للمناسبات والضيوف)',
    desc: 'توليفة الضيافة الملكية المطعمة بحبات الحبهان الأخضر والمستكة الحرة لرائحة تفوح في كل أرجاء البيت.',
    img: 'assets/products/al-arees-coffee.jpg'
  },
  sweet: {
    beanId: 'hazelnut-coffee',
    title: 'بن بندق طبيعي محمص (عشاق النكهات الحلوة)',
    desc: 'حبوب بن فاخرة مطعمة بالبندق السويسري الطبيعي، تمنحك فنجاناً بنكهة غنية ومريحة للأعصاب.',
    img: 'assets/products/hazelnut-coffee.jpg'
  }
};

function initSommelier() {
  selectMood('energy');
}

function selectMood(moodKey) {
  state.activeMood = moodKey;
  const item = MOOD_DATA[moodKey];
  if (!item) return;

  // Update UI buttons
  if (DOM.moodSelectorGrid) {
    const buttons = DOM.moodSelectorGrid.querySelectorAll('.btn-mood-choice');
    buttons.forEach(btn => {
      if (btn.getAttribute('onclick').includes(moodKey)) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
  }

  // Update content
  if (DOM.sommelierImg) DOM.sommelierImg.src = item.img;
  if (DOM.sommelierBeanTitle) DOM.sommelierBeanTitle.textContent = item.title;
  if (DOM.sommelierBeanDesc) DOM.sommelierBeanDesc.textContent = item.desc;
  if (DOM.sommelierAddBtn) {
    DOM.sommelierAddBtn.setAttribute('onclick', `addBeanDirectly('${item.beanId}')`);
  }
}

// ==========================================================================
// Render Coffee Beans ("مملكة البن")
// ==========================================================================
function renderBeans() {
  if (!DOM.beansGrid) return;

  const filtered = BON_LAVAZZA_DATA.beans.filter(bean => {
    const matchesCategory =
      state.beanCategoryFilter === 'all' ||
      bean.category === state.beanCategoryFilter;

    const query = state.beanSearchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      bean.name.toLowerCase().includes(query) ||
      bean.roast.toLowerCase().includes(query) ||
      bean.desc.toLowerCase().includes(query);

    return matchesCategory && matchesSearch;
  });

  if (filtered.length === 0) {
    DOM.beansGrid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 50px 20px; color: var(--cream-muted);">
        <p style="font-size: 38px; margin-bottom: 10px;">🔍</p>
        <p style="font-size: 17px; font-weight: 700; color: var(--text-main);">عذراً، لم نعثر على أي نوع بن يطابق بحثك "${state.beanSearchQuery}"</p>
        <button class="btn-glass-cta" style="margin-top: 16px;" onclick="resetBeanFilters()">عرض جميع أنواع البن (18 نوع)</button>
      </div>
    `;
    return;
  }

  DOM.beansGrid.innerHTML = filtered
    .map(bean => {
      const selectedWeight = state.selectedWeights[bean.id] || 'quarter';
      const currentPrice = bean.prices[selectedWeight];

      const weightLabels = {
        quarter: 'ربع كيلو (250g)',
        half: 'نصف كيلو (500g)',
        kilo: 'كيلو كامل (1000g)'
      };

      const notesHtml = bean.notes
        ? bean.notes.map(n => `<span class="capsule-note-tag">${n}</span>`).join('')
        : '';

      return `
        <article class="coffee-capsule-card" id="card-${bean.id}">
          <div>
            <div class="capsule-media-window">
              <img src="${bean.image || 'assets/logo.jpg'}" alt="${bean.name} - بن لفازا الفيوم" class="capsule-media-img" loading="lazy" decoding="async" width="280" height="280" onerror="this.src='assets/logo.jpg'">
              <span class="capsule-badge-float">${bean.badge || 'فاخر'}</span>
            </div>

            <h3 class="capsule-title">${bean.name}</h3>

            <div class="capsule-roast-meter">
              <span>درجة التحميص:</span>
              <b>${bean.roast}</b>
            </div>

            <div class="capsule-notes-flex">
              ${notesHtml}
            </div>

            <p class="capsule-desc-text">${bean.desc}</p>
          </div>

          <div>
            <div class="capsule-weight-matrix">
              <div class="matrix-label-row">
                <span>اختر وزن العبوة:</span>
                <b style="color: var(--gold-light);">${weightLabels[selectedWeight]}</b>
              </div>
              <div class="matrix-options-grid">
                <button type="button" 
                  class="matrix-opt-btn ${selectedWeight === 'quarter' ? 'active' : ''}" 
                  onclick="selectBeanWeight('${bean.id}', 'quarter')">
                  <span class="matrix-weight-title">ربع كيلو</span>
                  <span class="matrix-price-num">${bean.prices.quarter} ج</span>
                </button>
                <button type="button" 
                  class="matrix-opt-btn ${selectedWeight === 'half' ? 'active' : ''}" 
                  onclick="selectBeanWeight('${bean.id}', 'half')">
                  <span class="matrix-weight-title">نصف كيلو</span>
                  <span class="matrix-price-num">${bean.prices.half} ج</span>
                </button>
                <button type="button" 
                  class="matrix-opt-btn ${selectedWeight === 'kilo' ? 'active' : ''}" 
                  onclick="selectBeanWeight('${bean.id}', 'kilo')">
                  <span class="matrix-weight-title">كيلو كامل</span>
                  <span class="matrix-price-num">${bean.prices.kilo} ج</span>
                </button>
              </div>
            </div>

            <div class="capsule-action-bar">
              <button class="btn-capsule-add" onclick="addBeanDirectly('${bean.id}')">
                <span>أضف للسلة (${currentPrice} ج)</span>
                <span>🛒</span>
              </button>
              <button class="btn-capsule-custom" onclick="openBeanCustomizer('${bean.id}')" title="تحديد نوع الطحن والتحويجة">
                ⚙️
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function selectBeanWeight(beanId, weight) {
  state.selectedWeights[beanId] = weight;
  renderBeans();
}

function resetBeanFilters() {
  state.beanCategoryFilter = 'all';
  state.beanSearchQuery = '';
  if (DOM.beanSearchInput) DOM.beanSearchInput.value = '';
  updateBeanFilterTabsUI();
  renderBeans();
}

function updateBeanFilterTabsUI() {
  const tabs = document.querySelectorAll('.btn-capsule-filter');
  tabs.forEach(tab => {
    if (tab.getAttribute('data-category') === state.beanCategoryFilter) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });
}

// ==========================================================================
// Render Coffee Tools ("أدوات القهوة والسبرتايات")
// ==========================================================================
function renderTools() {
  if (!DOM.toolsGrid) return;

  DOM.toolsGrid.innerHTML = BON_LAVAZZA_DATA.tools
    .map(tool => `
      <div class="luxury-tool-card">
        <div>
          <div class="tool-media-frame">
            <img src="${tool.image || 'assets/logo.jpg'}" alt="${tool.name} - أدوات قهوة وسبرتايات بن لفازا" class="tool-media-img" loading="lazy" decoding="async" width="280" height="280" onerror="this.src='assets/logo.jpg'">
          </div>
          <div class="tool-head-titles">
            <h3 class="tool-title">${tool.name}</h3>
            <span class="tool-category-badge">${tool.category}</span>
          </div>
          <p class="tool-desc-text">${tool.desc}</p>
        </div>
        <div class="tool-pricing-row">
          <div class="tool-cost">
            ${tool.price} <small>ج.م</small>
          </div>
          <button class="btn-glass-action" style="padding: 7px 14px; font-size: 12px;" onclick="addToolToCart('${tool.id}')">
            + أضف للسلة 🛒
          </button>
        </div>
      </div>
    `)
    .join('');
}

// ==========================================================================
// Render In-Store Bistro Menu ("منيو الفروع")
// ==========================================================================
function renderMenu() {
  if (!DOM.menuTabs || !DOM.menuGrid) return;

  // Category Tabs
  DOM.menuTabs.innerHTML = BON_LAVAZZA_DATA.menuCategories
    .map(cat => `
      <button class="btn-bistro-tab ${cat.id === state.activeMenuCategory ? 'active' : ''}" 
        onclick="switchMenuCategory('${cat.id}')">
        <span class="bistro-tab-icon">${cat.icon}</span>
        <span class="bistro-tab-name">${cat.name}</span>
        <span class="bistro-tab-counter">${cat.count}</span>
      </button>
    `)
    .join('');

  const query = state.menuSearchQuery.trim().toLowerCase();
  let itemsToRender = [];
  let headerTitle = '';

  if (query) {
    headerTitle = `نتائج البحث في المنيو عن: "${query}"`;
    BON_LAVAZZA_DATA.menuCategories.forEach(cat => {
      cat.items.forEach(item => {
        if (
          item.name.toLowerCase().includes(query) ||
          (item.tag && item.tag.toLowerCase().includes(query))
        ) {
          itemsToRender.push({ ...item, categoryName: cat.name });
        }
      });
    });
  } else {
    const activeCat = BON_LAVAZZA_DATA.menuCategories.find(
      c => c.id === state.activeMenuCategory
    );
    if (activeCat) {
      headerTitle = `${activeCat.icon} ${activeCat.name} (${activeCat.count} صنف)`;
      itemsToRender = activeCat.items.map(it => ({
        ...it,
        categoryName: activeCat.name
      }));
    }
  }

  if (DOM.currentMenuTitle) {
    DOM.currentMenuTitle.textContent = headerTitle;
  }

  if (itemsToRender.length === 0) {
    DOM.menuGrid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 34px; color: var(--cream-muted);">
        <p style="font-size: 32px; margin-bottom: 8px;">☕</p>
        <p>لا توجد مشروبات تطابق "${query}"</p>
      </div>
    `;
    return;
  }

  DOM.menuGrid.innerHTML = itemsToRender
    .map(
      item => `
      <div class="bistro-item-row">
        <div class="bistro-item-details">
          <b>${item.name}</b>
          <small>
            <span>📍 داخل الفرع</span>
            ${item.tag ? `• <span style="color: var(--gold-bright);">${item.tag}</span>` : ''}
          </small>
        </div>
        <div class="bistro-item-price">
          ${item.price} ج.م
        </div>
      </div>
    `
    )
    .join('');
}

function switchMenuCategory(categoryId) {
  state.activeMenuCategory = categoryId;
  state.menuSearchQuery = '';
  if (DOM.menuSearchInput) DOM.menuSearchInput.value = '';
  renderMenu();
}

// ==========================================================================
// Render Branches Section
// ==========================================================================
function renderBranches() {
  if (!DOM.branchesGrid) return;

  DOM.branchesGrid.innerHTML = BON_LAVAZZA_DATA.branches
    .map(
      b => `
      <div class="luxury-branch-card">
        <div class="branch-serial-badge">${b.num}</div>
        <div class="branch-titles-wrap">
          <h3>${b.name}</h3>
          <div class="branch-geo-address">
            <span>📍</span>
            <span>${b.location}</span>
          </div>
          <p class="branch-snippet">${b.desc}</p>
          <div class="branch-open-hours">
            <span>⏰ مواعيد العمل:</span>
            <b>${b.hours}</b>
          </div>
        </div>
        <div class="branch-buttons-row">
          <a href="${b.mapUrl}" target="_blank" rel="noopener" class="btn-navigate-map" aria-label="خريطة وموقع ${b.name}">
            <span>📍 الخريطة</span>
          </a>
          <a href="tel:${b.phone}" class="btn-direct-call" aria-label="اتصال هاتفي بـ ${b.name}">
            <span>📞 اتصال فوري</span>
          </a>
        </div>
      </div>
    `
    )
    .join('');
}

// ==========================================================================
// Cart Management
// ==========================================================================
function addBeanDirectly(beanId) {
  const bean = BON_LAVAZZA_DATA.beans.find(b => b.id === beanId);
  if (!bean) return;

  const weight = state.selectedWeights[bean.id] || 'quarter';
  const price = bean.prices[weight];

  const weightLabels = {
    quarter: 'ربع كيلو (250g)',
    half: 'نصف كيلو (500g)',
    kilo: 'كيلو كامل (1000g)'
  };

  const key = `${bean.id}-${weight}-standard`;

  const existing = state.cart.find(item => item.key === key);
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push({
      key,
      id: bean.id,
      name: bean.name,
      image: bean.image || 'assets/logo.jpg',
      type: 'bean',
      weightKey: weight,
      weightLabel: weightLabels[weight],
      price: price,
      qty: 1,
      grind: 'طحنة تركي ناعمة',
      seasoning: 'سادة'
    });
  }

  saveCartToStorage();
  updateCartUI();
  playAddToCartChime();
  showToast(`تمت إضافة ${bean.name} (${weightLabels[weight]}) للسلة!`);
}

function addToolToCart(toolId) {
  const tool = BON_LAVAZZA_DATA.tools.find(t => t.id === toolId);
  if (!tool) return;

  const key = `${tool.id}-piece`;
  const existing = state.cart.find(item => item.key === key);
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push({
      key,
      id: tool.id,
      name: tool.name,
      image: tool.image || 'assets/logo.jpg',
      type: 'tool',
      weightKey: 'piece',
      weightLabel: 'قطعة واحدة',
      price: tool.price,
      qty: 1
    });
  }

  saveCartToStorage();
  updateCartUI();
  playAddToCartChime();
  showToast(`تمت إضافة ${tool.name} للسلة بنجاح!`);
}

function updateItemQty(key, delta) {
  const itemIndex = state.cart.findIndex(i => i.key === key);
  if (itemIndex === -1) return;

  state.cart[itemIndex].qty += delta;
  if (state.cart[itemIndex].qty <= 0) {
    state.cart.splice(itemIndex, 1);
  }

  saveCartToStorage();
  updateCartUI();
}

function removeItemFromCart(key) {
  state.cart = state.cart.filter(item => item.key !== key);
  saveCartToStorage();
  updateCartUI();
  showToast('تم حذف الصنف من السلة', '🗑️');
}

function clearCart() {
  if (state.cart.length === 0) return;
  if (confirm('هل أنت متأكد من رغبتك في إفراغ السلة بالكامل؟')) {
    state.cart = [];
    saveCartToStorage();
    updateCartUI();
    showToast('تم إفراغ سلة الطلبات', '🧹');
  }
}

function updateCartUI() {
  const totalCount = state.cart.reduce((sum, item) => sum + item.qty, 0);
  const totalPrice = state.cart.reduce(
    (sum, item) => sum + item.price * item.qty,
    0
  );

  if (DOM.cartCountBadge) DOM.cartCountBadge.textContent = totalCount;
  if (DOM.mobileCartBadge) DOM.mobileCartBadge.textContent = totalCount;
  if (DOM.cartTotalHeader) DOM.cartTotalHeader.textContent = `${totalPrice} ج`;
  if (DOM.cartSubtotal) DOM.cartSubtotal.textContent = `${totalPrice} ج.م`;
  if (DOM.cartFinalTotal) DOM.cartFinalTotal.textContent = `${totalPrice} ج.م`;

  if (!DOM.cartItemsList) return;

  if (state.cart.length === 0) {
    DOM.cartItemsList.innerHTML = `
      <div style="text-align: center; padding: 45px 20px; color: var(--cream-muted);">
        <div style="font-size: 52px; margin-bottom: 12px;">🛒</div>
        <p style="font-weight: 800; font-size: 16px; color: var(--text-main);">سلتك فارغة حالياً</p>
        <p style="font-size: 13px; margin-top: 6px;">اختر أجود أنواع البن أو أدوات القهوة من الأعلى لتطلب الآن دليفري</p>
        <button class="btn-gold-cta" style="margin-top: 20px; width: 100%; justify-content: center;" onclick="closeCartDrawer(); scrollToSection('beans-store');">
          تصفح متجر البن ☕
        </button>
      </div>
    `;
  } else {
    DOM.cartItemsList.innerHTML = state.cart
      .map(
        item => `
        <div class="cart-item-card">
          <div class="cart-item-main">
            <div style="display: flex; gap: 12px; align-items: center;">
              <img src="${item.image || 'assets/logo.jpg'}" alt="${item.name}" class="cart-item-thumb" width="48" height="48" loading="lazy" decoding="async" onerror="this.src='assets/logo.jpg'">
              <div>
                <div class="cart-item-name">${item.name}</div>
                <div class="cart-item-sub">${item.weightLabel}</div>
                ${
                  item.grind || item.seasoning
                    ? `<div class="cart-item-notes">${item.grind || ''} ${item.seasoning ? '• ' + item.seasoning : ''}</div>`
                    : ''
                }
              </div>
            </div>
            <button class="btn-remove-item" onclick="removeItemFromCart('${item.key}')" title="حذف">✕</button>
          </div>
          <div class="cart-item-controls">
            <div class="qty-stepper">
              <button class="btn-qty" onclick="updateItemQty('${item.key}', -1)">-</button>
              <span class="qty-num">${item.qty}</span>
              <button class="btn-qty" onclick="updateItemQty('${item.key}', 1)">+</button>
            </div>
            <div class="cart-item-total">${item.price * item.qty} ج.م</div>
          </div>
        </div>
      `
      )
      .join('');
  }
}

function openCartDrawer() {
  if (DOM.cartDrawer && DOM.cartOverlay) {
    DOM.cartDrawer.classList.add('active');
    DOM.cartOverlay.classList.add('active');
    document.body.style.overflow = 'hidden';
  }
}

function closeCartDrawer() {
  if (DOM.cartDrawer && DOM.cartOverlay) {
    DOM.cartDrawer.classList.remove('active');
    DOM.cartOverlay.classList.remove('active');
    document.body.style.overflow = '';
  }
}

// ==========================================================================
// Customizer Modal
// ==========================================================================
function openBeanCustomizer(beanId) {
  const bean = BON_LAVAZZA_DATA.beans.find(b => b.id === beanId);
  if (!bean || !DOM.customizerModal) return;

  state.customizingBean = bean;
  const currentWeight = state.selectedWeights[bean.id] || 'quarter';

  const previewBox = document.getElementById('customizerPreview');
  if (previewBox) {
    previewBox.innerHTML = `
      <div style="display: flex; gap: 14px; align-items: center;">
        <img src="${bean.image || 'assets/logo.jpg'}" alt="${bean.name}" class="modal-product-thumb" width="64" height="64" loading="lazy" decoding="async" onerror="this.src='assets/logo.jpg'">
        <div>
          <b style="font-size: 16px; color: var(--text-main);">${bean.name}</b>
          <p style="font-size: 12px; color: var(--gold-light); margin-top: 2px;">درجة التحميص: ${bean.roast}</p>
        </div>
      </div>
      <div style="font-size: 20px; font-weight: 900; color: var(--gold-bright);" id="customizerModalPrice">
        ${bean.prices[currentWeight]} ج.م
      </div>
    `;
  }

  const weightRadios = document.querySelectorAll('input[name="modalWeight"]');
  weightRadios.forEach(radio => {
    radio.checked = radio.value === currentWeight;
    radio.onchange = () => {
      const p = bean.prices[radio.value];
      const pEl = document.getElementById('customizerModalPrice');
      if (pEl) pEl.textContent = `${p} ج.م`;
    };
  });

  DOM.customizerModal.classList.add('active');
}

function closeBeanCustomizer() {
  if (DOM.customizerModal) {
    DOM.customizerModal.classList.remove('active');
  }
  state.customizingBean = null;
}

function confirmCustomizedBean() {
  const bean = state.customizingBean;
  if (!bean) return;

  const selectedWeightEl = document.querySelector('input[name="modalWeight"]:checked');
  const selectedGrindEl = document.querySelector('input[name="modalGrind"]:checked');
  const selectedSeasoningEl = document.querySelector('input[name="modalSeasoning"]:checked');

  const weight = selectedWeightEl ? selectedWeightEl.value : 'quarter';
  const grind = selectedGrindEl ? selectedGrindEl.value : 'طحنة تركي ناعمة';
  const seasoning = selectedSeasoningEl ? selectedSeasoningEl.value : 'سادة';

  const price = bean.prices[weight];
  const weightLabels = {
    quarter: 'ربع كيلو (250g)',
    half: 'نصف كيلو (500g)',
    kilo: 'كيلو كامل (1000g)'
  };

  const key = `${bean.id}-${weight}-${encodeURIComponent(grind)}-${encodeURIComponent(seasoning)}`;

  const existing = state.cart.find(item => item.key === key);
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push({
      key,
      id: bean.id,
      name: bean.name,
      image: bean.image || 'assets/logo.jpg',
      type: 'bean',
      weightKey: weight,
      weightLabel: weightLabels[weight],
      price: price,
      qty: 1,
      grind: grind,
      seasoning: seasoning
    });
  }

  saveCartToStorage();
  updateCartUI();
  playAddToCartChime();
  closeBeanCustomizer();
  showToast(`تمت إضافة ${bean.name} بالتخصيص المختار إلى السلة!`);
}

// ==========================================================================
// Branches & Wholesale Modals
// ==========================================================================
function openBranchesModal() {
  if (DOM.branchesModal) DOM.branchesModal.classList.add('active');
}
function closeBranchesModal() {
  if (DOM.branchesModal) DOM.branchesModal.classList.remove('active');
}

function openWholesaleModal() {
  if (DOM.wholesaleModal) DOM.wholesaleModal.classList.add('active');
}
function closeWholesaleModal() {
  if (DOM.wholesaleModal) DOM.wholesaleModal.classList.remove('active');
}

// Branch Selection & Smart Neighborhood Auto-Detection
function onBranchChange(val) {
  state.branchManuallyChosen = true;
  const detectMsg = document.getElementById('branchAutoDetectMsg');
  if (detectMsg) detectMsg.style.display = 'none';
}

function autoDetectNearestBranch(areaText) {
  if (state.branchManuallyChosen) return;
  if (!areaText || areaText.trim().length < 2) return;
  const q = areaText.trim().toLowerCase();
  const branchSelect = document.getElementById('custBranch');
  const detectMsg = document.getElementById('branchAutoDetectMsg');
  if (!branchSelect) return;

  let matchedBranch = null;

  // 1. Damo & surrounding villages
  if (q.includes('دمو') || q.includes('مساكن دمو') || q.includes('البريد') || q.includes('الصالحية') || q.includes('هوارة') || q.includes('بني سويف') || q.includes('اللاهون')) {
    matchedBranch = 'damo';
  }
  // 2. Kayman & City Center
  else if (q.includes('كيمان') || q.includes('الكيمان') || q.includes('جامعة') || q.includes('المدارس') || q.includes('باغوص') || q.includes('سنهور') || q.includes('موقف سنهور') || q.includes('الحواتم') || q.includes('الشيخ حسن') || q.includes('النويري') || q.includes('المبيضة') || q.includes('البوستة') || q.includes('الجمهورية') || q.includes('السواقي')) {
    matchedBranch = 'kayman';
  }
  // 3. Ring Road - Crystal Palace (East & South Ring Road, Mesalla, Qahafeh)
  else if (q.includes('مسلة') || q.includes('المسلة') || q.includes('قحافة') || q.includes('كريستال') || q.includes('بلاس') || q.includes('جون') || q.includes('العزب') || q.includes('مستشفى الجامعة') || q.includes('المرور')) {
    matchedBranch = 'ring-road-2';
  }
  // 4. Ring Road - Ibshaway Entrance (North & West Ring Road, Sanouris, Tourism Road)
  else if (q.includes('ابشواي') || q.includes('سنورس') || q.includes('سياحي') || q.includes('قارون') || q.includes('شكشوك') || q.includes('السلخانة') || q.includes('شاوة') || q.includes('بيهمو') || q.includes('جرفس')) {
    matchedBranch = 'ring-road-1';
  }

  if (matchedBranch && branchSelect.value !== matchedBranch) {
    branchSelect.value = matchedBranch;
    if (detectMsg) {
      const selectedOption = branchSelect.options[branchSelect.selectedIndex];
      const bName = selectedOption ? selectedOption.getAttribute('data-name') : '';
      detectMsg.textContent = `⚡ تم تحديد [${bName}] تلقائياً كأقرب فرع لعنوانك!`;
      detectMsg.style.display = 'block';
    }
  }
}

// ==========================================================================
// Full-Stack Checkout & Order Generation (Async API + Resilient WhatsApp)
// ==========================================================================
async function submitOrderViaWhatsApp() {
  if (state.cart.length === 0) {
    showToast('سلتك فارغة! يرجى اختيار المنتجات أولاً', '⚠️');
    return;
  }

  let isValid = true;
  const nameVal = DOM.custName.value.trim();
  const phoneVal = DOM.custPhone.value.trim();
  const areaVal = DOM.custArea.value.trim();
  const addrVal = DOM.custAddress.value.trim();
  const notesVal = DOM.custNotes.value.trim();
  const honeypotVal = document.getElementById('custHoneypot')?.value || '';

  const branchSelect = document.getElementById('custBranch');
  const branchId = branchSelect ? branchSelect.value : 'ring-road-1';
  const branchName = branchSelect ? branchSelect.options[branchSelect.selectedIndex].getAttribute('data-name') : 'فرع الدائري (دخلة ابشواي)';

  if (nameVal.length < 2) {
    showError(DOM.custName, 'errName', true);
    isValid = false;
  } else {
    showError(DOM.custName, 'errName', false);
  }

  const normalizeDigits = (s) => String(s || '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

  const cleanPhone = normalizeDigits(phoneVal).replace(/\D/g, '');
  if (cleanPhone.length !== 11 || !cleanPhone.startsWith('01')) {
    showError(DOM.custPhone, 'errPhone', true);
    isValid = false;
  } else {
    showError(DOM.custPhone, 'errPhone', false);
  }

  if (areaVal.length < 2) {
    showError(DOM.custArea, 'errArea', true);
    isValid = false;
  } else {
    showError(DOM.custArea, 'errArea', false);
  }

  if (addrVal.length < 4) {
    showError(DOM.custAddress, 'errAddress', true);
    isValid = false;
  } else {
    showError(DOM.custAddress, 'errAddress', false);
  }

  if (!isValid) {
    showToast('يرجى استكمال بيانات التوصيل المطلوبة بدقة', '⚠️');
    return;
  }

  const submitBtn = document.getElementById('btnSubmitOrder');
  const originalBtnText = submitBtn ? submitBtn.innerHTML : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span>جاري تسجيل وتأكيد الطلب بالمحمصة... ⏳</span>';
  }

  const orderPayload = {
    customer: {
      name: nameVal,
      phone: cleanPhone,
      address: `${areaVal} - ${addrVal}`,
      branchId: branchId,
      branchName: branchName,
      notes: notesVal
    },
    items: state.cart.map(c => ({
      id: c.id,
      name: c.name,
      type: c.type || (c.weight || (c.weightKey && c.weightKey !== 'piece') ? 'bean' : 'tool'),
      weight: c.weight || c.weightKey || 'quarter',
      weightLabel: c.weightLabel || '',
      grind: c.grind || 'حبوب بدون طحن (Beans)',
      seasoning: c.seasoning || 'سادة بدون إضافات',
      unitPrice: c.price || 0,
      quantity: c.qty
    })),
    _roastery_code: honeypotVal
  };

  const BRANCH_DESKTOP_PORTS = {
    'ring-road-1': 8081,
    'ring-road-2': 8082,
    'kayman': 8083,
    'damo': 8084
  };

  try {
    const isLocalHostOrFile = ['localhost', '127.0.0.1', ''].includes(window.location.hostname) || window.location.protocol === 'file:';
    const targetBranchPort = BRANCH_DESKTOP_PORTS[branchId] || 8081;
    const allBranchPorts = [targetBranchPort, 8081, 8082, 8083, 8084, 8080].filter((v, i, a) => a.indexOf(v) === i);

    const orderUrls = isLocalHostOrFile ? [] : ['/api/orders'];
    if (isLocalHostOrFile) {
      if (window.location.protocol !== 'file:' && window.location.origin) {
        orderUrls.push('/api/orders');
      }
      if (window.location.origin !== 'http://127.0.0.1:3000' && window.location.origin !== 'http://localhost:3000') {
        orderUrls.push('http://127.0.0.1:3000/api/orders', 'http://localhost:3000/api/orders');
      }
      for (const p of allBranchPorts) {
        orderUrls.push(`http://127.0.0.1:${p}/api/orders`);
      }
    }

    let result = null;
    for (const url of orderUrls) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(orderPayload)
        });
        if (response.ok || response.status === 400) {
          const data = await response.json();
          if (data && (data.success || data.error)) {
            result = data;
            break;
          }
        }
      } catch (_) {}
    }
    if (!result) throw new Error('Backend unreachable');

    // Mirror order placed on remote/public website into shop's local Central Hub / branch desktop if browser runs on same PC/LAN
    if (!isLocalHostOrFile && result.success && result.orderId) {
      const mirrorPayload = { ...orderPayload, id: result.orderId, orderId: result.orderId };
      const mirrorTargets = [
        'http://127.0.0.1:3000/api/orders',
        `http://127.0.0.1:${targetBranchPort}/api/orders`
      ];
      (async () => {
        for (const mUrl of mirrorTargets) {
          try {
            const mr = await fetch(mUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(mirrorPayload),
              keepalive: true
            });
            if (mr.ok) break;
          } catch (_) {}
        }
      })();
    }

    if (result.success && result.orderId) {
      // 1. Save last order code locally
      localStorage.setItem('lavazza_last_order', result.orderId);

      // 2. Clear cart
      state.cart = [];
      saveCartToStorage();
      updateCartUI();
      closeCartDrawer();

      // 3. Show Celebration Success Modal with Order ID
      openOrderSuccessModal(result.orderId, result.whatsappUrl);

      // 4. Also open WhatsApp immediately in new tab
      if (result.whatsappUrl) {
        window.open(result.whatsappUrl, '_blank');
      }

      showToast(`تم تأكيد طلبك بنجاح من ${branchName}! كود المتابعة: ${result.orderId}`, '🎉');
    } else if (result && result.error) {
      // Real validation error (e.g. phone/address/item) — surface it clearly instead of bypassing to WhatsApp!
      showToast(result.error, '⚠️');
      return;
    } else {
      throw new Error('تعذر تسجيل الطلب في الخادم');
    }
  } catch (err) {
    console.warn('[Order Fallback] Backend unreachable, using direct WhatsApp fallback:', err);

    // Resilient Fallback ONLY when backend cannot be reached
    fallbackDirectWhatsApp(nameVal, cleanPhone, areaVal, addrVal, notesVal, branchName);
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalBtnText;
    }
  }
}

function fallbackDirectWhatsApp(nameVal, cleanPhone, areaVal, addrVal, notesVal, branchName = 'فرع الدائري (دخلة ابشواي)') {
  const total = state.cart.reduce((s, c) => s + c.price * c.qty, 0);
  const itemsText = state.cart
    .map(c => {
      let extra = '';
      if (c.grind || c.seasoning) {
        extra = `\n    └─ [${c.grind || 'طحن قياسي'} | ${c.seasoning || 'سادة'}]`;
      }
      return `▫️ *${c.name}* (${c.weightLabel})\n    العدد: ${c.qty} × ${c.price} ج = *${c.price * c.qty} ج.م*${extra}`;
    })
    .join('\n\n');

  const fallbackCode = `LAV-DIRECT-${Math.floor(1000 + Math.random() * 9000)}`;

  const message =
    `☕ *طلب بن قهوة جديد من بن لفازا - LAVAZZA* ☕\n` +
    `*كود الطلب:* ${fallbackCode}\n` +
    `*الفرع المجهز للطلب:* ${branchName} 🏛️ (أقرب فرع لتوصيل أسرع)\n` +
    `═══════════════════════\n` +
    `📦 *تفاصيل الطلبية:*\n\n` +
    `${itemsText}\n\n` +
    `═══════════════════════\n` +
    `💰 *الإجمالي المستحق: ${total} جنيه مصري*\n` +
    `═══════════════════════\n\n` +
    `👤 *بيانات العميل والتوصيل:*\n` +
    `• *الاسم:* ${nameVal}\n` +
    `• *الموبايل:* ${cleanPhone}\n` +
    `• *المنطقة:* ${areaVal} - الفيوم\n` +
    `• *العنوان:* ${addrVal}\n` +
    `• *ملاحظات:* ${notesVal || 'لا توجد ملاحظات إضافية'}\n\n` +
    `🕒 *تاريخ ووقت الطلب:* ${new Date().toLocaleString('ar-EG')}\n` +
    `🛵 *خدمة الدليفري السريع لبن لفازا بالفيوم*`;

  const waUrl = `https://wa.me/${BON_LAVAZZA_DATA.brand.whatsappOrders}?text=${encodeURIComponent(message)}`;

  state.cart = [];
  saveCartToStorage();
  updateCartUI();
  closeCartDrawer();

  openOrderSuccessModal(fallbackCode, waUrl);
  window.open(waUrl, '_blank');
}

// ==========================================================================
// Order Tracker & Success Modal Controllers
// ==========================================================================
function openOrderSuccessModal(orderId, whatsappUrl) {
  const modal = document.getElementById('orderSuccessModal');
  const codeEl = document.getElementById('successOrderId');
  const waBtn = document.getElementById('successWhatsAppBtn');

  if (codeEl) codeEl.textContent = orderId;
  if (waBtn) waBtn.href = whatsappUrl || '#';
  if (modal) modal.classList.add('active');
}

function closeOrderSuccessModal() {
  const modal = document.getElementById('orderSuccessModal');
  if (modal) modal.classList.remove('active');
}

function copyOrderId() {
  const codeEl = document.getElementById('successOrderId');
  if (!codeEl) return;
  const text = codeEl.textContent;
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById('btnCopyOrderId');
    if (btn) {
      btn.textContent = 'تم النسخ! ✓';
      setTimeout(() => { btn.textContent = 'نسخ الكود 📋'; }, 2000);
    }
    showToast('تم نسخ كود الطلب إلى الحافظة', '📋');
  });
}

function openOrderTrackerModal(defaultId = '') {
  const modal = document.getElementById('orderTrackerModal');
  const input = document.getElementById('trackerInput');
  const container = document.getElementById('trackerResultContainer');
  const lastOrder = defaultId || localStorage.getItem('lavazza_last_order') || '';

  if (input) {
    if (defaultId) {
      input.value = defaultId;
    } else if (lastOrder && !input.value) {
      input.value = lastOrder;
    }
  }

  if (modal) {
    modal.classList.add('active');
  }

  if (defaultId) {
    executeOrderTrack();
  } else if (!input || !input.value) {
    if (container) {
      container.style.display = 'none';
      container.innerHTML = '';
    }
  }
}

let trackerPollTimer = null;

function stopOrderTrackerPolling() {
  if (trackerPollTimer) {
    clearInterval(trackerPollTimer);
    trackerPollTimer = null;
  }
}

function closeOrderTrackerModal() {
  stopOrderTrackerPolling();
  const modal = document.getElementById('orderTrackerModal');
  if (modal) modal.classList.remove('active');
}

async function executeOrderTrack(silentRefresh = false) {
  const input = document.getElementById('trackerInput');
  const container = document.getElementById('trackerResultContainer');
  if (!input || !container) return;

  const query = input.value.trim();
  if (!query) {
    if (!silentRefresh) showToast('يرجى إدخال كود الطلب أو رقم الهاتف', '⚠️');
    return;
  }

  if (!silentRefresh) {
    stopOrderTrackerPolling();
    container.style.display = 'block';
    container.innerHTML = `
      <div style="text-align: center; padding: 25px; color: var(--cream-muted);">
        <div style="font-size: 28px; margin-bottom: 8px;">⏳</div>
        <p style="font-size: 13px;">جارٍ البحث عن تفاصيل طلبك بالمحمصة...</p>
      </div>
    `;
  }

  try {
    const isPhone = /^[0-9+]+$/.test(query) && query.replace(/\D/g, '').length >= 8;
    const encQuery = encodeURIComponent(query);
    const isLocalHostOrFile = ['localhost', '127.0.0.1', ''].includes(window.location.hostname) || window.location.protocol === 'file:';

    // Multi-candidate endpoints (Node Hub, local dev origins, Apache Rewrite, direct PHP)
    const candidateUrls = [];
    if (window.location.protocol !== 'file:') {
      candidateUrls.push(
        `/api/track?query=${encQuery}&phone=${encQuery}&id=${encQuery}`,
        `/api/track.php?query=${encQuery}&phone=${encQuery}&id=${encQuery}`,
        `/api/orders?id=${encQuery}`,
        `/api/orders.php?id=${encQuery}`,
        `/api/orders/${encQuery}`
      );
    }
    if (isLocalHostOrFile) {
      candidateUrls.push(
        `http://127.0.0.1:3000/api/track?query=${encQuery}&phone=${encQuery}&id=${encQuery}`,
        `http://localhost:3000/api/track?query=${encQuery}&phone=${encQuery}&id=${encQuery}`
      );
    }

    let data = null;
    let serverError = null;

    for (const u of candidateUrls) {
      try {
        const res = await fetch(u, { headers: { 'Accept': 'application/json' }, cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (json && json.success) {
            data = json;
            break;
          } else if (json && json.error) {
            serverError = json.error;
          }
        }
      } catch (e) {
        // Continue fallback
      }
    }

    if (!data || !data.success) {
      if (!silentRefresh) {
        container.innerHTML = `
          <div style="background: rgba(229,57,53,0.1); border: 1px solid rgba(229,57,53,0.3); border-radius: var(--radius-md); padding: 16px; text-align: center; color: var(--danger);">
            <div style="font-size: 24px; margin-bottom: 6px;">❌</div>
            <b style="font-size: 14px;">لم يتم العثور على طلب مطابق</b>
            <p style="font-size: 12px; margin-top: 4px; color: var(--cream-muted);">${serverError || 'تأكد من إدخال كود الطلب (مثل LAV-...) أو رقم الهاتف المسجل به'}</p>
          </div>
        `;
      }
      return;
    }

    if (isPhone) {
      if (!data.orders || data.orders.length === 0) {
        container.innerHTML = `<p style="text-align: center; padding: 15px; color: var(--cream-muted);">لا توجد طلبات سابقة مسجلة بهذا الهاتف.</p>`;
        return;
      }
      container.innerHTML = `
        <h4 style="font-size: 14px; margin-bottom: 12px; color: var(--gold-primary);">تم العثور على ${data.orders.length} طلبات مسجلة:</h4>
        <div style="display: flex; flex-direction: column; gap: 8px;">
          ${data.orders.map(o => `
            <div style="background: var(--bg-subtle); border: 1px solid var(--gold-border); padding: 12px; border-radius: var(--radius-sm); display: flex; justify-content: space-between; align-items: center;">
              <div>
                <b style="color: var(--text-main); font-family: monospace;">${o.id}</b>
                <div style="font-size: 11px; color: var(--cream-muted);">${new Date(o.createdAt).toLocaleDateString('ar-EG')}</div>
              </div>
              <button class="btn-glass-cta" onclick="document.getElementById('trackerInput').value='${o.id}'; executeOrderTrack();" style="padding: 6px 12px; font-size: 11px;">
                عرض الحالة 🔍
              </button>
            </div>
          `).join('')}
        </div>
      `;
      return;
    }

    // Render single order tracking view & keep live polling every 4s while modal stays open
    const o = data.order;
    const statusMap = {
      pending: { step: 1, label: 'قيد المراجعة والتأكيد', icon: '⏳', desc: 'تم استلام الطلب وبانتظار تأكيد الفرع' },
      pending_web: { step: 1, label: 'قيد المراجعة والتأكيد', icon: '⏳', desc: 'تم إرسال الطلب إلى الفرع وبانتظار التأكيد' },
      preparing: { step: 2, label: 'جاري التحميص والطحن', icon: '☕', desc: 'بدأ الباريستا بتجهيز وطحن طلبك الآن داخل الفرع' },
      ready: { step: 2.5, label: 'جاهز وبانتظار الطيار', icon: '📦', desc: 'الطلب جاهز ومغلف، بانتظار خروج كابتن التوصيل' },
      delivering: { step: 3, label: 'خرج مع مندوب التوصيل', icon: '🛵', desc: 'طلبك الآن مع الطيار وفي الطريق إليك' },
      completed: { step: 4, label: 'تم التسليم بالهناء والشفاء', icon: '✅', desc: 'نتمنى لك فنجان قهوة استثنائي!' },
      cancelled: { step: 0, label: 'تم إلغاء الطلب', icon: '❌', desc: 'يرجى التواصل مع خدمة العملاء للمزيد من التفاصيل' }
    };
    const s = statusMap[o.status] || { step: 1, label: o.status, icon: '☕', desc: '' };
    const latestHist = Array.isArray(o.history) && o.history.length > 0 ? o.history[o.history.length - 1] : null;
    const historyHtml = Array.isArray(o.history) && o.history.length > 0 ? `
      <div style="margin-top: 10px; border-top: 1px dashed rgba(212,175,55,0.22); padding-top: 8px; display: flex; flex-direction: column; gap: 4px;">
        ${o.history.slice(-4).reverse().map(h => `
          <div style="display:flex; justify-content:space-between; gap:8px; font-size:11px; color:var(--cream-muted);">
            <span>• ${h.note || h.status}</span>
            <span dir="ltr">${h.timestamp ? new Date(h.timestamp).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
          </div>
        `).join('')}
      </div>
    ` : '';

    container.innerHTML = `
      <div style="background: var(--bg-subtle); border: 1px solid var(--gold-border); border-radius: var(--radius-md); padding: 18px; margin-top: 10px;">
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--gold-border); padding-bottom: 12px; margin-bottom: 14px;">
          <div>
            <b style="font-size: 15px; color: var(--gold-primary); font-family: monospace;">${o.id}</b>
            <div style="font-size: 11px; color: var(--cream-muted); margin-top: 2px;">الفرع: ${o.branchName}</div>
          </div>
          <span style="background: var(--gold-glow); border: 1px solid var(--gold-primary); color: var(--gold-primary); padding: 4px 10px; border-radius: 20px; font-size: 12px; font-weight: 800;">
            ${s.icon} ${s.label}
          </span>
        </div>

        <!-- Progress Steps -->
        <div style="display: flex; justify-content: space-between; position: relative; margin: 20px 0 25px; padding: 0 10px;">
          <div style="position: absolute; top: 14px; left: 20px; right: 20px; height: 3px; background: var(--bg-card); z-index: 1;"></div>
          <div style="position: absolute; top: 14px; right: 20px; width: ${Math.min(100, Math.max(0, (s.step - 1) * 33.3)) }%; height: 3px; background: var(--gold-primary); z-index: 2; transition: width 0.5s ease;"></div>
          
          <div style="position: relative; z-index: 3; text-align: center;">
            <div style="width: 30px; height: 30px; border-radius: 50%; background: ${s.step >= 1 ? 'var(--gold-primary)' : 'var(--bg-card)'}; color: ${s.step >= 1 ? '#000' : 'var(--cream-muted)'}; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 900; margin: 0 auto 6px;">1</div>
            <span style="font-size: 10px; color: var(--cream-soft);">التأكيد</span>
          </div>

          <div style="position: relative; z-index: 3; text-align: center;">
            <div style="width: 30px; height: 30px; border-radius: 50%; background: ${s.step >= 2 ? 'var(--gold-primary)' : 'var(--bg-card)'}; color: ${s.step >= 2 ? '#000' : 'var(--cream-muted)'}; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 900; margin: 0 auto 6px;">2</div>
            <span style="font-size: 10px; color: var(--cream-soft);">التحضير</span>
          </div>

          <div style="position: relative; z-index: 3; text-align: center;">
            <div style="width: 30px; height: 30px; border-radius: 50%; background: ${s.step >= 3 ? 'var(--gold-primary)' : 'var(--bg-card)'}; color: ${s.step >= 3 ? '#000' : 'var(--cream-muted)'}; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 900; margin: 0 auto 6px;">3</div>
            <span style="font-size: 10px; color: var(--cream-soft);">مع الطيار</span>
          </div>

          <div style="position: relative; z-index: 3; text-align: center;">
            <div style="width: 30px; height: 30px; border-radius: 50%; background: ${s.step >= 4 ? 'var(--gold-primary)' : 'var(--bg-card)'}; color: ${s.step >= 4 ? '#000' : 'var(--cream-muted)'}; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 900; margin: 0 auto 6px;">4</div>
            <span style="font-size: 10px; color: var(--cream-soft);">التسليم</span>
          </div>
        </div>

        <p style="font-size: 12.5px; color: var(--gold-light); text-align: center; margin-bottom: 10px; font-weight: 700;">
          ${(latestHist && latestHist.note) || s.desc}
        </p>
        ${o.courierName ? `<div style="text-align:center; font-size:12px; color:#67e8f9; margin-bottom:10px;">🛵 كابتن التوصيل: <b>${o.courierName}</b> ${o.courierPhone ? `(${o.courierPhone})` : ''}</div>` : ''}

        <!-- Items Summary -->
        <div style="background: var(--bg-card); padding: 12px; border-radius: var(--radius-sm); font-size: 12px; margin-bottom: 14px;">
          <b style="display: block; margin-bottom: 6px; color: var(--text-main);">المنتجات المطلوبة (${o.items.length}):</b>
          ${o.items.map(it => `
            <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: var(--cream-soft);">
              <span>• ${it.name} (${it.weightLabel || 'أداة'}) × ${it.quantity}</span>
              <span style="color: var(--gold-primary); font-weight: 700;">${it.subtotal} ج.م</span>
            </div>
          `).join('')}
          <div style="border-top: 1px dashed var(--gold-border); margin-top: 8px; padding-top: 8px; display: flex; justify-content: space-between; font-weight: 900; color: var(--gold-bright);">
            <span>المبلغ الإجمالي:</span>
            <span>${o.pricing.grandTotal} ج.م</span>
          </div>
          ${historyHtml}
        </div>

        <div style="display: flex; gap: 8px;">
          <a href="tel:01012706862" class="btn-glass-cta" style="flex: 1; justify-content: center; font-size: 12px; text-decoration: none;">
            📞 اتصال بالفرع
          </a>
          <a href="https://wa.me/201018215013?text=${encodeURIComponent(`أهلاً بك، أستفسر عن طلبي رقم ${o.id}`)}" target="_blank" class="btn-gold-cta" style="flex: 1; justify-content: center; font-size: 12px; text-decoration: none;">
            💬 واتساب المحمصة
          </a>
        </div>
      </div>
    `;

    // Live auto-refresh while tracking modal stays open on active order
    if (['completed', 'cancelled'].includes(o.status)) {
      stopOrderTrackerPolling();
    } else if (!trackerPollTimer) {
      trackerPollTimer = setInterval(() => {
        const modalEl = document.getElementById('orderTrackerModal');
        if (modalEl && modalEl.classList.contains('active')) {
          executeOrderTrack(true);
        } else {
          stopOrderTrackerPolling();
        }
      }, 4000);
    }
  } catch (err) {
    if (!silentRefresh) {
      container.innerHTML = `<p style="text-align: center; padding: 15px; color: var(--danger);">حدث خطأ أثناء فحص حالة الطلب. يرجى المحاولة ثانية.</p>`;
    }
  }
}

function showError(inputEl, errorId, show) {
  const errorEl = document.getElementById(errorId);
  if (show) {
    inputEl.classList.add('error');
    if (errorEl) errorEl.classList.add('visible');
  } else {
    inputEl.classList.remove('error');
    if (errorEl) errorEl.classList.remove('visible');
  }
}

function clearInputError(inputEl, errorId) {
  inputEl.classList.remove('error');
  const errorEl = document.getElementById(errorId);
  if (errorEl) errorEl.classList.remove('visible');
}

// ==========================================================================
// Smooth Scrolling Helper
// ==========================================================================
function scrollToSection(id) {
  const el = document.getElementById(id);
  if (el) {
    const yOffset = -75;
    const y = el.getBoundingClientRect().top + window.pageYOffset + yOffset;
    window.scrollTo({ top: y, behavior: 'smooth' });
  }
}

// ==========================================================================
// Event Listeners Setup
// ==========================================================================
function setupEventListeners() {
  // Capsule Filter Tabs
  const filterTabs = document.querySelectorAll('.btn-capsule-filter');
  filterTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      filterTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      state.beanCategoryFilter = tab.getAttribute('data-category');
      renderBeans();
    });
  });

  // Beans Live Search
  if (DOM.beanSearchInput) {
    DOM.beanSearchInput.addEventListener('input', e => {
      state.beanSearchQuery = e.target.value;
      renderBeans();
    });
  }

  // Menu Live Search
  if (DOM.menuSearchInput) {
    DOM.menuSearchInput.addEventListener('input', e => {
      state.menuSearchQuery = e.target.value;
      renderMenu();
    });
  }

  // Close Modals on Overlay Click
  window.addEventListener('click', e => {
    if (e.target === DOM.cartOverlay) closeCartDrawer();
    if (e.target === DOM.customizerModal) closeBeanCustomizer();
    if (e.target === DOM.branchesModal) closeBranchesModal();
    if (e.target === DOM.wholesaleModal) closeWholesaleModal();
    if (e.target.id === 'orderTrackerModal') closeOrderTrackerModal();
    if (e.target.id === 'orderSuccessModal') closeOrderSuccessModal();
  });

  // Escape key to close modals
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeCartDrawer();
      closeBeanCustomizer();
      closeBranchesModal();
      closeWholesaleModal();
      closeOrderTrackerModal();
      closeOrderSuccessModal();
    }
  });

  // Check URL parameters or hash for direct order tracking e.g. /?id=LAV-... or #tracker
  const urlParams = new URLSearchParams(window.location.search);
  const trackId = urlParams.get('id') || urlParams.get('track');
  if (trackId) {
    setTimeout(() => {
      openOrderTrackerModal(trackId);
    }, 500);
  } else if (window.location.hash === '#tracker' || window.location.hash === '#orderTrackerModal') {
    setTimeout(() => {
      openOrderTrackerModal();
    }, 400);
  }

  // Listen to hash changes (e.g. clicking tracker link from footer or nav)
  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#tracker' || window.location.hash === '#orderTrackerModal') {
      openOrderTrackerModal();
    }
  });
}
