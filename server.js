const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const FONT_NOTO = path.join(__dirname, 'node_modules', '@fontsource', 'noto-naskh-arabic');
const FONT_PLAYFAIR = path.join(__dirname, 'node_modules', '@fontsource', 'playfair-display');

const app = express();
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, 'public')));
// فونت‌های Serif
app.use('/f/noto', express.static(FONT_NOTO));
app.use('/f/playfair', express.static(FONT_PLAYFAIR));

/* ---------------- ابزار ---------------- */

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function makePassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  const h = crypto.scryptSync(String(password), salt, 32).toString('hex');
  const a = Buffer.from(h, 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function validateImage(img) {
  if (img == null || img === '') return null;
  if (typeof img !== 'string') throw { status: 400, error: 'تصویر نامعتبر است' };
  if (!img.startsWith('data:image/')) throw { status: 400, error: 'تصویر باید با فرمت معتبر آپلود شود' };
  if (img.length > 6_000_000) throw { status: 400, error: 'حجم تصویر بیش از حد مجاز است' };
  return img;
}

/* ---------------- داده‌ها ---------------- */

function seed() {
  const categories = ['الکترونیک', 'پوشاک', 'خوراکی', 'لوازم خانگی'].map((name) => ({ id: uid('c'), name }));
  const byName = Object.fromEntries(categories.map((x) => [x.name, x.id]));

  const seller = { id: uid('u'), username: 'seller', role: 'seller', ...makePassword('1234'), createdAt: new Date().toISOString() };
  const buyer = { id: uid('u'), username: 'buyer', role: 'buyer', ...makePassword('1234'), createdAt: new Date().toISOString() };

  const mk = (name, cat, purchasePrice, price, quantity, description) => ({
    id: uid('p'),
    name,
    description: description || '',
    categoryId: byName[cat],
    purchasePrice,
    price,
    quantity,
    image: null,
    sellerId: seller.id,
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

  return { categories, products, invoices, users: [seller, buyer], sessions: [], nextInvoiceId: 1002 };
}

function migrate(db) {
  if (!db.users) db.users = [];
  if (!db.sessions) db.sessions = [];
  // اکانت‌های نمونه
  const ensureUser = (username, role) => {
    if (!db.users.some((u) => u.username === username)) {
      db.users.push({ id: uid('u'), username, role, ...makePassword('1234'), createdAt: new Date().toISOString() });
    }
  };
  ensureUser('buyer', 'buyer');
  // اکانت فروشنده پیش‌فرض: seller / 1234 — همیشه و فقط یکی
  let seller = db.users.find((u) => u.role === 'seller');
  if (!seller) {
    seller = { id: uid('u'), username: 'seller', role: 'seller', ...makePassword('1234'), createdAt: new Date().toISOString() };
    db.users.push(seller);
  } else {
    const p = makePassword('1234');
    seller.username = 'seller';
    seller.salt = p.salt;
    seller.hash = p.hash;
  }
  db.users.filter((u) => u.role === 'seller' && u.id !== seller.id).forEach((u) => (u.role = 'buyer'));
  for (const p of db.products) {
    if (!p.sellerId && seller) p.sellerId = seller.id;
    if (p.image === undefined) p.image = null;
  }
  return db;
}

function loadDB() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const db = JSON.parse(raw);
    if (!db.products || !db.categories || !db.invoices) throw new Error('bad db');
    return migrate(db);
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

/* ---------------- احراز هویت ---------------- */

function userFromReq(db, req) {
  let token = '';
  const auth = req.headers['authorization'] || '';
  if (auth.startsWith('Bearer ')) token = auth.slice(7);
  if (!token && req.headers['x-auth-token']) token = req.headers['x-auth-token'];
  if (!token) return null;
  const sess = db.sessions.find((s) => s.token === token);
  if (!sess) return null;
  return db.users.find((u) => u.id === sess.userId) || null;
}

function publicUser(u) {
  return { id: u.id, username: u.username, role: u.role };
}

function requireAuth(req, res, next) {
  const db = loadDB();
  const user = userFromReq(db, req);
  if (!user) return res.status(401).json({ error: 'ابتدا وارد حساب خود شوید' });
  req.db = db;
  req.user = user;
  next();
}

function requireSeller(req, res, next) {
  const db = loadDB();
  const user = userFromReq(db, req);
  if (!user) return res.status(401).json({ error: 'ابتدا وارد حساب فروشنده شوید' });
  if (user.role !== 'seller') return res.status(403).json({ error: 'این بخش فقط برای اکانت فروشنده است' });
  req.db = db;
  req.user = user;
  next();
}

app.post('/api/auth/register', (req, res) => {
  const { username, password, role } = req.body || {};
  const uname = String(username || '').trim();
  if (uname.length < 3) return res.status(400).json({ error: 'نام کاربری حداقل ۳ حرف باشد' });
  if (String(password || '').length < 4) return res.status(400).json({ error: 'رمز عبور حداقل ۴ کاراکتر باشد' });
  // فقط یک اکانت فروشنده از پیش تعیین شده است؛ ساخت اکانت فروشنده مجاز نیست
  if (role === 'seller')
    return res.status(403).json({ error: 'ساخت اکانت فروشنده مجاز نیست؛ فقط یک اکانت فروشنده تعیین شده است' });
  const r = 'buyer';
  const db = loadDB();
  if (db.users.some((u) => u.username.toLowerCase() === uname.toLowerCase()))
    return res.status(400).json({ error: 'این نام کاربری قبلاً ثبت شده است' });
  const user = { id: uid('u'), username: uname, role: r, ...makePassword(password), createdAt: new Date().toISOString() };
  db.users.push(user);
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions.push({ token, userId: user.id, createdAt: new Date().toISOString() });
  saveDB(db);
  res.status(201).json({ token, user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const db = loadDB();
  const uname = String(username || '').trim().toLowerCase();
  const user = db.users.find((u) => u.username.toLowerCase() === uname);
  if (!user || !verifyPassword(password || '', user.salt, user.hash))
    return res.status(400).json({ error: 'نام کاربری یا رمز عبور اشتباه است' });
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions.push({ token, userId: user.id, createdAt: new Date().toISOString() });
  saveDB(db);
  res.json({ token, user: publicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  const db = loadDB();
  let token = '';
  const auth = req.headers['authorization'] || '';
  if (auth.startsWith('Bearer ')) token = auth.slice(7);
  if (!token && req.headers['x-auth-token']) token = req.headers['x-auth-token'];
  db.sessions = db.sessions.filter((s) => s.token !== token);
  saveDB(db);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const db = loadDB();
  const user = userFromReq(db, req);
  if (!user) return res.status(401).json({ error: 'not logged in' });
  res.json(publicUser(user));
});

/* ---------------- آمار ---------------- */

function computeStats(db) {
  let totalSales = 0;
  let totalCost = 0;
  const invoiceCount = db.invoices.length;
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

  const inventoryValue = db.products.reduce((sum, p) => sum + p.purchasePrice * p.quantity, 0);

  return {
    totalSales,
    totalCost,
    totalProfit: totalSales - totalCost,
    invoiceCount,
    itemsSold,
    productCount: db.products.length,
    lowStock: db.products.filter((p) => p.quantity <= 5).length,
    inventoryValue,
    rankings: {
      mostSales: byQtyDesc,
      leastSales: byQtyAsc,
      mostProfit: byProfitDesc,
      leastProfit: byProfitAsc,
    },
  };
}

/* ---------------- خواندنی‌ها (عمومی) ---------------- */

app.get('/api/state', (req, res) => {
  const db = loadDB();
  const sellers = db.users.filter((u) => u.role === 'seller').map(publicUser);
  res.json({
    categories: db.categories,
    products: db.products,
    invoices: db.invoices,
    sellers,
  });
});

app.get('/api/stats', (req, res) => {
  res.json(computeStats(loadDB()));
});

/* ---------------- دسته‌بندی‌ها (فروشنده) ---------------- */

app.post('/api/categories', requireSeller, (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'نام دسته‌بندی را وارد کنید' });
  const db = req.db;
  if (db.categories.some((c) => c.name === name))
    return res.status(400).json({ error: 'این دسته‌بندی قبلاً ثبت شده است' });
  const cat = { id: uid('c'), name };
  db.categories.push(cat);
  saveDB(db);
  res.status(201).json(cat);
});

app.delete('/api/categories/:id', requireSeller, (req, res) => {
  const db = req.db;
  const id = req.params.id;
  if (db.products.some((p) => p.categoryId === id))
    return res.status(400).json({ error: 'این دسته دارای محصول است؛ ابتدا محصولات آن را حذف یا جابه‌جا کنید' });
  db.categories = db.categories.filter((c) => c.id !== id);
  saveDB(db);
  res.json({ ok: true });
});

/* ---------------- محصولات ---------------- */

function productFromBody(body, existing) {
  const out = {};
  if (body.name !== undefined) {
    if (!String(body.name).trim()) throw { status: 400, error: 'نام محصول نمی‌تواند خالی باشد' };
    out.name = String(body.name).trim();
  }
  if (body.description !== undefined) out.description = String(body.description).trim();
  if (body.categoryId !== undefined) {
    if (!body.categoryId) throw { status: 400, error: 'دسته‌بندی را انتخاب کنید — ثبت جنس بدون دسته‌بندی مجاز نیست' };
    out.categoryId = body.categoryId;
  }
  if (body.purchasePrice !== undefined) {
    const n = num(body.purchasePrice);
    if (!(n >= 0)) throw { status: 400, error: 'قیمت خرید معتبر وارد کنید' };
    out.purchasePrice = n;
  }
  if (body.price !== undefined) {
    const n = num(body.price);
    if (!(n > 0)) throw { status: 400, error: 'قیمت فروش معتبر وارد کنید' };
    out.price = n;
  }
  if (body.quantity !== undefined) {
    const n = num(body.quantity);
    if (!(n >= 0)) throw { status: 400, error: 'تعداد موجودی معتبر وارد کنید' };
    out.quantity = Math.floor(n);
  }
  if (body.image !== undefined) out.image = validateImage(body.image);
  return out;
}

app.post('/api/products', requireSeller, (req, res) => {
  try {
    const db = req.db;
    const fields = productFromBody(req.body, null);
    if (!fields.name) throw { status: 400, error: 'نام محصول را وارد کنید' };
    if (fields.purchasePrice === undefined) throw { status: 400, error: 'قیمت خرید معتبر وارد کنید' };
    if (fields.price === undefined) throw { status: 400, error: 'قیمت فروش معتبر وارد کنید' };
    if (fields.quantity === undefined) throw { status: 400, error: 'تعداد موجودی معتبر وارد کنید' };
    if (!fields.categoryId) throw { status: 400, error: 'دسته‌بندی را انتخاب کنید — ثبت جنس بدون دسته‌بندی مجاز نیست' };
    if (!db.categories.some((c) => c.id === fields.categoryId))
      throw { status: 400, error: 'دسته‌بندی انتخاب‌شده معتبر نیست' };
    const product = {
      id: uid('p'),
      name: fields.name,
      description: fields.description || '',
      categoryId: fields.categoryId || null,
      purchasePrice: fields.purchasePrice,
      price: fields.price,
      quantity: fields.quantity,
      image: fields.image || null,
      sellerId: req.user.id,
      createdAt: new Date().toISOString(),
    };
    db.products.push(product);
    saveDB(db);
    res.status(201).json(product);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.error || 'خطا در ثبت محصول' });
  }
});

app.put('/api/products/:id', requireSeller, (req, res) => {
  try {
    const db = req.db;
    const p = db.products.find((x) => x.id === req.params.id);
    if (!p) throw { status: 404, error: 'محصول پیدا نشد' };
    const fields = productFromBody(req.body, p);
    if (fields.categoryId !== undefined && !db.categories.some((c) => c.id === fields.categoryId))
      throw { status: 400, error: 'دسته‌بندی انتخاب‌شده معتبر نیست' };
    Object.assign(p, fields);
    saveDB(db);
    res.json(p);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.error || 'خطا در ویرایش محصول' });
  }
});

app.delete('/api/products/:id', requireSeller, (req, res) => {
  const db = req.db;
  db.products = db.products.filter((p) => p.id !== req.params.id);
  saveDB(db);
  res.json({ ok: true });
});

/* ---------------- فاکتور ---------------- */

const DELIVERY_FEES = { courier: 89000, post: 45000, pickup: 0 };

function validateCheckout(c) {
  const phone = String((c && c.phone) || '').trim();
  const address = String((c && c.address) || '').trim();
  const postalCode = String((c && c.postalCode) || '').trim();
  const delivery = String((c && c.delivery) || '').trim();
  const payment = String((c && c.payment) || 'online').trim();
  if (!/^09\d{9}$/.test(phone)) throw { status: 400, error: 'شماره موبایل معتبر وارد کنید (مثال: ۰۹۱۲۱۲۳۴۵۶۷)' };
  if (address.length < 10) throw { status: 400, error: 'آدرس کامل را وارد کنید' };
  if (!/^\d{10}$/.test(postalCode)) throw { status: 400, error: 'کد پستی باید ۱۰ رقم باشد' };
  if (!(delivery in DELIVERY_FEES)) throw { status: 400, error: 'روش تحویل را انتخاب کنید' };
  if (payment !== 'online' && payment !== 'cash') throw { status: 400, error: 'روش پرداخت نامعتبر است' };
  const cardLast4 = String((c && c.cardLast4) || '').trim();
  if (payment === 'online' && !/^\d{4}$/.test(cardLast4))
    throw { status: 400, error: 'شماره کارت معتبر وارد کنید (۱۶ رقم)' };
  return {
    phone,
    address,
    city: String((c && c.city) || '').trim(),
    postalCode,
    delivery,
    deliveryTime: String((c && c.deliveryTime) || '').trim(),
    deliveryFee: DELIVERY_FEES[delivery],
    payment,
    cardLast4: payment === 'online' ? cardLast4 : null,
  };
}

function createInvoice(db, { items, customer, type, checkout }, user) {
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
  for (const line of lines) {
    const p = db.products.find((x) => x.id === line.productId);
    p.quantity -= line.quantity;
  }
  const total = lines.reduce((sum, l) => sum + l.total, 0);
  const cost = lines.reduce((sum, l) => sum + l.cost, 0);
  const invoice = {
    id: db.nextInvoiceId++,
    type: type === 'buyer' ? 'buyer' : 'seller',
    customer: String(customer || (type === 'buyer' ? user.username : 'مشتری حضوری')).trim(),
    userId: user.id,
    date: new Date().toISOString(),
    items: lines,
    total,
    cost,
    profit: total - cost,
    shipping: null,
  };
  if (invoice.type === 'buyer') invoice.shipping = validateCheckout(checkout);
  db.invoices.unshift(invoice);
  return invoice;
}

app.post('/api/invoices', (req, res) => {
  try {
    const type = req.body && req.body.type === 'buyer' ? 'buyer' : 'seller';
    const db = loadDB();
    const user = userFromReq(db, req);
    if (type === 'seller') {
      if (!user) return res.status(401).json({ error: 'برای ثبت فاکتور وارد حساب فروشنده شوید' });
      if (user.role !== 'seller') return res.status(403).json({ error: 'زدن فاکتور فقط برای اکانت فروشنده است' });
    } else if (!user) {
      return res.status(401).json({ error: 'برای ثبت سفارش ابتدا وارد حساب خود شوید' });
    }
    const invoice = createInvoice(db, req.body, user);
    saveDB(db);
    res.status(201).json(invoice);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.error || 'خطا در ثبت فاکتور' });
  }
});

app.get('/api/invoices', (req, res) => {
  const db = loadDB();
  const user = userFromReq(db, req);
  if (!user) return res.status(401).json({ error: 'ابتدا وارد حساب خود شوید' });
  if (user.role !== 'seller') {
    // خریدار فقط سفارش‌های خودش را می‌بیند
    return res.json(db.invoices.filter((i) => i.userId === user.id));
  }
  res.json(db.invoices);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Radif store running on http://0.0.0.0:${PORT}`);
});
