/* تخفیف درصدی — مسیر مرورگری (راند ۱۵)
   ۱) مودال محصول: پیش‌نمایش زندهٔ «قیمت نهایی» و هشدار وقتی نهایی < قیمت خرید
   ۲) کارت/صفحهٔ محصول: نشان ٪X تخفیف + قیمت خط‌خورده + قیمت نهایی
   ۳) بخش «تخفیف‌های ویژه» بالای گرید و دکمهٔ «همهٔ تخفیف‌ها» (همه تخفیف‌دار)
   ۴) مرتب‌سازی «بیشترین تخفیف»
   ۵) سبد و تسویه با قیمت نهایی؛ مبلغ نهایی از سرور */
if (process.env.E2E) {
  const { test, expect } = require('@playwright/test');

  const faToNum = (s) => Number(String(s).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[^\d]/g, ''));
  // «۸۰۰٬۰۰۰ تومان» با ارقام فارسی و جداکنندهٔ هزارگان
  const moneyFa = (n) => Number(n).toLocaleString('fa-IR').replace(/\u066c/g, '٬') + ' تومان';

  async function loginSeller(page) {
    await page.goto('/');
    if (!(await page.locator('#logout-btn').isVisible())) {
      await page.click('#auth-open');
      await page.fill('#a-username', 'seller');
      await page.fill('#a-password', '1234');
      await page.click('#auth-submit');
      await expect(page.locator('#logout-btn')).toBeVisible();
      await expect(page.locator('#auth-backdrop')).toBeHidden();
    }
    await page.click('#nav-seller');
    await expect(page.locator('#view-seller')).toBeVisible();
  }

  test('مودال: پیش‌نمایش قیمت نهایی، هشدار زیر قیمت خرید، ذخیره و نمایش در فروشگاه', async ({ page, request }) => {
    const tok = (await (await request.post('/api/auth/login', { data: { username: 'seller', password: '1234' } })).json()).token;
    const auth = { authorization: 'Bearer ' + tok };
    const st = await (await request.get('/api/state')).json();
    const name = 'کالای تخفیف رابط ' + Date.now().toString(36);

    await loginSeller(page);
    await page.click('.sub-btn[data-page="products"]');
    await page.click('#btn-add-product');
    await expect(page.locator('#modal-backdrop')).toBeVisible();

    await page.fill('#p-name', name);
    await page.selectOption('#p-category', { index: 1 });
    await page.fill('#p-price', '1000000');
    await page.fill('#p-purchase', '600000');
    await page.fill('#p-qty', '7');

    // پیش‌نمایش اولیه = قیمت اصلی
    await expect(page.locator('#p-disc')).toHaveValue('0');
    expect(faToNum(await page.locator('#p-final').textContent())).toBe(1000000);
    await expect(page.locator('#p-final-note')).toBeHidden();

    // ۲۰٪ → ۸۰۰٬۰۰۰ و یادداشت تخفیف
    await page.fill('#p-disc', '20');
    expect(faToNum(await page.locator('#p-final').textContent())).toBe(800000);
    await expect(page.locator('#p-final-note')).toBeVisible();
    await expect(page.locator('#p-final-note')).toContainText('٪۲۰');
    await expect(page.locator('#price-warn')).toBeHidden(); // 800k > 600k

    // ۵۰٪ → ۵۰۰٬۰۰۰ < ۶۰۰٬۰۰۰ → هشدار
    await page.fill('#p-disc', '50');
    expect(faToNum(await page.locator('#p-final').textContent())).toBe(500000);
    await expect(page.locator('#price-warn')).toBeVisible();
    await expect(page.locator('#price-warn')).toContainText('قیمت خرید');

    // درصد نامعتبر → توسست فارسی، مودال باز می‌ماند
    await page.fill('#p-disc', '95');
    await page.click('#product-form button[type="submit"]');
    await expect(page.locator('#toast')).toContainText('درصد تخفیف');
    await expect(page.locator('#modal-backdrop')).toBeVisible();
    await expect(page.locator('#toast')).toHaveClass(/error/);

    // بازگشت به ۲۰٪ و ذخیره
    await page.fill('#p-disc', '20');
    await page.click('#product-form button[type="submit"]');
    await expect(page.locator('#modal-backdrop')).toBeHidden();

    // سرور: ذخیره شد، finalPrice سمت سرور
    const created = (await (await request.get('/api/state')).json()).products.find((p) => p.name === name);
    expect(created.discountPercent).toBe(20);
    expect(created.price).toBe(1000000);
    expect(created.finalPrice).toBe(800000);

    // فروشگاه: نشان + قیمت خط‌خورده + نهایی
    await page.goto('/');
    await page.fill('#shop-search', name);
    await page.waitForTimeout(400);
    const card = page.locator('#shop-grid .product-card').first();
    await expect(card).toContainText(name);
    await expect(card.locator('.b-off')).toHaveText('٪۲۰ تخفیف');
    await expect(card.locator('.p-old')).toHaveText(moneyFa(1000000));
    // متن .p-price هر دو مبلغ را دارد؛ مبلغ نهایی باید حاضر باشد
    await expect(card.locator('.p-price')).toContainText(moneyFa(800000));

    // صفحهٔ محصول
    await card.click();
    await expect(page.locator('.pp-price .pp-off-badge')).toHaveText('٪۲۰ تخفیف');
    expect(faToNum(await page.locator('.pp-price .pp-old').textContent())).toBe(1000000);
    expect(faToNum(await page.locator('.pp-price .pp-final').textContent())).toBe(800000);

    await request.delete(`/api/products/${created.id}`, { headers: auth });
  });

  test('بخش «تخفیف‌های ویژه»: فقط تخفیف‌دار، حداکثر ۸ و «همهٔ تخفیف‌ها»', async ({ page }) => {
    await page.goto('/');
    const deals = page.locator('#deals');
    await expect(deals).toBeVisible();
    const cards = page.locator('#deals-grid .product-card');
    const n = await cards.count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(8);
    // همه کارت‌های این بخش نشان تخفیف دارند و درصدها صعودی (بیشترین تخفیف اول)
    const pcts = await cards.locator('.b-off').allTextContents();
    expect(pcts.length).toBe(n);
    const nums = pcts.map(faToNum);
    expect([...nums].sort((a, b) => b - a)).toEqual(nums);

    // «همهٔ تخفیف‌ها» → گرید فقط تخفیف‌دار با مرتب‌سازی بیشترین تخفیف
    await page.click('#all-deals');
    await expect(page.locator('#shop-sort')).toHaveValue('discount');
    const gridCards = page.locator('#shop-grid .product-card');
    const gn = await gridCards.count();
    expect(gn).toBeGreaterThanOrEqual(n);
    // هیچ کارت بدون نشان تخفیف در گرید نیست
    await expect(page.locator('#shop-grid .product-card:not(:has(.b-off))')).toHaveCount(0);
    // چیپ فیلتر فعال است
    await expect(page.locator('#active-chips .f-chip')).toContainText('تخفیف');
  });

  test('مرتب‌سازی «بیشترین تخفیف» و سبد با قیمت نهایی', async ({ page }) => {
    await page.goto('/');
    await page.selectOption('#shop-sort', 'discount');
    await page.waitForTimeout(300);
    const badges = await page.locator('#shop-grid .product-card .b-off').allTextContents();
    const nums = badges.map(faToNum);
    expect([...nums].sort((a, b) => b - a)).toEqual(nums);

    // اولین کالای تخفیف‌دار را به سبد بزن: مبلغ سبد = قیمت نهایی، نه اصلی
    const first = page.locator('#deals-grid .product-card').first();
    // قیمت نهایی = مبلغ بعد از مبلغ خط‌خورده در .p-price
    const finalP = faToNum(
      await first.locator('.p-price').evaluate((el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll('.p-old').forEach((n) => n.remove());
        return clone.textContent;
      })
    );
    expect(finalP).toBeGreaterThan(0);
    await first.locator('[data-action="add-card"]').click();
    await expect(page.locator('#cart-badge')).toHaveText('۱');
    await page.click('#cart-fab');
    await expect(page.locator('#cart-drawer')).toBeVisible();
    const line = page.locator('.cart-item').first();
    expect(faToNum(await line.locator('.line-total').textContent())).toBe(finalP);
    expect(faToNum(await page.locator('#cart-total').textContent())).toBe(finalP);
    // قیمت خط‌خوردهٔ اصلی هم دیده می‌شود
    await expect(line.locator('.cart-old')).toHaveCount(1);
  });

  test('تسویه: مبلغ نهایی از سرور؛ قیمت دستکاری‌شده در درخواست اثر ندارد', async ({ page, request }) => {
    const tok = (await (await request.post('/api/auth/login', { data: { username: 'buyer', password: '1234' } })).json()).token;
    const auth = { authorization: 'Bearer ' + tok };
    const st = await (await request.get('/api/state')).json();
    const deal = st.products
      .filter((p) => p.discountPercent > 0 && p.available)
      .sort((a, b) => b.discountPercent - a.discountPercent)[0];
    expect(deal).toBeTruthy();
    const expected = deal.finalPrice; // سرور محاسبه کرده

    await page.goto('/');
    await page.click('#auth-open');
    await page.fill('#a-username', 'buyer');
    await page.fill('#a-password', '1234');
    await page.click('#auth-submit');
    await expect(page.locator('#logout-btn')).toBeVisible();
    await page.waitForTimeout(300);

    // کالای تخفیف‌دار را از فروشگاه به سبد بزن
    await page.goto('/#/product/' + deal.id);
    await expect(page.locator('.pp-price .pp-off-badge')).toBeVisible();
    await page.click('[data-action="add-qty"]');
    await expect(page.locator('#cart-badge')).not.toHaveText('۰');

    await page.click('#cart-fab');
    await expect(page.locator('#cart-drawer')).toBeVisible();
    await expect(page.locator('#cart-total')).toHaveText(moneyFa(expected));
    await page.click('#checkout');

    await expect(page).toHaveURL(/#\/checkout/);
    await page.check('input[name="delivery"][value="pickup"]');
    await page.fill('#co-name', 'خریدار تست');
    await page.fill('#co-phone', '09121234567');
    // مبلغ قابل پرداخت = قیمت نهایی
    await expect(page.locator('#co-grand')).toHaveText(moneyFa(expected));

    // تلاش برای دستکاری قیمت در حافظهٔ کلاینت پیش از ارسال
    await page.evaluate(() => {
      const ids = ['cart', 'radif_cart', 'radifCart'];
      for (const k of ids) {
        const v = localStorage.getItem(k);
        if (v) {
          try {
            const arr = JSON.parse(v).map((x) => ({ ...x, price: 1, total: 1, finalPrice: 1 }));
            localStorage.setItem(k, JSON.stringify(arr));
          } catch (e) { /* noop */ }
        }
      }
    });
    await page.click('#co-submit');
    await expect(page.locator('#checkout-success')).toBeVisible({ timeout: 10000 });

    // سرور: مبلغ واقعی سفارش = قیمت نهایی، نه ۱ تومان
    const after = await (await request.get('/api/state', { headers: auth })).json();
    const inv = after.myInvoices[0];
    expect(inv.items[0].price).toBe(expected);
    expect(inv.items[0].discountPercent).toBe(deal.discountPercent);
    expect(inv.items[0].originalPrice).toBe(deal.price);
    expect(inv.total).toBe(expected);
    expect(inv.items[0].price).not.toBe(1);
  });
}
