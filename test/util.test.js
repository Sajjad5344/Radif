/* تست ابزارهای عددی و تبدیل ارقام فارسی */
const { test } = require('node:test');
const assert = require('node:assert');
const { toLatinDigits, num, intIn, str } = require('../lib/util');

test('ارقام فارسی و عربی به لاتین تبدیل می‌شوند', () => {
  assert.strictEqual(toLatinDigits('۰۹۱۲'), '0912');
  assert.strictEqual(toLatinDigits('٤٥٦'), '456');
  assert.strictEqual(toLatinDigits('abc'), 'abc');
});

test('num ارقام فارسی را می‌پذیرد و غیرعددی را NaN می‌کند', () => {
  assert.strictEqual(num('۱۲۵۰۰۰'), 125000);
  assert.strictEqual(num(' 42 '), 42);
  assert.strictEqual(num('abc'), NaN);
  assert.strictEqual(num(''), NaN);
  assert.strictEqual(num('1e21'), 1e21); // خود عدد بزرگ است؛ سقف در intIn اعمال می‌شود
});

test('intIn با سقف و کف', () => {
  assert.strictEqual(intIn('۵۰', 0, 100), 50);
  assert.strictEqual(intIn('1e21', 0, 1e9), null); // رد کردن 1e21
  assert.strictEqual(intIn('-3', 0, 100), null);
  assert.strictEqual(intIn('12.5', 0, 100), 12); // کف می‌شود
});

test('str با محدودیت طول', () => {
  assert.strictEqual(str('  کتاب  ', 2, 10), 'کتاب');
  assert.strictEqual(str('a', 2, 10), null);
  assert.strictEqual(str('x'.repeat(11), 2, 10), null);
});
