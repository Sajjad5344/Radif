/* تست مرورگری جریان کامل: جستجو، فیلتر، محصول، سبد، تسویه، سفارش‌ها، پنل فروشنده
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

  test('جریان کامل خرید: جستجو → محصول → سبد → تسویه → سفارش من', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto('/');
    await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();

    // راند ۱۵: تسویه‌حساب نیازمند ورود است؛ خریدار پیش از مسیر خرید لاگین می‌کند
    await page.click('#auth-open');
    await page.fill('#a-username', 'buyer');
    await page.fill('#a-password', '1234');
    await page.click('#auth-submit');
    await expect(page.locator('#logout-btn')).toBeVisible();

    // جستجو از نوار هیرو
    await page.fill('#shop-search', 'قهوه');
    await page.click('.hero-search button[type="submit"]');
    await expect(page).toHaveURL(/#\/search\?q=/);
    await expect(page.locator('#search-grid .product-card')).not.toHaveCount(0);

    // فیلتر دسته در فروشگاه + چیپ فعال
    await page.goto('/');
    await page.click('.cat-opt:has-text("الکترونیک")');
    await expect(page.locator('#active-chips .f-chip')).toBeVisible();
    await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();
    await page.click('#clear-filters');
    await expect(page.locator('.results-head')).toBeHidden();

    // صفحهٔ محصول + بخش نظرات
    // کالایی را انتخاب کن که نظر نمونه دارد (seed گسترش‌یافته: نه لزوماً اولی)
    const st0 = await (await page.request.get('/api/state')).json();
    let withReview = null;
    for (const x of st0.products) {
      const rv = await (await page.request.get(`/api/products/${x.id}/reviews`)).json();
      if (((rv.reviews || rv.items || []).length) > 0) { withReview = x; break; }
    }
    if (withReview) await page.goto('/#/product/' + withReview.id);
    else await page.click('#shop-grid .product-card >> nth=0');
    await expect(page).toHaveURL(/#\/product\//);
    await expect(page.locator('#product-page h2')).toBeVisible();
    await expect(page.locator('#reviews-block')).toBeVisible();
    // نظر نمونه فقط با SEED_DEMO بذر می‌شود؛ اگر موجود بود باید دیده شود
    if (withReview) await expect(page.locator('#reviews-block .rv-card').first()).toBeVisible();

    // افزودن به سبد از صفحهٔ محصول (data-action بدون هندلر inline)
    await page.click('[data-action="add-qty"]');
    await expect(page.locator('#cart-badge')).not.toHaveText('۰');

    // سبد خرید: FAB بدون force (reduced-motion در پیکربندی)
    await page.click('#cart-fab');
    await expect(page.locator('#cart-drawer')).toBeVisible();
    await expect(page.locator('.cart-item').first()).toBeVisible();
    await page.click('#checkout');

    // تسویه: تحویل حضوری بدون نشانی
    await expect(page).toHaveURL(/#\/checkout/);
    await page.check('input[name="delivery"][value="pickup"]');
    await page.fill('#co-name', 'کاربر تست');
    await page.fill('#co-phone', '09121234567');
    await page.click('#co-submit');
    await expect(page.locator('#checkout-success')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#success-line')).toContainText('سفارش شماره');

    // سفارش‌های من
    await page.click('#nav-orders');
    await expect(page).toHaveURL(/#\/orders/);
    await expect(page.locator('#orders-list .inv-card').first()).toBeVisible();

    expect(errors, 'بدون خطای جاوااسکریپت: ' + errors.join(' | ')).toEqual([]);
  });

  test('پنل فروشنده: ورود، آمار و مدیریت سفارش', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto('/');
    await page.click('#auth-open');
    await page.fill('#a-username', 'seller');
    await page.fill('#a-password', '1234');
    await page.click('#auth-submit');
    await expect(page.locator('#user-box')).toBeVisible({ timeout: 10000 });

    await page.click('.nav-btn[data-nav="seller"]');
    await expect(page).toHaveURL(/#\/seller/);
    // راند ۱۵: تب «آمار» باید صریحاً باز شود؛ تب پیش‌فرض «محصولات» است
    await page.click('.sub-btn[data-page="stats"]');
    await expect(page.locator('#stat-cards .stat-card').first()).toBeVisible();
    await expect(page.locator('#stat-cards .stat-card.hero-stat')).toBeVisible();

    await page.click('.subnav button:has-text("مدیریت سفارش‌ها")');
    await expect(page.locator('#orders-mgmt-list')).toBeVisible();

    expect(errors, 'بدون خطای جاوااسکریپت: ' + errors.join(' | ')).toEqual([]);
  });
}
