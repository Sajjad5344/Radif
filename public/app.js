/* رادیف — اسکریپت اصلی سایت مدیریت فروشگاه */

const state = { categories: [], products: [], invoices: [] };
const cart = []; // {productId, quantity}
let draftInvoice = []; // {productId, quantity}
const soldMap = {}; // productId -> qty sold

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const fmt = (n) => Number(n || 0).toLocaleString('fa-IR');
const money = (n) => `${fmt(n)} تومان`;

function catName(id) {
  const c = state.categories.find((x) => x.id === id);
  return c ? c.name : 'بدون دسته';
}

function productById(id) {
  return state.products.find((p) => p.id === id);
}

function toast(msg, kind = 'success') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(el._t);
  el._t = setTimeout(() => (el.hidden = true), 2600);
}

async function api(url, method = 'GET', body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'خطایی رخ داد');
  return data;
}

/* ---------------- بارگذاری ---------------- */
async function loadState() {
  const data = await api('/api/state');
  state.categories = data.categories;
  state.products = data.products;
  state.invoices = data.invoices;

  for (const k of Object.keys(soldMap)) delete soldMap[k];
  for (const inv of state.invoices) {
    for (const it of inv.items) soldMap[it.productId] = (soldMap[it.productId] || 0) + it.quantity;
  }
  renderAll();
}

function renderAll() {
  renderTopStat();
  renderProductTable();
  renderCategories();
  renderInvoiceProductSelect();
  renderInvoiceDraft();
  renderInvoices();
  renderStats();
  renderShopCats();
  renderShop();
  renderCart();
}

function renderTopStat() {
  const total = state.invoices.reduce((s, i) => s + i.total, 0);
  $('#top-stat').innerHTML = `مجموع فروش: <b>${money(total)}</b> · تعداد فاکتور: <b>${fmt(state.invoices.length)}</b>`;
}

/* ---------------- ناوبری ---------------- */
$$('.nav-btn').forEach((b) =>
  b.addEventListener('click', () => {
    $$('.nav-btn').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    const view = b.dataset.view;
    $('#view-seller').classList.toggle('active', view === 'seller');
    $('#view-buyer').classList.toggle('active', view === 'buyer');
    document.body.classList.toggle('buyer-mode', view === 'buyer');
  })
);

$$('.sub-btn').forEach((b) =>
  b.addEventListener('click', () => {
    $$('.sub-btn').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    $$('.page').forEach((p) => p.classList.remove('active'));
    $(`#page-${b.dataset.page}`).classList.add('active');
    if (b.dataset.page === 'stats') renderStats();
  })
);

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
      return `<tr>
        <td><b>${escapeHtml(p.name)}</b><div style="font-size:12px;color:var(--muted)">${escapeHtml(p.description || '')}</div></td>
        <td><span class="badge blue">${escapeHtml(catName(p.categoryId))}</span></td>
        <td>${money(p.purchasePrice)}</td>
        <td><b>${money(p.price)}</b></td>
        <td>${stockBadge}</td>
        <td style="color:${profit > 0 ? 'var(--green)' : 'var(--red)'}">${money(profit)}</td>
        <td>
          <div class="row-actions" style="margin:0">
            <button class="btn small ghost" onclick="editProduct('${p.id}')">ویرایش</button>
            <button class="btn small danger" onclick="deleteProduct('${p.id}')">حذف</button>
          </div>
        </td>
      </tr>`;
    });
  $('#products-table tbody').innerHTML =
    rows.join('') || `<tr><td colspan="7" style="text-align:center;color:var(--muted)">محصولی ثبت نشده است</td></tr>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

$('#prod-search').addEventListener('input', renderProductTable);

/* مودال محصول */
function openProductModal(product) {
  $('#modal-title').textContent = product ? 'ویرایش محصول' : 'ثبت جنس جدید';
  $('#p-id').value = product ? product.id : '';
  $('#p-name').value = product ? product.name : '';
  $('#p-desc').value = product ? product.description || '' : '';
  $('#p-category').innerHTML =
    '<option value="">بدون دسته</option>' +
    state.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  $('#p-category').value = product ? product.categoryId || '' : '';
  $('#p-purchase').value = product ? product.purchasePrice : '';
  $('#p-price').value = product ? product.price : '';
  $('#p-qty').value = product ? product.quantity : '';
  $('#modal-backdrop').hidden = false;
  $('#p-name').focus();
}
function closeProductModal() {
  $('#modal-backdrop').hidden = true;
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

$('#product-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#p-id').value;
  const body = {
    name: $('#p-name').value,
    description: $('#p-desc').value,
    categoryId: $('#p-category').value || null,
    purchasePrice: $('#p-purchase').value,
    price: $('#p-price').value,
    quantity: $('#p-qty').value,
  };
  try {
    if (id) await api(`/api/products/${id}`, 'PUT', body);
    else await api('/api/products', 'POST', body);
    closeProductModal();
    toast(id ? 'محصول ویرایش شد' : 'جنس جدید ثبت شد');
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
        <button class="x" onclick="deleteCategory('${c.id}')" title="حذف">✕</button>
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
          `<option value="${p.id}" ${p.quantity === 0 ? 'disabled' : ''}>${escapeHtml(p.name)} — موجودی ${fmt(p.quantity)} — ${money(p.price)}</option>`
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
          <td>${money(p.price)}</td>
          <td><b>${money(p.price * d.quantity)}</b></td>
          <td><button class="btn small danger" onclick="removeDraftLine('${p.id}')">حذف</button></td>
        </tr>`;
      })
      .join('');
  }
  const totals = draftInvoice.reduce(
    (acc, d) => {
      const p = productById(d.productId);
      if (!p) return acc;
      acc.total += p.price * d.quantity;
      acc.profit += (p.price - p.purchasePrice) * d.quantity;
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
      </div>`;
    })
    .join('');
}

/* ---------------- آمار و رتبه‌بندی ---------------- */
async function renderStats() {
  let stats;
  try {
    stats = await api('/api/stats');
  } catch (e) {
    return;
  }

  $('#stat-cards').innerHTML = `
    <div class="stat-card"><div class="label">مجموع فروش</div><div class="value blue">${money(stats.totalSales)}</div><div class="sub">${fmt(stats.invoiceCount)} فاکتور · ${fmt(stats.itemsSold)} قلم فروش</div></div>
    <div class="stat-card"><div class="label">مقدار خرید (بهای کالای فروخته‌شده)</div><div class="value amber">${money(stats.totalCost)}</div><div class="sub">بهای تمام‌شده اجناس فروخته‌شده</div></div>
    <div class="stat-card"><div class="label">سود خالص</div><div class="value green">${money(stats.totalProfit)}</div><div class="sub">مجموع فروش منهای مجموع خرید</div></div>
    <div class="stat-card"><div class="label">ارزش موجودی انبار</div><div class="value">${money(stats.inventoryValue)}</div><div class="sub">به قیمت خرید · ${fmt(stats.productCount)} محصول</div></div>
    <div class="stat-card"><div class="label">کالاهای کم‌موجودی</div><div class="value ${stats.lowStock > 0 ? 'red' : ''}">${fmt(stats.lowStock)}</div><div class="sub">موجودی ۵ یا کمتر</div></div>
  `;

  const rankTable = (rows, type) => {
    if (!rows.length) return '<tr><td style="color:var(--muted)">هنوز فروشی ثبت نشده</td></tr>';
    return rows
      .slice(0, 10)
      .map((r, i) => {
        const last = type === 'profit' ? money(r.profit) : `${fmt(r.qty)} عدد`;
        return `<tr>
          <td class="rank-pos">${fmt(i + 1)}</td>
          <td>${escapeHtml(r.name)}</td>
          <td>${last}</td>
          <td style="color:var(--muted);font-size:12px">${money(type === 'profit' ? r.revenue : r.revenue)}</td>
        </tr>`;
      })
      .join('');
  };

  $('#rank-most-sales').innerHTML = `<thead><tr><th>#</th><th>محصول</th><th>تعداد فروش</th><th>مبلغ فروش</th></tr></thead><tbody>${rankTable(stats.rankings.mostSales, 'qty')}</tbody>`;
  $('#rank-least-sales').innerHTML = `<thead><tr><th>#</th><th>محصول</th><th>تعداد فروش</th><th>مبلغ فروش</th></tr></thead><tbody>${rankTable(stats.rankings.leastSales, 'qty')}</tbody>`;
  $('#rank-most-profit').innerHTML = `<thead><tr><th>#</th><th>محصول</th><th>سود</th><th>مبلغ فروش</th></tr></thead><tbody>${rankTable(stats.rankings.mostProfit, 'profit')}</tbody>`;
  $('#rank-least-profit').innerHTML = `<thead><tr><th>#</th><th>محصول</th><th>سود</th><th>مبلغ فروش</th></tr></thead><tbody>${rankTable(stats.rankings.leastProfit, 'profit')}</tbody>`;
}

/* ---------------- فروشگاه آنلاین ---------------- */
const shop = { q: '', category: 'all', min: null, max: null, sort: 'new', inStock: false };

const emojiFor = (cat) => {
  const map = { الکترونیک: '🎧', پوشاک: '👕', خوراکی: '🍫', 'لوازم خانگی': '🏠' };
  return map[cat] || '🛒';
};

function renderShopCats() {
  const box = $('#shop-cats');
  const all = [{ id: 'all', name: 'همه محصولات' }, ...state.categories];
  box.innerHTML = all
    .map((c) => {
      const count =
        c.id === 'all'
          ? state.products.length
          : state.products.filter((p) => p.categoryId === c.id).length;
      return `<button class="cat-opt ${shop.category === c.id ? 'active' : ''}" data-cat="${c.id}">
        <span>${escapeHtml(c.name)}</span><span class="count">${fmt(count)}</span>
      </button>`;
    })
    .join('');
  $$('.cat-opt').forEach((b) =>
    b.addEventListener('click', () => {
      shop.category = b.dataset.cat;
      renderShopCats();
      renderShop();
    })
  );
}

function filteredProducts() {
  const q = shop.q.trim().toLowerCase();
  let list = state.products.filter((p) => {
    if (q && !(p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q))) return false;
    if (shop.category !== 'all' && p.categoryId !== shop.category) return false;
    if (shop.min != null && p.price < shop.min) return false;
    if (shop.max != null && p.price > shop.max) return false;
    if (shop.inStock && p.quantity <= 0) return false;
    return true;
  });
  const sorters = {
    new: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    sales: (a, b) => (soldMap[b.id] || 0) - (soldMap[a.id] || 0),
    cheap: (a, b) => a.price - b.price,
    expensive: (a, b) => b.price - a.price,
    name: (a, b) => a.name.localeCompare(b.name, 'fa'),
  };
  return list.sort(sorters[shop.sort] || sorters.new);
}

function renderShop() {
  const list = filteredProducts();
  const grid = $('#shop-grid');
  $('#results-count').textContent = `${fmt(list.length)} محصول یافت شد`;
  $('#shop-empty').hidden = list.length > 0;

  const activeBits = [];
  if (shop.q) activeBits.push(`جستجو: «${shop.q}»`);
  if (shop.category !== 'all') activeBits.push(`دسته: ${catName(shop.category)}`);
  if (shop.min != null || shop.max != null)
    activeBits.push(`قیمت: ${shop.min != null ? fmt(shop.min) : '۰'} تا ${shop.max != null ? fmt(shop.max) : '∞'}`);
  if (shop.inStock) activeBits.push('فقط موجود');
  $('#filter-summary').innerHTML = activeBits.length
    ? 'فیلترهای فعال:<br>' + activeBits.map((b) => `• ${escapeHtml(b)}`).join('<br>')
    : 'فیلتری فعال نیست';

  grid.innerHTML = list
    .map((p) => {
      const sold = soldMap[p.id] || 0;
      const out = p.quantity <= 0;
      return `<article class="product-card">
        <div class="p-thumb">${emojiFor(catName(p.categoryId))}</div>
        <div class="p-body">
          <span class="p-cat">${escapeHtml(catName(p.categoryId))}</span>
          <div class="p-name">${escapeHtml(p.name)}</div>
          <div class="p-desc">${escapeHtml(p.description || '')}</div>
          <div class="p-meta">
            <span>${out ? '<span class="badge red">ناموجود</span>' : `<span class="badge green">موجود: ${fmt(p.quantity)}</span>`}</span>
            <span>${sold > 0 ? `${fmt(sold)} فروش` : ''}</span>
          </div>
          <div class="p-price">${money(p.price)}</div>
          <button class="btn primary full" ${out ? 'disabled' : ''} onclick="addToCart('${p.id}')">
            ${out ? 'ناموجود' : 'افزودن به سبد'}
          </button>
        </div>
      </article>`;
    })
    .join('');
}

$('#shop-search').addEventListener('input', (e) => {
  shop.q = e.target.value;
  renderShop();
});
$('#shop-sort').addEventListener('change', (e) => {
  shop.sort = e.target.value;
  renderShop();
});
$('#shop-instock').addEventListener('change', (e) => {
  shop.inStock = e.target.checked;
  renderShop();
});
$('#price-apply').addEventListener('click', () => {
  const min = $('#price-min').value === '' ? null : Number($('#price-min').value);
  const max = $('#price-max').value === '' ? null : Number($('#price-max').value);
  if (min != null && max != null && min > max) return toast('محدوده قیمت نامعتبر است', 'error');
  shop.min = min;
  shop.max = max;
  renderShop();
});
$('#shop-reset').addEventListener('click', () => {
  shop.q = '';
  shop.category = 'all';
  shop.min = null;
  shop.max = null;
  shop.sort = 'new';
  shop.inStock = false;
  $('#shop-search').value = '';
  $('#shop-sort').value = 'new';
  $('#shop-instock').checked = false;
  $('#price-min').value = '';
  $('#price-max').value = '';
  renderShopCats();
  renderShop();
});

/* ---------------- سبد خرید ---------------- */
window.addToCart = (id) => {
  const p = productById(id);
  if (!p || p.quantity <= 0) return toast('این محصول موجود نیست', 'error');
  const line = cart.find((c) => c.productId === id);
  const current = line ? line.quantity : 0;
  if (current + 1 > p.quantity) return toast('بیشتر از موجودی انبار نمی‌توان سفارش داد', 'error');
  if (line) line.quantity += 1;
  else cart.push({ productId: id, quantity: 1 });
  renderCart();
  toast('به سبد اضافه شد');
};

window.changeCartQty = (id, delta) => {
  const line = cart.find((c) => c.productId === id);
  if (!line) return;
  const p = productById(id);
  const next = line.quantity + delta;
  if (next <= 0) return removeCartLine(id);
  if (next > p.quantity) return toast('بیشتر از موجودی انبار', 'error');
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
      acc.total += p.price * c.quantity;
      acc.count += c.quantity;
      return acc;
    },
    { total: 0, count: 0 }
  );
}

function renderCart() {
  const { total, count } = cartTotals();
  $('#cart-badge').textContent = fmt(count);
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
        <div class="top"><b>${escapeHtml(p.name)}</b><span>${money(p.price)}</span></div>
        <div class="qty-row">
          <button onclick="changeCartQty('${p.id}', 1)">+</button>
          <span>${fmt(c.quantity)}</span>
          <button onclick="changeCartQty('${p.id}', -1)">−</button>
          <button class="btn small danger" onclick="removeCartLine('${p.id}')">حذف</button>
          <span class="line-total">${money(p.price * c.quantity)}</span>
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

$('#checkout').addEventListener('click', async () => {
  if (!cart.length) return toast('سبد خرید خالی است', 'error');
  try {
    const inv = await api('/api/invoices', 'POST', {
      items: cart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
      customer: $('#buyer-name').value || 'سفارش آنلاین',
      type: 'buyer',
    });
    cart.length = 0;
    $('#buyer-name').value = '';
    renderCart();
    closeCart();
    toast(`سفارش #${fmt(inv.id)} ثبت شد — مبلغ ${money(inv.total)}`);
    await loadState();
  } catch (e) {
    toast(e.message, 'error');
  }
});

/* ---------------- شروع ---------------- */
loadState().catch((e) => toast('خطا در بارگذاری: ' + e.message, 'error'));
