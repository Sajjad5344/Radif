/* لایهٔ داده: بارگذاری/ذخیره/داده‌های نمونه — مسیر با متغیر محیطی DATA_DIR قابل جداسازی است */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // ۷ روز
const { migrateProductImages } = require('./images');

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

// فقط برای ساخت اولیه/ترمیم: هش رمز با پارامترهای ارزان
function makePasswordSync(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
  return { salt, hash };
}

function seed() {
  const categories = ['الکترونیک', 'پوشاک', 'خوراکی', 'لوازم خانگی'].map((name) => ({ id: uid('c'), name }));
  const byName = Object.fromEntries(categories.map((x) => [x.name, x.id]));

  const seller = { id: uid('u'), username: 'seller', role: 'seller', ...makePasswordSync('1234'), createdAt: new Date().toISOString() };
  const buyer = { id: uid('u'), username: 'buyer', role: 'buyer', ...makePasswordSync('1234'), createdAt: new Date().toISOString() };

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
      userId: seller.id,
      date: new Date(Date.now() - 2 * 86400000).toISOString(),
      items: [item],
      total: item.total,
      goodsTotal: item.total,
      cost: item.cost,
      profit: item.profit,
      shipping: null,
    },
  ];

  return {
    categories,
    products,
    invoices,
    users: [seller, buyer],
    sessions: [],
    settings: { lowStockThreshold: 5 },
    nextInvoiceId: 1002,
  };
}

function migrate(db) {
  if (!db.users) db.users = [];
  if (!db.sessions) db.sessions = [];
  if (!db.settings) db.settings = {};
  if (!Number.isInteger(db.settings.lowStockThreshold)) db.settings.lowStockThreshold = 5;

  const ensureUser = (username, role) => {
    if (!db.users.some((u) => u.username === username)) {
      db.users.push({ id: uid('u'), username, role, ...makePasswordSync('1234'), createdAt: new Date().toISOString() });
    }
  };
  ensureUser('buyer', 'buyer');

  // اکانت فروشندهٔ پیش‌فرض: فقط یکی — اگر نبود ساخته می‌شود؛
  // رمز اکانت موجود هرگز در هر بار بازخوانی بازنشانی نمی‌شود.
  let seller = db.users.find((u) => u.role === 'seller');
  if (!seller) {
    seller = { id: uid('u'), username: 'seller', role: 'seller', ...makePasswordSync('1234'), createdAt: new Date().toISOString() };
    db.users.push(seller);
  }
  db.users.filter((u) => u.role === 'seller' && u.id !== seller.id).forEach((u) => (u.role = 'buyer'));

  // انقضای نشست‌ها
  const now = Date.now();
  db.sessions = db.sessions.filter((s) => s.createdAt && now - Date.parse(s.createdAt) < SESSION_TTL_MS);

  for (const p of db.products) {
    if (!p.sellerId && seller) p.sellerId = seller.id;
    if (p.image === undefined) p.image = null;
    if (!Number.isInteger(p.sold)) p.sold = 0;
  }
  if (!db.nextInvoiceId) db.nextInvoiceId = 1001;
  for (const inv of db.invoices) {
    if (!inv.status) inv.status = inv.type === 'seller' ? 'delivered' : 'pending';
    if (!inv.statusUpdatedAt) inv.statusUpdatedAt = inv.date;
  }
  // تصاویر base64 قدیمی → فایل‌های جدا (جلوگیری از رشد db.json)
  if (migrateProductImages(db)) saveDB(db);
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

module.exports = { loadDB, saveDB, uid, SESSION_TTL_MS, DATA_FILE, DATA_DIR };
