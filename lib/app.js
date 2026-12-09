/* برنامهٔ Express: ساخت اپ، استاتیک، مسیرهای عمومی/فروشنده و پروکسی خدمت */

const express = require('express');
const helmet = require('helmet');
const { rateLimit: expressRateLimit } = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const { loadDB, saveDB, uid } = require('./db');
const {
  hashPassword,
  verifyPassword,
  createSession,
  getSessionUser,
  requireAuth,
  requireSeller,
  rateLimit,
} = require('./auth');
const {
  DELIVERY_FEES,
  DELIVERY_LABELS,
  finalPriceOf,
  validateCheckout,
  validateProduct,
  validateReview,
  validateImage,
  safePath,
} = require('./validate');
const { computeStats, dailySales } = require('./stats');
const { saveImageFile, removeImageFile } = require('./images');
const { toLatinDigits, num, str } = require('./util');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PACKAGE_DIR = path.join(__dirname, '..');
const FONT_PACKAGES = { vazirmatn: '@fontsource/vazirmatn' };
const PROXY_PORT = 3001;

// نسخهٔ عمومی محصول برای مهمان: بدون قیمت خرید، بدون تعداد موجودی، بدون تصویر base64
// خلاصهٔ امتیاز همهٔ محصولات در یک پیمایش O(R) — فقط نظرات سطح‌بالا دارای امتیازند
// و نظرات نمونه (demo) در میانگین حساب نمی‌شوند
function summarizeRatings(reviews) {
  const map = new Map();
  for (const r of reviews || []) {
    if (r.parentId || r.rating == null || r.demo) continue;
    const e = map.get(r.productId) || { sum: 0, count: 0 };
    e.sum += r.rating;
    e.count += 1;
    map.set(r.productId, e);
  }
  return map;
}

function ratingSummary(db, productId) {
  const e = summarizeRatings(db.reviews).get(productId);
  if (!e) return { avg: 0, count: 0 };
  return { avg: Math.round((e.sum / e.count) * 10) / 10, count: e.count };
}

// در حالت توسعه: ALLOW_UNVERIFIED_REVIEWS=1 چک «خریدار تأییدشده» را رد می‌کند (پیش‌فرض: خاموش)
// در هر درخواست خوانده می‌شود تا تست‌ها بتوانند وسط فایل آن را تغییر دهند
function allowUnverifiedReviews() {
  return process.env.ALLOW_UNVERIFIED_REVIEWS === '1';
}

// «خریدار تأییدشده»: سفارش خریدار با وضعیت تحویل‌شده (delivered/handed) که همین محصول را دارد
function hasDeliveredPurchase(db, userId, productId) {
  if (!userId) return false;
  return (db.invoices || []).some(
    (inv) =>
      inv.type === 'buyer' &&
      inv.userId === userId &&
      (inv.status === 'delivered' || inv.status === 'handed') &&
      (inv.items || []).some((it) => it.productId === productId)
  );
}

function publicProduct(p, rating) {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    categoryId: p.categoryId,
    price: p.price, // قیمت اصلی (خط‌خورده در UI)
    discountPercent: p.discountPercent || 0,
    finalPrice: finalPriceOf(p.price, p.discountPercent), // قیمت قابل پرداخت — همیشه سمت سرور
    image: typeof p.image === 'string' && p.image.startsWith('/img/') ? p.image : null, // آدرس فایل، نه base64
    available: p.quantity > 0,
    // پرچم امن کم‌موجودی: فقط وقتی ۱ تا ۳ عدد مانده باشد عدد را می‌دهد (نمایش هشدار خواستهٔ کاربر)،
    // تعداد دقیق بیشتر از ۳ هرگز به خریدار داده نمی‌شود
    lowStockQty: p.quantity > 0 && p.quantity <= 3 ? p.quantity : null,
    createdAt: p.createdAt,
    rating: rating || { avg: 0, count: 0 },
  };
}

// وضعیت سفارش: ثبت → تأیید (در حال آماده‌سازی) → حاضر → تحویل
const ORDER_TRANSITIONS = {
  pending: ['confirmed'],
  confirmed: ['ready'],
  ready: ['handed', 'delivered'], // بسته به نوع تحویل در endpoint محدود می‌شود
  handed: [],
  delivered: [],
  cancelled: [],
};
const ORDER_STATUS_LABELS = {
  pending: 'در انتظار تأیید',
  confirmed: 'در حال آماده‌سازی',
  ready: 'سفارش حاضر است',
  handed: 'تحویل پیک شد',
  delivered: 'تحویل شد',
  cancelled: 'لغو شد',
};
const CANCELABLE = ['pending', 'confirmed']; // فقط قبل از «حاضر»

// نمای سفارش برای خود خریدار: بدون قیمت خرید/بهای تمام‌شده/سود (PII تجاری)
function buyerInvoiceView(inv) {
  return {
    id: inv.id,
    type: inv.type,
    customer: inv.customer,
    date: inv.date,
    status: inv.status || 'pending',
    statusUpdatedAt: inv.statusUpdatedAt || null,
    items: inv.items.map((it) => ({
      productId: it.productId,
      name: it.name,
      originalPrice: it.originalPrice != null ? it.originalPrice : it.price,
      discountPercent: it.discountPercent || 0,
      price: it.price, // قیمت واحدِ نهایی (پس از تخفیف)
      quantity: it.quantity,
      total: it.total,
    })),
    total: inv.total,
    goodsTotal: inv.goodsTotal != null ? inv.goodsTotal : inv.total,
    deliveryFee: inv.deliveryFee != null ? inv.deliveryFee : inv.shipping ? inv.shipping.deliveryFee || 0 : 0,
    shipping: inv.shipping || null,
  };
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // ── محدودکننده‌های نرخ (express-rate-limit) ─────────────
  // نظرات و واکنش‌ها: حداکثر ۱۰ درخواست در ۱۰ دقیقه برای هر کاربر (کلید = userId)
  const reviewWriteLimiter = expressRateLimit({
    windowMs: 10 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req.user && req.user.id) || 'anon',
    handler: (req, res) => {
      const reset = req.rateLimit && req.rateLimit.resetTime instanceof Date ? req.rateLimit.resetTime.getTime() : Date.now() + 10 * 60 * 1000;
      const waitS = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
      res.setHeader('Retry-After', String(waitS));
      res.status(429).json({ error: `تعداد درخواست‌های نظر زیاد است؛ لطفا ${waitS} ثانیه دیگر دوباره تلاش کنید` });
    },
    validate: { xForwardedForHeader: false },
  });
  // ثبت‌نام: حداکثر ۵ درخواست در هر ساعت برای هر IP (کلید = IP)
  // RATE_LIMIT_REGISTER_MAX: سقف را تغییر می‌دهد؛ 0 یا off = بدون محدودیت (حالت توسعه)
  const regMaxRaw = String(process.env.RATE_LIMIT_REGISTER_MAX || '').trim().toLowerCase();
  const regMax = regMaxRaw === '0' || regMaxRaw === 'off' ? 0 : Number(regMaxRaw) > 0 ? Number(regMaxRaw) : 5;
  const registerLimiter = expressRateLimit({
    windowMs: 60 * 60 * 1000,
    max: regMax > 0 ? regMax : 5,
    skip: () => regMax === 0,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const reset = req.rateLimit && req.rateLimit.resetTime instanceof Date ? req.rateLimit.resetTime.getTime() : Date.now() + 60 * 60 * 1000;
      const waitS = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
      res.setHeader('Retry-After', String(waitS));
      res.status(429).json({ error: `تعداد ثبت‌نام از این IP زیاد است؛ لطفا ${waitS} ثانیه دیگر دوباره تلاش کنید` });
    },
    validate: { xForwardedForHeader: false },
  });
  // هدرهای امنیتی: CSP (با unsafe-inline چون اسکریپت‌های inline داریم)، nosniff و…
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"], // بدون unsafe-inline: اسکریپت inline و javascript: مسدود
          scriptSrcAttr: ["'none'"], // بدون هندلر inline — همهٔ دکمه‌ها با data-action واگذار شده‌اند
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: null, // سایت روی HTTP/IP سرو می‌شود — نباید به https بفرستد
        },
      },
      hsts: false, // تا پشت HTTPS واقعی
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(express.json({ limit: '6mb' }));

  // سرو فایل تصاویر محصولات (به‌جای base64 در db.json)
  // fallthrough:false → فایل ناموجود همان‌جا 404 می‌دهد و به catch-all SPA نمی‌افتد (که 200 HTML می‌داد)
  app.use(
    '/img',
    express.static(path.join(require('./db').DATA_DIR, 'images'), { immutable: true, maxAge: '30d', fallthrough: false })
  );

  // ── استاتیک ────────────────────────────────────────────
  app.use(express.static(PUBLIC_DIR, { index: false, extensions: ['html'], setHeaders(res) { res.setHeader('Cache-Control', 'no-cache'); } }));

  // سرو فونت وزیرمتن از node_modules (فقط رجیستری npm مجاز است)
  let fontDir;
  try {
    fontDir = path.dirname(require.resolve('@fontsource/vazirmatn/package.json'));
  } catch (e) {
    fontDir = path.join(PACKAGE_DIR, 'node_modules', '@fontsource', 'vazirmatn');
  }
  // فایل‌های woff2 داخل files/ هستند؛ @font-faceهای ما /fonts/<name>.woff2 می‌خواهند
  app.use('/fonts', express.static(path.join(fontDir, 'files'), { immutable: true, maxAge: '30d' }));

  // پروکسی سرویس ۳۰۰۱ — دومین کانال وب بدون نمایش شماره تلفن/آدرس در سمت فروشنده
  app.all('/svc/*', (req, res) => {
    const target = 'http://127.0.0.1:' + PROXY_PORT + req.url.slice(3);
    const headers = { ...req.headers, host: '127.0.0.1:' + PROXY_PORT };
    delete headers['content-length'];
    fetch(target, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body,
      redirect: 'manual',
    })
      .then(async (r) => {
        res.status(r.status);
        r.headers.forEach((v, k) => {
          if (!['content-encoding', 'transfer-encoding', 'content-length', 'connection'].includes(k.toLowerCase())) res.setHeader(k, v);
        });
        const buf = Buffer.from(await r.arrayBuffer());
        res.send(buf);
      })
      .catch(() => res.status(502).json({ error: 'سرویس در دسترس نیست' }));
  });

  // ── عمومی ──────────────────────────────────────────────
  app.get('/api/state', (req, res) => {
    const db = loadDB();
    const user = getSessionUser(req);
    // خلاصهٔ امتیاز همهٔ محصولات یک‌بار و در O(R) ساخته می‌شود (نه filter روی همهٔ نظرات برای هر محصول)
    const ratingMap = summarizeRatings(db.reviews);
    const ratingOf = (id) => {
      const e = ratingMap.get(id);
      return e ? { avg: Math.round((e.sum / e.count) * 10) / 10, count: e.count } : { avg: 0, count: 0 };
    };
    res.json({
      categories: db.categories,
      // مهم: فقط فروشنده فاکتورها/آمار را می‌بیند — PII مشتریان هرگز بدون احراز هویت ارسال نمی‌شود
      products: db.products.map((p) =>
        user && user.role === 'seller' ? { ...p, rating: ratingOf(p.id) } : publicProduct(p, ratingOf(p.id))
      ),
      invoices: user && user.role === 'seller' ? db.invoices : [],
      sellers: db.users.filter((u) => u.role === 'seller').map((u) => ({ id: u.id, username: u.username })),
      // سفارش‌های خود کاربر (خریدار) — فقط رکوردهای همان کاربر
      myInvoices: user ? db.invoices.filter((i) => i.userId === user.id).map(buyerInvoiceView) : [],
      user: user || null,
    });
  });

  app.get('/api/products/:id', (req, res) => {
    const db = loadDB();
    const p = db.products.find((x) => x.id === req.params.id);
    if (!p) return res.status(404).json({ error: 'محصول یافت نشد' });
    const user = getSessionUser(req);
    const full = user && user.role === 'seller';
    res.json(full ? { ...p, rating: ratingSummary(db, p.id) } : publicProduct(p, ratingSummary(db, p.id)));
  });

  // ── نظرات و بررسی محصولات ─────────────────────────────
  const REVIEW_PAGE = 5;

  function reviewView(db, r, userId) {
    const reactions = r.reactions || {};
    let likes = 0;
    let dislikes = 0;
    for (const v of Object.values(reactions)) {
      if (v === 1) likes++;
      else if (v === -1) dislikes++;
    }
    return {
      id: r.id,
      productId: r.productId,
      parentId: r.parentId || null,
      username: r.username,
      rating: r.rating == null ? null : r.rating,
      comment: r.comment,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt || null,
      demo: !!r.demo,
      // خریدار تأییدشده: نویسنده سفارش تحویل‌شدهٔ شامل همین محصول دارد (نظرات نمونه هرگز)
      verified: !r.demo && hasDeliveredPurchase(db, r.userId, r.productId),
      isSellerReply: !!r.isSellerReply,
      likes,
      dislikes,
      myReaction: userId ? reactions[userId] || 0 : 0,
      mine: !!userId && r.userId === userId,
    };
  }

  // فهرست نظرات یک محصول (جدیدترین اول، صفحه‌بندی با offset؛ پاسخ‌ها زیر نظر اصلی)
  app.get('/api/products/:id/reviews', (req, res) => {
    const db = loadDB();
    const p = db.products.find((x) => x.id === req.params.id);
    if (!p) return res.status(404).json({ error: 'محصول یافت نشد' });
    const user = getSessionUser(req);
    const tops = db.reviews
      .filter((r) => r.productId === p.id && !r.parentId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const offset = Math.max(0, Number(num(req.query.offset)) || 0);
    const page = tops.slice(offset, offset + REVIEW_PAGE);
    const items = page.map((r) => ({
      ...reviewView(db, r, user && user.id),
      replies: db.reviews
        .filter((x) => x.parentId === r.id)
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
        .map((x) => reviewView(db, x, user && user.id)),
    }));
    const rated = tops.filter((r) => r.rating != null && !r.demo); // نظرات نمونه در avg لیست حساب نمی‌شوند
    // آیا کاربر فعلی می‌تواند نظر/امتیاز جدید ثبت کند؟ (تا UI به‌جای فرم، توضیح و ستارهٔ غیرفعال نشان دهد)
    // ترتیب بررسی‌ها دقیقاً مثل POST است: فروشنده → نظر تکراری → خرید تأییدشده
    let canReview = false;
    let reason = null;
    if (user) {
      if (p.sellerId === user.id) {
        reason = 'فروشنده نمی‌تواند روی محصول خودش نظر بدهد؛ از پاسخ فروشنده استفاده کنید';
      } else if (db.reviews.some((r) => r.productId === p.id && !r.parentId && r.userId === user.id)) {
        reason = 'نظر شما قبلاً ثبت شده؛ ویرایش کنید';
      } else if (!allowUnverifiedReviews() && !hasDeliveredPurchase(db, user.id, p.id)) {
        reason = 'برای ثبت امتیاز باید این محصول را خریده باشید';
      } else {
        canReview = true;
      }
    }
    res.json({
      total: tops.length,
      shown: Math.min(offset + page.length, tops.length),
      avg: rated.length ? Math.round((rated.reduce((s, r) => s + r.rating, 0) / rated.length) * 10) / 10 : 0,
      count: rated.length,
      items,
      canReview,
      reason,
    });
  });

  // ثبت نظر جدید (کاربر واردشده)
  app.post('/api/products/:id/reviews', requireAuth, reviewWriteLimiter, (req, res) => {
    const db = loadDB();
    const p = db.products.find((x) => x.id === req.params.id);
    if (!p) return res.status(404).json({ error: 'محصول یافت نشد' });
    const v = validateReview(req.body);
    if (!v.ok) return res.status(400).json({ error: v.errors.join('، ') });
    if (v.value.rating == null) return res.status(400).json({ error: 'امتیاز (۱ تا ۵) لازم است' });
    const user = getSessionUser(req);
    // فروشنده نمی‌تواند به محصول خودش نظر/امتیاز بدهد (پاسخ فروشنده با مسیر /reply همچنان مجاز است)
    if (p.sellerId === user.id) {
      return res.status(403).json({ error: 'فروشنده نمی‌تواند به محصول خودش نظر بدهد؛ از پاسخ فروشنده استفاده کنید' });
    }
    // هر کاربر فقط یک نظر سطح‌بالا برای هر محصول — نظر دوم با 409 رد می‌شود (ویرایش با PUT /api/reviews/:id)
    if (db.reviews.some((r) => r.productId === p.id && !r.parentId && r.userId === user.id)) {
      return res.status(409).json({ error: 'نظر شما قبلاً ثبت شده؛ آن را ویرایش کنید' });
    }
    // امتیاز فقط از خریدار تأییدشده: سفارش delivered/handed شامل همین محصول
    // (در توسعه با ALLOW_UNVERIFIED_REVIEWS=1 این چک رد می‌شود)
    if (!allowUnverifiedReviews() && !hasDeliveredPurchase(db, user.id, p.id)) {
      return res.status(403).json({ error: 'برای ثبت امتیاز باید این محصول را خریده باشید' });
    }
    const rev = {
      id: uid('r'),
      productId: p.id,
      parentId: null,
      userId: user.id,
      username: user.username,
      rating: v.value.rating,
      comment: v.value.comment,
      createdAt: new Date().toISOString(),
      reactions: {},
      demo: false,
      isSellerReply: false,
    };
    db.reviews.push(rev);
    saveDB(db);
    res.status(201).json(reviewView(db, rev, user.id));
  });

  // ویرایش نظر — فقط نویسندهٔ خود نظر
  app.put('/api/reviews/:id', requireAuth, reviewWriteLimiter, (req, res) => {
    const db = loadDB();
    const r = db.reviews.find((x) => x.id === req.params.id);
    if (!r) return res.status(404).json({ error: 'نظر یافت نشد' });
    const user = getSessionUser(req);
    if (r.userId !== user.id) return res.status(403).json({ error: 'فقط نویسندهٔ خود نظر می‌تواند آن را ویرایش کند' });
    const v = validateReview({ comment: req.body.comment, rating: r.parentId ? undefined : r.rating });
    if (!v.ok) return res.status(400).json({ error: v.errors.join('، ') });
    r.comment = v.value.comment;
    if (!r.parentId && req.body.rating !== undefined) {
      const rv = validateReview({ comment: 'x', rating: req.body.rating });
      if (!rv.ok) return res.status(400).json({ error: rv.errors.join('، ') });
      r.rating = rv.value.rating;
    }
    r.updatedAt = new Date().toISOString();
    saveDB(db);
    res.json(reviewView(db, r, user.id));
  });

  // حذف نظر — فقط نویسنده؛ پاسخ‌های زیرمجموعه هم حذف می‌شوند
  app.delete('/api/reviews/:id', requireAuth, reviewWriteLimiter, (req, res) => {
    const db = loadDB();
    const r = db.reviews.find((x) => x.id === req.params.id);
    if (!r) return res.status(404).json({ error: 'نظر یافت نشد' });
    const user = getSessionUser(req);
    if (r.userId !== user.id) return res.status(403).json({ error: 'فقط نویسندهٔ خود نظر می‌تواند آن را حذف کند' });
    db.reviews = db.reviews.filter((x) => x.id !== r.id && x.parentId !== r.id);
    saveDB(db);
    res.json({ ok: true });
  });

  // پاسخ فروشنده — فقط فروشندهٔ همین محصول، فقط به نظر سطح‌بالا
  app.post('/api/reviews/:id/reply', requireSeller, reviewWriteLimiter, (req, res) => {
    const db = loadDB();
    const r = db.reviews.find((x) => x.id === req.params.id);
    if (!r) return res.status(404).json({ error: 'نظر یافت نشد' });
    if (r.parentId) return res.status(400).json({ error: 'پاسخ به پاسخ مجاز نیست' });
    const p = db.products.find((x) => x.id === r.productId);
    const user = getSessionUser(req);
    if (!p || p.sellerId !== user.id) return res.status(403).json({ error: 'فقط فروشندهٔ همین محصول می‌تواند پاسخ دهد' });
    const v = validateReview({ comment: req.body.comment });
    if (!v.ok) return res.status(400).json({ error: v.errors.join('، ') });
    const reply = {
      id: uid('r'),
      productId: r.productId,
      parentId: r.id,
      userId: user.id,
      username: user.username,
      rating: null,
      comment: v.value.comment,
      createdAt: new Date().toISOString(),
      reactions: {},
      demo: false,
      isSellerReply: true,
    };
    db.reviews.push(reply);
    saveDB(db);
    res.status(201).json(reviewView(db, reply, user.id));
  });

  // واکنش (لایک/دیسلایک/حذف) — هر کاربر فقط یک واکنش روی هر نظر
  app.post('/api/reviews/:id/react', requireAuth, reviewWriteLimiter, (req, res) => {
    const db = loadDB();
    const r = db.reviews.find((x) => x.id === req.params.id);
    if (!r) return res.status(404).json({ error: 'نظر یافت نشد' });
    const value = num(req.body.value);
    if (value !== 1 && value !== -1 && value !== 0) {
      return res.status(400).json({ error: 'مقدار واکنش باید ۱، -۱ یا ۰ باشد' });
    }
    const user = getSessionUser(req);
    // هر کاربر فقط روی نظرات دیگران واکنش می‌دهد — واکنش روی نظر خود ممنوع
    if (r.userId === user.id) {
      return res.status(403).json({ error: 'واکنش روی نظر خودتان مجاز نیست' });
    }
    r.reactions = r.reactions || {};
    if (value === 0) delete r.reactions[user.id];
    else r.reactions[user.id] = value;
    saveDB(db);
    res.json(reviewView(db, r, user.id));
  });

  // آمار فقط برای فروشنده (شامل سود/رقم‌های مالی)
  app.get('/api/stats', requireSeller, (req, res) => {
    const db = loadDB();
    res.json(computeStats(db));
  });

  // نمودار فروش روزانه — فقط فروشنده
  app.get('/api/stats/daily', requireSeller, (req, res) => {
    const db = loadDB();
    res.json({ days: dailySales(db, Math.min(Math.max(Number(num(req.query.days)) || 14, 1), 90)) });
  });

  // سقف ورود/ثبت‌نام ساده (lib/auth.rateLimit): پیش‌فرض ۸ در ۱۵ دقیقه.
  // RATE_LIMIT_AUTH_MAX=0/off → خاموش (فقط برای اجرای مکرر e2e)؛ عدد → سقف جدید
  const authRaw = String(process.env.RATE_LIMIT_AUTH_MAX || '').trim().toLowerCase();
  const authMax = authRaw === '0' || authRaw === 'off' ? 0 : Number(authRaw) > 0 ? Number(authRaw) : 8;
  const authLimiter = () => (authMax === 0 ? (req, res, next) => next() : rateLimit({ max: authMax }));

  app.post('/api/auth/register', registerLimiter, authLimiter(), async (req, res) => {
    const username = str(req.body.username, 3, 20);
    const password = String(req.body.password || '');
    const role = String(req.body.role || 'buyer');
    if (!username || !/^[a-zA-Z0-9_.-]+$/.test(username)) {
      return res.status(400).json({ error: 'نام کاربری باید ۳ تا ۲۰ کاراکتر لاتین باشد' });
    }
    if (password.length < 4 || password.length > 50) {
      return res.status(400).json({ error: 'رمز عبور باید ۴ تا ۵۰ کاراکتر باشد' });
    }
    if (role === 'seller') {
      return res.status(403).json({ error: 'فقط فروشندهٔ پیش‌فرض فروشگاه وجود دارد؛ ثبت‌نام فروشنده مجاز نیست' });
    }
    const db = loadDB();
    if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      return res.status(400).json({ error: 'این نام کاربری قبلا ثبت شده است' });
    }
    const cred = await hashPassword(password);
    db.users.push({ id: uid('u'), username, role: 'buyer', ...cred, createdAt: new Date().toISOString() });
    saveDB(db);
    const session = createSession(username, role);
    const user = db.users.find((u) => u.username === username);
    res.status(201).json({ token: session.token, username, role, user: { id: user.id, username, role } });
  });

  app.post('/api/auth/login', authLimiter(), async (req, res) => {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const db = loadDB();
    const user = db.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
    const ok = user ? await verifyPassword(password, user.salt, user.hash) : false;
    if (!user || !ok) return res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است' });
    const session = createSession(user.username, user.role);
    const { salt, hash, ...safe } = user;
    res.json({ token: session.token, username: user.username, role: user.role, user: safe });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json(req.user);
  });

  app.post('/api/auth/logout', requireAuth, (req, res) => {
    const db = loadDB();
    const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '') || req.headers['x-auth-token'];
    db.sessions = db.sessions.filter((s) => s.token !== token);
    saveDB(db);
    res.json({ ok: true });
  });

  // ── فروشنده ────────────────────────────────────────────
  app.post('/api/products', requireSeller, (req, res) => {
    const v = validateProduct(req.body || {});
    if (!v.ok) return res.status(400).json({ error: v.error });
    const img = validateImage(req.body.image);
    if (!img.ok) return res.status(400).json({ error: img.error });
    const db = loadDB();
    if (!db.categories.some((c) => c.id === v.data.categoryId)) {
      return res.status(400).json({ error: 'دسته‌بندی نامعتبر است' });
    }
    const productId = uid('p');
    const product = {
      id: productId,
      ...v.data,
      image: img.image ? saveImageFile(productId, img.image) : null,
      sold: 0,
      sellerId: req.user.id,
      createdAt: new Date().toISOString(),
    };
    db.products.unshift(product);
    saveDB(db);
    // پاسخ یکسان با GET تک‌محصول (شامل discountPercent و finalPrice) به‌همراه
    // فیلدهای انبار که پنل فروشنده بعد از ثبت لازم دارد
    res.status(201).json({
      ...publicProduct(product, ratingSummary(db, product.id)),
      quantity: product.quantity,
      purchasePrice: product.purchasePrice,
      sold: product.sold,
    });
  });

  app.put('/api/products/:id', requireSeller, (req, res) => {
    const v = validateProduct(req.body || {});
    if (!v.ok) return res.status(400).json({ error: v.error });
    const img = validateImage(req.body.image);
    if (!img.ok) return res.status(400).json({ error: img.error });
    const db = loadDB();
    const p = db.products.find((x) => x.id === req.params.id);
    if (!p) return res.status(404).json({ error: 'محصول یافت نشد' });
    if (!db.categories.some((c) => c.id === v.data.categoryId)) {
      return res.status(400).json({ error: 'دسته‌بندی نامعتبر است' });
    }
    const hadImage = 'image' in (req.body || {});
    Object.assign(p, v.data);
    if (hadImage) {
      removeImageFile(p.image); // فایل قبلی
      p.image = img.image ? saveImageFile(p.id, img.image) : null;
    }
    saveDB(db);
    res.json({
      ...publicProduct(p, ratingSummary(db, p.id)),
      quantity: p.quantity,
      purchasePrice: p.purchasePrice,
      sold: p.sold,
    });
  });

  app.post('/api/products/:id/image', requireSeller, (req, res) => {
    const img = validateImage(req.body.image);
    if (!img.ok) return res.status(400).json({ error: img.error });
    const db = loadDB();
    const p = db.products.find((x) => x.id === req.params.id);
    if (!p) return res.status(404).json({ error: 'محصول یافت نشد' });
    removeImageFile(p.image);
    p.image = img.image ? saveImageFile(p.id, img.image) : null;
    saveDB(db);
    res.json({ ok: true, image: p.image });
  });

  app.delete('/api/products/:id', requireSeller, (req, res) => {
    const db = loadDB();
    const idx = db.products.findIndex((x) => x.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'محصول یافت نشد' });
    const removedId = db.products[idx].id;
    removeImageFile(db.products[idx].image);
    db.products.splice(idx, 1);
    db.reviews = (db.reviews || []).filter((r) => r.productId !== removedId); // نظرات محصول حذف‌شده هم پاک می‌شوند
    saveDB(db);
    res.json({ ok: true });
  });

  app.post('/api/categories', requireSeller, (req, res) => {
    const name = str(req.body.name, 2, 30);
    if (!name) return res.status(400).json({ error: 'نام دسته باید ۲ تا ۳۰ کاراکتر باشد' });
    const db = loadDB();
    if (db.categories.some((c) => c.name === name)) return res.status(400).json({ error: 'این دسته قبلا ثبت شده است' });
    const cat = { id: uid('c'), name };
    db.categories.push(cat);
    saveDB(db);
    res.status(201).json(cat);
  });

  // آستانهٔ هشدار کم‌موجودی — قابل تنظیم توسط فروشنده
  app.put('/api/settings', requireSeller, (req, res) => {
    const th = num(req.body.lowStockThreshold);
    if (!Number.isFinite(th) || th < 0 || th > 10000 || Math.floor(th) !== th) {
      return res.status(400).json({ error: 'آستانه باید عدد صحیح بین ۰ تا ۱۰۰۰۰ باشد' });
    }
    const db = loadDB();
    db.settings.lowStockThreshold = th;
    saveDB(db);
    res.json({ ok: true, lowStockThreshold: th });
  });

  app.delete('/api/categories/:id', requireSeller, (req, res) => {
    const db = loadDB();
    const cat = db.categories.find((c) => c.id === req.params.id);
    if (!cat) return res.status(404).json({ error: 'دسته یافت نشد' });
    if (db.products.some((p) => p.categoryId === cat.id)) {
      return res.status(400).json({ error: 'این دسته دارای محصول است و حذف نمی‌شود' });
    }
    db.categories = db.categories.filter((c) => c.id !== cat.id);
    saveDB(db);
    res.json({ ok: true });
  });

  // ثبت فاکتور فروش حضوری توسط فروشنده (کم کردن از موجودی)
  app.post('/api/invoices', requireSeller, (req, res) => {
    const db = loadDB();
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    if (!rawItems.length) return res.status(400).json({ error: 'فاکتور خالی است' });
    const customer = str(req.body.customer, 0, 60) || 'مشتری حضوری';
    // ادغام سطرهای تکراریِ یک محصول قبل از بررسی موجودی (جلوگیری از فروش بیش از موجودی)
    const qtyByProduct = new Map();
    for (const raw of rawItems) {
      const pid = String(raw.productId == null ? '' : raw.productId);
      const q = num(raw.quantity);
      if (!Number.isInteger(q) || q < 1) return res.status(400).json({ error: 'تعداد نامعتبر است' });
      qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + q);
    }
    const items = [];
    for (const [pid, qty] of qtyByProduct) {
      const product = db.products.find((x) => x.id === pid);
      if (!product) return res.status(400).json({ error: 'یکی از کالاها یافت نشد' });
      if (product.quantity < qty) return res.status(400).json({ error: `موجودی «${product.name}» کافی نیست` });
      const unit = finalPriceOf(product.price, product.discountPercent);
      items.push({
        productId: product.id,
        name: product.name,
        originalPrice: product.price,
        discountPercent: product.discountPercent || 0,
        price: unit,
        purchasePrice: product.purchasePrice,
        quantity: qty,
        total: unit * qty,
        cost: product.purchasePrice * qty,
        profit: (unit - product.purchasePrice) * qty,
      });
    }
    for (const it of items) {
      const product = db.products.find((x) => x.id === it.productId);
      product.quantity -= it.quantity;
      product.sold = (product.sold || 0) + it.quantity;
    }
    const total = items.reduce((s, x) => s + x.total, 0);
    const cost = items.reduce((s, x) => s + x.cost, 0);
    const invoice = {
      id: db.nextInvoiceId++,
      type: 'seller',
      customer,
      userId: req.user.id,
      date: new Date().toISOString(),
      items,
      total,
      cost,
      profit: total - cost,
      shipping: null,
      status: 'delivered', // فروش حضوری = تحویل‌شده
      statusUpdatedAt: new Date().toISOString(),
    };
    db.invoices.push(invoice);
    saveDB(db);
    res.status(201).json(invoice);
  });

  // گزارش وضعیت سفارش توسط فروشنده (گذارهای مجاز فقط)
  app.put('/api/orders/:id/status', requireSeller, (req, res) => {
    const db = loadDB();
    const id = Number(req.params.id);
    const inv = db.invoices.find((x) => x.id === id && x.type === 'buyer');
    if (!inv) return res.status(404).json({ error: 'سفارش یافت نشد' });
    const current = inv.status || 'pending';
    const next = String(req.body.status || '');
    const allowed = ORDER_TRANSITIONS[current] || [];
    if (!allowed.includes(next)) {
      return res.status(400).json({
        error: `گذار نامعتبر از «${ORDER_STATUS_LABELS[current] || current}» به «${ORDER_STATUS_LABELS[next] || next || '—'}»`,
      });
    }
    // نوع تحویل تعیین‌کنندهٔ برچسب پایان است: پیک → «تحویل پیک شد»، پست/حضوری → «تحویل شد»
    if (current === 'ready') {
      const courier = inv.shipping && inv.shipping.delivery === 'courier';
      const expected = courier ? 'handed' : 'delivered';
      if (next !== expected) {
        return res.status(400).json({
          error: courier
            ? 'برای سفارش پیکی گزینهٔ درست «تحویل پیک شد» است'
            : 'برای این نوع تحویل گزینهٔ درست «تحویل شد» است',
        });
      }
    }
    inv.status = next;
    inv.statusUpdatedAt = new Date().toISOString();
    saveDB(db);
    res.json({ ok: true, id: inv.id, status: next, label: ORDER_STATUS_LABELS[next] });
  });

  // لغو سفارش (خریدار مالک یا فروشنده) — فقط قبل از «حاضر»؛ موجودی و sold برمی‌گردد
  app.post('/api/orders/:id/cancel', requireAuth, (req, res) => {
    const db = loadDB();
    const id = Number(req.params.id);
    const inv = db.invoices.find((x) => x.id === id && x.type === 'buyer');
    if (!inv) return res.status(404).json({ error: 'سفارش یافت نشد' });
    const isSeller = req.user.role === 'seller';
    if (!isSeller && inv.userId !== req.user.id) {
      return res.status(403).json({ error: 'فقط سفارش‌های خودتان را می‌توانید لغو کنید' });
    }
    const current = inv.status || 'pending';
    if (!CANCELABLE.includes(current)) {
      return res.status(400).json({ error: `سفارش با وضعیت «${ORDER_STATUS_LABELS[current]}» قابل لغو نیست` });
    }
    // بازگردانی موجودی و تعداد فروش
    for (const it of inv.items) {
      const p = db.products.find((x) => x.id === it.productId);
      if (p) {
        p.quantity += it.quantity;
        p.sold = Math.max(0, (p.sold || 0) - it.quantity);
      }
    }
    inv.status = 'cancelled';
    inv.statusUpdatedAt = new Date().toISOString();
    inv.cancelledBy = isSeller ? 'seller' : 'buyer';
    saveDB(db);
    res.json({ ok: true, id: inv.id, status: 'cancelled', label: ORDER_STATUS_LABELS.cancelled });
  });

  // ── فروشگاه خریدار (بدون احراز هویت) ──────────────────
  app.post('/api/orders/checkout', (req, res) => {
    const db = loadDB();
    const user = getSessionUser(req);
    if (!user) return res.status(401).json({ error: 'برای ثبت سفارش ابتدا وارد حساب شوید' });
    if (!Array.isArray(req.body.items) || !req.body.items.length) {
      return res.status(400).json({ error: 'سبد خرید خالی است' });
    }

    // ادغام سطرهای تکراریِ یک محصول قبل از بررسی موجودی (دو سطر با یک id نباید از سقف موجودی رد شوند)
    const qtyByProduct = new Map();
    for (const raw of req.body.items) {
      const pid = String(raw.id == null ? '' : raw.id);
      const q = num(raw.quantity);
      if (!Number.isInteger(q) || q < 1) return res.status(400).json({ error: 'تعداد نامعتبر است' });
      qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + q);
    }
    const items = [];
    let goodsTotal = 0;
    let costTotal = 0;
    for (const [pid, qty] of qtyByProduct) {
      const product = db.products.find((x) => x.id === pid);
      if (!product) return res.status(400).json({ error: 'یکی از محصولات دیگر موجود نیست' });
      if (product.quantity < qty) return res.status(400).json({ error: `موجودی «${product.name}» کافی نیست` });
      // قیمت همیشه از محصولِ سرور خوانده می‌شود — price ارسالی کلاینت هرگز استفاده نمی‌شود
      const unit = finalPriceOf(product.price, product.discountPercent);
      const total = unit * qty;
      goodsTotal += total;
      costTotal += product.purchasePrice * qty;
      items.push({
        productId: product.id,
        name: product.name,
        originalPrice: product.price, // قیمت پیش از تخفیف (برای اسنپ‌شات و نمایش)
        discountPercent: product.discountPercent || 0,
        price: unit, // قیمت واحدِ نهایی (پس از تخفیف) — همان که پرداخت می‌شود
        purchasePrice: product.purchasePrice,
        quantity: qty,
        total,
        cost: product.purchasePrice * qty,
        profit: (unit - product.purchasePrice) * qty,
      });
    }

    const v = validateCheckout(req.body.checkout, items);
    if (!v.ok) {
      const msg = v.errors.length > 1 ? `اطلاعات نامعتبر: ${v.errors.join('، ')}` : v.errors[0];
      return res.status(400).json({ error: msg });
    }

    const delivery = String(req.body.checkout.delivery);
    const deliveryFee = DELIVERY_FEES[delivery];
    const total = goodsTotal + deliveryFee; // جمع کل قابل پرداخت = کالا + حمل
    // سود = حاشیهٔ کالاها؛ هزینهٔ ارسال درآمد/هزینهٔ جداگانه است و سود خالص حساب نمی‌شود
    const profit = goodsTotal - costTotal;

    // کسر موجودی فقط پس از اعتبارسنجی کامل
    for (const it of items) {
      const product = db.products.find((x) => x.id === it.productId);
      product.quantity -= it.quantity;
      product.sold = (product.sold || 0) + it.quantity;
    }

    // PII مشتری — فقط داخل رکورد فاکتور (دید فروشنده)، بدون کارت/درگاه
    const shipping = {
      phone: toLatinDigits(String(req.body.checkout.phone)).trim(),
      address: req.body.checkout.address ? String(req.body.checkout.address).trim() : '',
      city: req.body.checkout.city ? str(req.body.checkout.city, 2, 40) || '' : '',
      postalCode: toLatinDigits(String(req.body.checkout.postalCode || '')).trim(),
      delivery,
      deliveryLabel: DELIVERY_LABELS[delivery],
      deliveryTime: String(req.body.checkout.deliveryTime || 'صبح ۹ تا ۱۲').slice(0, 40),
      deliveryTimeLabel: String(req.body.checkout.deliveryTime || 'صبح ۹ تا ۱۲').slice(0, 40),
      deliveryFee,
    };

    const invoice = {
      id: db.nextInvoiceId++,
      type: 'buyer',
      customer: str(req.body.customer, 2, 60) || user.username,
      userId: user.id,
      date: new Date().toISOString(),
      items,
      total,
      goodsTotal,
      deliveryFee, // هزینه ارسال — جدا از سود
      cost: costTotal,
      profit,
      shipping,
      status: 'pending',
      statusUpdatedAt: new Date().toISOString(),
    };
    db.invoices.push(invoice);
    saveDB(db);
    res.status(201).json({ ok: true, id: invoice.id, invoiceId: invoice.id, total });
  });

  // ── صفحات SPA ──────────────────────────────────────────
  app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
  app.get(/^\/(?!api\/|svc\/|fonts\/|img\/|f\/).*/, (req, res) => {
    const p = safePath(req.path);
    if (!p) return res.status(400).send('Bad request');
    const file = path.normalize(path.join(PUBLIC_DIR, p));
    const inside = file === PUBLIC_DIR || file.startsWith(PUBLIC_DIR + path.sep);
    if (inside && fs.existsSync(file) && fs.statSync(file).isFile()) return res.sendFile(file);
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // خطای 404 استاتیک (مثل /img/... ناموجود با fallthrough:false) → JSON تمیز بدون لاگ خام ENOENT
  app.use((err, req, res, next) => {
    if (err && (err.code === 'ENOENT' || err.status === 404)) {
      return res.status(404).json({ error: 'منبع مورد نظر پیدا نشد' });
    }
    next(err);
  });

  return app;
}

module.exports = { createApp, PROXY_PORT, FONT_PACKAGES };
