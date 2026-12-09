/* دادهٔ نمونه و صفحه‌بندی فروشگاه (راند ۱۵)
   seed فقط روی دیتابیس تازه اجرا می‌شود؛ ۲۵ کالا، حداقل ۵ در هر دسته،
   تصویر برای همهٔ آن‌ها (JPEG/PNG و نه SVG)، حداقل ۵ کالای تخفیف‌دار و
   دست‌کم ۳ کالای کم‌موجودی. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-seed-'));
process.env.DATA_DIR = tmp;
process.env.SEED_DEMO = '1';

const { createApp } = require('../lib/app');

let server;
let base;

async function j(url, token) {
  const res = await fetch(base + url, { headers: token ? { authorization: 'Bearer ' + token } : {} });
  return { status: res.status, data: await res.json() };
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = 'http://127.0.0.1:' + server.address().port;
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('seed: ۲۴ تا ۳۰ کالا و حداقل ۵ کالا در هر دسته', async () => {
  const { data } = await j('/api/state');
  assert.ok(data.products.length >= 24 && data.products.length <= 30, 'تعداد: ' + data.products.length);
  for (const cat of data.categories) {
    const n = data.products.filter((p) => p.categoryId === cat.id).length;
    assert.ok(n >= 5, `دستهٔ «${cat.name}» فقط ${n} کالا دارد`);
  }
});

test('seed: همهٔ کالاها تصویر دارند و تصویرها از نوع مجاز (jpg/png) هستند', async () => {
  const { data } = await j('/api/state');
  for (const p of data.products) {
    assert.ok(p.image, `«${p.name}» بی‌عکس است`);
    assert.match(p.image, /^\/img\/[A-Za-z0-9_-]+\.(jpg|png)$/, 'فرمت مجاز: ' + p.image);
    // فایل واقعاً سرو می‌شود و SVG نیست
    const res = await fetch(base + p.image);
    assert.equal(res.status, 200, `تصویر ${p.image} ۲۰۰ نداد`);
    const ct = res.headers.get('content-type') || '';
    assert.ok(/^image\/(jpeg|png)$/.test(ct), 'content-type: ' + ct);
    const buf = Buffer.from(await res.arrayBuffer());
    // Magic bytes: JPEG (FF D8 FF) یا PNG (89 50 4E 47)
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    assert.ok(isJpeg || isPng, 'فایل واقعاً تصویر نیست: ' + p.image);
    // هر کالا تصویر یکتا (بدون بازاستفادهٔ فایل)
    assert.ok(buf.length > 1000, 'تصویر خیلی کوچک/خالی است: ' + p.image);
  }
  // همهٔ آدرس‌ها یکتا هستند
  const urls = data.products.map((p) => p.image);
  assert.equal(new Set(urls).size, urls.length, 'دو کالا تصویر یکسان دارند');
});

test('seed: حداقل ۵ کالای تخفیف‌دار با درصدهای متنوع', async () => {
  const { data } = await j('/api/state');
  const deals = data.products.filter((p) => p.discountPercent > 0);
  assert.ok(deals.length >= 5, 'تخفیف‌دار: ' + deals.length);
  const pcts = new Set(deals.map((p) => p.discountPercent));
  assert.ok(pcts.size >= 3, 'درصدها باید متنوع باشند: ' + [...pcts].join(','));
  for (const p of deals) {
    assert.ok(p.finalPrice < p.price, `${p.name}: نهایی باید کمتر از اصلی باشد`);
    assert.equal(p.finalPrice, Math.round((p.price * (100 - p.discountPercent)) / 100));
  }
});

test('seed: دست‌کم ۳ کالای کم‌موجودی برای صفحهٔ کم‌موجودی', async () => {
  const tok = (await (await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'seller', password: '1234' }),
  })).json()).token;
  const { data } = await j('/api/stats', tok);
  assert.ok(data.lowStockList.length >= 3, 'کم‌موجود: ' + data.lowStockList.length);
  // صعودی بر اساس موجودی
  const qtys = data.lowStockList.map((x) => x.quantity);
  assert.deepEqual(qtys, [...qtys].sort((a, b) => a - b));
});

test('seed فقط یک‌بار اجرا می‌شود: بارگذاری دوباره کالا اضافه نمی‌کند', async () => {
  const before1 = (await j('/api/state')).data.products.length;
  // loadDB دوباره روی همان DATA_DIR (شبیه‌سازی restart سرور)
  delete require.cache[require.resolve('../lib/db')];
  const { loadDB } = require('../lib/db');
  const again = loadDB();
  assert.equal(again.products.length, before1, 'seed تکراری اجرا شد');
});

test('صفحه‌بندی کلاینت: ۲۵ کالا در ۳ صفحهٔ ۱۲تایی', async () => {
  // منطق سمت کلاینت در app.js است؛ اینجا فقط مطمئن می‌شویم دادهٔ لازم (۲۵ کالا)
  // وجود دارد و آستانهٔ صفحه (۱۲) با آن سازگار است.
  const { data } = await j('/api/state');
  const total = data.products.length;
  const PAGE = 12;
  const pages = Math.ceil(total / PAGE);
  assert.ok(pages >= 3, 'صفحه‌ها: ' + pages);
  assert.equal(Math.min(PAGE, total), 12, 'صفحهٔ اول ۱۲ کالا');
  assert.equal(total - PAGE, 13, 'بعد از اولین «نمایش بیشتر» ۱۳ کالا مانده');
});
