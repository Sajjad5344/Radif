/* تست‌های امنیتی مرورگری: XSS خنثی‌شده + سپر CSP بدون هندلر inline
   فقط زیر runner پلی‌رایت فعال می‌شود (E2E) — با `npm test` بی‌اثر است. */
if (process.env.E2E) {
  const { test, expect } = require('@playwright/test');

  async function loginToken(request, username, password) {
    const res = await request.post('/api/auth/login', { data: { username, password } });
    expect(res.ok()).toBeTruthy();
    return (await res.json()).token;
  }

  test('نظر مخرب به‌صورت متن نمایش داده می‌شود؛ هیچ اسکریپتی اجرا یا تزریق نمی‌شود', async ({ page, request }) => {
    const token = await loginToken(request, 'buyer', '1234');
    const state = await (await request.get('/api/state')).json();
    const pid = state.products[0].id;

    await page.goto('/');
    await page.evaluate((t) => localStorage.setItem('radif_token', t), token);
    await page.goto(`/#/product/${pid}`);
    await expect(page.locator('#reviews-block .rv-card').first()).toBeVisible();

    const payload = '<img src=x onerror="window.__pwned=1"><script>window.__pwned2=1</script>';
    await page.click('.rv-star[data-n="5"]');
    await page.fill('#rv-comment', payload);
    await page.click('[data-action="rv-submit"]');
    await expect(page.locator('#reviews-block .rv-card').first()).toContainText('<img src=x', { timeout: 10000 });

    // متن خام به‌صورت literal — نه المان، نه اجرا
    const pwned = await page.evaluate(() => window.__pwned || window.__pwned2 || null);
    expect(pwned).toBeNull();
    expect(await page.locator('#reviews-block .rv-card img').count()).toBe(0);
    expect(await page.locator('#reviews-block .rv-card script').count()).toBe(0);

    // پاک‌سازی
    const mine = await (await request.get(`/api/products/${pid}/reviews`, { headers: { authorization: 'Bearer ' + token } })).json();
    const myReview = mine.items.find((i) => i.mine);
    if (myReview) await request.delete(`/api/reviews/${myReview.id}`, { headers: { authorization: 'Bearer ' + token } });
  });

  test('نام محصول مخرب در کارت محصول literal می‌ماند', async ({ page, request }) => {
    const token = await loginToken(request, 'seller', '1234');
    const state = await (await request.get('/api/state')).json();
    const cat = state.categories[0].id;
    const payload = '<img src=x onerror="window.__pwned3=1"> خطرناک';
    const created = await request.post('/api/products', {
      headers: { authorization: 'Bearer ' + token },
      data: { name: payload, categoryId: cat, purchasePrice: 100, price: 200, quantity: 1 },
    });
    expect(created.ok()).toBeTruthy();
    const id = (await created.json()).id;

    await page.goto('/#/');
    await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();
    const pwned = await page.evaluate(() => window.__pwned3 || null);
    expect(pwned).toBeNull();
    expect(await page.locator('#shop-grid .product-card img[onerror]').count()).toBe(0);
    await expect(page.locator('#shop-grid .product-card', { hasText: 'خطرناک' })).toBeVisible();

    await request.delete(`/api/products/${id}`, { headers: { authorization: 'Bearer ' + token } });
  });

  test('سپر CSP: script-src-attr none و هیچ هندلر inline در DOM', async ({ page, request }) => {
    const res = await request.get('/api/state');
    const csp = res.headers()['content-security-policy'] || '';
    expect(csp).toContain("script-src-attr 'none'");
    expect(csp).not.toContain("script-src-attr 'unsafe-inline'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");

    await page.goto('/');
    await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();
    expect(await page.locator('[onclick], [onchange], [onsubmit], [oninput]').count()).toBe(0);
    expect(await page.locator('[data-action]').count()).toBeGreaterThan(0);
  });
}
