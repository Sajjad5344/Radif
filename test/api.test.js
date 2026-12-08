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

const { createApp } = require('../lib/app');
const { loadDB } = require('../lib/db');

let server;
let base;
let sellerToken;
let buyerToken;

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
  assert.equal(r.data.total, p.price + 89000);

  const seller = await j('GET', '/api/state', null, sellerToken);
  const inv = seller.data.invoices.find((x) => x.id === r.data.invoiceId);
  assert.ok(inv, 'فاکتور باید برای فروشنده دیده شود');
  assert.equal(inv.total, p.price + 89000);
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
  assert.equal(r.data.total, p.price); // بدون حمل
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
  // onclickهای inline باید کار کنند — helmet پیش‌فرض script-src-attr none می‌گذارد
  assert.ok(csp.includes("script-src-attr 'unsafe-inline'"), 'script-src-attr must allow inline: ' + csp.slice(0, 160));
  // سایت روی HTTP سرو می‌شود — نباید به https ارتقا دهد و HSTS ندهد
  assert.ok(!csp.includes('upgrade-insecure-requests'), 'no upgrade-insecure-requests');
  assert.equal(res.headers.get('strict-transport-security'), null, 'no HSTS on HTTP');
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
  assert.equal(r.data.total, p.price * 2);
  assert.equal(r.data.profit, (p.price - p.purchasePrice) * 2);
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
