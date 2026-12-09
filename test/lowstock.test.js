/* کم‌موجودی‌ها (راند ۱۵): فهرست کامل در /api/stats برای فروشنده و خالی برای دیگران
   فایل جدا تا محدودکننده‌های نرخِ فایل‌های دیگر مختل نشوند. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-lowstock-'));
process.env.DATA_DIR = tmp;
process.env.PORT = '0';
process.env.SEED_DEMO = '';

const { createApp } = require('../lib/app');
const { loadDB, saveDB } = require('../lib/db');

let server;
let base;
let sellerToken;
let buyerToken;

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
const login = async (u, p = '1234') => (await j('POST', '/api/auth/login', { username: u, password: p })).data.token;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = 'http://127.0.0.1:' + server.address().port;
  sellerToken = await login('seller');
  buyerToken = await login('buyer');
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('lowStockList فقط برای فروشنده است (خریدار/مهمان ۴۰۱/۴۰۳)', async () => {
  const anon = await j('GET', '/api/stats');
  assert.equal(anon.status, 401, 'مهمان باید ۴۰۱ بگیرد');
  const buyer = await j('GET', '/api/stats', null, buyerToken);
  assert.equal(buyer.status, 403, 'خریدار باید ۴۰۳ بگیرد');
  const seller = await j('GET', '/api/stats', null, sellerToken);
  assert.equal(seller.status, 200);
});

test('lowStockList فیلدهای کامل دارد (id/تصویر/دسته/موجودی/قیمت خرید)', async () => {
  const r = await j('GET', '/api/stats', null, sellerToken);
  const list = r.data.lowStockList;
  assert.ok(Array.isArray(list), 'lowStockList آرایه است');
  assert.ok(list.length > 0, 'با seed پیش‌فرض دست‌کم یک کالای کم‌موجود هست');
  const it = list[0];
  for (const k of ['id', 'name', 'quantity', 'purchasePrice', 'category', 'categoryId']) {
    assert.ok(k in it, 'فیلد ' + k + ' موجود است');
  }
  assert.equal(typeof it.quantity, 'number');
  // تعداد کارت با طول فهرست بخواند
  assert.equal(r.data.lowStock, list.length);
});

test('lowStockList از کم به زیاد مرتب است', async () => {
  const r = await j('GET', '/api/stats', null, sellerToken);
  const qs = r.data.lowStockList.map((x) => x.quantity);
  const sorted = [...qs].sort((a, b) => a - b);
  assert.deepEqual(qs, sorted, 'مرتب صعودی: ' + qs.join(','));
});

test('همهٔ ردیف‌ها زیر/مساوی آستانه‌اند و آستانه قابل تغییر است', async () => {
  // آستانه را بزرگ کنیم تا کالاهای بیشتری بیایند
  const put = await j('PUT', '/api/settings', { lowStockThreshold: 100 }, sellerToken);
  assert.equal(put.status, 200);
  const r = await j('GET', '/api/stats', null, sellerToken);
  assert.equal(r.data.lowStockThreshold, 100);
  assert.ok(r.data.lowStockList.every((x) => x.quantity <= 100));
  assert.equal(r.data.lowStockList.length, r.data.productCount, 'با آستانهٔ ۱۰۰ همه کم‌موجودند');

  // آستانهٔ صفر: فقط موجودی ۰
  await j('PUT', '/api/settings', { lowStockThreshold: 0 }, sellerToken);
  const z = await j('GET', '/api/stats', null, sellerToken);
  assert.ok(z.data.lowStockList.every((x) => x.quantity === 0));
});

test('کالای تازه‌ساخته با موجودی کم در فهرست ظاهر می‌شود و پس از حذف می‌رود', async () => {
  // تست قبلی آستانه را ۰ کرده؛ برای این تست آستانه را به ۵ برگردان
  await j('PUT', '/api/settings', { lowStockThreshold: 5 }, sellerToken);
  const st = await j('GET', '/api/state');
  const catId = st.data.categories[0].id;
  const created = await j('POST', '/api/products', {
    name: 'کالای کم‌موجود تستی',
    description: 'برای بررسی فهرست',
    categoryId: catId,
    purchasePrice: 1000,
    price: 2000,
    quantity: 1,
  }, sellerToken);
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const pid = created.data.id;

  const s1 = await j('GET', '/api/stats', null, sellerToken);
  const row = s1.data.lowStockList.find((x) => x.id === pid);
  assert.ok(row, 'کالای جدید در فهرست کم‌موجودی است');
  assert.equal(row.quantity, 1);
  assert.equal(row.purchasePrice, 1000);

  const del = await j('DELETE', `/api/products/${pid}`, null, sellerToken);
  assert.equal(del.status, 200);
  const s2 = await j('GET', '/api/stats', null, sellerToken);
  assert.ok(!s2.data.lowStockList.some((x) => x.id === pid), 'پس از حذف از فهرست می‌رود');
});

test('فهرست با تغییر موجودی هم‌گام می‌شود (کاهش → ورود به فهرست)', async () => {
  const st = await j('GET', '/api/state');
  const catId = st.data.categories[0].id;
  const created = await j('POST', '/api/products', {
    name: 'کالای موجود تستی',
    categoryId: catId,
    purchasePrice: 500,
    price: 900,
    quantity: 50,
  }, sellerToken);
  const pid = created.data.id;
  await j('PUT', '/api/settings', { lowStockThreshold: 5 }, sellerToken);

  let s = await j('GET', '/api/stats', null, sellerToken);
  assert.ok(!s.data.lowStockList.some((x) => x.id === pid), 'با موجودی ۵۰ در فهرست نیست');

  // با فروش حضوری موجودی را کم کنیم
  const inv = await j('POST', '/api/invoices', { items: [{ productId: pid, quantity: 47 }], customer: 'خریدار تست' }, sellerToken);
  assert.equal(inv.status, 201, JSON.stringify(inv.data));
  s = await j('GET', '/api/stats', null, sellerToken);
  const row = s.data.lowStockList.find((x) => x.id === pid);
  assert.ok(row, 'با موجودی ۳ وارد فهرست می‌شود');
  assert.equal(row.quantity, 3);
  await j('DELETE', `/api/products/${pid}`, null, sellerToken);
});

test('فهرست برای خریدار/مهمان هرگز نمی‌رسد (آستانه فقط از PUT فروشنده)', async () => {
  // تلاش برای خواندن آمار با کوئری — همچنان ۴۰۳/۴۰۱ (آمار فقط فروشنده)
  const b = await j('GET', '/api/stats?lowStockThreshold=1000', null, buyerToken);
  assert.equal(b.status, 403);
  assert.ok(!b.data || !b.data.lowStockList, 'هیچ فهرستی به خریدار نمی‌رسد');

  const anon = await j('GET', '/api/stats?lowStockThreshold=1000');
  assert.equal(anon.status, 401);

  // تلاش خریدار برای تغییر آستانه هم رد می‌شود
  const put = await j('PUT', '/api/settings', { lowStockThreshold: 1000 }, buyerToken);
  assert.equal(put.status, 403);

  // آستانه دست‌نخورده مانده است
  const s = await j('GET', '/api/stats', null, sellerToken);
  assert.notEqual(s.data.lowStockThreshold, 1000);
});
