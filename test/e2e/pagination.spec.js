/* صفحه‌بندی تدریجی فروشگاه و دادهٔ نمونهٔ گسترده (راند ۱۵)
   با ۲۵ کالا: صفحهٔ اول ۱۲ کارت + «نمایش بیشتر» → ۲۴ → همه؛
   تغییر فیلتر شمارش را به صفحهٔ اول برمی‌گرداند؛ هر دسته ≥۵ کالا. */
if (process.env.E2E) {
  const { test, expect } = require('@playwright/test');

  const faToNum = (s) => Number(String(s).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[^\d]/g, ''));

  test('صفحهٔ اول ۱۲ کالا؛ «نمایش بیشتر» بقیه را می‌آورد و در انتها پنهان می‌شود', async ({ page }) => {
    await page.goto('/');
    const cards = page.locator('#shop-grid .product-card');
    await expect(cards.first()).toBeVisible();

    const totalText = await page.locator('#results-count').textContent();
    const total = faToNum(totalText);
    expect(total).toBeGreaterThan(12);

    expect(await cards.count()).toBe(12);
    const wrap = page.locator('#show-more-wrap');
    await expect(wrap).toBeVisible();
    expect(faToNum(await page.locator('#show-more-hint').textContent())).toBe(total - 12);

    await page.click('#show-more');
    await expect(cards).toHaveCount(Math.min(total, 24));
    if (total > 24) {
      await expect(wrap).toBeVisible();
      await page.click('#show-more');
      await expect(cards).toHaveCount(total);
    }
    // همه نمایش داده شد → دکمه پنهان
    await expect(wrap).toBeHidden();
    // هیچ کارت تکراری‌ای رندر نشده
    const ids = await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-href')));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('تغییر دسته/مرتب‌سازی، شمارش را به صفحهٔ اول برمی‌گرداند', async ({ page }) => {
    await page.goto('/');
    const cards = page.locator('#shop-grid .product-card');
    await expect(cards.first()).toBeVisible();
    await page.click('#show-more');
    await expect(cards).toHaveCount(24);

    // انتخاب دستهٔ «الکترونیک» → همهٔ کالاهای دسته یک‌جا (کمتر از ۱۲)
    const catBtn = page.locator('#shop-cats .cat-opt').nth(1);
    const catName = (await catBtn.textContent()).trim();
    await catBtn.click();
    const n = await cards.count();
    expect(n).toBeGreaterThanOrEqual(5);
    expect(n).toBeLessThanOrEqual(12);
    // چیپ فیلتر دسته فعال است
    await expect(page.locator('#active-chips .f-chip')).toHaveCount(1);

    // حذف فیلتر → صفحهٔ اول دوباره ۱۲ کارت
    await page.click('#active-chips .f-chip');
    await expect(cards).toHaveCount(12);
    expect(catName.length).toBeGreaterThan(0);
  });

  test('هر دسته در فروشگاه حداقل ۵ کالا دارد و بخش تخفیف با seed پر است', async ({ page }) => {
    // specهای دیگر ممکن است کالا بسازند/حذف کنند؛ invariant را از دیتای API
    // می‌سنجیم نه شمارنده‌های UI که با ترتیب اجرا تغییر می‌کنند.
    const st = await (await page.request.get('/api/state')).json();
    const byCat = {};
    for (const p of st.products) byCat[p.categoryId] = (byCat[p.categoryId] || 0) + 1;
    expect(st.categories.length).toBeGreaterThanOrEqual(4);
    // فقط دسته‌های seed؛ spec چیدمان دستهٔ موقت می‌سازد که ممکن است <۵ کالا داشته باشد
    const SEED_CATS = ['الکترونیک', 'پوشاک', 'خوراکی', 'لوازم خانگی'];
    for (const name of SEED_CATS) {
      const c = st.categories.find((x) => x.name === name);
      expect(c, 'دستهٔ seed: ' + name).toBeTruthy();
      expect(byCat[c.id] || 0).toBeGreaterThanOrEqual(5);
    }
    expect(st.products.length).toBeGreaterThanOrEqual(24);

    await page.goto('/');
    await expect(page.locator('#shop-cats .cat-opt').first()).toBeVisible();
    expect(await page.locator('#shop-cats .cat-opt').count()).toBe(st.categories.length + 1);

    // بخش «تخفیف‌های ویژه» حداقل ۵ کالای تخفیف‌دار دارد ولی حداکثر ۸ نشان می‌دهد
    const deals = page.locator('#deals-grid .product-card');
    await expect(deals.first()).toBeVisible();
    const dn = await deals.count();
    expect(dn).toBeGreaterThanOrEqual(5);
    expect(dn).toBeLessThanOrEqual(8);
  });

  test('تصاویر seed در فروشگاه سرو می‌شوند (نه placeholder) و بدون عکس شکسته', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();
    // تصاویر واقعی از /img/ می‌آیند و هیچ‌کدام شکسته نیستند.
    // (کارت بی‌عکس به‌جای img آیکون دسته نشان می‌دهد — شمارش img کمتر از کارت‌ها OK است.)
    const cards = await page.locator('#shop-grid .product-card').count();
    const imgs = page.locator('#shop-grid .product-card .p-thumb img');
    const imgCount = await imgs.count();
    expect(imgCount).toBeGreaterThanOrEqual(cards - 3); // حداکثر چند کارت placeholder
    expect(imgCount).toBeGreaterThan(0);
    const srcs = await imgs.evaluateAll((els) => els.map((e) => e.getAttribute('src')));
    for (const s of srcs) expect(s).toMatch(/^\/img\/[A-Za-z0-9_-]+\.(jpg|png)$/);
    // هیچ تصویری در DOM شکسته نیست (naturalWidth > 0)
    const broken = await imgs.evaluateAll((els) => els.filter((e) => e.complete && e.naturalWidth === 0).length);
    expect(broken).toBe(0);

    // در API: همهٔ کالاهای seed تصویر دارند و هیچ تصویر شکسته‌ای نیست
    const st = await (await page.request.get('/api/state')).json();
    const noImg = st.products.filter((x) => !x.image);
    expect(noImg.map((x) => x.name)).toEqual([]);
  });
}
