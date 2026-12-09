/* تست یکپارچهٔ API با دادهٔ موقت: PII، پرداخت، ارقام فارسی، سقف‌ها، نرخ درخواست */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// داده موقت قبل از لود ماژول‌ها
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-test-'));
process.env.DATA_DIR = tmp;
process.env.PORT = '0';
process.env.SEED_DEMO = '1'; // نظرات نمونه برای تست‌های seed (پیش‌فرض محصول خاموش است)

const { createApp } = require('../lib/app');
const { finalPriceOf } = require('../lib/validate');
const { loadDB, saveDB } = require('../lib/db');

let server;
let base;
let sellerToken;
let buyerToken;
let reviewer2Token;
let reviewer3Token;

async function j(method, url, body, token) {
  const res = await fetch(base + url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: body == null ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* noop */ }
  return { status: res.status, data };
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = 'http://127.0.0.1:' + server.address().port;

  const s = await j('POST', '/api/auth/login', { username: 'seller', password: '1234' });
  assert.equal(s.status, 200);
  sellerToken = s.data.token;
  const b = await j('POST', '/api/auth/login', { username: 'buyer', password: '1234' });
  assert.equal(b.status, 200);
  buyerToken = b.data.token;
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
 });

// خرید + تحویل کامل تا خریدار «تأییدشده» شود (شرط جدید ثبت امتیاز)
async function buyerDelivered(productId) {
  // تأمین موجودی در صورت نیاز — تست‌های قبلی ممکن است موجودی محصول را صفر کرده باشند
  let db = loadDB();
  const prod = db.products.find((x) => x.id === productId);
  if (prod && prod.quantity < 1) {
    prod.quantity = 5;
    saveDB(db);
  }
  const order = await j('POST', '/api/orders/checkout', {
    items: [{ id: productId, quantity: 1 }],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, buyerToken);
  assert.equal(order.status, 201, JSON.stringify(order.data));
  for (const status of ['confirmed', 'ready', 'delivered']) {
    const r = await j('PUT', `/api/orders/${order.data.id}/status`, { status }, sellerToken);
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
}

test('state عمومی: بدون PII، بدون فاکتور، بدون قیمت خرید', async () => {
  const r = await j('GET', '/api/state');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.invoices, []); // فاکتورها فقط برای فروشنده
  for (const p of r.data.products) {
    assert.ok(p.image == null || (typeof p.image === 'string' && p.image.startsWith('/img/')), 'image must be file URL, never data:');
    assert.ok(!('purchasePrice' in p) || p.purchasePrice === undefined);
    assert.ok(!('quantity' in p)); // تعداد موجودی در فروشگاه مهمان دیده نمی‌شود
  }
  const raw = JSON.stringify(r.data);
  assert.ok(!raw.includes('phone') || !r.data.invoices.length);
});

test('آمار فقط برای فروشنده و با قرارداد کامل', async () => {
  const guest = await j('GET', '/api/stats');
  assert.equal(guest.status, 401);
  const buyer = await j('GET', '/api/stats', null, buyerToken);
  assert.equal(buyer.status, 403);
  const seller = await j('GET', '/api/stats', null, sellerToken);
  assert.equal(seller.status, 200);
  assert.ok('totalSales' in seller.data);
  assert.ok('totalProfit' in seller.data);
  assert.ok(seller.data.rankings.mostSales);
  assert.ok(Number.isInteger(seller.data.lowStockThreshold));
});

test('auth/me کاربر واردشده را برمی‌گرداند', async () => {
  const me = await j('GET', '/api/auth/me', null, buyerToken);
  assert.equal(me.status, 200);
  assert.equal(me.data.username, 'buyer');
  assert.equal(me.data.role, 'buyer');
  assert.ok(!('salt' in me.data) && !('hash' in me.data));
  const guest = await j('GET', '/api/auth/me');
  assert.equal(guest.status, 401);
});

test('ثبت‌نام فروشنده ممنوع و نام کاربری تکراری رد می‌شود', async () => {
  const s1 = await j('POST', '/api/auth/register', { username: 'fake_seller', password: 'pass1234', role: 'seller' });
  assert.equal(s1.status, 403);
  const s2 = await j('POST', '/api/auth/register', { username: 'Buyer', password: 'pass1234', role: 'buyer' });
  assert.equal(s2.status, 400); // buyer با حروف بزرگ هم تکراری است
});

test('محدودیت نرخ ورود', async () => {
  let limited = false;
  for (let i = 0; i < 12; i++) {
    const r = await j('POST', '/api/auth/login', { username: 'seller', password: 'wrong-pass' });
    if (r.status === 429) { limited = true; break; }
  }
  assert.equal(limited, true);
  // بازیابی: ورود درست بعد از محدودیت با کلید متفاوت (نام کاربری دیگر) بلامانع است
});

test('محصول: سقف قیمت و تصویر نامعتبر رد می‌شود', async () => {
  const big = await j('POST', '/api/products', { name: 'کالای تست', categoryId: loadDB().categories[0].id, purchasePrice: '1e21', price: 1000, quantity: 1 }, sellerToken);
  assert.equal(big.status, 400);
  const img = await j('POST', '/api/products', { name: 'کالای تست', categoryId: loadDB().categories[0].id, purchasePrice: 100, price: 200, quantity: 1, image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, sellerToken);
  assert.equal(img.status, 400);
});

test('سفارش: ارقام فارسی + هزینه حمل در جمع کل', async () => {
  const db = loadDB();
  const p = db.products[0];
  const r = await j('POST', '/api/orders/checkout', {
    items: [{ id: p.id, quantity: 1 }],
    checkout: { phone: '۰۹۱۲۱۲۳۴۵۶۷', address: 'تهران، خیابان آزادی، پلاک ۱۲', city: 'تهران', postalCode: '۱۲۳۴۵۶۷۸۹۰', delivery: 'courier', deliveryTime: 'asap' },
  }, buyerToken);
  assert.equal(r.status, 201);
  const unit = finalPriceOf(p.price, p.discountPercent);
  assert.equal(r.data.total, unit + 89000);

  const seller = await j('GET', '/api/state', null, sellerToken);
  const inv = seller.data.invoices.find((x) => x.id === r.data.invoiceId);
  assert.ok(inv, 'فاکتور باید برای فروشنده دیده شود');
  assert.equal(inv.total, unit + 89000);
  // سود = حاشیهٔ کالاها؛ ارسال جزو سود نیست
  assert.equal(inv.profit, inv.goodsTotal - inv.cost);
  assert.equal(inv.deliveryFee, 89000);
  assert.equal(inv.total, inv.goodsTotal + inv.deliveryFee);
  assert.equal(inv.shipping.deliveryFee, 89000);
  assert.equal(inv.shipping.phone, '09121234567'); // نرمال‌شده به لاتین قبل از ذخیره
});

test('سفارش تحویل حضوری بدون نشانی', async () => {
  const db = loadDB();
  const p = db.products[1];
  const r = await j('POST', '/api/orders/checkout', {
    items: [{ id: p.id, quantity: 1 }],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, buyerToken);
  assert.equal(r.status, 201);
  // قیمت نهایی (پس از تخفیف درصدی) ملاک است نه قیمت اصلی
  assert.equal(r.data.total, finalPriceOf(p.price, p.discountPercent)); // بدون حمل
});

test('موجودی کسر می‌شود و سفارش بدون ورود رد می‌شود', async () => {
  const db = loadDB();
  const p = db.products[2];
  const beforeQty = p.quantity;
  const noAuth = await j('POST', '/api/orders/checkout', { items: [{ id: p.id, quantity: 1 }], checkout: { phone: '09121234567', delivery: 'pickup' } });
  assert.equal(noAuth.status, 401);
  assert.equal(loadDB().products.find((x) => x.id === p.id).quantity, beforeQty);

  const ok = await j('POST', '/api/orders/checkout', { items: [{ id: p.id, quantity: 2 }], checkout: { phone: '09121234567', delivery: 'pickup' } }, buyerToken);
  assert.equal(ok.status, 201);
  assert.equal(loadDB().products.find((x) => x.id === p.id).quantity, beforeQty - 2);

  const over = await j('POST', '/api/orders/checkout', { items: [{ id: p.id, quantity: 999999 }], checkout: { phone: '09121234567', delivery: 'pickup' } }, buyerToken);
  assert.equal(over.status, 400);
});

test('دو سطر با یک شناسه از سقف موجودی رد نمی‌شوند (ادغام قبل از بررسی)', async () => {
  const { saveDB } = require('../lib/db');
  let db = loadDB();
  const p = db.products.find((x) => x.quantity === 1) || db.products[0];
  p.quantity = 1;
  saveDB(db);

  // خریدار: دو سطر × ۱ عدد از موجودی ۱ → باید رد شود
  const dup = await j('POST', '/api/orders/checkout', {
    items: [
      { id: p.id, quantity: 1 },
      { id: p.id, quantity: 1 },
    ],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, buyerToken);
  assert.equal(dup.status, 400);
  assert.equal(loadDB().products.find((x) => x.id === p.id).quantity, 1, 'موجودی نباید منفی شود');

  // فروشنده هم همین‌طور
  const dupSeller = await j('POST', '/api/invoices', {
    items: [
      { productId: p.id, quantity: 1 },
      { productId: p.id, quantity: 1 },
    ],
  }, sellerToken);
  assert.equal(dupSeller.status, 400);
  assert.equal(loadDB().products.find((x) => x.id === p.id).quantity, 1);

  // حالت درست: دو سطر از یک محصول با موجودی کافی → ادغام و ثبت با تعداد جمع
  db = loadDB();
  db.products.find((x) => x.id === p.id).quantity = 5;
  saveDB(db);
  const ok = await j('POST', '/api/orders/checkout', {
    items: [
      { id: p.id, quantity: 2 },
      { id: p.id, quantity: 3 },
    ],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, buyerToken);
  assert.equal(ok.status, 201);
  assert.equal(loadDB().products.find((x) => x.id === p.id).quantity, 0, '۲+۳ از موجودی ۵ کسر شود');
});

test('state خریدار فقط سفارش‌های خودش را دارد و بدون اطلاعات تجاری', async () => {
  const r = await j('GET', '/api/state', null, buyerToken);
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data.myInvoices));
  assert.ok(r.data.myInvoices.length >= 1, 'سفارش خریدار در myInvoices');
  assert.ok(!r.data.myInvoices.some((i) => i.type === 'seller'));
  const guest = await j('GET', '/api/state');
  assert.deepEqual(guest.data.myInvoices, []);

  for (const inv of r.data.myInvoices) {
    // حذف فیلدهای تجاری از سطح فاکتور
    assert.ok(!('cost' in inv), 'cost نباید ارسال شود');
    assert.ok(!('profit' in inv), 'profit نباید ارسال شود');
    assert.ok(!('userId' in inv), 'userId نباید ارسال شود');
    for (const it of inv.items) {
      assert.ok(!('purchasePrice' in it), 'purchasePrice آیتم نباید ارسال شود');
      assert.ok(!('cost' in it), 'cost آیتم نباید ارسال شود');
      assert.ok(!('profit' in it), 'profit آیتم نباید ارسال شود');
      assert.ok('name' in it && 'price' in it && 'quantity' in it && 'total' in it, 'فیلدهای مجاز باید بمانند');
    }
    assert.ok('shipping' in inv && 'deliveryFee' in inv && 'total' in inv);
  }
  // خریدار در Network نباید بفهمد فروشنده هر کالا را چند خریده — ولی فاکتور فروشنده (کامل) فقط دست فروشنده است
  const sellerState = await j('GET', '/api/state', null, sellerToken);
  const anyFull = sellerState.data.invoices.find((i) => i.items.some((x) => 'purchasePrice' in x));
  assert.ok(anyFull, 'فاکتور فروشنده کامل می‌ماند');
});

test('سفارش با کد پستی لاتین معمولی (بدون صفر) ثبت می‌شود', async () => {
  const db = loadDB();
  const p = db.products.find((x) => x.quantity > 0);
  const r = await j('POST', '/api/orders/checkout', {
    items: [{ id: p.id, quantity: 1 }],
    checkout: {
      phone: '09121234567',
      address: 'تهران، خیابان آزادی، پلاک ۱۲',
      city: 'تهران',
      postalCode: '1519813436',
      delivery: 'post',
      deliveryTime: 'صبح ۹ تا ۱۲',
    },
  }, buyerToken);
  assert.equal(r.status, 201, JSON.stringify(r.data));
});

test('گزارش وضعیت سفارش: فقط فروشنده و فقط با گذار مجاز', async () => {
  const db = loadDB();
  const p = db.products.find((x) => x.quantity > 0);
  const r = await j('POST', '/api/orders/checkout', {
    items: [{ id: p.id, quantity: 1 }],
    checkout: {
      phone: '09121234567',
      address: 'تهران، خیابان آزادی، پلاک ۱۲',
      city: 'تهران',
      postalCode: '1519813436',
      delivery: 'courier',
      deliveryTime: 'asap',
    },
  }, buyerToken);
  assert.equal(r.status, 201);
  const id = r.data.id;
  assert.equal(loadDB().invoices.find((x) => x.id === id).status, 'pending');

  // خریدار و مهمان اجازهٔ تغییر ندارند
  assert.equal((await j('PUT', `/api/orders/${id}/status`, { status: 'confirmed' }, buyerToken)).status, 403);
  assert.equal((await j('PUT', `/api/orders/${id}/status`, { status: 'confirmed' })).status, 401);

  // پرش از مرحله ممنوع
  assert.equal((await j('PUT', `/api/orders/${id}/status`, { status: 'ready' }, sellerToken)).status, 400);

  // زنجیرهٔ درست: تأیید → حاضر → تحویل پیک (سفارش پیکی)
  const s1 = await j('PUT', `/api/orders/${id}/status`, { status: 'confirmed' }, sellerToken);
  assert.equal(s1.status, 200);
  assert.equal(s1.data.label, 'در حال آماده‌سازی');
  const s2 = await j('PUT', `/api/orders/${id}/status`, { status: 'ready' }, sellerToken);
  assert.equal(s2.status, 200);
  const s3 = await j('PUT', `/api/orders/${id}/status`, { status: 'handed' }, sellerToken);
  assert.equal(s3.status, 200);
  assert.equal(s3.data.label, 'تحویل پیک شد');
  assert.equal(loadDB().invoices.find((x) => x.id === id).status, 'handed');

  // بعد از پایان، گذار جدید ممکن نیست
  assert.equal((await j('PUT', `/api/orders/${id}/status`, { status: 'confirmed' }, sellerToken)).status, 400);

  // وضعیت برای خریدار در myInvoices دیده می‌شود
  const buyerState = await j('GET', '/api/state', null, buyerToken);
  const mine = buyerState.data.myInvoices.find((x) => x.id === id);
  assert.equal(mine.status, 'handed');
});

test('هدرهای امنیتی (helmet) روی پاسخ‌ها هستند', async () => {
  const res = await fetch(base + '/api/state');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const csp = res.headers.get('content-security-policy') || '';
  assert.ok(csp.includes('default-src'), 'CSP present');
  // هندلرهای inline حذف شده‌اند (data-action) — سپر باید کامل باشد
  assert.ok(csp.includes("script-src-attr 'none'"), 'script-src-attr none: ' + csp.slice(0, 200));
  assert.ok(!csp.includes("script-src-attr 'unsafe-inline'"), 'no unsafe-inline on script-src-attr');
  assert.ok(!csp.includes("script-src 'self' 'unsafe-inline'"), 'no unsafe-inline on script-src');
  assert.ok(csp.includes("style-src 'self' 'unsafe-inline'"), 'inline style attrs still allowed for stars');
  // سایت روی HTTP سرو می‌شود — نباید به https ارتقا دهد و HSTS ندهد
  assert.ok(!csp.includes('upgrade-insecure-requests'), 'no upgrade-insecure-requests');
  assert.equal(res.headers.get('strict-transport-security'), null, 'no HSTS on HTTP');
});

test('فایل ناموجود /img با 404 جواب می‌دهد نه صفحهٔ HTML با 200', async () => {
  const miss = await fetch(base + '/img/does-not-exist.png');
  assert.equal(miss.status, 404, 'missing image must be 404, got ' + miss.status);
  const ct = miss.headers.get('content-type') || '';
  assert.ok(!ct.includes('text/html') || miss.status === 404, 'no silent HTML fallback');
  // فایل موجود همچنان سرو می‌شود
  const st = await (await fetch(base + '/api/state')).json();
  const withImg = st.products.find((p) => p.image);
  const ok = await fetch(base + withImg.image);
  assert.equal(ok.status, 200);
});

test('اسکریپت بوت تم خارجی است (نه inline) و سرو می‌شود', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.ok(html.includes('<script src="theme-boot.js">'), 'external theme boot');
  assert.ok(!html.includes('<script>document.documentElement'), 'no inline bootstrap script');
  const boot = await fetch(base + '/theme-boot.js');
  assert.equal(boot.status, 200);
  assert.ok((boot.headers.get('content-type') || '').includes('javascript'));
});

test('آپلود متنِ ساده با پیشوند data:image/png رد می‌شود (امضای بایتی)', async () => {
  const fake = 'data:image/png;base64,' + Buffer.from('hello world, this is plain text not an image!!').toString('base64');
  const r = await j('POST', '/api/products', {
    name: 'کالای تست تصویر جعلی',
    categoryId: loadDB().categories[0].id,
    purchasePrice: 100,
    price: 200,
    quantity: 1,
    image: fake,
  }, sellerToken);
  assert.equal(r.status, 400, JSON.stringify(r.data));
  // و آپلود مستقیم هم همین‌طور
  const up = await j('POST', `/api/products/${loadDB().products[0].id}/image`, { image: fake }, sellerToken);
  assert.equal(up.status, 400);
});

test('فایل‌های فونت وزیرمتن از مسیر /fonts سرو می‌شوند', async () => {
  const css = await (await fetch(base + '/style.css')).text();
  const urls = [...css.matchAll(/url\((\/fonts\/[^)]+)\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 4, 'font urls in css: ' + urls.length);
  for (const u of urls.slice(0, 4)) {
    const r = await fetch(base + u);
    assert.equal(r.status, 200, u + ' -> ' + r.status);
    assert.ok((r.headers.get('content-type') || '').includes('font') || u.endsWith('.woff2'), u);
  }
});

test('تصویر محصول به‌صورت فایل ذخیره می‌شود نه base64 در db.json', async () => {
  const db = loadDB();
  const catId = db.categories[0].id;
  // PNG کوچک معتبر (1x1)
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const r = await j('POST', '/api/products', {
    name: 'کالای تست تصویر',
    categoryId: catId,
    purchasePrice: 100,
    price: 200,
    quantity: 2,
    image: png,
  }, sellerToken);
  assert.equal(r.status, 201);
  assert.ok(r.data.image.startsWith('/img/'), 'got ' + r.data.image);
  assert.ok(!r.data.image.includes('data:'));

  // فایل روی دیسک وجود دارد
  const fs = require('fs');
  const path = require('path');
  const file = path.join(process.env.DATA_DIR, 'images', r.data.image.slice('/img/'.length));
  assert.ok(fs.existsSync(file), 'image file on disk');

  // مهمان هم URL را می‌بیند و payload هیچ base64 ندارد
  const guest = await j('GET', '/api/state');
  const gp = guest.data.products.find((x) => x.id === r.data.id);
  assert.ok(gp && gp.image === r.data.image);
  assert.ok(!JSON.stringify(guest.data).includes('base64'));

  // آپلود مجدد همان محصول → URL جدید (کش immutable عکس قبلی را نگه ندارد)
  const r2 = await j('PUT', `/api/products/${r.data.id}`, {
    name: 'کالای تست تصویر',
    categoryId: catId,
    purchasePrice: 100,
    price: 200,
    quantity: 2,
    image: png,
  }, sellerToken);
  assert.equal(r2.status, 200);
  assert.notEqual(r2.data.image, r.data.image, 'new URL after re-upload');
  assert.ok(!fs.existsSync(file), 'old file removed on replace');

  // حذف محصول، فایل را پاک می‌کند
  const file2 = path.join(process.env.DATA_DIR, 'images', r2.data.image.slice('/img/'.length));
  await j('DELETE', `/api/products/${r.data.id}`, null, sellerToken);
  assert.ok(!fs.existsSync(file2), 'image file removed');
});

test('گذار «حاضر» بر اساس نوع تحویل محدود می‌شود', async () => {
  const db = loadDB();
  const p = db.products.find((x) => x.quantity > 0);

  // سفارش پستی: handed نامعتبر، delivered معتبر
  const post = await j('POST', '/api/orders/checkout', {
    items: [{ id: p.id, quantity: 1 }],
    checkout: { phone: '09121234567', address: 'تهران، خیابان آزادی، پلاک ۱۲', city: 'تهران', postalCode: '1519813436', delivery: 'post' },
  }, buyerToken);
  assert.equal(post.status, 201);
  const pid = post.data.id;
  await j('PUT', `/api/orders/${pid}/status`, { status: 'confirmed' }, sellerToken);
  await j('PUT', `/api/orders/${pid}/status`, { status: 'ready' }, sellerToken);
  const wrong = await j('PUT', `/api/orders/${pid}/status`, { status: 'handed' }, sellerToken);
  assert.equal(wrong.status, 400);
  assert.ok(wrong.data.error.includes('تحویل شد'), wrong.data.error); // برای پست: «تحویل پیک شد» غلط است
  const right = await j('PUT', `/api/orders/${pid}/status`, { status: 'delivered' }, sellerToken);
  assert.equal(right.status, 200);

  // سفارش حضوری: handed نامعتبر
  const pickup = await j('POST', '/api/orders/checkout', {
    items: [{ id: p.id, quantity: 1 }],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, buyerToken);
  assert.equal(pickup.status, 201);
  await j('PUT', `/api/orders/${pickup.data.id}/status`, { status: 'confirmed' }, sellerToken);
  await j('PUT', `/api/orders/${pickup.data.id}/status`, { status: 'ready' }, sellerToken);
  assert.equal((await j('PUT', `/api/orders/${pickup.data.id}/status`, { status: 'handed' }, sellerToken)).status, 400);
  assert.equal((await j('PUT', `/api/orders/${pickup.data.id}/status`, { status: 'delivered' }, sellerToken)).status, 200);
});

test('لغو سفارش: بازگردانی موجودی و اصلاح آمار', async () => {
  const db = loadDB();
  const p = db.products.find((x) => x.quantity > 2);
  const qtyBefore = p.quantity;
  const soldBefore = p.sold || 0;
  const statsBefore = (await j('GET', '/api/stats', null, sellerToken)).data;

  const order = await j('POST', '/api/orders/checkout', {
    items: [{ id: p.id, quantity: 2 }],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, buyerToken);
  assert.equal(order.status, 201);
  const id = order.data.id;
  assert.equal(loadDB().products.find((x) => x.id === p.id).quantity, qtyBefore - 2);

  // خریدار دیگر نمی‌تواند لغو کند
  const other = await j('POST', '/api/auth/register', { username: 'other_buyer', password: 'pass1234' });
  assert.equal(other.status, 201);
  const notOwner = await j('POST', `/api/orders/${id}/cancel`, {}, other.data.token);
  assert.equal(notOwner.status, 403);

  // لتو توسط خریدار
  const cancel = await j('POST', `/api/orders/${id}/cancel`, {}, buyerToken);
  assert.equal(cancel.status, 200);
  assert.equal(cancel.data.status, 'cancelled');

  // موجودی و sold برگشت
  const after = loadDB().products.find((x) => x.id === p.id);
  assert.equal(after.quantity, qtyBefore);
  assert.equal(after.sold, soldBefore);

  // آمار اصلاح شد
  const statsAfter = (await j('GET', '/api/stats', null, sellerToken)).data;
  assert.equal(statsAfter.totalSales, statsBefore.totalSales);
  assert.equal(statsAfter.invoiceCount, statsBefore.invoiceCount);

  // لغو دوباره ممکن نیست
  assert.equal((await j('POST', `/api/orders/${id}/cancel`, {}, buyerToken)).status, 400);

  // فروشنده هم می‌تواند سفارش در انتظار را لغو کند
  const order2 = await j('POST', '/api/orders/checkout', {
    items: [{ id: p.id, quantity: 1 }],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, buyerToken);
  const cancel2 = await j('POST', `/api/orders/${order2.data.id}/cancel`, {}, sellerToken);
  assert.equal(cancel2.status, 200);

  // خریدار لغو‌شده را در myInvoices با وضعیتش می‌بیند
  const buyerState = await j('GET', '/api/state', null, buyerToken);
  const mine = buyerState.data.myInvoices.find((x) => x.id === id);
  assert.equal(mine.status, 'cancelled');
});

test('آستانه کم‌موجودی قابل تنظیم است', async () => {
  const r = await j('PUT', '/api/settings', { lowStockThreshold: 10 }, sellerToken);
  assert.equal(r.status, 200);
  assert.equal(loadDB().settings.lowStockThreshold, 10);
  const bad = await j('PUT', '/api/settings', { lowStockThreshold: -1 }, sellerToken);
  assert.equal(bad.status, 400);
});

test('فاکتور فروش حضوری توسط فروشنده و کم شدن موجودی', async () => {
  const db = loadDB();
  const p = db.products.find((x) => x.quantity > 1);
  const before = p.quantity;
  const r = await j('POST', '/api/invoices', { items: [{ productId: p.id, quantity: 2 }], customer: 'مشتری تست', type: 'seller' }, sellerToken);
  assert.equal(r.status, 201);
  assert.equal(r.data.type, 'seller');
  const unit = finalPriceOf(p.price, p.discountPercent);
  assert.equal(r.data.total, unit * 2);
  assert.equal(r.data.profit, (unit - p.purchasePrice) * 2);
  assert.equal(loadDB().products.find((x) => x.id === p.id).quantity, before - 2);

  const buyerTry = await j('POST', '/api/invoices', { items: [{ productId: p.id, quantity: 1 }] }, buyerToken);
  assert.equal(buyerTry.status, 403);

  const over = await j('POST', '/api/invoices', { items: [{ productId: p.id, quantity: 999999 }] }, sellerToken);
  assert.equal(over.status, 400);
});

test('حذف دستهٔ دارای محصول ممکن نیست', async () => {
  const db = loadDB();
  const used = db.categories.find((c) => db.products.some((p) => p.categoryId === c.id));
  const r = await j('DELETE', `/api/categories/${used.id}`, null, sellerToken);
  assert.equal(r.status, 400);
  const empty = await j('POST', '/api/categories', { name: 'دسته موقت' }, sellerToken);
  assert.equal(empty.status, 201);
  const r2 = await j('DELETE', `/api/categories/${empty.data.id}`, null, sellerToken);
  assert.equal(r2.status, 200);
});

test('خروجی CSV و نمودار روزانه فقط فروشنده', async () => {
  const guest = await j('GET', '/api/stats/daily');
  assert.equal(guest.status, 401);
  const r = await j('GET', '/api/stats/daily?days=7', null, sellerToken);
  assert.equal(r.status, 200);
  assert.equal(r.data.days.length, 7);
});


// ── نظرات و بررسی محصولات (ردیف ۱۱) ──────────────────

test('دادهٔ نمونه: نظرات demo، تصاویر seed روی دیسک، موجودی کم و امتیاز در state', async () => {
  const db = loadDB();
  assert.ok(db.reviews.length >= 10, 'نظر نمونه بذر شده: ' + db.reviews.length);
  assert.ok(db.reviews.every((r) => r.demo === true), 'همهٔ نظرات بذر با demo:true علامت خورده‌اند');
  assert.ok(db.reviews.filter((r) => r.parentId).length >= 2, 'پاسخ فروشنده نمونه هست');
  // نویسنده‌های فرضی رکورد کاربر ندارند → با این نام‌ها ورود ممکن نیست
  for (const r of db.reviews) {
    if (r.demo && !r.parentId) assert.ok(!db.users.some((u) => u.id === r.userId), 'demo author has no account: ' + r.username);
  }
  // تصاویر: قرارداد /img/ + فایل واقعی روی دیسک
  const withImg = db.products.filter((p) => p.image && p.image.startsWith('/img/'));
  assert.ok(withImg.length >= 10, 'seed images wired: ' + withImg.length);
  for (const p of withImg) {
    assert.ok(fs.existsSync(path.join(tmp, 'images', p.image.slice('/img/'.length))), 'file missing: ' + p.image);
  }
  // سماور = ۲ عدد برای نمایش هشدار «فقط ۲ باقی مانده»
  assert.equal(db.products.find((p) => p.name.includes('سماور')).quantity, 2);
  // خلاصهٔ امتیاز در state عمومی
  const st = await (await fetch(base + '/api/state')).json();
  for (const p of st.products) assert.ok(p.rating && typeof p.rating.avg === 'number', 'rating summary on ' + p.id);
  // پرچم کم‌موجودی برای خریدار: فقط کالاهای ۱..۳ عدد پرچم می‌گیرند و مقدارش دقیق است؛
  // موجودی بیشتر هرگز افشا نمی‌شود (null). (راند ۱۵: چند کالای کم‌موجود در seed)
  const pubSam = st.products.find((p) => p.name.includes('سماور'));
  assert.equal(pubSam.lowStockQty, 2);
  const flagged = st.products.filter((p) => p.lowStockQty !== null);
  assert.ok(flagged.length >= 1, 'دست‌کم یک کالای کم‌موجود');
  assert.ok(flagged.every((p) => p.lowStockQty >= 1 && p.lowStockQty <= 3), 'پرچم فقط برای ۱..۳ عدد');
  // مقدار پرچم باید با موجودی واقعی هم‌خوان باشد
  for (const p of flagged) {
    const real = db.products.find((x) => x.id === p.id);
    assert.equal(p.lowStockQty, real.quantity, 'پرچم = موجودی واقعی');
  }
  // بقیه (بیش از ۳ عدد یا ناموجود ۰) هیچ عددی نمی‌گیرند
  for (const p of st.products.filter((x) => x.lowStockQty === null)) {
    const real = db.products.find((x) => x.id === p.id);
    assert.ok(real.quantity > 3 || real.quantity === 0, `کالای ${real.quantity} عددی نباید null باشد`);
  }
  // نظرات نمونه (SEED_DEMO=1) در میانگین امتیاز حساب نمی‌شوند
  assert.ok(
    st.products.every((p) => p.rating.avg === 0 && p.rating.count === 0),
    'demo reviews excluded from avg: ' + JSON.stringify(st.products.map((p) => p.rating))
  );
});

test('فهرست نظرات: بدون نشت واکنش، پاسخ تو در تو و صفحه‌بندی', async () => {
  const st = await (await fetch(base + '/api/state')).json();
  const pid = st.products[0].id;
  const r = await fetch(base + `/api/products/${pid}/reviews?offset=0`);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.ok(d.total >= 1, 'seed reviews visible');
  assert.ok(Array.isArray(d.items) && d.items.length >= 1);
  assert.ok(d.shown <= d.total);
  const top = d.items[0];
  assert.ok(!('reactions' in top), 'reactions map never leaked');
  assert.ok(typeof top.mine === 'boolean');
  assert.ok(Array.isArray(top.replies));
  for (const it of d.items) {
    for (const rp of it.replies) {
      assert.equal(rp.parentId, it.id);
      assert.equal(rp.isSellerReply, true);
      assert.equal(rp.rating, null);
    }
  }
  // نظرات نمونه در لیست هستند ولی در avg/count لیست حساب نمی‌شوند
  assert.equal(d.count, 0, 'نظر نمونه در شمارش امتیاز نیست');
  assert.equal(d.avg, 0, 'avg بدون نظر واقعی صفر است');
});

test('ثبت نظر: احراز هویت، اعتبارسنجی و به‌روزرسانی امتیاز', async () => {
  // کاربر دوم برای خطاهای اعتبارسنجی — سهمیهٔ نرخ خریدار برای تست‌های اصلی می‌ماند
  const reg = await j('POST', '/api/auth/register', { username: 'reviewer2', password: 'pass12', role: 'buyer' });
  assert.equal(reg.status, 201);
  reviewer2Token = reg.data.token;

  const st = await (await fetch(base + '/api/state')).json();
  const pid = st.products[0].id;
  const before = st.products[0].rating.count;

  // شرط جدید: امتیاز فقط از خریدار تأییدشده — اول خرید و تحویل کامل
  await buyerDelivered(pid);

  assert.equal((await j('POST', `/api/products/${pid}/reviews`, { rating: 5, comment: 'نظر بدون ورود' })).status, 401);
  assert.equal((await j('POST', `/api/products/${pid}/reviews`, { rating: 9, comment: 'امتیاز نامعتبر' }, reviewer2Token)).status, 400);
  assert.equal((await j('POST', `/api/products/${pid}/reviews`, { rating: 5, comment: 'ا' }, reviewer2Token)).status, 400);
  assert.equal((await j('POST', `/api/products/${pid}/reviews`, { comment: 'بدون امتیاز' }, reviewer2Token)).status, 400);

  const ok = await j('POST', `/api/products/${pid}/reviews`, { rating: 4, comment: 'نظر واقعی خریدار برای تست سیستم' }, buyerToken);
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.equal(ok.data.demo, false);
  assert.equal(ok.data.mine, true);
  assert.equal(ok.data.verified, true, 'خریدار تأییدشده');

  const st2 = await (await fetch(base + '/api/state')).json();
  const after = st2.products.find((p) => p.id === pid).rating.count;
  assert.ok(after > before, `rating count ${before} → ${after}`);
});

test('ویرایش/حذف نظر فقط برای نویسنده؛ حذفِ بالا، پاسخ‌ها را هم پاک می‌کند', async () => {
  const st = await (await fetch(base + '/api/state')).json();
  const pid = st.products[0].id;
  // نظر قبلی خریدار (ثبت‌شده در تست قبل) — نظر دوم برای همین کاربر ممکن نیست (409)
  const list0 = await (await fetch(base + `/api/products/${pid}/reviews`, { headers: { authorization: 'Bearer ' + buyerToken } })).json();
  const mine = list0.items.find((x) => x.mine);
  assert.ok(mine, 'نظر قبلی خریدار موجود است');
  const id = mine.id;

  assert.equal((await j('PUT', `/api/reviews/${id}`, { comment: 'دستکاری' }, reviewer2Token)).status, 403);
  assert.equal((await j('DELETE', `/api/reviews/${id}`, null, reviewer2Token)).status, 403);

  const edited = await j('PUT', `/api/reviews/${id}`, { comment: 'نظر ویرایش‌شده توسط نویسنده' }, buyerToken);
  assert.equal(edited.status, 200);
  assert.ok(edited.data.updatedAt, 'updatedAt stamped');

  // پاسخ فروشنده روی نظر من
  const reply = await j('POST', `/api/reviews/${id}/reply`, { comment: 'پاسخ رسمی فروشنده' }, sellerToken);
  assert.equal(reply.status, 201);
  assert.equal(reply.data.isSellerReply, true);

  // حذف نظر اصلی → پاسخ هم حذف می‌شود
  assert.equal((await j('DELETE', `/api/reviews/${id}`, null, buyerToken)).status, 200);
  const db = loadDB();
  assert.ok(!db.reviews.some((r) => r.id === id || r.parentId === id), 'کاسکید حذف پاسخ');
});

test('پاسخ فروشنده: فقط فروشندهٔ همین محصول و فقط به نظر سطح‌اول', async () => {
  const st = await (await fetch(base + '/api/state')).json();
  const pid = st.products[0].id;
  const list = await (await fetch(base + `/api/products/${pid}/reviews`)).json();
  const top = list.items[0];

  assert.equal((await j('POST', `/api/reviews/${top.id}/reply`, { comment: 'پاسخ خریدار ممنوع' }, buyerToken)).status, 403);
  const ok = await j('POST', `/api/reviews/${top.id}/reply`, { comment: 'پاسخ فروشنده روی نظر عمومی' }, sellerToken);
  assert.equal(ok.status, 201);

  const list2 = await (await fetch(base + `/api/products/${pid}/reviews`)).json();
  const top2 = list2.items.find((x) => x.id === top.id);
  const replyId = top2.replies[top2.replies.length - 1].id;
  assert.equal((await j('POST', `/api/reviews/${replyId}/reply`, { comment: 'عمق‌تر' }, sellerToken)).status, 400);
});

test('واکنش‌ها: لایک، تکرار، تعویض، حذف و ممنوعیت واکنش روی نظر خود', async () => {
  const st = await (await fetch(base + '/api/state')).json();
  const pid = st.products[0].id;
  const created = await j('POST', `/api/products/${pid}/reviews`, { rating: 3, comment: 'نظری برای تست واکنش‌ها' }, buyerToken);
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const id = created.data.id;

  // کاربر دوم (برای مقدار نامعتبر و واکنش‌های مستقل)
  const reg = await j('POST', '/api/auth/register', { username: 'reviewer3', password: 'pass12', role: 'buyer' });
  assert.equal(reg.status, 201);
  reviewer3Token = reg.data.token;

  assert.equal((await j('POST', `/api/reviews/${id}/react`, { value: 5 }, reviewer3Token)).status, 400);
  assert.equal((await j('POST', `/api/reviews/${id}/react`, { value: 1 })).status, 401);

  // قانون جدید: واکنش روی نظر خود کاربر ممنوع است
  assert.equal((await j('POST', `/api/reviews/${id}/react`, { value: 1 }, buyerToken)).status, 403);

  const like1 = await j('POST', `/api/reviews/${id}/react`, { value: 1 }, reviewer3Token);
  assert.equal(like1.data.likes, 1);
  assert.equal(like1.data.myReaction, 1);

  // تکرار لایکِ یکسان شمارش را دوبار نمی‌کند
  const like2 = await j('POST', `/api/reviews/${id}/react`, { value: 1 }, reviewer3Token);
  assert.equal(like2.data.likes, 1);

  // کاربر دوم مستقل واکنش می‌دهد
  const other = await j('POST', `/api/reviews/${id}/react`, { value: 1 }, reviewer2Token);
  assert.equal(other.data.likes, 2);
  assert.equal(other.data.myReaction, 1);

  // کاربر اول واکنشش را عوض و سپس حذف می‌کند — واکنش کاربر دوم دست‌نخورده می‌ماند
  const dis = await j('POST', `/api/reviews/${id}/react`, { value: -1 }, reviewer3Token);
  assert.equal(dis.data.likes, 1);
  assert.equal(dis.data.dislikes, 1);
  assert.equal(dis.data.myReaction, -1);
  const none = await j('POST', `/api/reviews/${id}/react`, { value: 0 }, reviewer3Token);
  assert.equal(none.data.likes, 1);
  assert.equal(none.data.dislikes, 0);
  assert.equal(none.data.myReaction, 0);

  const view = await (await fetch(base + `/api/products/${pid}/reviews`, { headers: { authorization: 'Bearer ' + reviewer2Token } })).json();
  const item = view.items.find((x) => x.id === id);
  assert.equal(item.myReaction, 1, 'واکنش کاربر دوم پابرجاست');
  assert.equal(item.likes, 1);
  assert.equal(item.dislikes, 0);

  await j('DELETE', `/api/reviews/${id}`, null, buyerToken);
});

test('حذف محصول، نظراتش را از دیتابیس پاک می‌کند', async () => {
  const cat = loadDB().categories[0].id;
  const p = await j('POST', '/api/products', { name: 'محصول نظردار', categoryId: cat, purchasePrice: 100, price: 200, quantity: 3 }, sellerToken);
  assert.equal(p.status, 201);
  const pid = p.data.id;
  await buyerDelivered(pid); // خریدار تأییدشده تا ثبت نظر مجاز باشد
  const rev = await j('POST', `/api/products/${pid}/reviews`, { rating: 5, comment: 'نظر روی محصول حذف‌شدنی' }, buyerToken);
  assert.equal(rev.status, 201, JSON.stringify(rev.data));

  assert.equal((await j('DELETE', `/api/products/${pid}`, null, sellerToken)).status, 200);
  const db = loadDB();
  assert.ok(!db.reviews.some((r) => r.productId === pid), 'نظرات محصول حذف‌شده پاک شد');
  assert.equal((await fetch(base + `/api/products/${pid}/reviews`)).status, 404);
});
