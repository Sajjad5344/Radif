/* حذف عکس محصول از مودال ویرایش (راند ۱۵)
   آپلود → دکمهٔ «حذف عکس» ظاهر می‌شود → کلیک، پیش‌نمایش پاک می‌شود →
   ذخیره → سرور فایل را پاک می‌کند، /img/<old> ۴۰۴ می‌شود و فروشگاه
   placeholder نشان می‌دهد (بدون عکس شکسته). */
if (process.env.E2E) {
  const { test, expect } = require('@playwright/test');

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const mark = () => document.documentElement && document.documentElement.classList.add('no-anim');
      if (document.documentElement) mark();
      else document.addEventListener('readystatechange', mark, { once: true });
    });
  });

  // PNG ۱×۱ برای آپلود از طریق input[type=file]
  const PNG_BUFFER = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );

  // وارد حساب فروشنده شو و به پنل برو؛ اگر از قبل وارد شده باشد دوباره لاگین نمی‌کند
  async function loginSeller(page) {
    await page.goto('/');
    if (!(await page.locator('#logout-btn').isVisible())) {
      await page.click('#auth-open');
      await page.fill('#a-username', 'seller');
      await page.fill('#a-password', '1234');
      await page.click('#auth-submit');
      await expect(page.locator('#logout-btn')).toBeVisible();
      // مودال ورود باید کامل بسته شود، وگرنه کلیک روی تب پنل بلعیده می‌شود
      await expect(page.locator('#auth-backdrop')).toBeHidden();
    }
    await page.click('#nav-seller');
    await expect(page.locator('#view-seller')).toBeVisible();
  }

  test('آپلود → حذف عکس → ذخیره: فایل پاک، /img ۴۰۴، فروشگاه placeholder', async ({ page, request }) => {
    const tok = (await (await request.post('/api/auth/login', { data: { username: 'seller', password: '1234' } })).json()).token;
    const auth = { authorization: 'Bearer ' + tok };

    // محصول تازه بسازیم تا وضعیت از داده‌های دیگر مستقل باشد
    const st = await (await request.get('/api/state')).json();
    const made = await (
      await request.post('/api/products', {
        headers: auth,
        data: {
          name: 'کالای تست عکس ' + Date.now().toString(36),
          description: 'برای تست حذف عکس',
          categoryId: st.categories[0].id,
          purchasePrice: 5000,
          price: 9000,
          quantity: 4,
        },
      })
    ).json();
    expect(made.id).toBeTruthy();

    await loginSeller(page);

    // ۱) ویرایش محصول و آپلود عکس
    await page.fill('#prod-search', made.name);
    const row = page.locator('#products-table tbody tr').first();
    await expect(row).toContainText(made.name);
    await row.locator('[data-action="edit-product"]').click();
    await expect(page.locator('#modal-backdrop')).toBeVisible();

    // بدون عکس: دکمهٔ حذف پنهان است
    await expect(page.locator('#p-image-remove')).toBeHidden();

    await page.setInputFiles('#p-image', { name: 'px.png', mimeType: 'image/png', buffer: PNG_BUFFER });
    await expect(page.locator('#p-image-preview')).toBeVisible();
    await expect(page.locator('#p-image-remove')).toBeVisible();
    await page.click('#modal-cancel'); // انصراف: تغییری ذخیره نمی‌شود

    // ۲) با API عکس را بگذاریم تا حذف از UI واقعاً فایل موجود را پاک کند
    const withImg = await (
      await request.put(`/api/products/${made.id}`, {
        headers: auth,
        data: {
          name: made.name,
          description: made.description,
          categoryId: made.categoryId,
          purchasePrice: made.purchasePrice,
          price: made.price,
          quantity: made.quantity,
          image:
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        },
      })
    ).json();
    const oldUrl = withImg.image;
    expect(oldUrl).toMatch(/^\/img\//);
    expect((await request.get(oldUrl)).status()).toBe(200);

    await page.reload();
    await expect(page.locator('#logout-btn')).toBeVisible(); // نشست از localStorage بازیابی می‌شود
    await page.click('#nav-seller');
    await expect(page.locator('#view-seller')).toBeVisible();
    await page.fill('#prod-search', made.name);
    const row2 = page.locator('#products-table tbody tr').first();
    await expect(row2).toContainText(made.name);
    await row2.locator('[data-action="edit-product"]').click();

    // ۳) پیش‌نمایش عکس موجود + دکمهٔ «حذف عکس» دیده می‌شود
    await expect(page.locator('#p-image-preview')).toBeVisible();
    await expect(page.locator('#p-image-remove')).toBeVisible();
    await expect(page.locator('#p-image-hint')).toBeHidden();

    // ۴) حذف عکس → پیش‌نمایش پاک، دکمه پنهان، پیام نمایش
    await page.click('#p-image-remove');
    await expect(page.locator('#p-image-preview')).toBeHidden();
    await expect(page.locator('#p-image-remove')).toBeHidden();
    await expect(page.locator('#p-image-hint')).toBeVisible();

    // ۵) ذخیره
    await page.click('#product-form button[type="submit"]');
    await expect(page.locator('#modal-backdrop')).toBeHidden();

    // ۶) فایل از data/images پاک و /img/<old> ۴۰۴ شده
    expect((await request.get(oldUrl)).status()).toBe(404);

    // ۷) دیتابیس: image = null
    const after = await (await request.get(`/api/products/${made.id}`, { headers: auth })).json();
    expect(after.image).toBeNull();

    // ۸) فروشگاه: placeholder به‌جای عکس شکسته (هیچ img با src شکسته)
    await page.goto('/#/product/' + made.id);
    await expect(page.locator('#product-page h2')).toContainText(made.name);
    await expect(page.locator('.pp-gallery .no-img')).toBeVisible();
    await expect(page.locator('.pp-gallery img')).toHaveCount(0);

    // پاک‌سازی
    await request.delete(`/api/products/${made.id}`, { headers: auth });
  });
}
