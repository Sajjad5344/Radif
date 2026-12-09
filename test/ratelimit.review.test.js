/* سقف نرخ نوشته‌های نظر: حداکثر ۱۰ درخواست (ثبت/ویرایش/حذف/پاسخ/واکنش) در ۱۰ دقیقه برای هر کاربر
   — ۱۱مین درخواست با 429، پیام فارسی و هدر Retry-After رد می‌شود؛ سهمیه مشترک واکنش را هم می‌گیرد. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-rl-review-'));
process.env.DATA_DIR = tmp;
process.env.PORT = '0';

const { createApp } = require('../lib/app');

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
  return { status: res.status, data, headers: res.headers };
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = 'http://127.0.0.1:' + server.address().port;

  const s = await j('POST', '/api/auth/login', { username: 'seller', password: '1234' });
  sellerToken = s.data.token;
  const b = await j('POST', '/api/auth/login', { username: 'buyer', password: '1234' });
  buyerToken = b.data.token;

  // خریدار تأییدشده تا ثبت نظر مجاز باشد (۱۱ درخواست اول بدون 403 است)
  const st = await (await fetch(base + '/api/state')).json();
  const pid = st.products[0].id;
  const order = await j('POST', '/api/orders/checkout', {
    items: [{ id: pid, quantity: 1 }],
    checkout: { phone: '09121234567', delivery: 'pickup' },
  }, buyerToken);
  assert.equal(order.status, 201, JSON.stringify(order.data));
  for (const status of ['confirmed', 'ready', 'delivered']) {
    const r = await j('PUT', `/api/orders/${order.data.id}/status`, { status }, sellerToken);
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('۱۱مین درخواست نظر در ۱۰ دقیقه → 429 با پیام فارسی و Retry-After', async () => {
  const st = await (await fetch(base + '/api/state')).json();
  const pid = st.products[0].id;

  let last;
  for (let i = 1; i <= 11; i++) {
    last = await j('POST', `/api/products/${pid}/reviews`, { rating: (i % 5) + 1, comment: 'تست سقف نرخ ' + i }, buyerToken);
    if (i === 1) assert.equal(last.status, 201, 'اولین نظر ثبت می‌شود: ' + JSON.stringify(last.data));
    else if (i <= 10) assert.equal(last.status, 409, `درخواست ${i} با نظر تکراری رد می‌شود اما شمرده می‌شود`);
    else assert.equal(last.status, 429, `درخواست ${i} باید 429 بدهد: ` + JSON.stringify(last.data));
  }
  assert.ok(last.data.error.includes('نظر'), 'پیام فارسی: ' + last.data.error);
  assert.ok(last.data.error.includes('ثانیه'), 'زمان انتظار در پیام: ' + last.data.error);
  const retryAfter = Number(last.headers.get('retry-after'));
  assert.ok(Number.isFinite(retryAfter) && retryAfter > 0, 'هدر Retry-After: ' + last.headers.get('retry-after'));
});

test('سهمیه مشترک است: واکنش بعد از اشباع هم 429 می‌شود', async () => {
  const react = await j('POST', '/api/reviews/r-any/react', { value: 1 }, buyerToken);
  assert.equal(react.status, 429, JSON.stringify(react.data));
  assert.ok(react.data.error.includes('نظر'));
  assert.ok(Number(react.headers.get('retry-after')) > 0);
});
