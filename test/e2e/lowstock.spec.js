/* مسیر مرورگری کم‌موجودی‌ها (راند ۱۵)
   - کارت «کالاهای کم‌موجودی» باید button و با کیبورد در دسترس باشد
   - کلیک/Enter → تب «کم‌موجودی‌ها» با جدول کامل، مرتب از کم به زیاد
   - دکمهٔ ویرایش هر ردیف مودال ویرایش محصول را باز می‌کند
   - نوار هشدار .stock-alert هم همان مقصد را دارد
   - پیام خالی وقتی هیچ کالایی زیر آستانه نیست
   فقط زیر runner پلی‌رایت فعال می‌شود. */
if (process.env.E2E) {
  const { test, expect } = require('@playwright/test');

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const mark = () => document.documentElement && document.documentElement.classList.add('no-anim');
      if (document.documentElement) mark();
      else document.addEventListener('readystatechange', mark, { once: true });
    });
  });

  async function loginSeller(page) {
    await page.goto('/');
    await page.click('#auth-open');
    await page.fill('#a-username', 'seller');
    await page.fill('#a-password', '1234');
    await page.click('#auth-submit');
    await expect(page.locator('#logout-btn')).toBeVisible();
  }

  async function openStats(page) {
    await page.click('#nav-seller');
    await expect(page.locator('#view-seller')).toBeVisible();
    await page.click('.sub-btn[data-page="stats"]');
    await expect(page.locator('#page-stats')).toBeVisible();
    await expect(page.locator('#stat-cards .stat-card').first()).toBeVisible();
  }

  test('کارت کم‌موجودی: button، دسترس‌پذیر با کیبورد، و بردن به تب کم‌موجودی‌ها', async ({ page, request }) => {
    // آستانه را بالا ببر تا دست‌کم چند ردیف داشته باشیم
    const tok = (await (await request.post('/api/auth/login', { data: { username: 'seller', password: '1234' } })).json()).token;
    await request.put('/api/settings', { headers: { authorization: 'Bearer ' + tok }, data: { lowStockThreshold: 60 } });

    await loginSeller(page);
    await openStats(page);

    const card = page.locator('.stat-link');
    await expect(card).toHaveCount(1);
    // دسترس‌پذیری: button واقعی با aria-label
    expect(await card.evaluate((el) => el.tagName)).toBe('BUTTON');
    await expect(card).toHaveAttribute('aria-label', /کم‌موجودی/);

    // فوكوس با کیبورد و فعال‌سازی با Enter
    await card.focus();
    expect(await page.evaluate(() => document.activeElement.classList.contains('stat-link'))).toBeTruthy();
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/#\/seller\/low-stock/);
    await expect(page.locator('#page-low-stock')).toBeVisible();
    await expect(page.locator('.sub-btn[data-page="low-stock"]')).toHaveClass(/active/);

    // جدول کامل: هر ردیف ۶ ستون (تصویر، نام، دسته، موجودی، قیمت خرید، عملیات)
    // داده از سرور می‌آید؛ تا پر شدن جدول صبر می‌کنیم
    const rows = page.locator('#low-stock-table tbody tr');
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThan(0);
    const firstCells = rows.first().locator('td');
    await expect(firstCells).toHaveCount(6);
    await expect(firstCells.nth(1)).not.toBeEmpty();
    await expect(firstCells.nth(2)).not.toBeEmpty(); // دسته
    await expect(firstCells.nth(4)).toContainText('تومان'); // قیمت خرید
    await expect(firstCells.nth(5).locator('[data-action="edit-product"]')).toHaveCount(1);

    // مرتب از کم به زیاد
    const qty = await rows.evaluateAll((trs) =>
      trs.map((tr) => Number((tr.querySelector('td:nth-child(4) .badge') || {}).textContent.replace(/[^\d۰-۹]/g, '').replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))))
    );
    expect(qty).toEqual([...qty].sort((a, b) => a - b));

    // دکمهٔ ویرایش → مودال ویرایش محصول
    await firstCells.nth(5).locator('[data-action="edit-product"]').click();
    await expect(page.locator('#modal-backdrop')).toBeVisible();
    await expect(page.locator('#modal-title')).toHaveText('ویرایش محصول');
    await expect(page.locator('#p-name')).not.toHaveValue('');
    await page.click('#modal-cancel');

    // نوار هشدار هم به همین تب می‌رود
    await page.click('.sub-btn[data-page="stats"]');
    await expect(page.locator('.stock-alert')).toBeVisible();
    expect(await page.locator('.stock-alert').evaluate((el) => el.tagName)).toBe('BUTTON');
    await page.click('.stock-alert');
    await expect(page).toHaveURL(/#\/seller\/low-stock/);
  });

  test('کم‌موجودی‌ها: پیام خالی وقتی هیچ کالایی زیر آستانه نیست', async ({ page, request }) => {
    const tok = (await (await request.post('/api/auth/login', { data: { username: 'seller', password: '1234' } })).json()).token;
    // آستانهٔ ۰ و اطمینان از اینکه هیچ کالایی موجودی ۰ ندارد
    await request.put('/api/settings', { headers: { authorization: 'Bearer ' + tok }, data: { lowStockThreshold: 0 } });
    const st = await (await request.get('/api/state', { headers: { authorization: 'Bearer ' + tok } })).json();
    expect(st.products.every((p) => p.quantity > 0), 'پیش‌شرط: هیچ کالای ناموجودی نباشد').toBeTruthy();

    await loginSeller(page);
    await page.goto('/#/seller/low-stock');
    await expect(page.locator('#page-low-stock')).toBeVisible();
    await expect(page.locator('#low-stock-empty')).toBeVisible();
    await expect(page.locator('#low-stock-empty')).toHaveText('همه‌چیز موجودی کافی دارد');
    await expect(page.locator('#low-stock-wrap')).toBeHidden();
  });

  test('تب کم‌موجودی‌ها قابل اشتراک‌گذاری است (reload روی #/seller/low-stock)', async ({ page }) => {
    await loginSeller(page);
    await page.goto('/#/seller/low-stock');
    await page.reload();
    await expect(page.locator('#page-low-stock')).toBeVisible();
    await expect(page.locator('.sub-btn[data-page="low-stock"]')).toHaveClass(/active/);
  });
}
