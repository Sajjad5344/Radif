/* تخفیف درصدی (راند ۱۵):
   قیمت نهایی همیشه سمت سرور محاسبه می‌شود؛ قیمت ارسالی خریدار نادیده گرفته
   می‌شود؛ مبالغ سفارش/فاکتور/آمار بر پایهٔ finalPrice است؛ درصد نامعتبر ۴۰۰؛
   فاکتورهای قدیمی بدون فیلدهای تخفیف نمی‌شکنند. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-disc-'));
process.env.DATA_DIR = tmp;
process.env.SEED_DEMO = '';

const { createApp } = require('../lib/app');
const { finalPriceOf, DISCOUNT_MAX } = require('../lib/validate');
const { computeStats } = require('../lib/stats');

let server;
let base;
let sellerToken;
let buyerToken;
let catId;

async function j(method, url, body, token) {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body == null ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* noop */ }
  return { status: res.status, data };
}

const mkProduct = (over = {}) =>
  j('POST', '/api/products', {
    name: 'کالای تخفیف‌دار',
    description: 'تست درصد تخفیف',
    categoryId: catId,
    purchasePrice: 600000,
    price: 1000000,
    quantity: 10,
    ...over,
  }, sellerToken);

const checkout = (id, quantity = 1, extra = {}) =>
  j('POST', '/api/orders/checkout', {
    items: [{ id, quantity, ...extra }],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, buyerToken);

before(async () => {
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = 'http://127.0.0.1:' + server.address().port;
  sellerToken = (await j('POST', '/api/auth/login', { username: 'seller', password: '1234' })).data.token;
  buyerToken = (await j('POST', '/api/auth/login', { username: 'buyer', password: '1234' })).data.token;
  catId = (await j('GET', '/api/state')).data.categories[0].id;
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('API عمومی: price، discountPercent و finalPrice را برمی‌گرداند', async () => {
  const p = (await mkProduct({ discountPercent: 20 })).data;
  assert.equal(p.price, 1000000);
  assert.equal(p.discountPercent, 20);
  assert.equal(p.finalPrice, 800000);

  // بدون تخفیف
  const plain = (await mkProduct({ name: 'بدون تخفیف' })).data;
  assert.equal(plain.discountPercent, 0);
  assert.equal(plain.finalPrice, plain.price);

  // در /api/state هم هست
  const st = (await j('GET', '/api/state')).data;
  const pub = st.products.find((x) => x.id === p.id);
  assert.equal(pub.finalPrice, 800000);
  assert.equal(pub.discountPercent, 20);
  // و خریدار هم می‌بیند
  const stB = (await j('GET', '/api/state', null, buyerToken)).data;
  assert.equal(stB.products.find((x) => x.id === p.id).finalPrice, 800000);
});

test('سفارش با ٪۲۰: مبلغ از قیمت نهایی، سود هم از قیمت نهایی', async () => {
  const p = (await mkProduct({ discountPercent: 20 })).data; // 1,000,000 → 800,000
  const r = await checkout(p.id, 2);
  assert.equal(r.status, 201);

  const seller = (await j('GET', '/api/state', null, sellerToken)).data;
  const inv = seller.invoices.find((x) => x.id === r.data.invoiceId);
  const it = inv.items[0];
  assert.equal(it.originalPrice, 1000000, 'قیمت اصلی در اسنپ‌شات');
  assert.equal(it.discountPercent, 20);
  assert.equal(it.price, 800000, 'قیمت واحد نهایی');
  assert.equal(it.total, 1600000);
  assert.equal(inv.goodsTotal, 1600000);
  // سود = (800,000 − 600,000) × ۲
  assert.equal(it.profit, 400000);
  assert.equal(inv.profit, 400000);
  assert.equal(inv.cost, 1200000);

  // نمای خریدار هم قیمت نهایی و تخفیف را دارد
  const mine = (await j('GET', '/api/state', null, buyerToken)).data.myInvoices;
  const bInv = mine.find((x) => x.id === r.data.invoiceId);
  assert.equal(bInv.items[0].price, 800000);
  assert.equal(bInv.items[0].discountPercent, 20);
  assert.equal(bInv.items[0].originalPrice, 1000000);
});

test('قیمت دستکاری‌شده توسط خریدار نادیده گرفته می‌شود', async () => {
  const p = (await mkProduct({ discountPercent: 50 })).data; // 1,000,000 → 500,000
  // خریدار ادعا می‌کند هر واحد ۱ تومان است
  const r = await checkout(p.id, 3, { price: 1, total: 3 });
  assert.equal(r.status, 201);
  assert.equal(r.data.total, 1500000, 'مبلغ از سرور: 500,000 × ۳');

  const seller = (await j('GET', '/api/state', null, sellerToken)).data;
  const inv = seller.invoices.find((x) => x.id === r.data.invoiceId);
  assert.equal(inv.items[0].price, 500000, 'قیمت واحد دستکاری نشد');
  assert.equal(inv.items[0].total, 1500000);
});

test('فاکتور فروشنده (حضوری) هم قیمت نهایی را ملاک می‌گیرد', async () => {
  const p = (await mkProduct({ discountPercent: 10, name: 'فاکتور حضوری تخفیف' })).data; // 900,000
  const r = await j('POST', '/api/invoices', {
    items: [{ productId: p.id, quantity: 2, price: 1 }],
    customer: 'مشتری',
    type: 'seller',
  }, sellerToken);
  assert.equal(r.status, 201);
  assert.equal(r.data.total, 1800000);
  assert.equal(r.data.items[0].price, 900000);
  assert.equal(r.data.items[0].originalPrice, 1000000);
  assert.equal(r.data.items[0].discountPercent, 10);
});

test('درصد تخفیف نامعتبر یا خارج از بازه ۴۰۰ می‌دهد', async () => {
  for (const bad of [DISCOUNT_MAX + 1, -1, 1.5, 'abc', 'ten', {}, [5]]) {
    const r = await mkProduct({ name: 'نامعتبر', discountPercent: bad });
    assert.equal(r.status, 400, 'باید رد شود: ' + JSON.stringify(bad));
  }
  // مقادیر مجاز
  for (const good of [0, 45, 90, '۳۳']) {
    const r = await mkProduct({ name: 'مجاز ' + good + '٪', discountPercent: good });
    assert.equal(r.status, 201, 'باید پذیرفته شود: ' + good);
    const expected = typeof good === 'string' ? Number(good.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))) : good;
    assert.equal(r.data.discountPercent, expected);
  }
});

test('فروشنده می‌تواند تخفیف محصول موجود را تغییر دهد/صفر کند', async () => {
  const p = (await mkProduct({ name: 'قابل ویرایش', discountPercent: 40 })).data;
  assert.equal(p.finalPrice, 600000);
  const base1 = { name: p.name, description: p.description, categoryId: p.categoryId, purchasePrice: p.purchasePrice, price: p.price, quantity: p.quantity };
  const off = await j('PUT', `/api/products/${p.id}`, { ...base1, discountPercent: 0 }, sellerToken);
  assert.equal(off.data.discountPercent, 0);
  assert.equal(off.data.finalPrice, 1000000);
  const on = await j('PUT', `/api/products/${p.id}`, { ...base1, discountPercent: 55 }, sellerToken);
  assert.equal(on.data.finalPrice, 450000);
  const bad = await j('PUT', `/api/products/${p.id}`, { ...base1, discountPercent: 91 }, sellerToken);
  assert.equal(bad.status, 400);
});

test('خریدار/مهمان نمی‌تواند تخفیف تعیین یا تغییر دهد', async () => {
  const p = (await mkProduct({ name: 'محافظت‌شده', discountPercent: 5 })).data;
  const body = { name: 'دستکاری', description: '', categoryId: catId, purchasePrice: 1, price: 1000, quantity: 1, discountPercent: 90 };
  assert.equal((await j('POST', '/api/products', body)).status, 401, 'مهمان');
  assert.equal((await j('POST', '/api/products', body, buyerToken)).status, 403, 'خریدار');
  const put = await j('PUT', `/api/products/${p.id}`, { ...body, name: p.name }, buyerToken);
  assert.equal(put.status, 403);
  // تخفیف دست‌نخورده ماند
  const still = (await j('GET', `/api/products/${p.id}`)).data;
  assert.equal(still.discountPercent, 5);
});

test('آمار: سود و فروش بر پایهٔ قیمت نهایی است', async () => {
  // computeStats خالص است: یک دیتابیس درون‌حافظه‌ای بس است
  const db = {
    categories: [{ id: 'c1', name: 'دسته' }],
    products: [
      { id: 'p1', name: 'تخفیف‌دار', description: '', categoryId: 'c1', purchasePrice: 600000, price: 1000000, discountPercent: 25, quantity: 10, image: null, sellerId: 'u1', sold: 2 },
    ],
    invoices: [
      {
        id: 1, type: 'seller', status: 'delivered', customer: 'x', userId: 'u1', date: new Date().toISOString(),
        items: [{ productId: 'p1', name: 'تخفیف‌دار', originalPrice: 1000000, discountPercent: 25, price: 750000, purchasePrice: 600000, quantity: 2, total: 1500000, cost: 1200000, profit: 300000 }],
        goodsTotal: 1500000, cost: 1200000, profit: 300000, total: 1500000, shipping: null, deliveryFee: 0,
      },
    ],
    reviews: [], users: [], sessions: [], settings: { lowStockThreshold: 5 }, nextInvoiceId: 2,
  };
  const st = computeStats(db);
  assert.equal(st.totalSales, 1500000, 'فروش نهایی، نه ۲٬۰۰۰٬۰۰۰');
  assert.equal(st.totalProfit, 300000, 'سود = ۱۵۰ هزار × ۲');
  assert.equal(st.totalCost, 1200000);
  assert.equal(st.goodsSales, 1500000);
});

test('فاکتور قدیمی بدون فیلدهای تخفیف نمی‌شکند (مهاجرت)', async () => {
  // DATA_DIR هنگام بارگذاری ماژول خوانده می‌شود، پس مهاجرت را در یک پروسهٔ
  // جدا با پوشهٔ مستقل اجرا می‌کنیم تا نشست‌ها/دیتای سرور اصلی دست نخورد.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-legacy-'));
  fs.writeFileSync(
    path.join(dir, 'db.json'),
    JSON.stringify({
      categories: [{ id: 'c1', name: 'دسته' }],
      products: [{ id: 'p1', name: 'کالا', description: '', categoryId: 'c1', purchasePrice: 100, price: 200, quantity: 5, image: null, sellerId: 'u1' }],
      invoices: [{
        id: 1001, type: 'buyer', status: 'delivered', customer: 'قدیمی', userId: 'u1', date: new Date().toISOString(),
        items: [{ productId: 'p1', name: 'کالا', price: 200, purchasePrice: 100, quantity: 2, total: 400, cost: 200, profit: 200 }],
        total: 400, cost: 200, profit: 200, shipping: null,
      }],
      reviews: [], users: [], sessions: [], settings: { lowStockThreshold: 5 }, nextInvoiceId: 1002,
    })
  );
  const script = `
    const { loadDB } = require('./lib/db');
    const { computeStats } = require('./lib/stats');
    const db = loadDB();
    const it = db.invoices[0].items[0];
    const st = computeStats(db);
    console.log(JSON.stringify({
      discountPercent: it.discountPercent,
      originalPrice: it.originalPrice,
      total: db.invoices[0].total,
      profit: db.invoices[0].profit,
      productDiscount: db.products[0].discountPercent,
      totalSales: st.totalSales,
      totalProfit: st.totalProfit,
    }));
  `;
  const { execFileSync } = require('node:child_process');
  const out = execFileSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DATA_DIR: dir, SEED_DEMO: '' },
    encoding: 'utf8',
  });
  const got = JSON.parse(out.trim().split('\n').pop());
  fs.rmSync(dir, { recursive: true, force: true });

  assert.equal(got.discountPercent, 0, 'پیش‌فرض ۰');
  assert.equal(got.originalPrice, 200, 'همان قیمت قبلی');
  assert.equal(got.total, 400, 'جمع دست‌نخورده');
  assert.equal(got.profit, 200, 'سود دست‌نخورده');
  assert.equal(got.productDiscount, 0, 'محصول قدیمی بدون تخفیف');
  assert.equal(got.totalSales, 400);
  assert.equal(got.totalProfit, 200);
});

test('قیمت نهایی هرگز از کلاینت خوانده نمی‌شود (فقط price/purchasePrice/Q درخواست)', async () => {
  const res = await mkProduct({ discountPercent: 90, name: 'تست نود درصد' });
  assert.equal(res.status, 201, 'ساخت محصول: ' + JSON.stringify(res.data));
  const p = res.data; // 100,000
  assert.equal(p.finalPrice, 100000);
  const r = await checkout(p.id, 1, { finalPrice: 999999999, discountPercent: 0 });
  assert.equal(r.status, 201);
  assert.equal(r.data.total, 100000, 'finalPrice ارسالی نادیده گرفته شد');
});

test('نام محصول حاوی کاراکترهای خطرناک در finalPrice مسیر پیام نمی‌شود (XSS)', async () => {
  const evil = '<img src=x onerror="alert(1)">تخفیف';
  const res = await mkProduct({ name: evil, discountPercent: 15 });
  assert.equal(res.status, 201, 'ساخت محصول: ' + JSON.stringify(res.data));
  const p = res.data;
  // API داده را همان‌طور برمی‌گرداند و escape وظیفهٔ کلاینت است؛ اینجا فقط مطمئن
  // می‌شویم ذخیره/محاسبه سالم است و قیمت نهایی درست محاسبه شده
  assert.equal(p.name, evil);
  assert.equal(p.finalPrice, 850000);
  const st = (await j('GET', '/api/state')).data;
  assert.equal(st.products.find((x) => x.id === p.id).finalPrice, 850000);
});
