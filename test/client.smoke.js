/* تست دود مرورگری (jsdom): بارگذاری بدون خطا، جستجوی خراب، تصفیه حساب، پنل فروشنده
   — اپ داخل خود تست روی پورت تصادفی بالا می‌آید؛ وابستگی به سرور از پیش اجراشده ندارد */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

// دادهٔ موقت، قبل از لود ماژول‌ها
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-smoke-'));
process.env.DATA_DIR = tmp;
const { createApp } = require('../lib/app');

let server;
let BASE;

async function login(username, password) {
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const d = await r.json();
  assert.equal(r.status, 200, 'login failed: ' + JSON.stringify(d));
  return d.token;
}

async function makeDom(hash, token) {
  const html = await (await fetch(BASE + '/')).text();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(String(e && e.message || e)));
  vc.on('error', (...a) => errors.push(a.map(String).join(' ')));
  const dom = new JSDOM(html, {
    url: BASE + '/' + (hash || ''),
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      window.fetch = (u, o) => fetch(new URL(u, BASE).href, o);
      if (token) window.localStorage.setItem('radif_token', token);
      window.scrollTo = () => {};
      window.print = () => {};
      window.confirm = () => true;
    },
  });
  // صبر تا init کامل شود (رندر فروشگاه)
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {
    await new Promise((r) => setTimeout(r, 60));
    if (dom.window.document.querySelector('#shop-grid .product-card')) break;
  }
  return { dom, errors };
}

let buyerToken;
let sellerToken;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  BASE = 'http://127.0.0.1:' + server.address().port;
  buyerToken = await login('buyer', '1234');
  sellerToken = await login('seller', '1234');
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('بارگذاری صفحه بدون خطای JS + تم پیش‌فرض تاریک + بدون فونت Serif', async () => {
  const { dom, errors } = await makeDom('', buyerToken);
  const doc = dom.window.document;
  assert.equal(errors.length, 0, 'JS errors: ' + errors.join(' | '));
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(doc.getElementById('ts-label').textContent, 'حالت روشن');
  assert.ok(doc.querySelectorAll('#shop-grid .product-card').length > 0, 'cards rendered');
  assert.equal(doc.querySelector('link[href*="playfair"]'), null);
  assert.equal(doc.querySelector('link[href*="noto"]'), null);
  assert.ok(doc.querySelector('link[href="style.css"]'), 'main stylesheet link');
  assert.equal(doc.querySelector('link[href*="index.css"]'), null, 'broken font css link removed');
  dom.window.close();
});

test('هش جستجوی خراب (% ناقص) سایت را از کار نمی‌اندازد', async () => {
  const { dom, errors } = await makeDom('#/search?q=%E0%A4%', buyerToken);
  const doc = dom.window.document;
  assert.equal(errors.length, 0, 'JS errors: ' + errors.join(' | '));
  assert.ok(doc.getElementById('view-search').classList.contains('active'), 'search view active');
  assert.equal(doc.getElementById('sp-search').value, '');
  dom.window.close();
});

test('جستجوی زنده هش را به‌روز می‌کند (بازگشت/اشتراک مرورگر)', async () => {
  const { dom, errors } = await makeDom('', buyerToken);
  const w = dom.window;
  const doc = w.document;
  w.location.hash = '#/search';
  await new Promise((r) => setTimeout(r, 120));
  const input = doc.getElementById('sp-search');
  input.value = 'قهوه';
  input.dispatchEvent(new w.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(w.location.hash.includes('q=' + encodeURIComponent('قهوه')), 'hash=' + w.location.hash);
  assert.ok(doc.getElementById('search-count').textContent.includes('یافت شد'));
  assert.equal(errors.length, 0, 'JS errors: ' + errors.join(' | '));
  dom.window.close();
});

test('فرم تصفیه: بدون کارت/درگاه، تحویل حضوری بدون نشانی، ثبت موفق', async () => {
  const { dom, errors } = await makeDom('', buyerToken);
  const w = dom.window;
  const doc = w.document;

  // بدون فیلد کارت و رادیو پرداخت
  assert.equal(doc.querySelector('#co-card'), null);
  assert.equal(doc.querySelector('input[name="payment"]'), null);
  assert.equal(doc.getElementById('checkout-form').querySelector('#co-submit').type, 'submit');

  // افزودن به سبد
  const addBtn = doc.querySelector('#shop-grid .product-card .btn.primary');
  addBtn.click();
  await new Promise((r) => setTimeout(r, 80));
  assert.notEqual(doc.getElementById('cart-badge').textContent, '۰');

  // رفتن به تصفیه
  w.location.hash = '#/checkout';
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(doc.getElementById('view-checkout').classList.contains('active'));

  // تحویل حضوری انتخاب + نام/موبایل فارسی
  const pickup = [...doc.querySelectorAll('input[name="delivery"]')].find((r) => r.value === 'pickup');
  pickup.checked = true;
  pickup.dispatchEvent(new w.Event('change', { bubbles: true }));
  doc.getElementById('co-name').value = 'علی رضایی';
  doc.getElementById('co-phone').value = '۰۹۱۲۱۲۳۴۵۶۷';

  doc.getElementById('checkout-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    await new Promise((r) => setTimeout(r, 80));
    if (!doc.getElementById('checkout-success').hidden) break;
  }
  assert.equal(errors.length, 0, 'JS errors: ' + errors.join(' | '));
  assert.equal(doc.getElementById('checkout-success').hidden, false, 'success shown: ' + doc.getElementById('toast').textContent);
  assert.ok(doc.getElementById('success-line').textContent.includes('سفارش شماره'));

  // سفارش‌های من: دکمه در نوار بالا و نمایش سفارش ثبت‌شده
  assert.equal(doc.getElementById('nav-orders').hidden, false, 'orders nav visible for buyer');
  w.location.hash = '#/orders';
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(doc.getElementById('view-orders').classList.contains('active'), 'orders view active');
  assert.ok(doc.querySelectorAll('#orders-list .inv-card').length >= 1, 'my order listed');
  assert.equal(errors.length, 0, 'JS errors after orders: ' + errors.join(' | '));
  dom.window.close();
});

test('ورود از خود فرم، صفحه را رفرش می‌کند (دکمه‌ها و محتوا با نقش جدید)', async () => {
  const { dom, errors } = await makeDom('', null); // بدون توکن
  const w = dom.window;
  const doc = w.document;

  // قبل از ورود: دکمه سفارش‌ها پنهان
  assert.equal(doc.getElementById('nav-orders').hidden, true);

  doc.getElementById('auth-open').click();
  doc.getElementById('a-username').value = 'buyer';
  doc.getElementById('a-password').value = '1234';
  doc.getElementById('auth-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));

  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {
    await new Promise((r) => setTimeout(r, 80));
    if (!doc.getElementById('nav-orders').hidden) break;
  }
  assert.equal(doc.getElementById('nav-orders').hidden, false, 'دکمهٔ سفارش‌ها بعد از ورود ظاهر می‌شود');
  assert.equal(doc.getElementById('auth-box').hidden, true, 'جعبهٔ ورود مخفی می‌شود');
  assert.equal(doc.getElementById('user-box').hidden, false);
  assert.equal(errors.length, 0, 'JS errors: ' + errors.join(' | '));
  dom.window.close();
});

test('پنل فروشنده: آمار، آستانه، نمودار روزانه و صفحه محصولات', async () => {
  const { dom, errors } = await makeDom('', sellerToken);
  const w = dom.window;
  const doc = w.document;

  w.location.hash = '#/seller';
  await new Promise((r) => setTimeout(r, 250));
  assert.ok(doc.getElementById('view-seller').classList.contains('active'), 'seller view');

  // زیرصفحه آمار
  const statsBtn = [...doc.querySelectorAll('.sub-btn')].find((b) => b.dataset.page === 'stats');
  statsBtn.click();
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    await new Promise((r) => setTimeout(r, 80));
    if (doc.querySelectorAll('#stat-cards .stat-card').length >= 5) break;
  }
  assert.ok(doc.querySelectorAll('#stat-cards .stat-card').length >= 5, 'stat cards');
  assert.ok(doc.getElementById('threshold-input').value !== '', 'threshold filled');

  // نمودار روزانه
  const t1 = Date.now();
  while (Date.now() - t1 < 6000) {
    await new Promise((r) => setTimeout(r, 80));
    if (doc.querySelectorAll('#daily-chart .day').length === 14) break;
  }
  assert.equal(doc.querySelectorAll('#daily-chart .day').length, 14, 'daily bars');

  // جدول محصولات + دکمه‌های خروجی CSV
  assert.ok(doc.getElementById('export-products'), 'export products btn');
  assert.ok(doc.getElementById('export-invoices'), 'export invoices btn');
  assert.equal(errors.length, 0, 'JS errors: ' + errors.join(' | '));
  dom.window.close();
});
