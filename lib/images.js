/* ذخیرهٔ تصاویر محصول به‌صورت فایل در data/images — نه base64 داخل db.json
   تا پایگاه‌داده رشد نکند و پاسخ‌ها سبک بمانند */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const IMAGES_DIR = path.join(DATA_DIR, 'images');

const EXT = { jpeg: 'jpg', jpg: 'jpg', png: 'png', webp: 'webp', gif: 'gif' };
// فقط نام‌های ساخته‌شده توسط خود سرور (شناسه محصول + پسوند مجاز)
const SAFE_NAME = /^[A-Za-z0-9_-]+\.(jpg|png|webp|gif)$/;

function ensureDir() {
  if (!fs.existsSync(IMAGES_DIR)) fs.mkdirSync(IMAGES_DIR, { recursive: true });
}

// dataURL → نوشتن فایل → آدرس /img/<name>
function saveImageFile(productId, dataUrl) {
  const m = /^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl).trim());
  if (!m) return null;
  const ext = EXT[m[1]] || 'jpg';
  // هش تصادفی: هر آپلود URL جدید می‌دهد تا کش immutable عکس قبلی را نگه ندارد
  const name = String(productId).replace(/[^A-Za-z0-9_-]/g, '') + '-' + crypto.randomBytes(4).toString('hex') + '.' + ext;
  ensureDir();
  fs.writeFileSync(path.join(IMAGES_DIR, name), Buffer.from(m[2].replace(/\s+/g, ''), 'base64'));
  return '/img/' + name;
}

function removeImageFile(url) {
  if (typeof url !== 'string' || !url.startsWith('/img/')) return;
  const name = url.slice('/img/'.length);
  if (!SAFE_NAME.test(name)) return;
  try {
    fs.unlinkSync(path.join(IMAGES_DIR, name));
  } catch (e) {
    /* فایل نبود — مهم نیست */
  }
}

// مهاجرت تصاویر قدیمی (base64 داخل db) به فایل — فقط یک بار هنگام لود
function migrateProductImages(db) {
  let changed = false;
  for (const p of db.products) {
    if (typeof p.image === 'string' && p.image.startsWith('data:image/')) {
      const url = saveImageFile(p.id, p.image);
      p.image = url; // اگر ناموفق بود null می‌شود
      changed = true;
    }
  }
  return changed;
}

function imageFileName(url) {
  if (typeof url !== 'string' || !url.startsWith('/img/')) return null;
  const name = url.slice('/img/'.length);
  return SAFE_NAME.test(name) ? name : null;
}

// کپی تصویر نمونهٔ seed از assets/seed-images به data/images با نام هش‌دار (همان قرارداد /img/)
function seedImageFromFile(productId, sourcePath) {
  try {
    const buf = fs.readFileSync(sourcePath);
    if (!buf.length) return null;
    const ext = (path.extname(sourcePath).slice(1) || 'jpg').toLowerCase();
    const mime = ext === 'jpg' ? 'jpeg' : ext;
    const name = String(productId).replace(/[^A-Za-z0-9_-]/g, '') + '-' + crypto.randomBytes(4).toString('hex') + '.' + (EXT[mime] || 'jpg');
    ensureDir();
    fs.writeFileSync(path.join(IMAGES_DIR, name), buf);
    return '/img/' + name;
  } catch (e) {
    return null; // دارایی موجود نیست — بی‌صدا رد می‌شویم
  }
}

module.exports = { IMAGES_DIR, saveImageFile, removeImageFile, migrateProductImages, imageFileName, seedImageFromFile, SAFE_NAME };
