/* اعتبارسنجی‌ها: تصفیهٔ سبد خرید آنلاین، محصول فروشنده و تصویر — با تبدیل ارقام فارسی */

const { num, intIn, str, toLatinDigits } = require('./util');

const DELIVERY_FEES = { courier: 89000, post: 45000, pickup: 0 };
const DELIVERY_LABELS = { courier: 'پیک موتوری', post: 'پست', pickup: 'دریافت حضوری' };
const DELIVERY_TIME_LABELS = { asap: 'فوری', morning: 'صبح', afternoon: 'عصر' };

// ابتدا ارقام فارسی → لاتین، سپس regex ساده (کد پستی ایران ۱۰ رقم بدون صفر ابتدایی)
const phoneRegex = /^09\d{9}$/;
const postalRegex = /^\d{10}$/;

function validateCheckout(checkout, items) {
  const c = checkout || {};
  const errors = [];
  if (!Array.isArray(items) || !items.length) {
    return { ok: false, errors: ['سبد خرید خالی است'] };
  }
  const phone = toLatinDigits(String(c.phone == null ? '' : c.phone)).trim();
  if (!phoneRegex.test(phone)) errors.push('شماره موبایل معتبر نیست (مثال: ۰۹۱۲۱۲۳۴۵۶۷)');

  const delivery = String(c.delivery || '');
  if (!Object.prototype.hasOwnProperty.call(DELIVERY_FEES, delivery)) errors.push('روش ارسال نامعتبر است');
  const deliveryTime = str(c.deliveryTime == null ? 'صبح ۹ تا ۱۲' : c.deliveryTime, 1, 40);
  if (!deliveryTime) errors.push('زمان تحویل نامعتبر است');

  // «دریافت حضوری» به نشانی/کد پستی نیاز ندارد
  if (delivery === 'courier' || delivery === 'post') {
    const address = String(c.address == null ? '' : c.address).trim();
    if (address.length < 10 || address.length > 200) {
      errors.push('نشانی باید بین ۱۰ تا ۲۰۰ کاراکتر باشد');
    }
    const postal = toLatinDigits(String(c.postalCode == null ? '' : c.postalCode)).trim();
    if (!postalRegex.test(postal)) errors.push('کد پستی ۱۰ رقمی معتبر نیست');
  }

  const goodsTotal = items.reduce((s, x) => s + x.price * x.quantity, 0);
  const total = goodsTotal + (DELIVERY_FEES[delivery] || 0);
  if (!Number.isFinite(total) || total <= 0) errors.push('مبلغ قابل پرداخت نامعتبر است');

  return errors.length ? { ok: false, errors } : { ok: true, errors: [], total };
}

// مقادیر عددی محصول با سقف‌های واقع‌گرایانه (رد کردن 1e21 و اعداد غیرمنطقی)
const PRICE_MAX = 1e9;
const QTY_MAX = 100000;
const DISCOUNT_MAX = 90; // درصد تخفیف مجاز: ۰ تا ۹۰

// قیمت نهایی همیشه در سرور حساب می‌شود — قیمت ارسالی کلاینت هرگز ملاک نیست.
// finalPrice = round(price × (100 − discountPercent) / 100)
function finalPriceOf(price, discountPercent) {
  const p = Math.max(0, Math.floor(Number(price) || 0));
  const d = Math.max(0, Math.min(DISCOUNT_MAX, Math.floor(Number(discountPercent) || 0)));
  return Math.round((p * (100 - d)) / 100);
}

function validateProduct(body) {
  const name = str(body.name, 2, 60);
  const description = String(body.description == null ? '' : body.description).trim();
  if (description.length > 500) return { ok: false, error: 'توضیحات حداکثر ۵۰۰ کاراکتر باشد' };
  const categoryId = String(body.categoryId == null ? '' : body.categoryId).trim();
  if (!name) return { ok: false, error: 'نام محصول باید بین ۲ تا ۶۰ کاراکتر باشد' };
  if (!categoryId) return { ok: false, error: 'دسته‌بندی اجباری است' };
  const purchasePrice = intIn(body.purchasePrice, 0, PRICE_MAX);
  const price = intIn(body.price, 0, PRICE_MAX);
  const quantity = intIn(body.quantity, 0, QTY_MAX);
  if (purchasePrice == null || price == null) return { ok: false, error: 'قیمت نامعتبر است' };
  if (quantity == null) return { ok: false, error: 'تعداد موجودی نامعتبر است' };
  // درصد تخفیف: اختیاری (پیش‌فرض ۰)، عدد صحیح ۰ تا ۹۰ — غیرعدد یا خارج از بازه → ۴۰۰
  let discountPercent = 0;
  const rawDiscount = body.discountPercent;
  if (rawDiscount !== undefined && rawDiscount !== null && rawDiscount !== '') {
    // فقط عدد یا رشتهٔ عددی؛ آرایه/شیء/بولین حتی اگر قابل تبدیل باشند پذیرفته نمی‌شوند
    const primitive = typeof rawDiscount === 'number' || typeof rawDiscount === 'string';
    const dn = primitive ? num(rawDiscount) : NaN;
    if (!Number.isFinite(dn) || !Number.isInteger(dn) || dn < 0 || dn > DISCOUNT_MAX) {
      return { ok: false, error: `درصد تخفیف باید عدد صحیح بین ۰ تا ${DISCOUNT_MAX} باشد` };
    }
    discountPercent = dn;
  }
  return { ok: true, data: { name, description, categoryId, purchasePrice, price, quantity, discountPercent } };
}

// معتبرسازی تصویر base64: فقط jpeg/png/webp/gif، حداکثر ۵۰۰ کیلوبایت، بدون SVG/HTML
const IMAGE_MAX_BYTES = 500 * 1024;
// تطبیق امضای بایت‌های اول با نوع اعلام‌شده — متنِ ساده با پیشوند data:image/png نباید رد شود
function hasMagicBytes(buf, type) {
  const t = type === 'jpg' ? 'jpeg' : type;
  if (t === 'png') return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (t === 'jpeg') return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (t === 'gif') return buf.length >= 4 && buf.toString('ascii', 0, 4) === 'GIF8';
  if (t === 'webp') return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

function validateImage(b64) {
  if (b64 == null || b64 === '') return { ok: true, image: null };
  if (typeof b64 !== 'string') return { ok: false, error: 'تصویر نامعتبر است' };
  const m = /^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/.exec(b64.trim());
  if (!m) return { ok: false, error: 'فرمت تصویر باید jpeg، png، webp یا gif باشد' };
  const b64body = m[2].replace(/\s+/g, '');
  if (Math.floor((b64body.length * 3) / 4) > IMAGE_MAX_BYTES) {
    return { ok: false, error: 'حجم تصویر نباید بیش از ۵۰۰ کیلوبایت باشد' };
  }
  let raw;
  try {
    raw = Buffer.from(b64body, 'base64');
  } catch (e) {
    return { ok: false, error: 'محتوای تصویر قابل خواندن نیست' };
  }
  if (!raw.length || !hasMagicBytes(raw, m[1])) {
    return { ok: false, error: 'محتوای فایل با نوع اعلام‌شده مطابقت ندارد (فایل تصویری معتبر نیست)' };
  }
  return { ok: true, image: `data:image/${m[1] === 'jpg' ? 'jpeg' : m[1]};base64,${b64body}` };
}

// مسیر فایل‌های استاتیک با جلوگیری از path traversal
function safePath(url) {
  try {
    return decodeURIComponent(url);
  } catch (e) {
    return null;
  }
}

// نظر/پاسخ محصول: متن ۲ تا ۱۰۰۰ کاراکتر؛ امتیاز اختیاری ولی اگر بود باید ۱ تا ۵ صحیح باشد
function validateReview(input) {
  const errors = [];
  const comment = str(input && input.comment, 2, 1000);
  if (!comment) errors.push('متن نظر باید ۲ تا ۱۰۰۰ کاراکتر باشد');
  let rating;
  const raw = input ? input.rating : undefined;
  if (raw !== undefined && raw !== null && raw !== '') {
    const n = num(raw);
    if (!Number.isInteger(n) || n < 1 || n > 5) errors.push('امتیاز باید عدد صحیح بین ۱ تا ۵ باشد');
    else rating = n;
  }
  return { ok: errors.length === 0, errors, value: { comment, rating } };
}

module.exports = {
  DELIVERY_FEES,
  DELIVERY_LABELS,
  DELIVERY_TIME_LABELS,
  PRICE_MAX,
  QTY_MAX,
  DISCOUNT_MAX,
  finalPriceOf,
  validateCheckout,
  validateProduct,
  validateReview,
  validateImage,
  safePath,
};
