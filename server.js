const express = require('express');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/* ---------------- ذخیره‌سازی ---------------- */

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function seed() {
  const c = (name) => ({ id: uid('c'), name });
  const categories = [c('الکترونیک'), c('پوشاک'), c('خوراکی'), c('لوازم خانگی')];
  const byName = Object.fromEntries(categories.map((x) => [x.name, x.id]));

  const mk = (name, cat, purchasePrice, price, quantity, description) => ({
    id: uid('p'),
    name,
    description: description || '',
    categoryId: byName[cat],
    purchasePrice,
    price,
    quantity,
    createdAt: new Date(Date.now() - Math.floor(Math.random() * 10) * 86400000).toISOString(),
  });

  const products = [
    mk('هدفون بی‌سیم مدل X20', 'الکترونیک', 850000, 1290000, 25, 'هدفون بلوتوثی با نویز کنسلینگ و شارژ ۳۰ ساعته'),
    mk('کیبورد مکانیکال RGB', 'الکترونیک', 1400000, 2150000, 12, 'کیبورد مکانیکال با سوئیچ قرمز و نور پس‌زمینه'),
    mk('ماوس گیمینگ پرو', 'الکترونیک', 620000, 990000, 30, 'ماوس حرفه‌ای ۱۶۰۰۰ DPI'),
    mk('تی‌شرت پنبه‌ای مردانه', 'پوشاک', 210000, 449000, 60, 'تی‌شرت ۱۰۰٪ پنبه، سایزبندی کامل'),
    mk('کاپشن زمستانی', 'پوشاک', 980000, 1750000, 8, 'کاپشن ضدآب با آستر گرم'),
    mk('شکلات تلخ ۷۰٪', 'خوراکی', 45000, 89000, 100, 'بسته ۲۰۰ گرمی'),
    mk('قهوه عربیکا ۵۰۰ گرمی', 'خوراکی', 310000, 549000, 40, 'قهوه تازه‌بوده، درجه متوسط'),
    mk('چای سبز بسته‌ای', 'خوراکی', 95000, 169000, 55, 'بسته ۴۵۰ گرمی'),
    mk('سیر خردکن برقی', 'لوازم خانگی', 470000, 799000, 18, 'خردکن کوچک با تیغه استیل'),
    mk('سماور برقی ۳ لیتری', 'لوازم خانگی', 1650000, 2490000, 6, 'سماور استیل با گرم‌نگه‌دار خودکار'),
  ];

  // یک فاکتور نمونه تا آمار از ابتدا زنده باشد
  const sample = products[0];
  const qty = 3;
  const item = {
    productId: sample.id,
    name: sample.name,
    price: sample.price,
    purchasePrice: sample.purchasePrice,
    quantity: qty,
    total: sample.price * qty,
    cost: sample.purchasePrice * qty,
    profit: (sample.price - sample.purchasePrice) * qty,
  };
  sample.quantity -= qty;
  const invoices = [
    {
      id: 1001,
      type: 'seller',
      customer: 'مشتری حضوری',
      date: new Date(Date.now() - 2 * 86400000).toISOString(),
      items: [item],
      total: item.total,
      cost: item.cost,
      profit: item.profit,
    },
  ];

  return { categories, products, invoices, nextInvoiceId: 1002 };
}

function loadDB() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const db = JSON.parse(raw);
    if (!db.products || !db.categories || !db.invoices) throw new Error('bad db');
    return db;
  } catch (e) {
    const db = seed();
    saveDB(db);
    return db;
  }
}

function saveDB(db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

/* ---------------- آمار و رتبه‌بندی ---------------- */

function computeStats(db) {
  let totalSales = 0;
  let totalCost = 0;
  let invoiceCount = db.invoices.length;
  let itemsSold = 0;

  const perProduct = new Map();
  for (const p of db.products) {
    perProduct.set(p.id, { productId: p.id, name: p.name, qty: 0, revenue: 0, cost: 0, profit: 0 });
  }

  for (const inv of db.invoices) {
    totalSales += inv.total;
    totalCost += inv.cost;
    for (const it of inv.items) {
      itemsSold += it.quantity;
      let agg = perProduct.get(it.productId);
      if (!agg) {
        agg = { productId: it.productId, name: it.name, qty: 0, revenue: 0, cost: 0, profit: 0 };
        perProduct.set(it.productId, agg);
      }
      agg.qty += it.quantity;
      agg.revenue += it.total;
      agg.cost += it.cost;
      agg.profit += it.profit;
    }
  }

  const sold = [...perProduct.values()].filter((x) => x.qty > 0);
  const byQtyDesc = [...sold].sort((a, b) => b.qty - a.qty);
  const byQtyAsc = [...sold].sort((a, b) => a.qty - b.qty);
  const byProfitDesc = [...sold].sort((a, b) => b.profit - a.profit);
  const byProfitAsc = [...sold].sort((a, b) => a.profit - b.profit);

  const inventoryValue = db.products.reduce((s, p) => s + p.purchasePrice * p.quantity, 0);
  const inventoryRetail = db.products.reduce((s, p) => s + p.price * p.quantity, 0);

  return {
    totalSales,
    totalCost,
    totalProfit: totalSales - totalCost,
    invoiceCount,
    itemsSold,
    productCount: db.products.length,
    lowStock: db.products.filter((p) => p.quantity <= 5).length,
    inventoryValue,
    inventoryRetail,
    rankings: {
      mostSales: byQtyDesc,
      leastSales: byQtyAsc,
      mostProfit: byProfitDesc,
      leastProfit: byProfitAsc,
    },
  };
}

/* ---------------- API ---------------- */

app.get('/api/state', (req, res) => {
  const db = loadDB();
  res.json({ categories: db.categories, products: db.products, invoices: db.invoices });
});

app.get('/api/stats', (req, res) => {
  res.json(computeStats(loadDB()));
});

/* دسته‌بندی‌ها */
app.post('/api/categories', (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'نام دسته‌بندی را وارد کنید' });
  const db = loadDB();
  if (db.categories.some((c) => c.name === name))
    return res.status(400).json({ error: 'این دسته‌بندی قبلاً ثبت شده است' });
  const cat = { id: uid('c'), name };
  db.categories.push(cat);
  saveDB(db);
  res.status(201).json(cat);
});

app.delete('/api/categories/:id', (req, res) => {
  const db = loadDB();
  const id = req.params.id;
  if (db.products.some((p) => p.categoryId === id))
    return res.status(400).json({ error: 'این دسته دارای محصول است؛ ابتدا محصولات آن را حذف یا جابه‌جا کنید' });
  db.categories = db.categories.filter((c) => c.id !== id);
  saveDB(db);
  res.json({ ok: true });
});

/* محصولات */
app.post('/api/products', (req, res) => {
  const { name, description, categoryId, purchasePrice, price, quantity } = req.body;
  if (!String(name || '').trim()) return res.status(400).json({ error: 'نام محصول را وارد کنید' });
  const pp = num(purchasePrice);
  const sp = num(price);
  const qty = num(quantity);
  if (!(pp >= 0)) return res.status(400).json({ error: 'قیمت خرید معتبر وارد کنید' });
  if (!(sp > 0)) return res.status(400).json({ error: 'قیمت فروش معتبر وارد کنید' });
  if (!(qty >= 0)) return res.status(400).json({ error: 'تعداد موجودی معتبر وارد کنید' });

  const db = loadDB();
  const product = {
    id: uid('p'),
    name: String(name).trim(),
    description: String(description || '').trim(),
    categoryId: categoryId || null,
    purchasePrice: pp,
    price: sp,
    quantity: Math.floor(qty),
    createdAt: new Date().toISOString(),
  };
  db.products.push(product);
  saveDB(db);
  res.status(201).json(product);
});

app.put('/api/products/:id', (req, res) => {
  const db = loadDB();
  const p = db.products.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'محصول پیدا نشد' });
  const { name, description, categoryId, purchasePrice, price, quantity } = req.body;
  if (name !== undefined) {
    if (!String(name).trim()) return res.status(400).json({ error: 'نام محصول نمی‌تواند خالی باشد' });
    p.name = String(name).trim();
  }
  if (description !== undefined) p.description = String(description).trim();
  if (categoryId !== undefined) p.categoryId = categoryId || null;
  if (purchasePrice !== undefined) {
    const n = num(purchasePrice);
    if (!(n >= 0)) return res.status(400).json({ error: 'قیمت خرید معتبر وارد کنید' });
    p.purchasePrice = n;
  }
  if (price !== undefined) {
    const n = num(price);
    if (!(n > 0)) return res.status(400).json({ error: 'قیمت فروش معتبر وارد کنید' });
    p.price = n;
  }
  if (quantity !== undefined) {
    const n = num(quantity);
    if (!(n >= 0)) return res.status(400).json({ error: 'تعداد موجودی معتبر وارد کنید' });
    p.quantity = Math.floor(n);
  }
  saveDB(db);
  res.json(p);
});

app.delete('/api/products/:id', (req, res) => {
  const db = loadDB();
  db.products = db.products.filter((p) => p.id !== req.params.id);
  saveDB(db);
  res.json({ ok: true });
});

/* فاکتور (فروش) — تعداد از موجودی کم می‌شود */
function createInvoice(db, { items, customer, type }) {
  if (!Array.isArray(items) || items.length === 0) {
    throw { status: 400, error: 'حداقل یک محصول به فاکتور اضافه کنید' };
  }
  const lines = [];
  const picked = new Map();
  for (const it of items) {
    const p = db.products.find((x) => x.id === it.productId);
    if (!p) throw { status: 400, error: 'یکی از محصولات فاکتور موجود نیست' };
    const qty = Math.floor(num(it.quantity));
    if (!(qty > 0)) throw { status: 400, error: `تعداد «${p.name}» نامعتبر است` };
    const already = picked.get(p.id) || 0;
    if (p.quantity < already + qty)
      throw { status: 400, error: `موجودی «${p.name}» کافی نیست (موجودی فعلی: ${p.quantity})` };
    picked.set(p.id, already + qty);
    lines.push({
      productId: p.id,
      name: p.name,
      price: p.price,
      purchasePrice: p.purchasePrice,
      quantity: qty,
      total: p.price * qty,
      cost: p.purchasePrice * qty,
      profit: (p.price - p.purchasePrice) * qty,
    });
  }
  // کم کردن موجودی
  for (const line of lines) {
    const p = db.products.find((x) => x.id === line.productId);
    p.quantity -= line.quantity;
  }
  const total = lines.reduce((s, l) => s + l.total, 0);
  const cost = lines.reduce((s, l) => s + l.cost, 0);
  const invoice = {
    id: db.nextInvoiceId++,
    type: type === 'buyer' ? 'buyer' : 'seller',
    customer: String(customer || (type === 'buyer' ? 'سفارش آنلاین' : 'مشتری حضوری')).trim(),
    date: new Date().toISOString(),
    items: lines,
    total,
    cost,
    profit: total - cost,
  };
  db.invoices.unshift(invoice);
  return invoice;
}

app.post('/api/invoices', (req, res) => {
  try {
    const db = loadDB();
    const invoice = createInvoice(db, req.body);
    saveDB(db);
    res.status(201).json(invoice);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.error || 'خطا در ثبت فاکتور' });
  }
});

app.get('/api/invoices', (req, res) => {
  res.json(loadDB().invoices);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Radif store running on http://0.0.0.0:${PORT}`);
});
