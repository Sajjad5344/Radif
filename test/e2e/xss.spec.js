/* تست‌های امنیتی مرورگری: XSS خنثی‌شده + سپر CSP بدون هندلر inline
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

  async function loginToken(request, username, password) {
    const res = await request.post('/api/auth/login', { data: { username, password } });
    expect(res.ok()).toBeTruthy();
    return (await res.json()).token;
  }

  // ثبت نظر نیازمند «خریدار تأییدشده» است: سفارش delivered/handed شامل همین محصول
  async function ensureVerifiedPurchase(request, pid) {
    const bTok = await loginToken(request, 'buyer', '1234');
    const auth = { authorization: 'Bearer ' + bTok };
    // اجرای مجدد: نظر قبلی همین کاربر ابتدا حذف می‌شود (وگرنه 409)
    const revs = await (await request.get(`/api/products/${pid}/reviews`, { headers: auth })).json();
    const mine = revs.items.find((i) => i.mine);
    if (mine) await request.delete(`/api/reviews/${mine.id}`, { headers: auth });
    // در صورت نبود سفارش تحویل‌شده، خرید و تحویل کامل
    const st = await (await request.get('/api/state', { headers: auth })).json();
    const has = (st.myInvoices || []).some(
      (inv) => (inv.status === 'delivered' || inv.status === 'handed') &&
        (inv.items || []).some((it) => it.productId === pid)
    );
    if (!has) {
      const co = await request.post('/api/orders/checkout', {
        headers: auth,
        data: { items: [{ id: pid, quantity: 1 }], checkout: { phone: '09121234567', delivery: 'pickup' } },
      });
      expect(co.status()).toBe(201);
      const oid = (await co.json()).id;
      const sTok = await loginToken(request, 'seller', '1234');
      for (const status of ['confirmed', 'ready', 'delivered']) {
        const r = await request.put(`/api/orders/${oid}/status`, {
          headers: { authorization: 'Bearer ' + sTok },
          data: { status },
        });
        expect(r.status()).toBe(200);
      }
    }
    return bTok;
  }

  test('نظر مخرب به‌صورت متن نمایش داده می‌شود؛ هیچ اسکریپتی اجرا یا تزریق نمی‌شود', async ({ page, request }) => {
    const state = await (await request.get('/api/state')).json();
    // راند ۱۵: products[0] پس از تست چیدمان ممکن است محصول دیگری باشد؛
    // محصولی انتخاب می‌شود که از قبل نظر نمونه دارد تا rv-card هم وجود داشته باشد.
    const withReviews = [];
    for (const p of state.products.slice(0, 6)) {
      const rv = await (await request.get(`/api/products/${p.id}/reviews`)).json();
      if (rv.total > 0) withReviews.push(p.id);
    }
    const pid = withReviews[0] || state.products[0].id;
    const token = await ensureVerifiedPurchase(request, pid);

    await page.goto('/');
    await page.evaluate((t) => localStorage.setItem('radif_token', t), token);
    // راند ۱۵: goto با هشِ متفاوت reload نمی‌کند و init() با توکن قدیمی می‌ماند؛
    // reload صریح تضمین می‌کند currentUser از توکن جدید خوانده شود
    await page.goto(`/#/product/${pid}`);
    await page.reload();
    // راند ۱۵: روی دیتابیس تازه محصول انتخابی ممکن است هیچ نظر نمونه‌ای نداشته باشد؛
    // شرط لازم برای تست، وجود «فرم» نظر است نه کارتِ نظر. اگر کارتی هست هم بررسی می‌شود.
    await expect(page.locator('#rv-form')).toBeVisible();
    if (await page.locator('#reviews-block .rv-card').count()) {
      await expect(page.locator('#reviews-block .rv-card').first()).toBeVisible();
    }

    const payload = '<img src=x onerror="window.__pwned=1"><script>window.__pwned2=1</script>';
    await page.click('.rv-star[data-n="5"]');
    await page.fill('#rv-comment', payload);
    await page.click('[data-action="rv-submit"]');
    await expect(page.locator('#reviews-block .rv-card').first()).toContainText('<img src=x', { timeout: 10000 });
    await expect(page.locator('#reviews-block .rv-card').first()).toContainText('خریدار تأییدشده');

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
