/* فیلد canReview در GET /api/products/:id/reviews (راند ۱۴):
   - مهمان: canReview=false و reason=null
   - خریدار بدون خرید تأییدشده: false + «برای ثبت امتیاز باید این محصول را خریده باشید»
   - فروشنده روی محصول خودش: false + دلیل فروشنده
   - خریدار با سفارش تحویل‌شده: true
   - خریدار با نظر قبلی: false + «نظر شما قبلاً ثبت شده؛ ویرایش کنید»
   - ALLOW_UNVERIFIED_REVIEWS=1: چک خرید رد می‌شود (canReview=true و POST با 201)
   فایل جدا از reviews.rules تا محدودکنندهٔ ثبت‌نام/نظر تست‌ها را مسموم نکند. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-canreview-'));
process.env.DATA_DIR = tmp;
process.env.PORT = '0';
process.env.SEED_DEMO = ''; // دیتابیس تازه بدون نظر نمونه

const { createApp } = require('../lib/app');
const { loadDB } = require('../lib/db');

let server;
let base;
let sellerToken;
let buyerToken;
let pid; // محصول seed (مال فروشنده)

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

async function register(username) {
  const r = await j('POST', '/api/auth/register', { username, password: 'pass12' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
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
  pid = loadDB().products[0].id;
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('مهمان: canReview=false و reason=null', async () => {
  const r = await j('GET', `/api/products/${pid}/reviews`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.canReview, false);
  assert.equal(r.data.reason, null);
});

test('خریدار بدون خرید تأییدشده: canReview=false با دلیل خرید', async () => {
  const r = await j('GET', `/api/products/${pid}/reviews`, null, buyerToken);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.canReview, false);
  assert.equal(r.data.reason, 'برای ثبت امتیاز باید این محصول را خریده باشید');
});

test('فروشنده روی محصول خودش: canReview=false با دلیل فروشنده', async () => {
  const r = await j('GET', `/api/products/${pid}/reviews`, null, sellerToken);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.canReview, false);
  assert.ok(r.data.reason && r.data.reason.includes('فروشنده'), r.data.reason);
});

test('خریدار با سفارش تحویل‌شده: canReview=true', async () => {
  await deliveredOrder(pid, buyerToken);
  const r = await j('GET', `/api/products/${pid}/reviews`, null, buyerToken);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.canReview, true);
  assert.equal(r.data.reason, null);
});

test('خریدار با نظر قبلی: canReview=false با دلیل ویرایش', async () => {
  const posted = await j('POST', `/api/products/${pid}/reviews`, { rating: 5, comment: 'نظر خریدار تأییدشده' }, buyerToken);
  assert.equal(posted.status, 201, JSON.stringify(posted.data));
  const r = await j('GET', `/api/products/${pid}/reviews`, null, buyerToken);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.canReview, false);
  assert.equal(r.data.reason, 'نظر شما قبلاً ثبت شده؛ ویرایش کنید');
});

test('ALLOW_UNVERIFIED_REVIEWS=1: چک خرید رد می‌شود (canReview=true و POST با 201)', async () => {
  const token = await register('allow1');
  process.env.ALLOW_UNVERIFIED_REVIEWS = '1';
  try {
    const r = await j('GET', `/api/products/${pid}/reviews`, null, token);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.canReview, true, 'بدون خرید هم مجاز است');
    assert.equal(r.data.reason, null);

    const posted = await j('POST', `/api/products/${pid}/reviews`, { rating: 3, comment: 'نظر در حالت توسعه' }, token);
    assert.equal(posted.status, 201, JSON.stringify(posted.data));
  } finally {
    delete process.env.ALLOW_UNVERIFIED_REVIEWS;
  }
  // پس از خاموش شدن env، کاربر تازهٔ بدون خرید دوباره غیرمجاز است
  const token2 = await register('allow2');
  const r2 = await j('GET', `/api/products/${pid}/reviews`, null, token2);
  assert.equal(r2.data.canReview, false);
  assert.equal(r2.data.reason, 'برای ثبت امتیاز باید این محصول را خریده باشید');
});
