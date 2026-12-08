/* تست اعتبارسنجی تصفیه حساب، محصول و تصویر */
const { test } = require('node:test');
const assert = require('node:assert');
const { validateCheckout, validateProduct, validateImage, DELIVERY_FEES } = require('../lib/validate');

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
  assert.deepEqual(ok.data, { name: 'کتاب', description: '', categoryId: 'c1', purchasePrice: 5000, price: 10000, quantity: 3 });

  const big = validateProduct({ name: 'کتاب', categoryId: 'c1', purchasePrice: '1e21', price: 1000, quantity: 1 });
  assert.equal(big.ok, false); // رد کردن 1e21

  const neg = validateProduct({ name: 'کتاب', categoryId: 'c1', purchasePrice: -5, price: 1000, quantity: 1 });
  assert.equal(neg.ok, false);
});

test('محصول: نام و دسته اجباری', () => {
  assert.equal(validateProduct({ name: 'a', categoryId: 'c1', purchasePrice: 1, price: 2, quantity: 1 }).ok, false);
  assert.equal(validateProduct({ name: 'کتاب', categoryId: '', purchasePrice: 1, price: 2, quantity: 1 }).ok, false);
});

test('تصویر: فرمت و حجم', () => {
  assert.equal(validateImage('').ok, true);
  const png = 'data:image/png;base64,' + 'A'.repeat(100);
  assert.equal(validateImage(png).ok, true);
  assert.equal(validateImage('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=').ok, false);
  assert.equal(validateImage('javascript:alert(1)').ok, false);
  const big = 'data:image/png;base64,' + 'A'.repeat(Math.ceil((501 * 1024 * 4) / 3));
  assert.equal(validateImage(big).ok, false);
});
