/* قوانین یکپارچگی و ضدسوءاستفادهٔ نظرات (تأییدشده با تست واقعی روی API):
   - هر کاربر فقط یک نظر سطح‌بالا برای هر محصول (نظر دوم → 409، میانگین دست‌نخورده)
   - فروشنده نمی‌تواند روی محصول خودش نظر/امتیاز بدهد (403) — پاسخ فروشنده با /reply مجاز است
   - امتیاز فقط از «خریدار تأییدشده»: بدون خرید → 403، پس از تحویل → 201 و verified=true
   - واکنش روی نظر خود کاربر → 403
   - دیتابیس تازه با SEED_DEMO خاموش هیچ نظر نمونه‌ای ندارد */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-rules-'));
process.env.DATA_DIR = tmp;
process.env.PORT = '0';
process.env.SEED_DEMO = ''; // پیش‌فرض خاموش — دیتابیس تازه بدون نظر نمونه

const { createApp } = require('../lib/app');
const { loadDB } = require('../lib/db');

let server;
let base;
let sellerToken;
let buyerToken;
let reviewPid; // محصولی که نظرات روی آن ثبت می‌شوند (products.unshift می‌شود؛ نباید از index خوانده شود)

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
  return { status: res.status, data, headers: res.headers };
}

async function login(username, password) {
  const r = await j('POST', '/api/auth/login', { username, password });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.token;
}

// خرید با توکن دلخواه + تحویل کامل (confirmed → ready → delivered)
async function deliveredOrder(productId, token) {
  const order = await j('POST', '/api/orders/checkout', {
    items: [{ id: productId, quantity: 1 }],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, token);
  assert.equal(order.status, 201, JSON.stringify(order.data));
  for (const status of ['confirmed', 'ready', 'delivered']) {
    const r = await j('PUT', `/api/orders/${order.data.id}/status`, { status }, sellerToken);
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = 'http://127.0.0.1:' + server.address().port;
  sellerToken = await login('seller', '1234');
  buyerToken = await login('buyer', '1234');
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('دیتابیس تازه بدون SEED_DEMO: هیچ نظر نمونه‌ای ندارد و میانگین صفر است', async () => {
  const db = loadDB();
  assert.equal(db.reviews.length, 0, 'نظر نمونه seed نشده است');
  const pid = db.products[0].id;
  const list = await (await fetch(base + `/api/products/${pid}/reviews`)).json();
  assert.equal(list.total, 0);
  assert.equal(list.avg, 0);
  assert.equal(list.count, 0);
  const st = await (await fetch(base + '/api/state')).json();
  for (const p of st.products) assert.deepEqual(p.rating, { avg: 0, count: 0 });
});

test('هر کاربر فقط یک نظر سطح‌بالا: نظر دوم با 409 رد می‌شود و میانگین دست‌نخورده می‌ماند', async () => {
  reviewPid = loadDB().products[0].id; // هنوز محصولی ساخته نشده — اولین محصول seed
  const pid = reviewPid;
  await deliveredOrder(pid, buyerToken);

  const first = await j('POST', `/api/products/${pid}/reviews`, { rating: 5, comment: 'نظر اول خریدار' }, buyerToken);
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.equal(first.data.verified, true, 'خریدار تأییدشده');

  const before = await (await fetch(base + `/api/products/${pid}/reviews`)).json();
  assert.equal(before.avg, 5);
  assert.equal(before.count, 1);

  const second = await j('POST', `/api/products/${pid}/reviews`, { rating: 1, comment: 'نظر دوم همان کاربر' }, buyerToken);
  assert.equal(second.status, 409, JSON.stringify(second.data));
  assert.equal(second.data.error, 'نظر شما قبلاً ثبت شده؛ آن را ویرایش کنید');

  const after = await (await fetch(base + `/api/products/${pid}/reviews`)).json();
  assert.equal(after.avg, before.avg, 'میانگین با نظر ردشده عوض نمی‌شود');
  assert.equal(after.count, before.count, 'شمار نظرات عوض نمی‌شود');
  const st = await (await fetch(base + '/api/state')).json();
  assert.deepEqual(st.products.find((p) => p.id === pid).rating, { avg: 5, count: 1 }, 'rating در state هم دست‌نخورده');
});

test('امتیاز بدون خرید → 403؛ پس از تحویل سفارش → 201 با verified=true', async () => {
  const pid = reviewPid;
  const reg = await j('POST', '/api/auth/register', { username: 'kharid1', password: 'pass12' });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  const token = reg.data.token;

  const noBuy = await j('POST', `/api/products/${pid}/reviews`, { rating: 1, comment: 'بدون خرید' }, token);
  assert.equal(noBuy.status, 403, JSON.stringify(noBuy.data));
  assert.equal(noBuy.data.error, 'برای ثبت امتیاز باید این محصول را خریده باشید');

  await deliveredOrder(pid, token);

  const bought = await j('POST', `/api/products/${pid}/reviews`, { rating: 4, comment: 'خریدار تأییدشده نظر می‌دهد' }, token);
  assert.equal(bought.status, 201, JSON.stringify(bought.data));
  assert.equal(bought.data.verified, true, 'verified=true پس از تحویل');

  const list = await (await fetch(base + `/api/products/${pid}/reviews`)).json();
  assert.equal(list.count, 2, 'هر دو نظر واقعی شمرده شدند');
  assert.equal(list.avg, 4.5, 'میانگین (5+4)/2');
});

test('فروشنده روی محصول خودش نظر نمی‌دهد (403) اما پاسخ فروشنده مجاز است', async () => {
  const db = loadDB();
  const cat = db.categories[0].id;
  const own = await j('POST', '/api/products', {
    name: 'محصول خود فروشنده', categoryId: cat, purchasePrice: 100, price: 200, quantity: 5,
  }, sellerToken);
  assert.equal(own.status, 201, JSON.stringify(own.data));

  const selfReview = await j('POST', `/api/products/${own.data.id}/reviews`, { rating: 5, comment: 'خودم می‌گویم عالی است' }, sellerToken);
  assert.equal(selfReview.status, 403, JSON.stringify(selfReview.data));

  // پاسخ فروشنده روی نظر خریدار همچنان مجاز است
  const list = await (await fetch(base + `/api/products/${reviewPid}/reviews`)).json();
  const top = list.items.find((x) => !x.isSellerReply);
  const reply = await j('POST', `/api/reviews/${top.id}/reply`, { comment: 'پاسخ رسمی فروشنده' }, sellerToken);
  assert.equal(reply.status, 201, JSON.stringify(reply.data));
  assert.equal(reply.data.isSellerReply, true);
});

test('واکنش روی نظر خود کاربر 403 است؛ روی نظر دیگران مجاز', async () => {
  const pid = reviewPid;
  const list = await (await fetch(base + `/api/products/${pid}/reviews`, { headers: { authorization: 'Bearer ' + buyerToken } })).json();
  const myReview = list.items.find((x) => x.mine);
  assert.ok(myReview, 'نظر خریدار موجود است');
  const otherReview = list.items.find((x) => !x.mine && !x.isSellerReply);
  assert.ok(otherReview, 'نظر دیگری موجود است');

  const own = await j('POST', `/api/reviews/${myReview.id}/react`, { value: 1 }, buyerToken);
  assert.equal(own.status, 403, JSON.stringify(own.data));
  assert.equal(own.data.error, 'واکنش روی نظر خودتان مجاز نیست');

  const onOther = await j('POST', `/api/reviews/${otherReview.id}/react`, { value: 1 }, buyerToken);
  assert.equal(onOther.status, 200, JSON.stringify(onOther.data));
  assert.equal(onOther.data.likes, 1);
  assert.equal(onOther.data.myReaction, 1);
});
