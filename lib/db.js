/* لایهٔ داده: بارگذاری/ذخیره/داده‌های نمونه — مسیر با متغیر محیطی DATA_DIR قابل جداسازی است */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// بارگذاری سادهٔ .env بدون وابستگی خارجی — فقط کلیدهایی که از بیرون ست نشده‌اند
// (مثلاً SEED_DEMO=1 برای فعال‌سازی نظرات نمونه؛ پیش‌فرض خاموش است)
try {
  const envFile = path.join(__dirname, '..', '.env');
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
} catch { /* .env اختیاری است */ }

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // ۷ روز
const { migrateProductImages, seedImageFromFile } = require('./images');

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

  const mk = (name, cat, purchasePrice, price, quantity, description, discountPercent = 0) => ({
    id: uid('p'),
    name,
    description: description || '',
    categoryId: byName[cat],
    purchasePrice,
    price,
    discountPercent, // ۰ تا ۹۰ — قیمت نهایی همیشه finalPriceOf(price, discountPercent)
    quantity,
    image: null,
    sellerId: seller.id,
    createdAt: new Date(Date.now() - Math.floor(Math.random() * 10) * 86400000).toISOString(),
  });

  const products = [
    // قیمت محصول اول بدون تخفیف می‌ماند: چند تست سفارش/سود از آن به‌عنوان
    // خط پایه (price == finalPrice) استفاده می‌کنند.
    mk('هدفون بی‌سیم مدل X20', 'الکترونیک', 850000, 1290000, 25, 'هدفون بلوتوثی با نویز کنسلینگ و شارژ ۳۰ ساعته'),
    mk('کیبورد مکانیکال RGB', 'الکترونیک', 1400000, 2150000, 12, 'کیبورد مکانیکال با سوئیچ قرمز و نور پس‌زمینه', 25),
    mk('ماوس گیمینگ پرو', 'الکترونیک', 620000, 990000, 30, 'ماوس حرفه‌ای ۱۶۰۰۰ DPI', 10),
    mk('تی‌شرت پنبه‌ای مردانه', 'پوشاک', 210000, 449000, 60, 'تی‌شرت ۱۰۰٪ پنبه، سایزبندی کامل', 30),
    mk('کاپشن زمستانی', 'پوشاک', 980000, 1750000, 8, 'کاپشن ضدآب با آستر گرم'),
    mk('شکلات تلخ ۷۰٪', 'خوراکی', 45000, 89000, 100, 'بسته ۲۰۰ گرمی', 15),
    mk('قهوه عربیکا ۵۰۰ گرمی', 'خوراکی', 310000, 549000, 40, 'قهوه تازه‌بوده، درجه متوسط', 35),
    mk('چای سبز بسته‌ای', 'خوراکی', 95000, 169000, 55, 'بسته ۴۵۰ گرمی'),
    mk('سیر خردکن برقی', 'لوازم خانگی', 470000, 799000, 18, 'خردکن کوچک با تیغه استیل'),
    mk('سماور برقی ۳ لیتری', 'لوازم خانگی', 1650000, 2490000, 2, 'سماور استیل با گرم‌نگه‌دار خودکار'),

    // ── راند ۱۵: گسترش نمونه به ۲۴ کالا (حداقل ۵ در هر دسته) ──
    // الکترونیک
    mk('اسپیکر بلوتوثی قابل حمل', 'الکترونیک', 690000, 1150000, 22, 'اسپیکر استوانه‌ای ضدآب با باتری ۱۲ ساعته', 12),
    mk('پاوربانک ۲۰٬۰۰۰ میلی‌آمپر', 'الکترونیک', 480000, 820000, 35, 'شارژ سریع ۲۲.۵ وات با دو خروجی USB', 18),
    mk('ساعت هوشمند سری ۷', 'الکترونیک', 1900000, 3200000, 9, 'صفحهٔ AMOLED، پایش ضربان و خواب'),
    mk('هندزفری بی‌سیم در گوشی', 'الکترونیک', 520000, 890000, 3, 'کیس شارژ، حذف نویز مکالمه', 40), // کم‌موجودی

    // پوشاک
    mk('هودی گرم پنبه‌ای', 'پوشاک', 520000, 899000, 27, 'کتان ضخیم با کلاه و جیب کانگورویی', 20),
    mk('شلوار جین اسلیم فیت', 'پوشاک', 680000, 1180000, 19, 'جین کش‌دار با دوخت تقویت‌شده'),
    mk('شال گردن بافت پشمی', 'پوشاک', 180000, 349000, 44, 'بافت گرم با رنگ‌بندی خاکی', 25),
    mk('جوراب نخی سه‌جفت', 'پوشاک', 65000, 139000, 4, 'نخ پنبهٔ ۱۰۰٪، سایز ۳۹ تا ۴۴', 30), // کم‌موجودی

    // خوراکی
    mk('عسل طبیعی کوهستان', 'خوراکی', 290000, 459000, 26, 'شیشهٔ ۵۰۰ گرمی، بدون افزودنی', 10),
    mk('آجیل مخلوط ممتاز', 'خوراکی', 380000, 620000, 33, 'بادام، گردو و پستهٔ تازه، بستهٔ ۴۵۰ گرمی', 15),
    mk('زعفران سرگل یک مثقال', 'خوراکی', 420000, 690000, 2, 'رشتهٔ سرگل با بسته‌بندی اصالت', 0), // کم‌موجودی
    mk('خرما مضافتی یک کیلو', 'خوراکی', 120000, 219000, 48, 'خرمای تازهٔ بم، درشت و شیرین', 12),

    // لوازم خانگی — تا هر چهار دسته حداقل ۵ کالا داشته باشند
    mk('کتری برقی ۱.۷ لیتری', 'لوازم خانگی', 520000, 880000, 21, 'بدنهٔ استیل با خاموشی خودکار', 15),
    mk('مخلوط‌کن ایستاده', 'لوازم خانگی', 1250000, 2100000, 11, 'پارچ شیشه‌ای ۱.۵ لیتری با تیغهٔ تیتانیوم'),
    mk('جاروبرقی دستی شارژی', 'لوازم خانگی', 980000, 1650000, 14, 'مکش قوی، باتری لیتیومی و فیلتر قابل شست‌وشو', 20),
  ];

  // تصاویر حرفه‌ای نمونه — فایل‌های committed در assets/seed-images؛ با قرارداد /img/ کپی می‌شوند
  const SEED_IMAGE_FILES = {
    'هدفون بی‌سیم مدل X20': 'headphones.jpg',
    'کیبورد مکانیکال RGB': 'keyboard.jpg',
    'ماوس گیمینگ پرو': 'mouse.jpg',
    'تی‌شرت پنبه‌ای مردانه': 'tshirt.jpg',
    'کاپشن زمستانی': 'jacket.jpg',
    'شکلات تلخ ۷۰٪': 'chocolate.jpg',
    'قهوه عربیکا ۵۰۰ گرمی': 'coffee.jpg',
    'چای سبز بسته‌ای': 'tea.jpg',
    'سیر خردکن برقی': 'chopper.jpg',
    'سماور برقی ۳ لیتری': 'samovar.jpg',
    // راند ۱۵
    'اسپیکر بلوتوثی قابل حمل': 'speaker.jpg',
    'پاوربانک ۲۰٬۰۰۰ میلی‌آمپر': 'powerbank.jpg',
    'ساعت هوشمند سری ۷': 'smartwatch.jpg',
    'هندزفری بی‌سیم در گوشی': 'earbuds.jpg',
    'هودی گرم پنبه‌ای': 'sweatshirt.jpg',
    'شلوار جین اسلیم فیت': 'jeans.jpg',
    'شال گردن بافت پشمی': 'scarf.jpg',
    'جوراب نخی سه‌جفت': 'socks.jpg',
    'عسل طبیعی کوهستان': 'honey.jpg',
    'آجیل مخلوط ممتاز': 'nuts.jpg',
    'زعفران سرگل یک مثقال': 'saffron.jpg',
    'خرما مضافتی یک کیلو': 'dates.jpg',
    'کتری برقی ۱.۷ لیتری': 'kettle.jpg',
    'مخلوط‌کن ایستاده': 'blender.jpg',
    'جاروبرقی دستی شارژی': 'vacuum.jpg',
  };
  for (const p of products) {
    const f = SEED_IMAGE_FILES[p.name];
    if (f) p.image = seedImageFromFile(p.id, path.join(__dirname, '..', 'assets', 'seed-images', f));
  }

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

  // نظرات نمونه فقط وقتی SEED_DEMO=1 در .env/محیط باشد seed می‌شوند (پیش‌فرض: خاموش) —
  // همگی demo:true هستند، دادهٔ واقعی خرید/مشتری نیستند، در UI با نشان «نمونه» نمایش داده می‌شوند
  // و در میانگین امتیاز (ratingSummary و avg لیست نظرات) حساب نمی‌شوند.
  let reviews = [];
  if (process.env.SEED_DEMO === '1') {
    const pOf = Object.fromEntries(products.map((p) => [p.name, p.id]));
    const mkDemoReview = (productName, username, rating, comment, daysAgo, reactions) => ({
      id: uid('r'),
      productId: pOf[productName],
      parentId: null,
      userId: 'demo-' + username,
      username,
      rating,
      comment,
      createdAt: new Date(Date.now() - daysAgo * 86400000).toISOString(),
      reactions: reactions || {},
      demo: true,
      isSellerReply: false,
    });
    const mkDemoReply = (parent, comment, daysAgo) => ({
      id: uid('r'),
      productId: parent.productId,
      parentId: parent.id,
      userId: seller.id,
      username: 'seller',
      rating: null,
      comment,
      createdAt: new Date(Date.now() - daysAgo * 86400000).toISOString(),
      reactions: {},
      demo: true,
      isSellerReply: true,
    });

    const rHead = mkDemoReview('هدفون بی‌سیم مدل X20', 'سارا م', 5, 'کیفیت صدا عالی است؛ نویز کنسلینگ توی مترو واقعاً کمک می‌کند و شارژش حدود یک هفته دووم می‌آورد.', 4, { 'demo-p1': 1, 'demo-p2': 1, 'demo-p3': -1 });
    const rHead2 = mkDemoReview('هدفون بی‌سیم مدل X20', 'کاوه', 3, 'خوب است ولی بعد از دو ساعت استفاده گوش‌ها کمی اذیت می‌کند. در کل نسبت به قیمت‌اش قابل قبول است.', 6, { 'demo-p4': 1 });
    const rKb = mkDemoReview('کیبورد مکانیکال RGB', 'نیما', 5, 'سوئیچ قرمزش نرم و بی‌صدا است، برای کار شبانه عالیه. نور پس‌زمینه هم قابل تنظیم است.', 2, { 'demo-p5': 1, 'demo-p6': 1 });
    const rKb2 = mkDemoReview('کیبورد مکانیکال RGB', 'الهام', 4, 'ارسال سریع بود اما بسته‌بندی کمی آسیب دیده بود؛ خوشبختانه خود محصول سالم رسید.', 9, {});
    const rMouse = mkDemoReview('ماوس گیمینگ پرو', 'امیررضا', 5, 'دقت حسگر واقعاً بالاست؛ در بازی‌های تیراندازی حرکت روان و بدون لگ دارد.', 5, { 'demo-p7': 1 });
    const rMouse2 = mkDemoReview('ماوس گیمینگ پرو', 'مریم', 3, 'کابلش برای میزهای بزرگ کمی کوتاه است؛ بهتر بود بلندتر در نظر گرفته می‌شد.', 11, { 'demo-p8': 1, 'demo-p9': -1 });
    const rChoc = mkDemoReview('شکلات تلخ ۷۰٪', 'زهرا ک', 5, 'تلخی ملایمی دارد و طعم واقعی کاکائو را می‌دهد. بسته‌بندی شیک بود، برای هدیه مناسب است.', 3, { 'demo-p10': 1, 'demo-p11': 1 });
    const rCoffee = mkDemoReview('قهوه عربیکا ۵۰۰ گرمی', 'بهرام', 5, 'عطرش هنگام باز کردن بسته فوق‌العاده بود. درجه متوسط برای اسپرسو عالی جواب می‌دهد.', 1, { 'demo-p12': 1, 'demo-p13': 1 });
    const rCoffee2 = mkDemoReview('قهوه عربیکا ۵۰۰ گرمی', 'رضا', 3, 'هنوز دم نکرده‌ام؛ فقط بسته‌بندی و ظاهر محصول مرتب بود. پس از امتحان حتماً تکمیل می‌کنم.', 7, {});
    const rTea = mkDemoReview('چای سبز بسته‌ای', 'فرزانه', 4, 'طعم ملایمی دارد و بدون شکر هم خوشمزه است. بسته ۴۵۰ گرمی برای مصرف روزانه مقرون‌به‌صرفه است.', 8, { 'demo-p14': 1 });
    const rChopper = mkDemoReview('سیر خردکن برقی', 'حسین', 5, 'برای آشپزی روزانه عالی است؛ تیغه‌ها تیزند و تمیز کردنش واقعاً راحت است.', 6, { 'demo-p15': 1, 'demo-p16': 1 });
    const rChopper2 = mkDemoReview('سیر خردکن برقی', 'نگار', 3, 'اندازه‌اش از چیزی که فکر می‌کردم کوچک‌تر بود، ولی کار راه می‌اندازد.', 12, {});
    const rSamovar = mkDemoReview('سماور برقی ۳ لیتری', 'مصطفی', 4, 'جنس استیل خوبی دارد و گرم‌نگه‌دنش واقعاً کار می‌کند. فقط صدای جوش آمدن آب کمی بلند است.', 10, { 'demo-p17': 1 });

    reviews = [
      rHead, rHead2, rKb, rKb2, rMouse, rMouse2, rChoc, rCoffee, rCoffee2, rTea, rChopper, rChopper2, rSamovar,
      mkDemoReply(rHead, 'ممنون از بازخوردتان؛ برای راحتی بیشتر، پد گوشی جایگزین به‌زودی موجود می‌شود.', 3),
      mkDemoReply(rKb, 'از انتخابتون ممنونیم — نکتهٔ بسته‌بندی را به واحد ارسال گزارش دادیم.', 8),
      mkDemoReply(rSamovar, 'سپاس از نظرتان؛ موضوع صدا را به تیم فنی منتقل کردیم.', 9),
    ];
  }

  return {
    categories,
    products,
    invoices,
    reviews,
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
    // تخفیف: کالاهای قدیمی بدون فیلد → ۰؛ مقدار نامعتبر → ۰ (۰ تا ۹۰)
    if (!Number.isInteger(p.discountPercent) || p.discountPercent < 0 || p.discountPercent > 90) {
      p.discountPercent = 0;
    }
  }
  if (!Array.isArray(db.reviews)) db.reviews = [];
  if (!db.nextInvoiceId) db.nextInvoiceId = 1001;
  for (const inv of db.invoices) {
    if (!inv.status) inv.status = inv.type === 'seller' ? 'delivered' : 'pending';
    if (!inv.statusUpdatedAt) inv.statusUpdatedAt = inv.date;
    // مهاجرت تخفیف: فاکتورهای قدیمی فیلدهای تخفیف ندارند؛ با قیمت خودشان پر می‌شوند
    // (originalPrice = price، discountPercent = 0) تا هیچ فاکتور قدیمی نشکند و
    // محاسبهٔ total/profit همان قبلی بماند.
    for (const it of inv.items || []) {
      if (it.discountPercent === undefined) it.discountPercent = 0;
      if (it.originalPrice === undefined) {
        it.originalPrice =
          it.discountPercent > 0 ? Math.round((it.price * 100) / (100 - it.discountPercent)) : it.price;
      }
    }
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
