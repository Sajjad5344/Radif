/* ردیف — اسکریپت اصلی سایت فروشگاه */

const state = { categories: [], products: [], invoices: [], sellers: [], myInvoices: [] };
const cart = [];
let draftInvoice = [];
const soldMap = {};

let token = localStorage.getItem('radif_token') || '';
let currentUser = null;
let pendingImage; // undefined = تغییر نکرده، '' = حذف، dataURL = تصویر جدید
let afterAuth = null;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const fmt = (n) => Number(n || 0).toLocaleString('fa-IR');
const money = (n) => `${fmt(n)} تومان`;

const catName = (id) => (state.categories.find((x) => x.id === id) || {}).name || 'بدون دسته';
// قیمت نهایی — آینهٔ finalPriceOf سرور؛ فقط برای نمایش، هرگز به‌عنوان مبلغ ارسالی
const finalPriceOf = (price, discountPercent) => {
  const p = Math.max(0, Math.floor(Number(price) || 0));
  const d = Math.max(0, Math.min(90, Math.floor(Number(discountPercent) || 0)));
  return Math.round((p * (100 - d)) / 100);
};
// قیمت قابل پرداخت یک محصول (اگر سرور finalPrice داده باشد همان، وگرنه محاسبهٔ محلی)
const priceOf = (p) => (p && p.finalPrice != null ? p.finalPrice : finalPriceOf(p && p.price, p && p.discountPercent));
const productById = (id) => state.products.find((p) => p.id === id);
const isSeller = () => currentUser && currentUser.role === 'seller';
// مهمان تعداد دقیق نمی‌بیند؛ فقط «موجود/ناموجود» — فروشنده عدد واقعی دارد
const stockOf = (p) => (p.quantity != null ? p.quantity : p.available ? Infinity : 0);

// هشدار کم‌موجودی از مقدار واقعی دیتابیس: ۰ ناموجود، ۱-۲ «فقط X باقی مانده»، ۳ «۳ عدد باقی مانده»، ۴ به بالا بدون هشدار
function stockNote(p) {
  let s;
  if (p.quantity != null) s = p.quantity; // فروشنده: مقدار واقعی دیتابیس
  else if (p.available === false) s = 0;
  else if (p.lowStockQty != null) s = p.lowStockQty; // خریدار: فقط پرچم ≤۳ از سرور
  else return '';
  if (s <= 0) return 'ناموجود';
  if (s === 1 || s === 2) return `فقط ${fmt(s)} باقی مانده`;
  if (s === 3) return `${fmt(3)} باقی مانده`;
  return '';
}

const STAR_SVG = '<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 5.9 6.5.95-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.05 1.1-6.5-4.7-4.6 6.5-.95z"/></svg>';
const starRow = () => STAR_SVG.repeat(5);
// ستاره‌های نیمه‌پر با کلیپ عرضی — بدون ایموجی
function starsHtml(avg, count, opts = {}) {
  const a = Number(avg) || 0;
  const pct = Math.max(0, Math.min(100, (a / 5) * 100));
  const num = opts.num !== false && count ? `<span class="stars-num">${a.toLocaleString('fa-IR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} (${fmt(count)})</span>` : '';
  const label = opts.label ? `<span class="stars-label">${escapeHtml(opts.label)}</span>` : '';
  return `<span class="stars${opts.small ? ' small' : ''}" aria-label="امتیاز ${a} از ۵">
    <span class="stars-track">${starRow()}</span>
    <span class="stars-fill" style="width:${pct}%">${starRow()}</span>
  </span>${num}${label}`;
}

/* ===== آیکون‌های SVG سفارشی (به‌جای ایموجی) ===== */
const svg = (inner, sw = 1.7) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

const ICONS = {
  // دسته‌بندی‌ها
  electronics: svg('<path d="M4 13a8 8 0 0 1 16 0"/><rect x="3" y="13.5" width="4.2" height="7" rx="2"/><rect x="16.8" y="13.5" width="4.2" height="7" rx="2"/><path d="M12 5.5V3"/>'),
  clothing: svg('<path d="M8.5 3.5L5 6l1.8 3.4L8 8.6V20.5h8V8.6l1.2.8L19 6l-3.5-2.5-3.5 1.7z"/>'),
  food: svg('<path d="M4.5 8.5h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M15.5 10h1.8a2.7 2.7 0 0 1 0 5.4h-1.8"/><path d="M7.5 5.2c0-1 .8-1.4.8-2.2M10.8 5.2c0-1 .8-1.4.8-2.2"/>'),
  home: svg('<path d="M4 11l8-7 8 7"/><path d="M6.5 9.6V20h11V9.6"/><path d="M10 20v-5h4v5"/>'),
  defaultCat: svg('<path d="M3.5 12.2V5.5A2 2 0 0 1 5.5 3.5h6.7l8.3 8.3a1.7 1.7 0 0 1 0 2.4l-6.3 6.3a1.7 1.7 0 0 1-2.4 0z"/><circle cx="8.3" cy="8.3" r="1.4"/>'),
  // محصول / سبد / حساب
  box: svg('<path d="M3.5 8L12 3.5 20.5 8v8L12 20.5 3.5 16z"/><path d="M3.5 8l8.5 4.8L20.5 8"/><path d="M12 12.8v7.7"/>', 1.6),
  tag: svg('<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0l-7-7A2 2 0 0 1 3 12.2V5a2 2 0 0 1 2-2h7.2a2 2 0 0 1 1.4.6l7 7a2 2 0 0 1 0 2.8z"/><circle cx="8" cy="8" r="1.4"/>', 1.7),
  cart: svg('<circle cx="9.5" cy="20" r="1.6"/><circle cx="17" cy="20" r="1.6"/><path d="M3 4h2.2l2.4 11h10.1L20 7.5H6.2"/>', 2),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4.5 20c1.4-3.7 4.2-5.5 7.5-5.5s6.1 1.8 7.5 5.5"/>', 2),
  // آمار و رتبه‌بندی
  trophy: svg('<path d="M7 4h10v5.2a5 5 0 0 1-10 0z"/><path d="M7 6H4.2A2.8 2.8 0 0 0 7 9.4"/><path d="M17 6h2.8A2.8 2.8 0 0 1 17 9.4"/><path d="M9.2 14.4h5.6l1 3.6H8.2z"/><path d="M8.5 20.5h7"/>', 1.8),
  down: svg('<path d="M4 7l5.5 5.5 3.5-3.5L20 16.5"/><path d="M20 12v4.5h-4.5"/>', 1.9),
  wallet: svg('<rect x="3" y="6" width="18" height="13.5" rx="2.5"/><path d="M3 9.5h18"/><path d="M16.5 14.8h2.2"/>', 1.8),
  chart: svg('<path d="M4 20V11"/><path d="M9.3 20V6.5"/><path d="M14.7 20v-5"/><path d="M20 20V9"/><path d="M3 20h18"/>', 1.9),
  // تم
  moon: svg('<path d="M20.5 14.3A8.6 8.6 0 0 1 9.7 3.5a8.6 8.6 0 1 0 10.8 10.8z"/>', 2),
  sun: svg('<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7"/>', 2),
};

function catIcon(name) {
  if (name === 'الکترونیک') return ICONS.electronics;
  if (name === 'پوشاک') return ICONS.clothing;
  if (name === 'خوراکی') return ICONS.food;
  if (name === 'لوازم خانگی') return ICONS.home;
  return ICONS.defaultCat;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toast(msg, kind = 'success') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(el._t);
  el._t = setTimeout(() => (el.hidden = true), 2800);
}

async function api(url, method = 'GET', body) {
  const res = await fetch(url, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && url !== '/api/auth/me') {
      // توکن منقضی شده
      token = '';
      localStorage.removeItem('radif_token');
      currentUser = null;
      renderAuthUI();
    }
    throw new Error(data.error || 'خطایی رخ داد');
  }
  return data;
}

/* ---------------- بارگذاری ---------------- */
async function loadState() {
  const data = await api('/api/state');
  state.categories = data.categories;
  state.products = data.products;
  state.invoices = data.invoices;
  state.sellers = data.sellers || [];
  state.myInvoices = data.myInvoices || [];

  for (const k of Object.keys(soldMap)) delete soldMap[k];
  for (const inv of state.invoices) {
    for (const it of inv.items) soldMap[it.productId] = (soldMap[it.productId] || 0) + it.quantity;
  }
  renderAll();
}

async function refreshAuth() {
  if (!token) {
    currentUser = null;
    return;
  }
  try {
    currentUser = await api('/api/auth/me');
  } catch (e) {
    currentUser = null;
    token = '';
    localStorage.removeItem('radif_token');
  }
}

/* نمونهٔ زندهٔ هیرو: یک کارت واقعی از دیتابیس — تایپوگرافی به‌جای تصویر تزئینی */
function renderHeroDemo() {
  const box = $('#hero-demo');
  if (!box) return;
  const inStock = state.products.filter((p) => stockOf(p) > 0);
  const disc = inStock
    .filter((p) => Number(p.discountPercent) > 0)
    .sort((a, b) => (b.discountPercent || 0) - (a.discountPercent || 0))[0];
  const p = disc || inStock[0] || state.products[0];
  box.innerHTML = p ? productCard(p) : '';
}

function renderAll() {
  renderAuthUI();
  renderHeroDemo();
  renderProductTable();
  renderMyOrders();
  renderOrdersMgmt();
  renderCategories();
  renderInvoiceProductSelect();
  renderInvoiceDraft();
  renderInvoices();
  renderStats();
  renderShopCats();
  renderShop();
  renderCart();
}

/* ---------------- تم (دارک پیش‌فرض) ---------------- */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('radif_theme', theme);
  $('#ts-knob').innerHTML = theme === 'dark' ? ICONS.moon : ICONS.sun;
  $('#ts-label').textContent = theme === 'dark' ? 'حالت تاریک' : 'حالت روشن';
}
$('#theme-toggle').addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});

/* کلیک روی لوگو = بازگشت به خانه (فروشگاه) */
$('#brand-home').addEventListener('click', () => (location.hash = '#/'));

/* ---------------- مسیریابی و نمایش بخش‌ها ---------------- */
function setNavActive(name) {
  $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.nav === name));
}

function showShop() {
  $$('.view').forEach((v) => v.classList.remove('active'));
  $('#view-shop').classList.add('active');
  document.body.classList.add('shop-mode');
  setNavActive('shop');
}

function showProductPage(id) {
  const p = productById(id);
  if (!p) {
    location.hash = '#/';
    return;
  }
  $$('.view').forEach((v) => v.classList.remove('active'));
  $('#view-product').classList.add('active');
  document.body.classList.add('shop-mode');
  setNavActive('');
  renderProductPage(p);
  window.scrollTo({ top: 0 });
}

function navigateSeller() {
  if (!currentUser) {
    toast('برای ورود به پنل فروشنده ابتدا وارد حساب شوید', 'error');
    openAuth('login', navigateSeller);
    return;
  }
  if (!isSeller()) {
    toast('این اکانت فروشنده نیست — اکانت فروشنده لازم است', 'error');
    return;
  }
  location.hash = '#/seller';
}

function route() {
  const h = location.hash || '#/';
  if (h.startsWith('#/product/')) return showProductPage(h.slice('#/product/'.length));
  if (h.startsWith('#/search')) return showSearchPage(h);
  if (h.startsWith('#/checkout')) return showCheckoutPage();
  if (h === '#/orders') {
    if (!currentUser || isSeller()) {
      location.hash = '#/';
      return;
    }
    $$('.view').forEach((v) => v.classList.remove('active'));
    $('#view-orders').classList.add('active');
    document.body.classList.remove('shop-mode');
    setNavActive('orders');
    renderMyOrders();
    window.scrollTo({ top: 0 });
    return;
  }
  if (h === '#/seller' || h.startsWith('#/seller/')) {
    if (!currentUser || !isSeller()) {
      location.hash = '#/';
      navigateSeller();
      return;
    }
    $$('.view').forEach((v) => v.classList.remove('active'));
    $('#view-seller').classList.add('active');
    document.body.classList.remove('shop-mode');
    setNavActive('seller');
    // #/seller/low-stock یک تب را مستقیم باز می‌کند (لینک‌پذیر و قابل اشتراک)
    const sub = h.startsWith('#/seller/') ? h.slice('#/seller/'.length) : '';
    if (sub && openSellerPage(sub)) {
      if (sub === 'low-stock') {
        // ابتدا فهرستِ کش‌شده (اگر هست)، سپس تازه‌سازی از سرور
        renderLowStock();
        renderStats().then(() => renderLowStock());
      }
      if (sub === 'orders') renderOrdersMgmt();
      return;
    }
    renderStats();
    return;
  }
  showShop();
}
window.addEventListener('hashchange', route);

$$('.nav-btn').forEach((b) =>
  b.addEventListener('click', () => {
    if (b.dataset.nav === 'seller') navigateSeller();
    else if (b.dataset.nav === 'orders') location.hash = '#/orders';
    else location.hash = '#/';
  })
);
$('#back-shop').addEventListener('click', () => (location.hash = '#/'));

/* ---------------- صفحه جستجو ---------------- */
const searchState = { q: '' };

function syncSearchHash() {
  const h = '#/search?q=' + encodeURIComponent(searchState.q);
  if (location.hash !== h) history.replaceState(null, '', h);
}

function showSearchPage(hash) {
  const qi = hash.indexOf('?q=');
  if (qi > -1) {
    try {
      searchState.q = decodeURIComponent(hash.slice(qi + 3));
    } catch (err) {
      searchState.q = ''; // هش خراب (درصد ناقص) نباید سایت را از کار بیندازد
    }
  }
  $$('.view').forEach((v) => v.classList.remove('active'));
  $('#view-search').classList.add('active');
  document.body.classList.add('shop-mode');
  setNavActive('shop');
  $('#sp-search').value = searchState.q;
  renderSearch();
  window.scrollTo({ top: 0 });
  $('#sp-search').focus();
}

function renderSearch() {
  const q = searchState.q.trim().toLowerCase();
  const list = q
    ? state.products.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q) ||
          catName(p.categoryId).toLowerCase().includes(q)
      )
    : [...state.products];

  $('#search-count').innerHTML = searchState.q.trim()
    ? `«<b>${escapeHtml(searchState.q.trim())}</b>» — <b>${fmt(list.length)}</b> محصول یافت شد`
    : `<b>${fmt(list.length)}</b> محصول`;

  $('#search-grid').innerHTML = list.map(productCard).join('');
  $('#search-empty').hidden = list.length > 0;
}

$('#search-page-form').addEventListener('submit', (e) => {
  e.preventDefault();
  searchState.q = $('#sp-search').value;
  syncSearchHash();
  renderSearch();
});
$('#sp-search').addEventListener('input', (e) => {
  searchState.q = e.target.value;
  syncSearchHash(); // بازگشت/اشتراک‌گذاری مرورگر با عبارت جستجو هماهنگ می‌ماند
  renderSearch();
});

/* ---------------- صفحه تسویه حساب ---------------- */
const DELIVERY_FEE = { courier: 89000, post: 45000, pickup: 0 };
const DELIVERY_LABEL = { courier: 'پیک موتوری', post: 'پست پیشتاز', pickup: 'تحویل حضوری' };
let lastOrder = null;

function currentDelivery() {
  const el = document.querySelector('input[name="delivery"]:checked');
  return el ? el.value : 'courier';
}

function renderCheckout() {
  const { total, count } = cartTotals();
  const fee = DELIVERY_FEE[currentDelivery()];
  $('#co-items').innerHTML = cart
    .map((c) => {
      const p = productById(c.productId);
      if (!p) return '';
      return `<div class="co-item"><span>${escapeHtml(p.name)} × ${fmt(c.quantity)}</span><b>${money(priceOf(p) * c.quantity)}</b></div>`;
    })
    .join('');
  $('#co-goods').textContent = money(total);
  $('#co-fee').textContent = fee === 0 ? 'رایگان' : money(fee);
  $('#co-grand').textContent = money(total + fee);
  if (!count) return;
}

function showCheckoutPage() {
  $$('.view').forEach((v) => v.classList.remove('active'));
  $('#view-checkout').classList.add('active');
  document.body.classList.remove('shop-mode');
  setNavActive('');

  if (lastOrder && !cart.length) {
    $('#checkout-main').hidden = true;
    $('#checkout-success').hidden = false;
    window.scrollTo({ top: 0 });
    return;
  }
  if (!cart.length) {
    toast('سبد خرید شما خالی است', 'error');
    location.hash = '#/';
    return;
  }
  if (!currentUser) {
    toast('برای تسویه حساب ابتدا وارد حساب شوید', 'error');
    openAuth('login', () => (location.hash = '#/checkout'));
    location.hash = '#/';
    return;
  }
  $('#checkout-main').hidden = false;
  $('#checkout-success').hidden = true;
  if (!$('#co-name').value) $('#co-name').value = currentUser.username;
  renderCheckout();
  window.scrollTo({ top: 0 });
}

$$('input[name="delivery"]').forEach((r) =>
  r.addEventListener('change', () => renderCheckout())
);
/* قالب‌بندی ورودی‌های تحویل */
const toLatin = (s) => String(s)
  .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
  .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
const onlyDigits = (v) => toLatin(v).replace(/[^\d]/g, '');
$('#co-postal').addEventListener('input', (e) => {
  e.target.value = onlyDigits(e.target.value).slice(0, 10);
});
$('#co-phone').addEventListener('input', (e) => {
  e.target.value = onlyDigits(e.target.value).slice(0, 11);
});

const DELIVERY_TIME_LABEL = { asap: 'فوری', morning: 'صبح', afternoon: 'عصر' };

$('#checkout-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!cart.length) return toast('سبد خرید خالی است', 'error');
  const name = $('#co-name').value.trim();
  const phone = onlyDigits($('#co-phone').value).slice(0, 11);
  const address = $('#co-address').value.trim();
  const postal = onlyDigits($('#co-postal').value).slice(0, 10);
  const delivery = currentDelivery();
  const needsAddress = delivery === 'courier' || delivery === 'post';

  if (name.length < 3) return toast('نام و نام خانوادگی را وارد کنید', 'error');
  if (!/^09\d{9}$/.test(phone)) return toast('شماره موبایل معتبر وارد کنید (مثال: ۰۹۱۲۱۲۳۴۵۶۷)', 'error');
  if (needsAddress) {
    if (address.length < 10) return toast('آدرس کامل را وارد کنید', 'error');
    if (!/^\d{10}$/.test(postal)) return toast('کد پستی باید ۱۰ رقم باشد (بدون نیاز به صفر ابتدایی)', 'error');
  }

  const checkout = {
    phone,
    address: needsAddress ? address : '',
    city: $('#co-city').value.trim(),
    postalCode: needsAddress ? postal : '',
    delivery,
    deliveryTime: $('#co-time').value,
  };

  try {
    const r = await api('/api/orders/checkout', 'POST', {
      items: cart.map((c) => ({ id: c.productId, quantity: c.quantity })),
      customer: name,
      checkout,
    });
    lastOrder = { id: r.id, total: r.total, delivery, deliveryTime: checkout.deliveryTime };
    cart.length = 0;
    renderCart();
    $('#checkout-main').hidden = true;
    $('#checkout-success').hidden = false;
    $('#success-line').innerHTML = `سفارش شماره <b>${fmt(r.id)}</b> با مبلغ <b>${money(r.total)}</b> ثبت شد.`;
    $('#success-sub').textContent = `روش تحویل: ${DELIVERY_LABEL[delivery]} · بازهٔ ${DELIVERY_TIME_LABEL[checkout.deliveryTime] || checkout.deliveryTime} — کالاها به‌زودی بسته‌بندی و ارسال می‌شوند.`;
    window.scrollTo({ top: 0 });
    toast('سفارش با موفقیت ثبت شد');
    await loadState();
  } catch (e) {
    toast(e.message, 'error');
  }
});

$('#success-home').addEventListener('click', () => {
  lastOrder = null;
  location.hash = '#/';
});

$$('.sub-btn').forEach((b) =>
  b.addEventListener('click', () => {
    $$('.sub-btn').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    $$('.page').forEach((p) => p.classList.remove('active'));
    $(`#page-${b.dataset.page}`).classList.add('active');
    if (b.dataset.page === 'stats') renderStats();
    if (b.dataset.page === 'low-stock') {
      renderLowStock();
      renderStats().then(renderLowStock); // تازه‌سازی از سرور
    }
    if (b.dataset.page === 'orders') renderOrdersMgmt();
  })
);

/* ---------------- حساب کاربری ---------------- */
function renderAuthUI() {
  $('#nav-seller').hidden = !isSeller();
  $('#nav-orders').hidden = !(currentUser && !isSeller());
  $('#auth-box').hidden = !!currentUser;
  $('#user-box').hidden = !currentUser;
  if (currentUser) {
    const label = currentUser.role === 'seller' ? 'فروشنده' : 'خریدار';
    $('#user-chip').textContent = `${currentUser.username} · ${label}`;
  }
}

function openAuth(mode = 'login', after = null) {
  afterAuth = after;
  setAuthMode(mode);
  $('#auth-backdrop').hidden = false;
  $('#a-username').focus();
}
function closeAuth() {
  $('#auth-backdrop').hidden = true;
  afterAuth = null;
}
function setAuthMode(mode) {
  $$('.auth-tab').forEach((t) => t.classList.toggle('active', t.dataset.auth === mode));
  $('#auth-title').textContent = mode === 'login' ? 'ورود به حساب' : 'ساخت اکانت جدید';
  $('#auth-submit').textContent = mode === 'login' ? 'ورود' : 'ساخت اکانت';
  $('#auth-form').dataset.mode = mode;
}

$('#auth-open').addEventListener('click', () => openAuth('login'));
$('#auth-close').addEventListener('click', closeAuth);
$('#auth-backdrop').addEventListener('click', (e) => {
  if (e.target === $('#auth-backdrop')) closeAuth();
});
$$('.auth-tab').forEach((t) => t.addEventListener('click', () => setAuthMode(t.dataset.auth)));

$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mode = e.target.dataset.mode || 'login';
  const username = $('#a-username').value;
  const password = $('#a-password').value;
  try {
    const res =
      mode === 'login'
        ? await api('/api/auth/login', 'POST', { username, password })
        : await api('/api/auth/register', 'POST', { username, password });
    token = res.token;
    localStorage.setItem('radif_token', token);
    currentUser = res.user;
    $('#a-password').value = '';
    const after = afterAuth;
    $('#auth-backdrop').hidden = true;
    afterAuth = null;
    await loadState(); // رفرش خودکار: سفارش‌ها، دکمه‌ها و محتوا با نقش جدید
    renderAuthUI();
    toast(
      mode === 'register'
        ? `اکانت خریدار «${res.user.username}» ساخته شد`
        : `خوش آمدید ${res.user.username} — اکانت ${res.user.role === 'seller' ? 'فروشنده' : 'خریدار'}`
    );
    if (after) after();
    else if (!isSeller()) location.hash = '#/';
  } catch (err) {
    toast(err.message, 'error');
  }
});

$('#logout-btn').addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', 'POST', {});
  } catch (e) {}
  token = '';
  currentUser = null;
  localStorage.removeItem('radif_token');
  await loadState(); // رفرش خودکار بعد از خروج
  renderAuthUI();
  toast('خارج شدید');
  if ((location.hash || '') === '#/seller' || (location.hash || '') === '#/orders') location.hash = '#/';
});

/* ---------------- محصولات (فروشنده) ---------------- */
function renderProductTable() {
  const q = ($('#prod-search').value || '').trim().toLowerCase();
  const rows = state.products
    .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q))
    .map((p) => {
      const profit = p.price - p.purchasePrice;
      const stockBadge =
        p.quantity === 0
          ? '<span class="badge red">ناموجود</span>'
          : p.quantity <= 5
          ? `<span class="badge amber">${fmt(p.quantity)} (کم)</span>`
          : `<span class="badge green">${fmt(p.quantity)}</span>`;
      const img = p.image ? `<img class="thumb" src="${p.image}" alt="" />` : '';
      return `<tr>
        <td><b>${img}${escapeHtml(p.name)}</b><div style="font-size:12px;color:var(--muted)">${escapeHtml(p.description || '')}</div></td>
        <td><span class="badge blue">${escapeHtml(catName(p.categoryId))}</span></td>
        <td>${money(p.purchasePrice)}</td>
        <td><b>${money(p.price)}</b></td>
        <td>${stockBadge}</td>
        <td style="color:${profit > 0 ? 'var(--green)' : 'var(--red)'}">${money(profit)}</td>
        <td>
          <div class="row-actions" style="margin:0">
            <button class="btn small ghost" data-action="edit-product" data-id="${p.id}">ویرایش</button>
            <button class="btn small danger" data-action="del-product" data-id="${p.id}">حذف</button>
          </div>
        </td>
      </tr>`;
    });
  $('#products-table tbody').innerHTML =
    rows.join('') || `<tr><td colspan="7" style="text-align:center;color:var(--muted)">محصولی ثبت نشده است</td></tr>`;
}

$('#prod-search').addEventListener('input', renderProductTable);

function openProductModal(product) {
  $('#modal-title').textContent = product ? 'ویرایش محصول' : 'افزودن محصول';
  $('#p-id').value = product ? product.id : '';
  $('#p-name').value = product ? product.name : '';
  $('#p-desc').value = product ? product.description || '' : '';
  $('#p-category').innerHTML =
    '<option value="" disabled selected>دسته‌بندی را انتخاب کنید…</option>' +
    state.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  $('#p-category').value = product ? product.categoryId || '' : '';
  $('#p-purchase').value = product ? product.purchasePrice : '';
  $('#p-price').value = product ? product.price : '';
  $('#p-disc').value = product ? product.discountPercent || 0 : 0;
  $('#p-qty').value = product ? product.quantity : '';
  pendingImage = undefined;
  checkPriceWarn();
  updateFinalPricePreview();
  updateImagePreview(product && product.image ? product.image : null);
  $('#p-image').value = '';
  $('#modal-backdrop').hidden = false;
  $('#p-name').focus();
}
function closeProductModal() {
  $('#modal-backdrop').hidden = true;
}
function updateImagePreview(src) {
  const img = $('#p-image-preview');
  if (src) {
    img.src = src;
    img.hidden = false;
  } else {
    img.removeAttribute('src');
    img.hidden = true;
  }
  // دکمهٔ «حذف عکس» فقط وقتی تصویری (موجود یا در انتظار) وجود دارد دیده می‌شود
  const btn = $('#p-image-remove');
  if (btn) btn.hidden = !src;
  const hint = $('#p-image-hint');
  if (hint) hint.hidden = true; // تا وقتی کاربر حذف نزده، پیام نمایش داده نمی‌شود
}

$('#btn-add-product').addEventListener('click', () => openProductModal(null));
$('#modal-close').addEventListener('click', closeProductModal);
$('#modal-cancel').addEventListener('click', closeProductModal);
$('#modal-backdrop').addEventListener('click', (e) => {
  if (e.target === $('#modal-backdrop')) closeProductModal();
});

window.editProduct = (id) => openProductModal(productById(id));
window.deleteProduct = async (id) => {
  const p = productById(id);
  if (!confirm(`محصول «${p.name}» حذف شود؟`)) return;
  try {
    await api(`/api/products/${id}`, 'DELETE');
    toast('محصول حذف شد');
    await loadState();
  } catch (e) {
    toast(e.message, 'error');
  }
};

/* آپلود تصویر با فشرده‌سازی سمت کلاینت */
function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('فایل انتخاب‌شده تصویر نیست'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خواندن فایل ممکن نشد'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('تصویر قابل پردازش نیست'));
      img.onload = () => {
        const max = 900;
        let w = img.width;
        let h = img.height;
        if (w > max || h > max) {
          const scale = Math.min(max / w, max / h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// حذف عکس: پیش‌نمایش پاک می‌شود، pendingImage = '' (یعنی null برای سرور)
// و در PUT فیلد image:null می‌رود تا سرور فایل قبلی را با removeImageFile پاک کند.
$('#p-image-remove').addEventListener('click', () => {
  pendingImage = '';
  updateImagePreview(null);
  const button = $('#p-image-remove');
  if (button) button.hidden = true;
  const hint = $('#p-image-hint');
  if (hint) hint.hidden = false;
  $('#p-image').value = '';
});

$('#p-image').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    pendingImage = await compressImage(file);
    updateImagePreview(pendingImage); // دکمهٔ حذف دوباره ظاهر می‌شود
  } catch (err) {
    toast(err.message, 'error');
  }
});

function readDiscount() {
  const raw = toLatin($('#p-disc').value).trim();
  if (raw === '') return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

// پیش‌نمایش زندهٔ «قیمت نهایی» — همان فرمولی که سرور استفاده می‌کند
function updateFinalPricePreview() {
  const box = $('#p-final');
  if (!box) return;
  const pr = Number(toLatin($('#p-price').value));
  const d = readDiscount();
  if (!Number.isFinite(pr) || $('#p-price').value === '' || !Number.isFinite(d)) {
    box.textContent = '—';
    return;
  }
  box.textContent = money(finalPriceOf(pr, d));
  const note = $('#p-final-note');
  if (note) {
    const has = d > 0;
    note.hidden = !has;
    if (has) note.textContent = `٪${fmt(d)} تخفیف · قیمت اصلی ${money(pr)}`;
  }
}

function checkPriceWarn() {
  const w = $('#price-warn');
  if (!w) return;
  const pp = Number(toLatin($('#p-purchase').value));
  const pr = Number(toLatin($('#p-price').value));
  const d = readDiscount();
  const finalPr = Number.isFinite(pr) && Number.isFinite(d) ? finalPriceOf(pr, d) : pr;
  // هشدار بر پایهٔ قیمت نهایی است: اگر پس از تخفیف از قیمت خرید کمتر شد هم هشدار
  const bad = Number.isFinite(pp) && Number.isFinite(finalPr) && $('#p-price').value !== '' && finalPr < pp;
  w.hidden = !bad;
  if (bad) {
    w.textContent =
      d > 0
        ? `هشدار: قیمت نهایی پس از ٪${fmt(d)} تخفیف (${money(finalPr)}) کمتر از قیمت خرید است!`
        : 'هشدار: قیمت فروش کمتر از قیمت خرید است!';
  }
}
$('#p-price').addEventListener('input', () => { checkPriceWarn(); updateFinalPricePreview(); });
$('#p-purchase').addEventListener('input', checkPriceWarn);
$('#p-disc').addEventListener('input', () => { checkPriceWarn(); updateFinalPricePreview(); });

$('#product-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#p-id').value;
  const categoryId = $('#p-category').value;
  if (!categoryId) return toast('دسته‌بندی را انتخاب کنید — جنس بدون دسته‌بندی ثبت نمی‌شود', 'error');
  const name = $('#p-name').value.trim();
  const description = $('#p-desc').value.trim();
  const purchasePrice = Number(toLatin($('#p-purchase').value));
  const price = Number(toLatin($('#p-price').value));
  const quantity = Number(toLatin($('#p-qty').value));
  if (name.length < 2 || name.length > 60) return toast('نام محصول باید ۲ تا ۶۰ کاراکتر باشد', 'error');
  if (description.length > 500) return toast('توضیحات حداکثر ۵۰۰ کاراکتر باشد', 'error');
  if (!Number.isFinite(purchasePrice) || purchasePrice < 0 || purchasePrice > 1e9)
    return toast('قیمت خرید نامعتبر است (حداکثر ۱٬۰۰۰٬۰۰۰٬۰۰۰ تومان)', 'error');
  if (!Number.isFinite(price) || price < 0 || price > 1e9)
    return toast('قیمت فروش نامعتبر است (حداکثر ۱٬۰۰۰٬۰۰۰٬۰۰۰ تومان)', 'error');
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 100000)
    return toast('موجودی باید عدد صحیح بین ۰ تا ۱۰۰۰۰۰ باشد', 'error');
  const discountPercent = readDiscount();
  if (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 90)
    return toast('درصد تخفیف باید عدد صحیح بین ۰ تا ۹۰ باشد', 'error');
  // هشدار بر پایهٔ قیمت نهایی (پس از تخفیف) — همان منطقی که سرور اعمال می‌کند
  const finalPrice = finalPriceOf(price, discountPercent);
  const warnMsg =
    discountPercent > 0
      ? `هشدار: قیمت نهایی پس از ٪${fmt(discountPercent)} تخفیف (${money(finalPrice)}) کمتر از قیمت خرید (${money(purchasePrice)}) است. آیا مطمئن هستید ثبت شود؟`
      : 'هشدار: قیمت فروش کمتر از قیمت خرید است. آیا مطمئن هستید ثبت شود؟';
  if (finalPrice < purchasePrice && !confirm(warnMsg)) return;
  const body = {
    name,
    description,
    categoryId,
    purchasePrice,
    price,
    quantity,
    discountPercent,
  };
  if (id) {
    if (pendingImage !== undefined) body.image = pendingImage;
  } else {
    body.image = pendingImage || null;
  }
  try {
    if (id) await api(`/api/products/${id}`, 'PUT', body);
    else await api('/api/products', 'POST', body);
    closeProductModal();
    toast(id ? 'محصول ویرایش شد' : 'محصول جدید اضافه شد');
    await loadState();
  } catch (err) {
    toast(err.message, 'error');
  }
});

/* ---------------- دسته‌بندی‌ها ---------------- */
$('#cat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/categories', 'POST', { name: $('#cat-name').value });
    $('#cat-name').value = '';
    toast('دسته‌بندی اضافه شد');
    await loadState();
  } catch (err) {
    toast(err.message, 'error');
  }
});

window.deleteCategory = async (id) => {
  if (!confirm('این دسته‌بندی حذف شود؟')) return;
  try {
    await api(`/api/categories/${id}`, 'DELETE');
    toast('دسته حذف شد');
    await loadState();
  } catch (e) {
    toast(e.message, 'error');
  }
};

function renderCategories() {
  const box = $('#cat-list');
  if (!state.categories.length) {
    box.innerHTML = '<div class="empty">هنوز دسته‌بندی‌ای ثبت نشده است.</div>';
    return;
  }
  box.innerHTML = state.categories
    .map((c) => {
      const count = state.products.filter((p) => p.categoryId === c.id).length;
      return `<div class="chip">
        ${escapeHtml(c.name)} <span class="count">${fmt(count)} محصول</span>
        <button class="x" data-action="del-category" data-id="${c.id}" title="حذف">✕</button>
      </div>`;
    })
    .join('');
}

/* ---------------- فاکتور جدید ---------------- */
function renderInvoiceProductSelect() {
  const sel = $('#inv-product');
  const current = sel.value;
  sel.innerHTML =
    '<option value="">— انتخاب کالا —</option>' +
    state.products
      .map(
        (p) =>
          `<option value="${p.id}" ${p.quantity === 0 ? 'disabled' : ''}>${escapeHtml(p.name)} — موجودی ${fmt(p.quantity)} — ${money(priceOf(p))}</option>`
      )
      .join('');
  if ([...sel.options].some((o) => o.value === current)) sel.value = current;
}

$('#inv-item-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const productId = $('#inv-product').value;
  const qty = Math.floor(Number($('#inv-qty').value));
  if (!productId) return toast('یک کالا انتخاب کنید', 'error');
  if (!(qty > 0)) return toast('تعداد معتبر وارد کنید', 'error');
  const p = productById(productId);
  const inDraft = draftInvoice.find((d) => d.productId === productId)?.quantity || 0;
  if (p.quantity < inDraft + qty) return toast(`موجودی «${p.name}» کافی نیست`, 'error');
  const line = draftInvoice.find((d) => d.productId === productId);
  if (line) line.quantity += qty;
  else draftInvoice.push({ productId, quantity: qty });
  $('#inv-qty').value = 1;
  renderInvoiceDraft();
});

window.removeDraftLine = (productId) => {
  draftInvoice = draftInvoice.filter((d) => d.productId !== productId);
  renderInvoiceDraft();
};

function renderInvoiceDraft() {
  const tbody = $('#inv-items-table tbody');
  if (!draftInvoice.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted)">هنوز کالایی اضافه نشده</td></tr>';
  } else {
    tbody.innerHTML = draftInvoice
      .map((d) => {
        const p = productById(d.productId);
        if (!p) return '';
        return `<tr>
          <td>${escapeHtml(p.name)}</td>
          <td>${fmt(d.quantity)}</td>
    <td>${money(priceOf(p))}</td>
          <td><b>${money(priceOf(p) * d.quantity)}</b></td>
          <td><button class="btn small danger" data-action="del-draft" data-id="${p.id}">حذف</button></td>
        </tr>`;
      })
      .join('');
  }
  const totals = draftInvoice.reduce(
    (acc, d) => {
      const p = productById(d.productId);
      if (!p) return acc;
      acc.total += priceOf(p) * d.quantity;
      acc.profit += (priceOf(p) - p.purchasePrice) * d.quantity;
      acc.count += d.quantity;
      return acc;
    },
    { total: 0, profit: 0, count: 0 }
  );
  $('#inv-count').textContent = fmt(totals.count);
  $('#inv-total').textContent = money(totals.total);
  $('#inv-profit').textContent = money(totals.profit);
}

$('#inv-clear').addEventListener('click', () => {
  draftInvoice = [];
  $('#inv-customer').value = '';
  renderInvoiceDraft();
});

$('#inv-save').addEventListener('click', async () => {
  if (!draftInvoice.length) return toast('ابتدا کالا به فاکتور اضافه کنید', 'error');
  try {
    const inv = await api('/api/invoices', 'POST', {
      items: draftInvoice,
      customer: $('#inv-customer').value,
      type: 'seller',
    });
    draftInvoice = [];
    $('#inv-customer').value = '';
    toast(`فاکتور #${fmt(inv.id)} ثبت شد — موجودی کاهش یافت`);
    await loadState();
  } catch (e) {
    toast(e.message, 'error');
  }
});

/* ---------------- لیست فاکتورها ---------------- */
$('#inv-filter').addEventListener('change', renderInvoices);

function renderInvoices() {
  const filter = $('#inv-filter').value;
  const list = state.invoices.filter((i) => filter === 'all' || i.type === filter);
  const box = $('#invoices-list');
  if (!list.length) {
    box.innerHTML = '<div class="empty">فاکتوری ثبت نشده است.</div>';
    return;
  }
  box.innerHTML = list
    .map((inv) => {
      const d = new Date(inv.date).toLocaleString('fa-IR');
      const badge = inv.type === 'buyer' ? '<span class="badge blue">سفارش آنلاین</span>' : '<span class="badge green">فروش حضوری</span>';
      return `<div class="inv-card">
        <div class="inv-head">
          <span class="no">فاکتور #${fmt(inv.id)}</span>
          ${badge}
          <span class="date">${escapeHtml(inv.customer)} · ${d}</span>
          <button class="btn small ghost" data-action="print-invoice" data-id="${inv.id}">چاپ</button>
          <span class="money">
            <span>فروش: <b>${money(inv.total)}</b></span>
            <span>خرید: <b>${money(inv.cost)}</b></span>
            <span>سود: <b style="color:var(--green)">${money(inv.profit)}</b></span>
          </span>
        </div>
        <div class="inv-items">
          ${inv.items
            .map(
              (it) =>
                `<span>• ${escapeHtml(it.name)} × <b>${fmt(it.quantity)}</b> = <b>${money(it.total)}</b> (سود ${money(it.profit)})</span>`
            )
            .join('')}
        </div>
        ${
          inv.shipping
            ? `<div class="inv-ship">
                گیرنده: ${escapeHtml(inv.customer)} · ${escapeHtml(inv.shipping.phone)}<br />
                نشانی: ${escapeHtml(inv.shipping.address)}${inv.shipping.city ? '، ' + escapeHtml(inv.shipping.city) : ''} — کد پستی ${escapeHtml(inv.shipping.postalCode)}<br />
                تحویل: ${DELIVERY_LABEL[inv.shipping.delivery] || ''} · بازه ${escapeHtml(DELIVERY_TIME_LABEL[inv.shipping.deliveryTime] || inv.shipping.deliveryTime || '')} ·
                هزینه حمل: ${fmt(inv.shipping.deliveryFee || 0)} تومان · پرداخت: در محل تحویل
              </div>`
            : ''
        }
      </div>`;
    })
    .join('');
}

/* ---------------- آمار و رتبه‌بندی ---------------- */
let lastStats = null; // آخرین پاسخ /api/stats (برای تب کم‌موجودی‌ها)

async function renderStats() {
  // صفحهٔ آمار فقط فروشنده: پیش از درخواست بررسی می‌کنیم تا مهمان/خریدار
  // درخواست ۴۰۱ به /api/stats نفرستد (که در کنسول مرورگر خطای شبکه می‌سازد)
  if (!isSeller()) return;
  let stats;
  try {
    stats = await api('/api/stats');
  } catch (e) {
    return;
  }
  lastStats = stats;
  const th = Number.isFinite(stats.lowStockThreshold) ? stats.lowStockThreshold : 5;
  const thInput = $('#threshold-input');
  if (thInput && document.activeElement !== thInput) thInput.value = th;

  const low = stats.lowStockList || [];
  const alertHtml = low.length
    ? `<button type="button" class="stock-alert" data-action="go-low-stock" aria-label="نمایش فهرست کالاهای کم‌موجودی">
        <span class="sa-ic">${ICONS.box}</span>
        <span><b>${fmt(low.length)} محصول</b> زیر آستانهٔ ${fmt(th)} واحد — دیدن فهرست</span>
        <span class="sa-go" aria-hidden="true">←</span>
      </button>`
    : '';

  $('#stat-cards').innerHTML = alertHtml + `
    <div class="stat-row">
    <div class="stat-card hero-stat"><div class="label">مجموع فروش (دریافتی کل)</div><div class="value blue">${money(stats.totalSales)}</div><div class="sub">کالا: ${money(stats.goodsSales)} · ارسال: ${money(stats.deliveryIncome)}<br/>${fmt(stats.invoiceCount)} فاکتور · ${fmt(stats.itemsSold)} قلم فروش</div></div>
    <div class="stat-card"><div class="label">مقدار خرید (بهای کالای فروخته‌شده)</div><div class="value amber">${money(stats.totalCost)}</div><div class="sub">بهای تمام‌شدهٔ اجناس فروخته‌شده</div></div>
    <div class="stat-card"><div class="label">سود خالص</div><div class="value green">${money(stats.totalProfit)}</div><div class="sub">فروش کالا ${money(stats.goodsSales)} − بهای تمام‌شده ${money(stats.totalCost)}<br/>ارسال در این عدد حساب نمی‌شود</div></div>
    <div class="stat-card"><div class="label">ارزش موجودی انبار</div><div class="value">${money(stats.inventoryValue)}</div><div class="sub">به قیمت خرید · ${fmt(stats.productCount)} محصول</div></div>
    </div>
    <button type="button" class="stat-card stat-link" data-action="go-low-stock" aria-label="نمایش کالاهای کم‌موجودی"><div class="label">کالاهای کم‌موجودی</div><div class="value ${stats.lowStock > 0 ? 'red' : ''}">${fmt(stats.lowStock)}</div><div class="sub">موجودی ${fmt(th)} یا کمتر — برای دیدن فهرست کلیک کنید</div></button>
  `;

  const rankTable = (rows, type) => {
    if (!rows.length) return '<tr><td style="color:var(--muted)">هنوز فروشی ثبت نشده</td></tr>';
    return rows
      .slice(0, 10)
      .map((r, i) => {
        const first = type === 'profit' ? money(r.profit) : `${fmt(r.qty)} عدد`;
        const warn = type === 'profit' && r.profit < 0 ? ' style="color:var(--red)"' : '';
        return `<tr>
          <td class="rank-pos">${fmt(i + 1)}</td>
          <td>${escapeHtml(r.name)}</td>
          <td${warn}>${first}</td>
          <td style="color:var(--muted);font-size:12px">${money(r.revenue)}</td>
        </tr>`;
      })
      .join('');
  };

  $('#rank-most-sales').innerHTML = `<thead><tr><th>#</th><th>محصول</th><th>تعداد فروش</th><th>مبلغ فروش</th></tr></thead><tbody>${rankTable(stats.rankings.mostSales, 'qty')}</tbody>`;
  $('#rank-least-sales').innerHTML = `<thead><tr><th>#</th><th>محصول</th><th>تعداد فروش</th><th>مبلغ فروش</th></tr></thead><tbody>${rankTable(stats.rankings.leastSales, 'qty')}</tbody>`;
  $('#rank-most-profit').innerHTML = `<thead><tr><th>#</th><th>محصول</th><th>سود</th><th>مبلغ فروش</th></tr></thead><tbody>${rankTable(stats.rankings.mostProfit, 'profit')}</tbody>`;
  $('#rank-least-profit').innerHTML = `<thead><tr><th>#</th><th>محصول</th><th>سود</th><th>مبلغ فروش</th></tr></thead><tbody>${rankTable(stats.rankings.leastProfit, 'profit')}</tbody>`;

  try {
    const d = await api('/api/stats/daily?days=14');
    renderDaily(d.days || []);
  } catch (e) {}
}

function renderDaily(days) {
  const box = $('#daily-chart');
  if (!box) return;
  const max = Math.max(1, ...days.map((x) => x.total));
  box.innerHTML = `<div class="days">` +
    days
      .map((x) => {
        const h = x.total > 0 ? Math.max(6, Math.round((x.total / max) * 100)) : 2;
        return `<div class="day" title="${x.label}: ${money(x.total)} (${fmt(x.orders)} سفارش)">
          <div class="bar ${x.total > 0 ? '' : 'zero'}" style="height:${h}%"></div>
          <span class="day-label">${x.label}</span>
        </div>`;
      })
      .join('') +
    `</div>
    <div class="days-legend">هر ستون = فروش یک روز (تومان) · مجموع ${money(days.reduce((s, x) => s + x.total, 0))}</div>`;
}

/* آستانهٔ کم‌موجودی — قابل تنظیم */
$('#threshold-save').addEventListener('click', async () => {
  const v = Number(toLatin($('#threshold-input').value));
  if (!Number.isInteger(v) || v < 0 || v > 10000) return toast('آستانه باید عدد صحیح بین ۰ تا ۱۰۰۰۰ باشد', 'error');
  try {
    await api('/api/settings', 'PUT', { lowStockThreshold: v });
    toast('آستانه ذخیره شد');
    renderStats();
  } catch (e) {
    toast(e.message, 'error');
  }
});

/* ---------------- کم‌موجودی‌ها (تب اختصاصی) ---------------- */
// فروشنده را به تب «کم‌موجودی‌ها» می‌برد؛ کارت آمار و نوار هشدار هر دو همین را صدا می‌زنند.
window.goLowStock = () => {
  if (!isSeller()) return;
  // فقط هش را عوض می‌کنیم؛ route() تب را باز می‌کند و داده را می‌آورد
  // (اگر هش از قبل همین باشد، hashchange رخ نمی‌دهد → دستی مسیریابی کن)
  if (location.hash === '#/seller/low-stock') route();
  else location.hash = '#/seller/low-stock';
};

function openSellerPage(page) {
  const btn = $(`.sub-btn[data-page="${page}"]`);
  if (!btn) return false;
  $$('.sub-btn').forEach((x) => x.classList.remove('active'));
  btn.classList.add('active');
  $$('.page').forEach((p) => p.classList.remove('active'));
  const box = $(`#page-${page}`);
  if (!box) return false;
  box.classList.add('active');
  return true;
}

// جدول کامل کالاهای با موجودی ≤ آستانه (تصویر، نام، دسته، موجودی، قیمت خرید، ویرایش)
function renderLowStock() {
  const box = $('#low-stock-table tbody');
  if (!box) return;
  const stats = lastStats || {};
  const list = stats.lowStockList || [];
  const th = Number.isFinite(stats.lowStockThreshold) ? stats.lowStockThreshold : 5;
  const hint = $('#low-stock-hint');
  if (hint) hint.textContent = `آستانهٔ هشدار: ${fmt(th)} واحد · ${fmt(list.length)} کالا`;

  $('#low-stock-wrap').hidden = list.length === 0;
  $('#low-stock-empty').hidden = list.length > 0;
  if (!list.length) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = list
    .map((p) => {
      const img = p.image
        ? `<img class="thumb" src="${p.image}" alt="" />`
        : `<span class="thumb thumb-empty">${ICONS.box}</span>`;
      const stockCls = p.quantity === 0 ? 'red' : 'amber';
      return `<tr>
        <td>${img}</td>
        <td><b>${escapeHtml(p.name)}</b></td>
        <td><span class="badge blue">${escapeHtml(p.category || 'بدون دسته')}</span></td>
        <td><span class="badge ${stockCls}">${fmt(p.quantity)}</span></td>
        <td>${money(p.purchasePrice)}</td>
        <td><button class="btn small ghost" data-action="edit-product" data-id="${p.id}">ویرایش</button></td>
      </tr>`;
    })
    .join('');
}

$('#low-stock-refresh').addEventListener('click', async () => {
  await renderStats();
  renderLowStock();
});

/* خروجی CSV (فروشنده) */
function downloadCsv(filename, rows) {
  const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const csv = '\uFEFF' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

$('#export-products').addEventListener('click', () => {
  if (!isSeller()) return toast('خروجی CSV فقط برای فروشنده', 'error');
  const rows = [['نام', 'دسته', 'قیمت فروش', 'قیمت خرید', 'موجودی', 'توضیحات']];
  for (const p of state.products) rows.push([p.name, catName(p.categoryId), p.price, p.purchasePrice, p.quantity, p.description || '']);
  downloadCsv('products-radif.csv', rows);
  toast('خروجی محصولات آماده شد');
});

$('#export-invoices').addEventListener('click', () => {
  if (!isSeller()) return toast('خروجی CSV فقط برای فروشنده', 'error');
  const rows = [['شماره', 'نوع', 'مشتری', 'تاریخ', 'جمع کل', 'بهای تمام‌شده', 'سود', 'موبایل', 'نشانی']];
  for (const inv of state.invoices) {
    rows.push([
      inv.id,
      inv.type === 'buyer' ? 'سفارش آنلاین' : 'فروش حضوری',
      inv.customer,
      inv.date,
      inv.total,
      inv.cost,
      inv.profit,
      inv.shipping ? inv.shipping.phone : '',
      inv.shipping ? `${inv.shipping.address} ${inv.shipping.city} ${inv.shipping.postalCode}` : '',
    ]);
  }
  downloadCsv('invoices-radif.csv', rows);
  toast('خروجی فاکتورها آماده شد');
});

/* چاپ فاکتور */
window.printInvoice = (id) => {
  const inv = state.invoices.find((x) => x.id === id);
  if (!inv) return;
  const d = new Date(inv.date).toLocaleString('fa-IR');
  $('#print-area').innerHTML = `
    <div class="print-doc">
      <h1>فروشگاه ردیف — فاکتور #${fmt(inv.id)}</h1>
      <div class="print-meta">تاریخ: ${d} · مشتری: ${escapeHtml(inv.customer)} · نوع: ${inv.type === 'buyer' ? 'سفارش آنلاین' : 'فروش حضوری'}</div>
      <table>
        <thead><tr><th>#</th><th>کالا</th><th>تعداد</th><th>قیمت واحد</th><th>مبلغ</th><th>سود</th></tr></thead>
        <tbody>
          ${inv.items
            .map(
              (it, i) =>
                `<tr><td>${fmt(i + 1)}</td><td>${escapeHtml(it.name)}</td><td>${fmt(it.quantity)}</td><td>${money(it.price)}</td><td>${money(it.total)}</td><td>${money(it.profit)}</td></tr>`
            )
            .join('')}
        </tbody>
      </table>
      <div class="print-totals">
        <div>جمع کالاها: <b>${money(inv.goodsTotal != null ? inv.goodsTotal : inv.total)}</b></div>
        ${inv.shipping ? `<div>هزینه ارسال (${DELIVERY_LABEL[inv.shipping.delivery] || ''}): <b>${fmt(inv.shipping.deliveryFee || 0)} تومان</b></div>` : ''}
        <div class="grand">مبلغ قابل پرداخت: <b>${money(inv.total)}</b></div>
        <div>بهای تمام‌شده: <b>${money(inv.cost)}</b></div>
        <div class="profit">سود خالص: <b>${money(inv.profit)}</b></div>
        ${inv.shipping ? `<div class="ship">گیرنده: ${escapeHtml(inv.customer)} · ${escapeHtml(inv.shipping.phone)}<br/>نشانی: ${escapeHtml(inv.shipping.address)}${inv.shipping.city ? '، ' + escapeHtml(inv.shipping.city) : ''} — کد پستی ${escapeHtml(inv.shipping.postalCode)}<br/>پرداخت: در محل تحویل</div>` : ''}
      </div>
      <div class="print-note">امضا فروشنده: _________________</div>
    </div>`;
  window.print();
};

/* ---------------- وضعیت سفارش ---------------- */
const ORDER_STATUS = {
  pending: 'در انتظار تأیید',
  confirmed: 'در حال آماده‌سازی',
  ready: 'سفارش حاضر است',
  handed: 'تحویل پیک شد',
  delivered: 'تحویل شد',
};
const ORDER_STEPS = ['ثبت سفارش', 'تأیید و آماده‌سازی', 'آماده تحویل', 'تحویل'];
const orderStepIndex = (s) => (s === 'pending' ? 0 : s === 'confirmed' ? 1 : s === 'ready' ? 2 : 3);

function orderStepper(status) {
  const cur = orderStepIndex(status);
  return `<div class="order-steps">
    ${ORDER_STEPS.map((label, i) => {
      const cls = i < cur ? 'done' : i === cur ? 'current' : '';
      return `<span class="step ${cls}"><i></i>${escapeHtml(label)}</span>`;
    }).join('<span class="step-line"></span>')}
  </div>`;
}

function orderStatusBadge(status) {
  const st = ORDER_STATUS[status] ? status : 'pending';
  return `<span class="status-badge s-${st}">${ORDER_STATUS[st]}</span>`;
}

/* ---------------- سفارش‌های من (خریدار) ---------------- */
function renderMyOrders() {
  const box = $('#orders-list');
  const empty = $('#orders-empty');
  if (!box) return;
  const list = (state.myInvoices || []).slice().sort((x, y) => y.id - x.id);
  empty.hidden = list.length > 0;
  box.innerHTML = list
    .map((inv) => {
      const d = new Date(inv.date).toLocaleString('fa-IR');
      const fee = inv.deliveryFee != null ? inv.deliveryFee : (inv.shipping ? inv.shipping.deliveryFee || 0 : 0);
      return `<div class="inv-card">
        <div class="inv-head">
          <span class="no">سفارش #${fmt(inv.id)}</span>
          ${orderStatusBadge(inv.status)}
          <span class="date">${d}</span>
          <span class="money">
            <span>کالاها: <b>${money(inv.goodsTotal != null ? inv.goodsTotal : inv.total - fee)}</b></span>
            <span>ارسال: <b>${fee ? money(fee) : 'رایگان'}</b></span>
            <span>پرداختی: <b>${money(inv.total)}</b></span>
          </span>
        </div>
        ${ORDER_STATUS[inv.status] ? orderStepper(inv.status) : ''}
        <div class="inv-items">
          ${inv.items.map((it) => `<span>• ${escapeHtml(it.name)} × <b>${fmt(it.quantity)}</b> = <b>${money(it.total)}</b></span>`).join('')}
        </div>
        <div class="row-actions">${cancelBtn(inv, 'cancel-buyer')}</div>
        ${
          inv.shipping
            ? `<div class="inv-ship">
                گیرنده: ${escapeHtml(inv.customer)} · ${escapeHtml(inv.shipping.phone)}<br />
                نشانی: ${escapeHtml(inv.shipping.address || '—')}${inv.shipping.city ? '، ' + escapeHtml(inv.shipping.city) : ''} — کد پستی ${escapeHtml(inv.shipping.postalCode || '—')}<br />
                تحویل: ${DELIVERY_LABEL[inv.shipping.delivery] || ''} · ${escapeHtml(inv.shipping.deliveryTime || '')} · پرداخت: در محل تحویل
              </div>`
            : ''
        }
      </div>`;
    })
    .join('');
}

window.cancelOrder = async (id) => {
  if (!confirm(`سفارش #${fmt(id)} لغو شود؟ موجودی کالاها برمی‌گردد.`)) return;
  try {
    const r = await api(`/api/orders/${id}/cancel`, 'POST', {});
    toast(`سفارش #${fmt(id)} ${r.label}`);
    await loadState();
  } catch (e) {
    toast(e.message, 'error');
  }
};

const cancelBtn = (inv, cls) => {
  const st = ORDER_STATUS[inv.status] ? inv.status : 'pending';
  if (st !== 'pending' && st !== 'confirmed') return '';
  return `<button class="btn danger small ${cls}" data-action="cancel-order" data-id="${inv.id}">لغو سفارش</button>`;
};

/* ---------------- مدیریت سفارش‌ها (فروشنده) ---------------- */
window.setOrderStatus = async (id, status) => {
  try {
    const r = await api(`/api/orders/${id}/status`, 'PUT', { status });
    toast(`سفارش #${fmt(id)}: ${r.label}`);
    await loadState();
  } catch (e) {
    toast(e.message, 'error');
  }
};

function renderOrdersMgmt() {
  const box = $('#orders-mgmt-list');
  const empty = $('#orders-mgmt-empty');
  if (!box) return;
  const list = state.invoices.filter((i) => i.type === 'buyer').slice().sort((x, y) => y.id - x.id);
  empty.hidden = list.length > 0;
  box.innerHTML = list
    .map((inv) => {
      const st = ORDER_STATUS[inv.status] ? inv.status : 'pending';
      const actions = [];
      if (st === 'pending') actions.push(['confirmed', 'تأیید سفارش']);
      if (st === 'confirmed') actions.push(['ready', 'سفارش حاضر است']);
      if (st === 'ready') {
        const courier = inv.shipping && inv.shipping.delivery === 'courier';
        actions.push(courier ? ['handed', 'تحویل پیک شد'] : ['delivered', 'تحویل شد']);
      }
      const d = new Date(inv.date).toLocaleString('fa-IR');
      return `<div class="inv-card">
        <div class="inv-head">
          <span class="no">سفارش #${fmt(inv.id)}</span>
          ${orderStatusBadge(st)}
          <span class="date">${escapeHtml(inv.customer)} · ${d}</span>
          <span class="money">
            <span>مبلغ: <b>${money(inv.total)}</b></span>
            <span>${inv.shipping ? escapeHtml(DELIVERY_LABEL[inv.shipping.delivery] || '') : ''}</span>
          </span>
        </div>
        <div class="inv-items">
          ${inv.items.map((it) => `<span>• ${escapeHtml(it.name)} × <b>${fmt(it.quantity)}</b> = <b>${money(it.total)}</b></span>`).join('')}
        </div>
        ${
          inv.shipping
            ? `<div class="inv-ship">موبایل: ${escapeHtml(inv.shipping.phone)} · نشانی: ${escapeHtml(inv.shipping.address || '—')}${inv.shipping.city ? '، ' + escapeHtml(inv.shipping.city) : ''} — کد پستی ${escapeHtml(inv.shipping.postalCode || '—')}</div>`
            : ''
        }
        <div class="row-actions">
          ${actions.map(([next, label]) => `<button class="btn primary small" data-action="order-status" data-id="${inv.id}" data-status="${next}">${label}</button>`).join('')}
          ${cancelBtn(inv, 'cancel-seller')}
        </div>
      </div>`;
    })
    .join('');
}

/* ---------------- فروشگاه آنلاین ---------------- */
const SHOP_PAGE = 12; // هر بار ۱۲ کالا؛ محصولات بیشتر با «نمایش بیشتر» می‌آیند
const shop = {
  category: 'all',
  min: null,
  max: null,
  sort: 'new',
  availability: 'all',
  dealsOnly: false,
  shown: SHOP_PAGE,
};

function renderShopCats() {
  const box = $('#shop-cats');
  const all = [{ id: 'all', name: 'همه محصولات' }, ...state.categories];
  box.innerHTML = all
    .map((c) => {
      const count = c.id === 'all' ? state.products.length : state.products.filter((p) => p.categoryId === c.id).length;
      return `<button class="cat-opt ${shop.category === c.id ? 'active' : ''}" data-cat="${c.id}">
        <span>${escapeHtml(c.name)}</span><span class="count">${fmt(count)}</span>
      </button>`;
    })
    .join('');
  $$('.cat-opt').forEach((b) =>
    b.addEventListener('click', () => {
      shop.category = b.dataset.cat;
      shop.shown = SHOP_PAGE;
      renderShopCats();
      renderShop();
    })
  );
}

function filteredProducts() {
  const list = state.products.filter((p) => {
    if (shop.dealsOnly && !(Number(p.discountPercent) > 0)) return false;
    if (shop.category !== 'all' && p.categoryId !== shop.category) return false;
    if (shop.min != null && p.price < shop.min) return false;
    if (shop.max != null && p.price > shop.max) return false;
    if (shop.availability === 'in' && stockOf(p) <= 0) return false;
    if (shop.availability === 'out' && stockOf(p) > 0) return false;
    return true;
  });
  const sorters = {
    new: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    sales: (a, b) => (soldMap[b.id] || 0) - (soldMap[a.id] || 0),
    cheap: (a, b) => a.price - b.price,
    expensive: (a, b) => b.price - a.price,
    name: (a, b) => a.name.localeCompare(b.name, 'fa'),
    // بیشترین تخفیف اول؛ بین هم‌تخفیف‌ها ارزان‌ترین
    discount: (a, b) =>
      (b.discountPercent || 0) - (a.discountPercent || 0) || priceOf(a) - priceOf(b),
  };
  return list.sort(sorters[shop.sort] || sorters.new);
}

function thumbHtml(p) {
  if (p.image) return `<div class="p-thumb"><img src="${p.image}" alt="${escapeHtml(p.name)}" /></div>`;
  return `<div class="p-thumb">${catIcon(catName(p.categoryId))}</div>`;
}

function productCard(p) {
  const out = stockOf(p) <= 0;
  const sold = soldMap[p.id] || 0;
  const note = stockNote(p);
  const rating = p.rating || { avg: 0, count: 0 };
  const ageDays = (Date.now() - Date.parse(p.createdAt || 0)) / 86400000;
  const isNew = ageDays <= 7;
  const isBest = sold >= 5;
  const off = Number(p.discountPercent) || 0;
  const badges = [
    off > 0 ? `<span class="p-badge b-off">٪${fmt(off)} تخفیف</span>` : '',
    isNew ? '<span class="p-badge b-new">جدید</span>' : '',
    isBest ? '<span class="p-badge b-best">پرفروش</span>' : '',
    !out && note ? `<span class="p-badge b-low">${escapeHtml(note)}</span>` : '',
  ].join('');
  return `<article class="product-card${out ? ' out' : ''}" data-action="go" data-href="#/product/${p.id}">
    <div class="p-media">
      ${thumbHtml(p)}
      ${out ? '<div class="p-out"><span>ناموجود</span></div>' : ''}
    </div>
    <div class="p-body">
      <span class="p-cat">${escapeHtml(catName(p.categoryId))}</span>
      <div class="p-name">${escapeHtml(p.name)}</div>
      ${badges ? `<div class="p-badges">${badges}</div>` : ''}
      <div class="p-desc">${escapeHtml(p.description || '')}</div>
      ${rating.count ? `<div class="p-rate">${starsHtml(rating.avg, rating.count)}</div>` : ''}
      <div class="p-meta">
        <span>${out ? '<span class="badge red">ناموجود</span>' : '<span class="badge green">موجود</span>'}</span>
        <span>${sold > 0 ? `${fmt(sold)} فروش` : ''}</span>
      </div>
      <div class="p-foot">
        <div class="p-price">
          ${off > 0 ? `<span class="p-old">${money(p.price)}</span>` : ''}
          ${money(priceOf(p))}
        </div>
        <button class="btn primary p-add" ${out ? 'disabled' : ''} data-action="add-card" data-id="${p.id}">
          ${out ? 'ناموجود' : '<span>افزودن به سبد</span>'}
        </button>
      </div>
    </div>
  </article>`;
}

// بخش «تخفیف‌های ویژه» بالای گرید: حداکثر ۸ کالای تخفیف‌دار، از بیشترین تخفیف
const DEALS_MAX = 8;

function renderDeals() {
  const box = $('#deals');
  const grid = $('#deals-grid');
  if (!box || !grid) return;
  const deals = state.products
    .filter((p) => Number(p.discountPercent) > 0 && stockOf(p) > 0)
    .sort((a, b) => (b.discountPercent || 0) - (a.discountPercent || 0) || priceOf(a) - priceOf(b))
    .slice(0, DEALS_MAX);
  // اگر هیچ کالای تخفیف‌داری نیست، کل بخش پنهان می‌شود
  box.hidden = deals.length === 0;
  grid.innerHTML = deals.map(productCard).join('');
  $('#all-deals').hidden = deals.length === 0;
}

function renderShop() {
  const list = filteredProducts();
  renderDeals();
  // صفحه‌بندی تدریجی: فقط shop.shown کالای اول؛ بقیه با «نمایش بیشتر»
  const visible = list.slice(0, shop.shown);
  $('#shop-grid').innerHTML = visible.map(productCard).join('');
  $('#results-count').textContent = `${fmt(list.length)} محصول یافت شد`;
  $('#shop-empty').hidden = list.length > 0;

  // دکمهٔ «نمایش بیشتر» فقط وقتی کالای پنهانی مانده باشد
  const more = list.length - visible.length;
  const wrap = $('#show-more-wrap');
  if (wrap) {
    wrap.hidden = more <= 0;
    if (more > 0) {
      const hint = $('#show-more-hint');
      if (hint) hint.textContent = `${fmt(more)} کالای دیگر`;
    }
  }

  // شمارنده فقط وقتی فیلتری فعال باشد نمایش داده می‌شود
  const hasFilter =
    shop.dealsOnly || shop.category !== 'all' || shop.min != null || shop.max != null || shop.availability !== 'all';
  $('.results-head').hidden = !hasFilter;

  const chips = [];
  if (shop.dealsOnly) chips.push({ k: 'deals', label: 'فقط تخفیف‌دار' });
  if (shop.category !== 'all') chips.push({ k: 'category', label: `دسته: ${catName(shop.category)}` });
  if (shop.min != null || shop.max != null)
    chips.push({
      k: 'price',
      label: `قیمت: ${shop.min != null ? fmt(shop.min) : '۰'} تا ${shop.max != null ? fmt(shop.max) : 'بالاتر'} تومان`,
    });
  if (shop.availability !== 'all') chips.push({ k: 'availability', label: shop.availability === 'in' ? 'فقط موجود' : 'فقط ناموجود' });

  $('#active-chips').innerHTML = chips
    .map((c) => `<button type="button" class="f-chip" data-k="${c.k}">${escapeHtml(c.label)}<span class="f-chip-x" aria-hidden="true">×</span></button>`)
    .join('');
  $$('#active-chips .f-chip').forEach((b) =>
    b.addEventListener('click', () => {
      clearFilterKey(b.dataset.k);
    })
  );
  $('#clear-filters').hidden = chips.length === 0;

  $('#filter-summary').innerHTML = chips.length
    ? 'فیلترهای فعال:<br>' + chips.map((c) => `• ${escapeHtml(c.label)}`).join('<br>')
    : 'فیلتری فعال نیست';
}

// پاک‌سازی یکی‌یکی با چیپ‌ها
function clearFilterKey(k) {
  shop.shown = SHOP_PAGE;
  if (k === 'deals') shop.dealsOnly = false;
  if (k === 'category') shop.category = 'all';
  if (k === 'price') {
    shop.min = null;
    shop.max = null;
    $('#price-min').value = '';
    $('#price-max').value = '';
    syncPriceChips();
  }
  if (k === 'availability') {
    shop.availability = 'all';
    syncStockSeg();
  }
  renderShopCats();
  renderShop();
}

function syncStockSeg() {
  $$('#stock-seg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.stock === shop.availability));
}

function syncPriceChips() {
  $$('.price-chip').forEach((b) => {
    const mn = b.dataset.min === '' ? null : Number(b.dataset.min);
    const mx = b.dataset.max === '' ? null : Number(b.dataset.max);
    b.classList.toggle('active', shop.min === mn && shop.max === mx && (mn != null || mx != null));
  });
}

function applyPriceFilter() {
  const min = $('#price-min').value === '' ? null : Number($('#price-min').value);
  const max = $('#price-max').value === '' ? null : Number($('#price-max').value);
  if (min != null && max != null && min > max) return toast('محدوده قیمت نامعتبر است', 'error');
  shop.min = min;
  shop.max = max;
  shop.shown = SHOP_PAGE; // تغییر فیلتر → از صفحهٔ اول
  syncPriceChips();
  renderShop();
}

function resetFilters() {
  Object.assign(shop, {
    category: 'all', min: null, max: null, sort: 'new', availability: 'all', dealsOnly: false, shown: SHOP_PAGE,
  });
  $('#shop-search').value = '';
  $('#shop-sort').value = 'new';
  $('#price-min').value = '';
  $('#price-max').value = '';
  syncStockSeg();
  syncPriceChips();
  renderShopCats();
  renderShop();
}

/* جستجو از صفحه اصلی → صفحه جستجو */
$('#shop-search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#shop-search').value.trim();
  location.hash = '#/search?q=' + encodeURIComponent(q);
});
$('#shop-sort').addEventListener('change', (e) => {
  shop.sort = e.target.value;
  shop.shown = SHOP_PAGE;
  renderShop();
});
$$('#stock-seg .seg-btn').forEach((b) =>
  b.addEventListener('click', () => {
    shop.availability = b.dataset.stock;
    shop.shown = SHOP_PAGE;
    syncStockSeg();
    renderShop();
  })
);
$('#price-apply').addEventListener('click', applyPriceFilter);
$$('.price-chip').forEach((b) =>
  b.addEventListener('click', () => {
    $('#price-min').value = b.dataset.min;
    $('#price-max').value = b.dataset.max;
    applyPriceFilter();
  })
);
$('#shop-reset').addEventListener('click', resetFilters);
// «همهٔ تخفیف‌ها» → گرید با فیلتر «فقط تخفیف‌دار» و مرتب‌سازی «بیشترین تخفیف»
$('#all-deals').addEventListener('click', () => {
  shop.dealsOnly = true;
  shop.sort = 'discount';
  shop.shown = SHOP_PAGE;
  $('#shop-sort').value = 'discount';
  renderShop();
  $('#shop-grid').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// «نمایش بیشتر»: صفحهٔ بعدی کالاها (۱۲ تا در هر بار)
$('#show-more').addEventListener('click', () => {
  shop.shown += SHOP_PAGE;
  renderShop();
});
$('#clear-filters').addEventListener('click', resetFilters);

/* ---------------- صفحه اختصاصی محصول ---------------- */
function renderProductPage(p) {
  const out = stockOf(p) <= 0;
  const seller = state.sellers.find((s) => s.id === p.sellerId);
  const sold = soldMap[p.id] || 0;
  const note = stockNote(p);
  const rating = p.rating || { avg: 0, count: 0 };
  const gallery = p.image
    ? `<img src="${p.image}" alt="${escapeHtml(p.name)}" />`
    : `<div class="no-img">${catIcon(catName(p.categoryId))}</div>`;

  const related = state.products.filter((r) => r.id !== p.id && r.categoryId === p.categoryId).slice(0, 4);
  const ALERT_IC = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5L22 20H2z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.3" r="0.4" fill="currentColor"/></svg>';

  $('#product-page').innerHTML = `
    <div class="pp-gallery">${gallery}</div>
    <div class="pp-info">
      <span class="p-cat">${escapeHtml(catName(p.categoryId))}</span>
      <h2>${escapeHtml(p.name)}</h2>
      <div class="pp-seller">فروشنده: <b>${escapeHtml(seller ? seller.username : 'فروشگاه ردیف')}</b></div>
      ${rating.count ? `<div class="pp-rate">${starsHtml(rating.avg, rating.count, { label: 'میانگین از ۵' })}</div>` : ''}
      <div class="pp-desc">${escapeHtml(p.description || 'توضیحی برای این محصول ثبت نشده است.')}</div>
      <div class="pp-facts">
        <span class="badge ${out ? 'red' : 'green'}">${out ? 'ناموجود' : 'موجود'}</span>
        ${sold > 0 ? `<span class="badge blue">${fmt(sold)} فروش</span>` : ''}
        <span class="badge">دسته: ${escapeHtml(catName(p.categoryId))}</span>
      </div>
      ${
        out
          ? `<div class="stock-warn out">${ALERT_IC}<span>این محصول ناموجود است</span></div>`
          : note
            ? `<div class="stock-warn low">${ALERT_IC}<span>${escapeHtml(note)}</span></div>`
            : ''
      }
      <div class="pp-price">
        ${Number(p.discountPercent) > 0
          ? `<span class="pp-off-badge">٪${fmt(p.discountPercent)} تخفیف</span>
             <span class="pp-old">${money(p.price)}</span>`
          : ''}
        <span class="pp-final">${money(priceOf(p))}</span>
      </div>
      <div class="pp-actions">
        <input type="number" id="pp-qty" min="1" value="1" />
        <button class="btn primary big" ${out ? 'disabled' : ''} data-action="add-qty" data-id="${p.id}">
          ${out ? 'ناموجود' : 'افزودن به سبد خرید'}
        </button>
      </div>
    </div>
    <section class="reviews-block" id="reviews-block">
      <div class="rv-title-row">
        <h3>نظرات و بررسی‌ها</h3>
        <div class="rv-summary" id="rv-summary"></div>
      </div>
      <div id="rv-form"></div>
      <div class="rv-list" id="rv-list"><div class="rv-empty">در حال بارگذاری نظرات…</div></div>
      <div class="rv-more-row"><button class="btn ghost" id="rv-more" hidden data-action="rv-more">نمایش نظرات بیشتر</button></div>
    </section>
    ${
      related.length
        ? `<div class="pp-related">
            <h3>محصولات مرتبط</h3>
            <div class="product-grid">${related.map((r) => productCard(r)).join('')}</div>
          </div>`
        : ''
    }
  `;

  rv.draftRating = 0;
  rv.editing = null;
  rv.replyTo = null;
  loadReviews(p.id);
}

/* ---------------- نظرات و بررسی‌ها ---------------- */
const rv = { productId: null, offset: 0, total: 0, shown: 0, avg: 0, count: 0, items: [], draftRating: 0, editing: null, replyTo: null, canReview: false, reason: null };
const RV_PAGE = 5;

async function loadReviews(productId, append = false) {
  const offset = append ? rv.items.length : 0;
  if (!append) rv.productId = productId; // پیش از fetch تا پاسخ دیررسیدهٔ محصول قبلی رد شود
  try {
    const data = await api(`/api/products/${productId}/reviews?offset=${offset}`);
    if (rv.productId !== productId) return; // ناوبری سریع — پاسخ دیررسیده نادیده گرفته می‌شود
    rv.total = data.total;
    rv.shown = data.shown;
    rv.avg = data.avg;
    rv.count = data.count;
    rv.canReview = data.canReview === true;
    rv.reason = data.reason || null;
    rv.items = append ? rv.items.concat(data.items) : data.items;
    renderReviews();
  } catch (e) {
    const box = $('#rv-list');
    if (box) box.innerHTML = `<div class="rv-empty">بارگذاری نظرات ناموفق بود: ${escapeHtml(e.message)}</div>`;
  }
}

function renderReviews() {
  renderRvSummary();
  renderRvForm();
  renderRvList();
}

function renderRvSummary() {
  const el = $('#rv-summary');
  if (!el) return;
  el.innerHTML = rv.count
    ? starsHtml(rv.avg, rv.count, { label: 'میانگین از ۵' })
    : '<span class="rv-no-rating">هنوز امتیازی ثبت نشده</span>';
}

function renderRvForm() {
  const box = $('#rv-form');
  if (!box) return;
  if (!currentUser) {
    box.innerHTML = `<div class="rv-login">
      <div class="rv-login-text"><b>نظر بدهید</b><span>برای ثبت نظر، پاسخ و واکنش وارد حساب شوید.</span></div>
      <button class="btn primary" data-action="rv-login">ورود / ثبت‌نام</button>
    </div>`;
    return;
  }
  const me = (currentUser.username || '?').trim().charAt(0);
  const stars = (disabled) =>
    [1, 2, 3, 4, 5]
      .map(
        (n) =>
          `<button type="button" class="rv-star" data-n="${n}" data-action="rv-star" aria-label="${fmt(n)} ستاره"${disabled ? ' disabled aria-disabled="true"' : ''}>${STAR_SVG}</button>`
      )
      .join('');
  if (!rv.canReview) {
    // کاربر واردشده ولی مجاز به ثبت امتیاز نیست (فروشنده / نظر تکراری / بدون خرید تأییدشده):
    // به‌جای فرم، توضیح + ستاره‌های غیرفعال — تا کاربر فکر نکند «ستاره کار نمی‌کند»
    box.innerHTML = `<div class="rv-form-card">
      <div class="rv-form-head"><span class="rv-avatar me">${escapeHtml(me)}</span><b>نظر شما</b></div>
      <div class="rv-stars-wrap">
        <div class="rv-stars disabled" id="rv-stars" role="radiogroup" aria-label="امتیاز دهید">${stars(true)}</div>
        <span class="rv-stars-val" id="rv-stars-val"></span>
      </div>
      <div class="rv-why">${escapeHtml(rv.reason || 'در حال حاضر امکان ثبت امتیاز برای این محصول وجود ندارد')}</div>
    </div>`;
    return;
  }
  box.innerHTML = `<div class="rv-form-card">
    <div class="rv-form-head"><span class="rv-avatar me">${escapeHtml(me)}</span><b>نظر شما</b></div>
    <div class="rv-stars-wrap">
      <div class="rv-stars" id="rv-stars" role="radiogroup" aria-label="امتیاز دهید">${stars(false)}</div>
      <span class="rv-stars-val" id="rv-stars-val">${rv.draftRating ? fmt(rv.draftRating) + ' از ۵' : ''}</span>
      <span class="rv-stars-hint">ستارهٔ ۱ سمت راست است</span>
    </div>
    <input type="hidden" id="rv-rating" value="${rv.draftRating || 0}" />
    <textarea id="rv-comment" rows="3" placeholder="تجربهٔ شما از این محصول چیست؟ (حداقل ۲ کاراکتر)"></textarea>
    <div class="rv-form-foot">
      <span class="rv-hint">نظر شما با نام کاربری‌تان نمایش داده می‌شود.</span>
      <button class="btn primary" data-action="rv-submit">ثبت نظر</button>
    </div>
  </div>`;
  paintRvStars(rv.draftRating || 0);
  // پیش‌نمایش hover: ستاره‌ها تا محل نشانگر روشن می‌شوند، با خروج به مقدار انتخاب‌شده برمی‌گردند
  const starsWrap = $('#rv-stars');
  if (starsWrap) {
    starsWrap.addEventListener('mouseover', (e) => {
      const b = e.target.closest('.rv-star');
      if (b) paintRvStars(Number(b.dataset.n) || 0);
    });
    starsWrap.addEventListener('mouseleave', () => paintRvStars(rv.draftRating || 0));
  }
}

// روشن/خاموش کردن ستاره‌ها + متن «n از ۵» کنار آن‌ها
function paintRvStars(n) {
  $$('#rv-stars .rv-star').forEach((b, i) => b.classList.toggle('on', i < n));
  const val = $('#rv-stars-val');
  if (val) val.textContent = n ? fmt(n) + ' از ۵' : '';
}

const RV_LIKE_IC =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 11v9H4.5A1.5 1.5 0 0 1 3 18.5v-6A1.5 1.5 0 0 1 4.5 11H7zm0 0l3.8-6.6A2.2 2.2 0 0 1 13 6.5V9h5.2a2 2 0 0 1 2 2.4l-1.1 6.6A2.2 2.2 0 0 1 17 20H7"/></svg>';
const RV_DISLIKE_IC =
  '<svg viewBox="0 0 24 24" width="15" height="15" style="transform:scale(1,-1)" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 11v9H4.5A1.5 1.5 0 0 1 3 18.5v-6A1.5 1.5 0 0 1 4.5 11H7zm0 0l3.8-6.6A2.2 2.2 0 0 1 13 6.5V9h5.2a2 2 0 0 1 2 2.4l-1.1 6.6A2.2 2.2 0 0 1 17 20H7"/></svg>';

function rvCard(r, isReply) {
  const initials = (r.username || '?').trim().charAt(0);
  const date = new Date(r.createdAt).toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' });
  const editing = rv.editing === r.id;
  const replying = rv.replyTo === r.id;
  const canEdit = !!r.mine;
  const canReply = !isReply && isSeller();
  const text = editing
    ? `<div class="rv-edit">
        <textarea id="rv-edit-${r.id}" rows="3">${escapeHtml(r.comment)}</textarea>
        <div class="rv-edit-actions">
          <button class="btn primary small" data-action="rv-save-edit" data-id="${r.id}">ذخیره</button>
          <button class="btn ghost small" data-action="rv-cancel-edit">انصراف</button>
        </div>
      </div>`
    : `<p class="rv-text">${escapeHtml(r.comment)}</p>`;
  const replyForm = replying
    ? `<div class="rv-reply-form">
        <textarea id="rv-reply-${r.id}" rows="2" placeholder="پاسخ فروشنده به این نظر…"></textarea>
        <div class="rv-edit-actions">
          <button class="btn primary small" data-action="rv-save-reply" data-id="${r.id}">ارسال پاسخ</button>
          <button class="btn ghost small" data-action="rv-cancel-reply">انصراف</button>
        </div>
      </div>`
    : '';
  const replies = (r.replies || []).map((x) => rvCard(x, true)).join('');
  return `<div class="rv-card${isReply ? ' is-reply' : ''}${r.isSellerReply ? ' is-seller' : ''}" id="rv-${r.id}">
    <div class="rv-avatar">${escapeHtml(initials)}</div>
    <div class="rv-main">
      <div class="rv-top">
        <b class="rv-name">${escapeHtml(r.username)}</b>
        ${r.isSellerReply ? '<span class="rv-badge seller">پاسخ فروشنده</span>' : ''}
        ${r.demo ? '<span class="rv-badge demo" title="دادهٔ نمونه — بازخورد واقعی مشتری نیست">نمونه</span>' : ''}
        ${r.verified ? '<span class="rv-badge verified" title="این کاربر این محصول را خریداری کرده است">خریدار تأییدشده</span>' : ''}
        ${r.rating ? `<span class="rv-rating">${starsHtml(r.rating, null, { num: false, small: true })}</span>` : ''}
        <span class="rv-date">${date}</span>
        ${r.updatedAt ? '<span class="rv-date">— ویرایش شده</span>' : ''}
      </div>
      ${text}
      <div class="rv-actions">
        <button class="rv-react like ${r.myReaction === 1 ? 'on' : ''}" data-action="rv-react" data-id="${r.id}" data-val="${r.myReaction === 1 ? 0 : 1}" title="می‌پسندم" aria-label="لایک">
          ${RV_LIKE_IC}<span>${fmt(r.likes)}</span>
        </button>
        <button class="rv-react dislike ${r.myReaction === -1 ? 'on' : ''}" data-action="rv-react" data-id="${r.id}" data-val="${r.myReaction === -1 ? 0 : -1}" title="نمی‌پسندم" aria-label="دیسلایک">
          ${RV_DISLIKE_IC}<span>${fmt(r.dislikes)}</span>
        </button>
        ${canEdit ? `<button class="rv-link" data-action="rv-edit" data-id="${r.id}">ویرایش</button><button class="rv-link danger" data-action="rv-del" data-id="${r.id}">حذف</button>` : ''}
        ${canReply ? `<button class="rv-link seller-link" data-action="rv-reply" data-id="${r.id}">پاسخ فروشنده</button>` : ''}
      </div>
      ${replyForm}
      ${replies ? `<div class="rv-replies">${replies}</div>` : ''}
    </div>
  </div>`;
}

function renderRvList() {
  const box = $('#rv-list');
  if (!box) return;
  if (!rv.items.length) {
    box.innerHTML = '<div class="rv-empty">هنوز نظری ثبت نشده است — اولین نفری باشید که نظر می‌دهد.</div>';
  } else {
    box.innerHTML = rv.items.map((r) => rvCard(r, false)).join('');
  }
  const more = $('#rv-more');
  if (more) more.hidden = rv.shown >= rv.total;
}

function findReview(id) {
  for (const r of rv.items) {
    if (r.id === id) return { item: r, parent: null };
    for (const x of r.replies || []) if (x.id === id) return { item: x, parent: r };
  }
  return null;
}

window.rvLogin = () => openAuth('login');

window.rvStarPick = (n) => {
  rv.draftRating = n;
  const hidden = $('#rv-rating');
  if (hidden) hidden.value = n;
  paintRvStars(n);
};

window.rvSubmit = async () => {
  if (!currentUser) return openAuth('login');
  const comment = ($('#rv-comment') && $('#rv-comment').value.trim()) || '';
  const rating = Number(($('#rv-rating') && $('#rv-rating').value) || 0);
  if (!rating) return toast('لطفاً امتیاز ۱ تا ۵ را انتخاب کنید', 'error');
  if (comment.length < 2) return toast('متن نظر حداقل ۲ کاراکتر است', 'error');
  try {
    await api(`/api/products/${rv.productId}/reviews`, 'POST', { rating, comment });
    toast('نظر شما ثبت شد');
    rv.draftRating = 0;
    await loadReviews(rv.productId, false);
  } catch (e) {
    toast(e.message, 'error');
  }
};

window.rvReact = async (id, value) => {
  if (!currentUser) return openAuth('login');
  try {
    const updated = await api(`/api/reviews/${id}/react`, 'POST', { value });
    const apply = (r) => {
      if (r.id !== id) return false;
      r.likes = updated.likes;
      r.dislikes = updated.dislikes;
      r.myReaction = updated.myReaction;
      return true;
    };
    let found = rv.items.some(apply);
    if (!found) rv.items.forEach((r) => (r.replies || []).some(apply));
    renderRvList();
  } catch (e) {
    toast(e.message, 'error');
  }
};

window.rvEditStart = (id) => {
  rv.editing = id;
  rv.replyTo = null;
  renderRvList();
  const ta = document.getElementById('rv-edit-' + id);
  if (ta) ta.focus();
};

window.rvCancelEdit = () => {
  rv.editing = null;
  renderRvList();
};

window.rvSaveEdit = async (id) => {
  const ta = document.getElementById('rv-edit-' + id);
  const comment = ta ? ta.value.trim() : '';
  if (comment.length < 2) return toast('متن نظر حداقل ۲ کاراکتر است', 'error');
  try {
    const updated = await api(`/api/reviews/${id}`, 'PUT', { comment });
    const f = findReview(id);
    if (f) {
      f.item.comment = updated.comment;
      f.item.updatedAt = updated.updatedAt;
    }
    rv.editing = null;
    renderRvList();
    toast('نظر ویرایش شد');
  } catch (e) {
    toast(e.message, 'error');
  }
};

window.rvDelete = async (id) => {
  if (!confirm('نظر شما حذف شود؟')) return;
  try {
    await api(`/api/reviews/${id}`, 'DELETE');
    const f = findReview(id);
    if (f) {
      if (f.parent) f.parent.replies = (f.parent.replies || []).filter((x) => x.id !== id);
      else {
        rv.items = rv.items.filter((x) => x.id !== id);
        rv.total = Math.max(0, rv.total - 1);
        if (f.item.rating != null) rv.count = Math.max(0, rv.count - 1);
      }
    }
    rv.editing = null;
    rv.replyTo = null;
    renderRvSummary();
    renderRvList();
    toast('نظر حذف شد');
  } catch (e) {
    toast(e.message, 'error');
  }
};

window.rvReplyStart = (id) => {
  rv.replyTo = id;
  rv.editing = null;
  renderRvList();
  const ta = document.getElementById('rv-reply-' + id);
  if (ta) ta.focus();
};

window.rvCancelReply = () => {
  rv.replyTo = null;
  renderRvList();
};

window.rvSaveReply = async (id) => {
  const ta = document.getElementById('rv-reply-' + id);
  const comment = ta ? ta.value.trim() : '';
  if (comment.length < 2) return toast('متن پاسخ حداقل ۲ کاراکتر است', 'error');
  try {
    const reply = await api(`/api/reviews/${id}/reply`, 'POST', { comment });
    const f = findReview(id);
    if (f && !f.parent) {
      f.item.replies = f.item.replies || [];
      f.item.replies.push(reply);
    }
    rv.replyTo = null;
    renderRvList();
    toast('پاسخ ثبت شد');
  } catch (e) {
    toast(e.message, 'error');
  }
};

window.rvMore = () => loadReviews(rv.productId, true);

/* ---------------- سبد خرید ---------------- */
window.addToCart = (id, qty = 1) => {
  const p = productById(id);
  if (!p || stockOf(p) <= 0) {
    toast('این محصول موجود نیست', 'error');
    return false;
  }
  qty = Math.max(1, Math.floor(Number(qty) || 1));
  const line = cart.find((c) => c.productId === id);
  const current = line ? line.quantity : 0;
  if (current + qty > stockOf(p)) {
    toast('بیشتر از موجودی انبار نمی‌توان سفارش داد', 'error');
    return false;
  }
  if (line) line.quantity += qty;
  else cart.push({ productId: id, quantity: qty });
  renderCart();
  toast('به سبد اضافه شد');
  return true;
};

// افزودن از کارت محصول با بازخورد بصری موقت روی خود دکمه
window.addFromCard = (btn, id) => {
  if (!btn || btn.dataset.busy) return;
  if (!addToCart(id)) return;
  const original = btn.innerHTML;
  btn.dataset.busy = '1';
  btn.classList.add('added');
  btn.innerHTML = '<svg class="btn-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5 10-11"/></svg><span>اضافه شد</span>';
  setTimeout(() => {
    btn.innerHTML = original;
    btn.classList.remove('added');
    delete btn.dataset.busy;
  }, 1300);
};

window.changeCartQty = (id, delta) => {
  const line = cart.find((c) => c.productId === id);
  if (!line) return;
  const p = productById(id);
  const next = line.quantity + delta;
  if (next <= 0) return removeCartLine(id);
  if (next > stockOf(p)) return toast('بیشتر از موجودی انبار', 'error');
  line.quantity = next;
  renderCart();
};

window.removeCartLine = (id) => {
  const i = cart.findIndex((c) => c.productId === id);
  if (i > -1) cart.splice(i, 1);
  renderCart();
};

function cartTotals() {
  return cart.reduce(
    (acc, c) => {
      const p = productById(c.productId);
      if (!p) return acc;
      acc.total += priceOf(p) * c.quantity; // قیمت نهایی، نه قیمت اصلی
      acc.count += c.quantity;
      return acc;
    },
    { total: 0, count: 0 }
  );
}

let lastCartCount = 0;
function renderCart() {
  const { total, count } = cartTotals();
  const badge = $('#cart-badge');
  badge.textContent = fmt(count);
  if (count !== lastCartCount) {
    badge.classList.remove('pop');
    void badge.offsetWidth;
    badge.classList.add('pop');
    lastCartCount = count;
  }
  $('#cart-total').textContent = money(total);
  const box = $('#cart-items');
  if (!cart.length) {
    box.innerHTML = '<div class="empty">سبد خرید خالی است.</div>';
    return;
  }
  box.innerHTML = cart
    .map((c) => {
      const p = productById(c.productId);
      if (!p) return '';
      return `<div class="cart-item">
        <div class="top"><b>${escapeHtml(p.name)}</b><span>${money(priceOf(p))}${Number(p.discountPercent) > 0 ? ` <s class="cart-old">${money(p.price)}</s>` : ''}</span></div>
        <div class="qty-row">
          <button data-action="cart-inc" data-id="${p.id}">+</button>
          <span>${fmt(c.quantity)}</span>
          <button data-action="cart-dec" data-id="${p.id}">−</button>
          <button class="btn small danger" data-action="cart-del" data-id="${p.id}">حذف</button>
          <span class="line-total">${money(priceOf(p) * c.quantity)}</span>
        </div>
      </div>`;
    })
    .join('');
}

function openCart() {
  $('#cart-drawer').hidden = false;
  $('#drawer-backdrop').hidden = false;
}
function closeCart() {
  $('#cart-drawer').hidden = true;
  $('#drawer-backdrop').hidden = true;
}
$('#cart-fab').addEventListener('click', openCart);
$('#cart-close').addEventListener('click', closeCart);
$('#drawer-backdrop').addEventListener('click', closeCart);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeCart();
    closeProductModal();
    $('#auth-backdrop').hidden = true;
  }
});

$('#checkout').addEventListener('click', () => {
  closeCart();
  location.hash = '#/checkout';
});


/* ---------------- رویدادهای واگذارشده (CSP بدون inline handler) ----------------
   همهٔ دکمه‌ها با data-action از طریق یک شنوندهٔ سراسری dispatch می‌شوند تا
   script-src-attr 'none' بدون از کار افتادن دکمه‌ها حفظ شود. */
const ACTIONS = {
  go: (el) => (location.hash = el.dataset.href || '#/'),
  'add-card': (el) => addFromCard(el, el.dataset.id),
  'add-qty': (el) => addToCart(el.dataset.id, Number(($('#pp-qty') || {}).value) || 1),
  'cart-inc': (el) => changeCartQty(el.dataset.id, 1),
  'cart-dec': (el) => changeCartQty(el.dataset.id, -1),
  'cart-del': (el) => removeCartLine(el.dataset.id),
  'edit-product': (el) => editProduct(el.dataset.id),
  'del-product': (el) => deleteProduct(el.dataset.id),
  'del-category': (el) => deleteCategory(el.dataset.id),
  'del-draft': (el) => removeDraftLine(el.dataset.id),
  'print-invoice': (el) => printInvoice(Number(el.dataset.id)),
  'cancel-order': (el) => cancelOrder(Number(el.dataset.id)),
  'order-status': (el) => setOrderStatus(Number(el.dataset.id), el.dataset.status),
  'go-low-stock': () => goLowStock(),
  'rv-login': () => rvLogin(),
  'rv-more': () => rvMore(),
  'rv-submit': () => rvSubmit(),
  'rv-star': (el) => rvStarPick(Number(el.dataset.n)),
  'rv-react': (el) => rvReact(el.dataset.id, Number(el.dataset.val)),
  'rv-edit': (el) => rvEditStart(el.dataset.id),
  'rv-save-edit': (el) => rvSaveEdit(el.dataset.id),
  'rv-cancel-edit': () => rvCancelEdit(),
  'rv-del': (el) => rvDelete(el.dataset.id),
  'rv-reply': (el) => rvReplyStart(el.dataset.id),
  'rv-save-reply': (el) => rvSaveReply(el.dataset.id),
  'rv-cancel-reply': () => rvCancelReply(),
};

document.addEventListener('click', (e) => {
  const t = e.target;
  const el = t && t.closest ? t.closest('[data-action]') : null;
  if (!el) return;
  const fn = ACTIONS[el.dataset.action];
  if (!fn) return;
  if (el.tagName === 'BUTTON' && el.type === 'submit') e.preventDefault();
  fn(el, e);
});

/* ---------------- شروع ---------------- */
(async function init() {
  // آیکون‌های آمار و رتبه‌بندی
  $$('[data-ic]').forEach((el) => (el.innerHTML = ICONS[el.dataset.ic] || ''));
  applyTheme(document.documentElement.dataset.theme || 'light');
  await refreshAuth();
  await loadState();
  route();
})().catch((e) => toast('خطا در بارگذاری: ' + e.message, 'error'));
