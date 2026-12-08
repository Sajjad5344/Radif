/* احراز هویت: هش scrypt (فقط هنگام ورود/ثبت‌نام)، نشست‌ها، محافظت نقش و محدودکنندهٔ درخواست */

const crypto = require('crypto');
const { loadDB, saveDB, SESSION_TTL_MS } = require('./db');

// scrypt با N=16384 — چون فقط هنگام ورود/ثبت‌نام اجرا می‌شود (نه در هر درخواست)، سطح امنیت بالا بدون کندی
function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(String(password), salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, buf) => {
      if (err) return reject(err);
      resolve({ salt, hash: buf.toString('hex') });
    });
  });
}

function verifyPassword(password, salt, expectedHash) {
  return new Promise((resolve) => {
    if (!salt || !expectedHash) return resolve(false);
    crypto.scrypt(String(password), salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, buf) => {
      if (err) return resolve(false);
      const a = Buffer.from(expectedHash, 'hex');
      const b = buf;
      resolve(a.length === b.length && crypto.timingSafeEqual(a, b));
    });
  });
}

function createSession(username, role) {
  const db = loadDB();
  const session = { token: crypto.randomBytes(24).toString('hex'), username, role, createdAt: new Date().toISOString() };
  db.sessions.push(session);
  saveDB(db);
  return session;
}

function getToken(req) {
  const h = req.headers['authorization'] || '';
  if (h.startsWith('Bearer ')) return h.slice(7).trim();
  return req.headers['x-auth-token'] || '';
}

function getSessionUser(req) {
  const token = getToken(req);
  if (!token) return null;
  const db = loadDB();
  const s = db.sessions.find((x) => x.token === token);
  if (!s) return null;
  if (!s.createdAt || Date.now() - Date.parse(s.createdAt) > SESSION_TTL_MS) return null; // انقضای نشست
  const u = db.users.find((x) => x.username === s.username);
  if (!u) return null;
  const { salt, hash, ...safe } = u;
  return safe;
}

function requireAuth(req, res, next) {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'لطفا ابتدا وارد حساب شوید' });
  req.user = user;
  next();
}

function requireSeller(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'seller') return res.status(403).json({ error: 'دسترسی مجاز نیست' });
    next();
  });
}

// محدودکنندهٔ ساده برای مسیرهای حساس (ورود/ثبت‌نام)
const rate = { hits: new Map() };
function rateLimit({ windowMs = 15 * 60 * 1000, max = 8 } = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const key = (req.ip || 'anon') + (req.body && req.body.username ? ':' + String(req.body.username).toLowerCase() : '');
    const arr = (rate.hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) {
      const waitS = Math.ceil((windowMs - (now - arr[0])) / 1000);
      return res.status(429).json({ error: `تعداد درخواست‌ها زیاد است؛ لطفا ${waitS} ثانیه دیگر دوباره تلاش کنید` });
    }
    arr.push(now);
    rate.hits.set(key, arr);
    if (rate.hits.size > 5000) rate.hits.clear();
    next();
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  createSession,
  getSessionUser,
  requireAuth,
  requireSeller,
  rateLimit,
};
