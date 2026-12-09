/* رگرسیون باگ‌های گزارش‌شدهٔ قبلی: 404 تصویر، فونت، محتوای تصویر، پایداری FAB
   فقط زیر runner پلی‌رایت فعال می‌شود (E2E) — با `npm test` بی‌اثر است. */
if (process.env.E2E) {
  const { test, expect } = require('@playwright/test');

  // راند ۱۴: خاموش کردن انیمیشن بی‌نهایت #cart-fab برای پایداری کلیک خودکار
  test.beforeEach(async ({ page }) => {
    // راند ۱۵: اسکریپت init قبل از وجود <html> اجرا می‌شود؛ documentElement ممکن است null باشد
    await page.addInitScript(() => {
      const mark = () => document.documentElement && document.documentElement.classList.add('no-anim');
      if (document.documentElement) mark();
      else document.addEventListener('readystatechange', mark, { once: true });
    });
  });

  test('فایل ناموجود /img با 404 جواب می‌دهد نه صفحهٔ HTML با 200', async ({ request }) => {
    const miss = await request.get('/img/does-not-exist.png');
    expect(miss.status()).toBe(404);
    const st = await (await request.get('/api/state')).json();
    const withImg = st.products.find((p) => p.image);
    expect((await request.get(withImg.image)).status()).toBe(200);
  });

  test('فایل‌های فونت وزیرمتن 200 می‌دهند', async ({ request }) => {
    const css = await (await request.get('/style.css')).text();
    const urls = [...css.matchAll(/url\((\/fonts\/[^)]+)\)/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls.slice(0, 4)) {
      expect((await request.get(u)).status(), u).toBe(200);
    }
  });

  test('آپلود متنِ ساده با پیشوند data:image/png رد می‌شود', async ({ request }) => {
    const token = (await (await request.post('/api/auth/login', { data: { username: 'seller', password: '1234' } })).json()).token;
    const st = await (await request.get('/api/state')).json();
    const fake = 'data:image/png;base64,' + Buffer.from('hello world, this is plain text not an image!!').toString('base64');
    const res = await request.post('/api/products', {
      headers: { authorization: 'Bearer ' + token },
      data: { name: 'کالای تست جعلی', categoryId: st.categories[0].id, purchasePrice: 100, price: 200, quantity: 1, image: fake },
    });
    expect(res.status()).toBe(400);
  });

  test('FAB سبد با یک کلیک معمولی باز می‌شود (بدون force و بدون timeout)', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();
    // reduced-motion در پیکربندی → انیمیشن بی‌نهایت fabDrift خاموش است
    await page.click('#cart-fab', { timeout: 5000 });
    await expect(page.locator('#cart-drawer')).toBeVisible();
    await page.click('#cart-close');
    await expect(page.locator('#cart-drawer')).toBeHidden();
  });

  test('صفحهٔ اصلی بدون خطای کنسول بارگذاری می‌شود', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto('/');
    await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();
    await page.waitForTimeout(500);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}
