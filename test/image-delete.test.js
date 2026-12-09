/* حذف عکس محصول (راند ۱۵):
   آپلود → وجود فایل → PUT با image:null → فایل از data/images پاک و /img/<old> ۴۰۴
   همچنین: نبود فیلد image در PUT تصویر را دست نمی‌زند؛ جایگزینی فایل قبلی را پاک می‌کند. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-imgdel-'));
process.env.DATA_DIR = tmp;
process.env.PORT = '0';
process.env.SEED_DEMO = '';

const { createApp } = require('../lib/app');

let server;
let base;
let sellerToken;

// یک PNG واقعی ۱×۱ (امضای بایت درست تا validateImage قبول کند)
const PNG_1PX =
  'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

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

const imgPath = (url) => path.join(tmp, 'images', String(url).replace('/img/', ''));
const fileExists = (url) => url && url.startsWith('/img/') && fs.existsSync(imgPath(url));

before(async () => {
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = 'http://127.0.0.1:' + server.address().port;
  sellerToken = (await j('POST', '/api/auth/login', { username: 'seller', password: '1234' })).data.token;
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ساختن محصول با عکس و برگرداندن {id, image, categoryId}
async function makeProductWithImage(name = 'کالای عکس‌دار') {
  const st = await j('GET', '/api/state');
  const r = await j('POST', '/api/products', {
    name,
    description: 'برای تست حذف عکس',
    categoryId: st.data.categories[0].id,
    purchasePrice: 1000,
    price: 2000,
    quantity: 5,
    image: PNG_1PX,
  }, sellerToken);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}

test('آپلود عکس فایل می‌سازد و /img/<name> با ۲۰۰ سرو می‌شود', async () => {
  const p = await makeProductWithImage();
  assert.ok(p.image && p.image.startsWith('/img/'), 'آدرس عکس برگشت: ' + p.image);
  assert.ok(fileExists(p.image), 'فایل در data/images هست');
  const res = await fetch(base + p.image);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  await j('DELETE', `/api/products/${p.id}`, null, sellerToken);
});

test('PUT با image:null عکس را حذف می‌کند، فایل پاک می‌شود و /img/<old> ۴۰۴ می‌شود', async () => {
  const p = await makeProductWithImage('کالای حذف عکس');
  const oldUrl = p.image;
  assert.ok(fileExists(oldUrl), 'پیش‌شرط: فایل هست');

  const upd = await j('PUT', `/api/products/${p.id}`, {
    name: p.name,
    description: p.description,
    categoryId: p.categoryId,
    purchasePrice: p.purchasePrice,
    price: p.price,
    quantity: p.quantity,
    image: null,
  }, sellerToken);
  assert.equal(upd.status, 200, JSON.stringify(upd.data));
  assert.equal(upd.data.image, null, 'image در پاسخ null است');

  assert.ok(!fs.existsSync(imgPath(oldUrl)), 'فایل قدیمی از data/images پاک شد');
  const res = await fetch(base + oldUrl);
  assert.equal(res.status, 404, '/img/<old> باید ۴۰۴ بدهد');

  // در دیتابیس ذخیره‌شده هم null مانده است
  const again = await j('GET', `/api/products/${p.id}`, null, sellerToken);
  assert.equal(again.data.image, null);

  // فروشگاه برای این محصول عکس نشان نمی‌دهد (publicProduct.image = null)
  const st = await j('GET', '/api/state');
  const pub = st.data.products.find((x) => x.id === p.id);
  assert.equal(pub.image, null, 'کارت محصول placeholder می‌گیرد');

  await j('DELETE', `/api/products/${p.id}`, null, sellerToken);
});

test('PUT بدون فیلد image تصویر موجود را دست نمی‌زند', async () => {
  const p = await makeProductWithImage('کالای بدون تغییر عکس');
  const upd = await j('PUT', `/api/products/${p.id}`, {
    name: p.name,
    description: p.description,
    categoryId: p.categoryId,
    purchasePrice: p.purchasePrice,
    price: p.price,
    quantity: p.quantity,
  }, sellerToken);
  assert.equal(upd.status, 200);
  assert.equal(upd.data.image, p.image, 'عکس دست‌نخورده است');
  assert.ok(fileExists(p.image));
  await j('DELETE', `/api/products/${p.id}`, null, sellerToken);
});

test('جایگزینی عکس، فایل قبلی را پاک می‌کند', async () => {
  const p = await makeProductWithImage('کالای تعویض عکس');
  const oldUrl = p.image;
  const upd = await j('PUT', `/api/products/${p.id}`, {
    name: p.name,
    description: p.description,
    categoryId: p.categoryId,
    purchasePrice: p.purchasePrice,
    price: p.price,
    quantity: p.quantity,
    image: PNG_1PX,
  }, sellerToken);
  assert.equal(upd.status, 200);
  assert.notEqual(upd.data.image, oldUrl, 'آدرس جدید است');
  assert.ok(!fs.existsSync(imgPath(oldUrl)), 'فایل قبلی پاک شد');
  assert.ok(fileExists(upd.data.image), 'فایل جدید هست');
  await j('DELETE', `/api/products/${p.id}`, null, sellerToken);
});

test("حذف عکس روی محصول بی‌عکس بی‌خطر است (image:null بدون فایل)", async () => {
  // کالای تازه بدون عکس (کالاهای seed همه عکس دارند)
  const st0 = await j('GET', '/api/state');
  const made = await j('POST', '/api/products', {
    name: 'کالای بدون عکس',
    description: '',
    categoryId: st0.data.categories[0].id,
    purchasePrice: 100,
    price: 200,
    quantity: 3,
  }, sellerToken);
  assert.equal(made.status, 201);
  assert.equal(made.data.image, null, 'بدون عکس ساخته شد');
  const noImg = made.data;
  const upd = await j('PUT', `/api/products/${noImg.id}`, {
    name: noImg.name,
    description: noImg.description || '',
    categoryId: noImg.categoryId,
    purchasePrice: noImg.purchasePrice,
    price: noImg.price,
    quantity: noImg.quantity,
    image: null,
  }, sellerToken);
  assert.equal(upd.status, 200);
  assert.equal(upd.data.image, null);
  await j('DELETE', `/api/products/${noImg.id}`, null, sellerToken);
});

test('خریدار/مهمان نمی‌تواند عکس را حذف کند', async () => {
  const p = await makeProductWithImage('کالای عکس محافظت‌شده');
  const upd = await j('PUT', `/api/products/${p.id}`, { image: null });
  assert.equal(upd.status, 401, 'مهمان');
  assert.ok(fileExists(p.image), 'فایل سالم ماند');
  await j('DELETE', `/api/products/${p.id}`, null, sellerToken);
});
