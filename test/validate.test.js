/* تست اعتبارسنجی تصفیه حساب، محصول و تصویر */
const { test } = require('node:test');
const assert = require('node:assert');
const { validateCheckout, validateProduct, validateImage, DELIVERY_FEES, finalPriceOf } = require('../lib/validate');

const items = [
  { price: 100000, quantity: 2, total: 200000, cost: 120000, profit: 80000 },
];

test('سفارش کامل با ارقام فارسی پذیرفته می‌شود', () => {
  const r = validateCheckout(
    { phone: '۰۹۱۲۱۲۳۴۵۶۷', address: 'تهران، خیابان آزادی، پلاک ۱۲', city: 'تهران', postalCode: '۱۲۳۴۵۶۷۸۹۰', delivery: 'courier', deliveryTime: 'morning' },
    items
  );
  assert.equal(r.ok, true);
  assert.equal(r.total, 200000 + DELIVERY_FEES.courier);
});

test('موبایل/کد پستی لاتین هم پذیرفته می‌شود', () => {
  const r = validateCheckout(
    { phone: '09121234567', address: 'اصفهان، خیابان چهارباغ، پلاک ۳', city: 'اصفهان', postalCode: '0412345678', delivery: 'post', deliveryTime: 'asap' },
    items
  );
  assert.equal(r.ok, true);
});

test('کد پستی لاتین معمولی ایران (بدون صفر ابتدایی) پذیرفته می‌شود', () => {
  // ۱۵۱۹۸۱۳۴۳۶ کد پستی واقعی است — نباید «نامعتبر» شود
  const r = validateCheckout(
    { phone: '09121234567', address: 'تهران، خیابان آزادی، پلاک ۱۲', city: 'تهران', postalCode: '1519813436', delivery: 'courier', deliveryTime: 'asap' },
    items
  );
  assert.equal(r.ok, true, r.errors && r.errors.join('، '));

  // کد پستی فارسی همچنان کار می‌کند
  const fa = validateCheckout(
    { phone: '۰۹۱۲۱۲۳۴۵۶۷', address: 'تهران، خیابان آزادی، پلاک ۱۲', city: 'تهران', postalCode: '۱۵۱۹۸۱۳۴۳۶', delivery: 'courier', deliveryTime: 'asap' },
    items
  );
  assert.equal(fa.ok, true);

  // ۹ رقمی نامعتبر می‌ماند
  const short = validateCheckout(
    { phone: '09121234567', address: 'تهران، خیابان آزادی، پلاک ۱۲', city: 'تهران', postalCode: '151981343', delivery: 'courier' },
    items
  );
  assert.equal(short.ok, false);
});

test('موبایل نامعتبر رد می‌شود', () => {
  const r = validateCheckout({ phone: '12345', address: 'تهران خیابان آزادی پلاک ۱۲', city: 'تهران', postalCode: '1234567890', delivery: 'courier' }, items);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('موبایل')));
});

test('تحویل حضوری بدون نشانی/کد پستی مجاز است', () => {
  const r = validateCheckout({ phone: '09121234567', delivery: 'pickup', deliveryTime: 'afternoon' }, items);
  assert.equal(r.ok, true);
  assert.equal(r.total, items[0].total + DELIVERY_FEES.pickup);
});

test('کوریر بدون نشانی رد می‌شود', () => {
  const r = validateCheckout({ phone: '09121234567', delivery: 'courier' }, items);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('نشانی')));
});

test('کد پستی کوتاه رد می‌شود', () => {
  const r = validateCheckout({ phone: '09121234567', address: 'تهران، خیابان آزادی، پلاک ۱۲', city: 'تهران', postalCode: '123', delivery: 'courier' }, items);
  assert.equal(r.ok, false);
});

test('آیتم خالی رد می‌شود', () => {
  const r = validateCheckout({ phone: '09121234567', delivery: 'pickup' }, []);
  assert.equal(r.ok, false);
});

test('محصول: ارقام فارسی و سقف قیمت', () => {
  const ok = validateProduct({ name: 'کتاب', categoryId: 'c1', purchasePrice: '۵۰۰۰', price: '۱۰۰۰۰', quantity: '۳' });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.data, { name: 'کتاب', description: '', categoryId: 'c1', purchasePrice: 5000, price: 10000, quantity: 3, discountPercent: 0 });

  const big = validateProduct({ name: 'کتاب', categoryId: 'c1', purchasePrice: '1e21', price: 1000, quantity: 1 });
  assert.equal(big.ok, false); // رد کردن 1e21

  const neg = validateProduct({ name: 'کتاب', categoryId: 'c1', purchasePrice: -5, price: 1000, quantity: 1 });
  assert.equal(neg.ok, false);
});

test('محصول: درصد تخفیف ۰ تا ۹۰ و صحیح', () => {
  const base = { name: 'کتاب', categoryId: 'c1', purchasePrice: 1000, price: 2000, quantity: 1 };
  assert.equal(validateProduct({ ...base, discountPercent: 0 }).ok, true);
  assert.equal(validateProduct({ ...base, discountPercent: 90 }).ok, true);
  assert.equal(validateProduct({ ...base, discountPercent: '۲۵' }).ok, true, 'ارقام فارسی');
  assert.equal(validateProduct({ ...base, discountPercent: 25 }).data.discountPercent, 25);
  assert.equal(validateProduct({ ...base }).data.discountPercent, 0, 'پیش‌فرض ۰');
  assert.equal(validateProduct({ ...base, discountPercent: null }).data.discountPercent, 0);
  assert.equal(validateProduct({ ...base, discountPercent: '' }).data.discountPercent, 0);
  for (const bad of [91, -1, 1.5, 'abc', '۱۰۰', 91.2, Infinity, '  ']) {
    const r = validateProduct({ ...base, discountPercent: bad });
    assert.equal(r.ok, false, 'باید رد شود: ' + String(bad));
  }
});

test('قیمت نهایی: همیشه سمت سرور گرد می‌شود', () => {
  assert.equal(finalPriceOf(1000000, 20), 800000);
  assert.equal(finalPriceOf(999, 33), Math.round((999 * 67) / 100));
  assert.equal(finalPriceOf(0, 50), 0);
  assert.equal(finalPriceOf(1000, 0), 1000);
  assert.equal(finalPriceOf(1000, 100), 100, 'درصد بالای ۹۰ به ۹۰ محدود می‌شود');
  assert.equal(finalPriceOf(-500, 10), 0, 'قیمت منفی صفر می‌شود');
  assert.equal(finalPriceOf(1000, -5), 1000, 'تخفیف منفی صفر می‌شود');
  assert.equal(finalPriceOf(123456, 7), Math.round((123456 * 93) / 100)); // گرد شدن با درصد فرد
});

test('محصول: نام و دسته اجباری', () => {
  assert.equal(validateProduct({ name: 'a', categoryId: 'c1', purchasePrice: 1, price: 2, quantity: 1 }).ok, false);
  assert.equal(validateProduct({ name: 'کتاب', categoryId: '', purchasePrice: 1, price: 2, quantity: 1 }).ok, false);
});

test('تصویر: فرمت و حجم', () => {
  assert.equal(validateImage('').ok, true);
  // PNG واقعی (امضا: 89 50 4E 47)
  const realPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  assert.equal(validateImage(realPng).ok, true);
  assert.equal(validateImage('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=').ok, false);
  assert.equal(validateImage('javascript:alert(1)').ok, false);
  const big = 'data:image/png;base64,' + 'A'.repeat(Math.ceil((501 * 1024 * 4) / 3));
  assert.equal(validateImage(big).ok, false);
});

test('تصویر: امضای بایتی — متن ساده با پیشوند تصویر رد می‌شود', () => {
  const text = 'data:image/png;base64,' + Buffer.from('hello world, this is plain text not an image!!').toString('base64');
  assert.equal(validateImage(text).ok, false, 'متن نباید به‌عنوان png پذیرفته شود');
  // JPEG واقعی (FF D8 FF)
  const jpeg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]).toString('base64');
  assert.equal(validateImage(jpeg).ok, true);
  // GIF واقعی (GIF8)
  const gif = 'data:image/gif;base64,' + Buffer.from('GIF89a' + '\x01\x00\x01\x00\x00').toString('binary').split('').map((c) => c).join('');
  assert.equal(validateImage('data:image/gif;base64,' + Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0]).toString('base64')).ok, true);
  // WEBP واقعی (RIFF....WEBP)
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);
  assert.equal(validateImage('data:image/webp;base64,' + webp.toString('base64')).ok, true);
  // نوع اعلام‌شده با محتوا نمی‌خواند → رد
  const lie = 'data:image/png;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64');
  assert.equal(validateImage(lie).ok, false, 'jpeg با اعلام png رد می‌شود');
});
