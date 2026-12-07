/* ابزارهای مشترک: تبدیل ارقام فارسی/عربی و اعتبارسنجی اعداد */

// ارقام فارسی (۰-۹) و عربی (٠-٩) → لاتین
function toLatinDigits(v) {
  return String(v)
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

// تبدیل ورودی به عدد؛ نامعتبر → NaN
function num(v) {
  if (typeof v === 'number') return v;
  const s = toLatinDigits(v).trim();
  if (s === '') return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

// عدد صحیح با سقف (برای قیمت‌ها و تعداد)
function intIn(v, min, max) {
  const n = num(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  if (i < min || i > max) return null;
  return i;
}

// رشتهٔ trimmed با محدودیت طول؛ خالی/بلند → null
function str(v, min, max) {
  const s = String(v == null ? '' : v).trim();
  if (s.length < min || s.length > max) return null;
  return s;
}

module.exports = { toLatinDigits, num, intIn, str };
