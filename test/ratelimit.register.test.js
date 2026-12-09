/* سقف ثبت‌نام: حداکثر ۵ درخواست در هر ساعت برای هر IP — ۶مین ثبت‌نام با 429، پیام فارسی و Retry-After */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radif-rl-reg-'));
process.env.DATA_DIR = tmp;
process.env.PORT = '0';

const { createApp } = require('../lib/app');

let server;
let base;

async function j(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body == null ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* noop */ }
  return { status: res.status, data, headers: res.headers };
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

test('۶مین ثبت‌نام از یک IP در ساعت → 429 با پیام فارسی و Retry-After', async () => {
  let last;
  for (let i = 1; i <= 6; i++) {
    last = await j('POST', '/api/auth/register', { username: 'newuser' + i, password: 'pass12' });
    if (i <= 5) assert.equal(last.status, 201, `ثبت‌نام ${i} مجاز است: ` + JSON.stringify(last.data));
    else assert.equal(last.status, 429, `ثبت‌نام ${i} باید 429 بدهد: ` + JSON.stringify(last.data));
  }
  assert.ok(last.data.error.includes('ثبت‌نام'), 'پیام فارسی: ' + last.data.error);
  assert.ok(last.data.error.includes('ثانیه'), 'زمان انتظار در پیام: ' + last.data.error);
  const retryAfter = Number(last.headers.get('retry-after'));
  assert.ok(Number.isFinite(retryAfter) && retryAfter > 0, 'هدر Retry-After: ' + last.headers.get('retry-after'));

  // ۵ حساب ساخته‌شده قابل ورودند
  const login = await j('POST', '/api/auth/login', { username: 'newuser5', password: 'pass12' });
  assert.equal(login.status, 200);
});
