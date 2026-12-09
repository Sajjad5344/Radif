/* تست چیدمان ریسپانسیو و سرریز متن (راند ۱۴) — فقط زیر runner پلی‌رایت فعال می‌شود.
   معیارهای پذیرش:
   - در 320/390/768: #shop-grid نزدیک عرض صفحه و دست‌کم دو ستونه، بدون اسکرول افقی،
     دکمهٔ «افزودن» کامل داخل صفحه
   - در 320/390/768/1280 روی فروشگاه/سبد/تسویه/سفارش‌ها/همهٔ تب‌های فروشنده:
     هیچ button/badge/tdای متنش پهن‌تر از کادر خودش نیست (عرض متن با Range اندازه‌گیری می‌شود) */
if (process.env.E2E) {
  const { test, expect } = require('@playwright/test');

  // راند ۱۴: خاموش کردن انیمیشن بی‌نهایت #cart-fab برای پایداری کلیک خودکار
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      document.documentElement.classList.add('no-anim');
    });
  });

  async function login(page, username) {
    await page.click('#auth-open');
    await page.fill('#a-username', username);
    await page.fill('#a-password', '1234');
    await page.click('#auth-submit');
    await expect(page.locator('#logout-btn')).toBeVisible();
    await expect(page.locator('#auth-backdrop')).toBeHidden();
  }

  // سرریز افقی متن نسبت به کادر خودِ عنصر — برای button و badge و td
  async function overflowScan(page) {
    return page.evaluate(() => {
      const bad = [];
      const els = document.querySelectorAll('button, [class*="badge"], td');
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue; // مخفی/رندرنشده
        // کوتاه‌سازی عمدی با «…» (ellipsis) سرریز نیست؛ فقط کلیپ شدن بدون سه‌نقطه ایراد دارد
        const cs = getComputedStyle(el);
        const canEllipsis = cs.textOverflow === 'ellipsis' && cs.overflow !== 'visible';
        if (canEllipsis) continue;

        // چند خطی مجاز است؛ Range کل متن را می‌دهد و پهن‌ترین خطش را می‌سنجیم
        const range = document.createRange();
        range.selectNodeContents(el);
        let textW = 0;
        for (const rect of range.getClientRects()) textW = Math.max(textW, rect.width);
        if (textW > r.width + 1) {
          // اگر والدِ نزدیک overflow به‌بیرون می‌دهد (مثل table-wrap) هم قابل قبول نیست برای button/badge
          bad.push(
            `${el.tagName}.${String(el.className).split(' ')[0] || '-'} «${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 34)}» متن=${Math.round(textW)} کادر=${Math.round(r.width)}`
          );
        }
      }
      return bad;
    });
  }

  for (const w of [320, 390, 430, 431, 500, 560, 561, 640, 768]) {
    test(`گرید فروشگاه در عرض ${w}px: دو ستونه، نزدیک عرض صفحه، بدون اسکرول افقی`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto('/');
      await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();

      const m = await page.evaluate(() => {
        const grid = document.getElementById('shop-grid');
        const gr = grid.getBoundingClientRect();
        const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
        // اولین دکمهٔ «افزودن» در دسترس (بعضی ناموجودند)
        const addBtn = grid.querySelector('[data-action="add-card"]:not([disabled])');
        const br = addBtn ? addBtn.getBoundingClientRect() : null;
        return {
          innerW: window.innerWidth,
          gridW: gr.width,
          cols,
          cardW: grid.querySelector('.product-card')?.getBoundingClientRect().width || 0,
          scrollW: document.documentElement.scrollWidth,
          addInPage: br ? br.right <= window.innerWidth + 1 && br.left >= -1 : false,
          addEnabled: !!addBtn,
        };
      });

      expect(m.addEnabled, 'دست‌کم یک دکمهٔ افزودن فعال').toBeTruthy();
      // 320..768 همه دو ستونه‌اند؛ کارت خیلی باریک (زیر ۱۳۰) هم نباید باشد
      expect(m.cols, 'دقیقاً دو ستون').toBe(2);
      expect(m.cardW, 'عرض کارت معقول').toBeGreaterThanOrEqual(130);
      expect(m.gridW, 'گرید نزدیک عرض صفحه').toBeGreaterThanOrEqual(m.innerW - 60);
      expect(m.scrollW, 'بدون اسکرول افقی').toBeLessThanOrEqual(m.innerW + 1);
      expect(m.addInPage, 'دکمهٔ افزودن کامل داخل صفحه').toBeTruthy();
    });
  }

  for (const w of [320, 390, 768, 1280]) {
    test(`سرریز متن در عرض ${w}px: فروشگاه/سبد/تسویه/سفارش‌ها/تب‌های فروشنده`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto('/');
      await login(page, 'buyer');

      // ۱) فروشگاه (کارت‌ها، badge وضعیت، دکمهٔ افزودن) + فوتر
      await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();
      expect(await overflowScan(page), 'فروشگاه').toEqual([]);
      // فوتر هم باید در ۳۲۰px با پدینگ ۲۲px بماند و اسکرول افقی نسازد
      await page.locator('.site-footer').scrollIntoViewIfNeeded();
      const footOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(footOverflow, 'فوتر اسکرول افقی نسازد').toBeLessThanOrEqual(1);
      expect(await overflowScan(page), 'فروتر').toEqual([]);

      // ۲) سبد: افزودن از کارت + کشو (دکمهٔ «حذف» ردیف تعداد هم اینجا سنجیده می‌شود)
      await page.locator('#shop-grid .product-card').first().locator('[data-action="add-card"]').click();
      await expect(page.locator('#cart-badge')).not.toHaveText('۰');
      await page.click('#cart-fab');
      await expect(page.locator('#cart-drawer')).toBeVisible();
      await expect(page.locator('#cart-items .cart-item').first()).toBeVisible();
      expect(await overflowScan(page), 'سبد').toEqual([]);

      // ۳) تسویه
      await page.click('#checkout');
      await expect(page.locator('#view-checkout')).toBeVisible();
      expect(await overflowScan(page), 'تسویه').toEqual([]);

      // ۴) سفارش‌های من
      await page.click('#nav-orders');
      await expect(page.locator('#view-orders')).toBeVisible();
      expect(await overflowScan(page), 'سفارش‌ها').toEqual([]);

      // ۵) پنل فروشنده + همهٔ تب‌ها (خروج همگام نیست؛ تا ناپدید شدن دکمه صبر می‌کنیم)
      await page.click('#logout-btn');
      await expect(page.locator('#logout-btn')).toBeHidden();
      await login(page, 'seller');
      await page.click('#nav-seller');
      await expect(page.locator('#view-seller')).toBeVisible();
      for (const tab of ['products', 'categories', 'new-invoice', 'invoices', 'orders', 'stats']) {
        await page.click(`.sub-btn[data-page="${tab}"]`);
        await expect(page.locator(`#page-${tab}`)).toBeVisible();
        expect(await overflowScan(page), 'تب فروشنده: ' + tab).toEqual([]);
      }
    });
  }

  test('فرم نظر در عرض 320px: برچسب «n از ۵» و راهنما بدون سرریز', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    // این تست به ALLOW_UNVERIFIED_REVIEWS=1 روی سرور نیاز دارد
    await page.goto('/');
    await login(page, 'buyer');
    const pid = await page.evaluate(() => {
      const el = document.querySelector('#shop-grid [data-action="add-card"]');
      return el ? el.dataset.id : null;
    });
    expect(pid, 'شناسه محصول').toBeTruthy();
    await page.goto('/#/product/' + pid);
    const form = page.locator('#rv-form');
    if (!(await form.isVisible())) test.skip(true, 'ALLOW_UNVERIFIED_REVIEWS غیرفعال است');
    await expect(page.locator('#rv-stars')).toBeVisible();
    expect(await overflowScan(page), 'فرم نظر').toEqual([]);
    await page.locator('#rv-stars .rv-star').nth(2).click();
    await expect(page.locator('#rv-stars-val')).toHaveText('۳ از ۵');
    expect(await overflowScan(page), 'فرم نظر پس از انتخاب').toEqual([]);
  });
}
