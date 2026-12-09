/* تست چیدمان ریسپانسیو و سرریز متن (راند ۱۴ + راند ۱۵)
   فقط زیر runner پلی‌رایت فعال می‌شود.

   راند ۱۵ اضافه می‌کند: ابتدا دادهٔ سخت‌گیرانه از طریق API ساخته می‌شود
   (نام ۶۰ کاراکتری بدون فاصله، توضیح ۵۰۰ کاراکتری، قیمت ۹۹۹٬۹۹۹٬۹۹۹،
   آدرس ۲۰۰ کاراکتری، نام مشتری/کاربر بلند، نظر بلند بدون فاصله، دستهٔ ۳۰ کاراکتری)
   سپس همهٔ صفحه‌ها در ۳۲۰/۳۹۰/۷۶۸/۱۲۸۰ پیمایش می‌شوند و fail می‌دهند اگر:
     (الف) scrollWidth > innerWidth
     (ب) متنِ هر المان از کادر خودش بیرون باشد در حالی که overflow:visible است
     (ج) فرزندی (غیر absolute/fixed و بیرون از .table-wrap) از کادر والدش بیرون باشد

   معیار پذیرش: هر سه بررسی در ۴ عرض بدون یک مورد پاس شوند. */
if (process.env.E2E) {
  const { test, expect } = require('@playwright/test');

  test.beforeEach(async ({ page }) => {
    // راند ۱۵: اسکریپت init قبل از وجود <html> اجرا می‌شود؛ documentElement ممکن است null باشد
    await page.addInitScript(() => {
      const mark = () => document.documentElement && document.documentElement.classList.add('no-anim');
      if (document.documentElement) mark();
      else document.addEventListener('readystatechange', mark, { once: true });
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

  /* ───────────────── دادهٔ سخت‌گیرانه ─────────────────
     یک بار در beforeAll ساخته می‌شود و شناسه‌ها برای تست‌های بعدی می‌مانند. */
  const HARD = {
    suffix: Date.now().toString(36), // یکتا برای اجرای مجدد
    productName: 'X'.repeat(60), // ۶۰ کاراکتر بدون فاصله
    productDesc: 'D'.repeat(500),
    bigPrice: 999999999,
    address: 'نشانی'.repeat(50).slice(0, 200), // ۲۰۰ کاراکتر
    customerName: 'م'.repeat(60),
    longUser: 'user' + Date.now().toString(36), // نام کاربری بلند
    reviewText: 'R'.repeat(600),
    catName: 'Y'.repeat(30),
  };
  const ids = {};

  test.beforeAll(async ({ request }) => {
    const tok = (await (await request.post('/api/auth/login', { data: { username: 'seller', password: '1234' } })).json()).token;
    const seller = { authorization: 'Bearer ' + tok };
    const state = await (await request.get('/api/state')).json();

    // دسته‌بندی با نام ۳۰ کاراکتری
    const cat = await request.post('/api/categories', { headers: seller, data: { name: HARD.catName } });
    ids.catId = cat.ok() ? (await cat.json()).id : state.categories[0].id;

    // اجرای مجدد: اگر محصول سخت‌گیرانه از قبل هست، همان استفاده شود (نه ساخت تکراری)
    const existing = state.products.find(
      (p) => p.name === HARD.productName && p.categoryId === ids.catId && p.description === HARD.productDesc
    );

    // محصول سخت‌گیرانه: نام ۶۰ کاراکتری + توضیح ۵۰۰ کاراکتری + قیمت ۹۹۹٬۹۹۹٬۹۹۹
    const mk = async (extra) =>
      (
        await request.post('/api/products', {
          headers: seller,
          data: {
            name: HARD.productName,
            description: HARD.productDesc,
            categoryId: ids.catId,
            purchasePrice: 1000,
            price: HARD.bigPrice,
            quantity: 12,
            ...extra,
          },
        })
      ).json();
    ids.hardProduct = existing ? existing.id : (await mk({})).id;

    // محصول تخفیف‌دار سخت‌گیرانه (برای بخش «تخفیف‌های ویژه»)
    const existingDisc = state.products.find((p) => p.name === HARD.productName && p.discountPercent === 20);
    ids.discProduct = existingDisc ? existingDisc.id : (await mk({ discountPercent: 20 })).id;

    // کاربر با نام بلند
    const reg = await request.post('/api/auth/register', { data: { username: HARD.longUser, password: 'pass12' } });
    ids.longUserId = reg.ok() ? (await reg.json()).user.id : null;
    const buyerTok = (await (await request.post('/api/auth/login', { data: { username: 'buyer', password: '1234' } })).json()).token;
    const buyer = { authorization: 'Bearer ' + buyerTok };

    // سفارش با نام مشتری و آدرس بلند (تحویل پستی تا نشانی هم رندر شود)
    const co = await request.post('/api/orders/checkout', {
      headers: buyer,
      data: {
        items: [{ id: ids.hardProduct, quantity: 1 }],
        customer: HARD.customerName,
        checkout: {
          phone: '09121234567',
          delivery: 'post',
          deliveryTime: 'صبح ۹ تا ۱۲',
          address: HARD.address,
          postalCode: '1234567890',
          city: 'Z'.repeat(40),
        },
      },
    });
    ids.orderId = co.ok() ? (await co.json()).id : null;

    // نظر بلند بدون فاصله روی محصول سخت‌گیرانه — نیازمند سفارش تحویل‌شده.
    // اجرای مجدد: اگر سفارش از قبل تحویل شده، گذارها دوباره زده نمی‌شوند (۴۰۰ می‌دهند).
    const st2 = await (await request.get('/api/state', { headers: buyer })).json();
    const delivered = (st2.myInvoices || []).some(
      (inv) =>
        (inv.status === 'delivered' || inv.status === 'handed') &&
        (inv.items || []).some((it) => it.productId === ids.hardProduct)
    );
    if (ids.orderId && !delivered) {
      await request.put(`/api/orders/${ids.orderId}/status`, { headers: seller, data: { status: 'confirmed' } });
      await request.put(`/api/orders/${ids.orderId}/status`, { headers: seller, data: { status: 'ready' } });
      await request.put(`/api/orders/${ids.orderId}/status`, { headers: seller, data: { status: 'delivered' } });
    }
    // اجرای مجدد: نظر خریدار اگر هست همان استفاده می‌شود (وگرنه 409)
    const already = await (await request.get(`/api/products/${ids.hardProduct}/reviews`, { headers: buyer })).json();
    const mine = already.items.find((i) => i.mine);
    if (mine) ids.reviewId = mine.id;
    else {
      const rev = await request.post(`/api/products/${ids.hardProduct}/reviews`, {
        headers: buyer,
        data: { rating: 5, comment: HARD.reviewText },
      });
      ids.reviewId = rev.ok() ? (await rev.json()).id : null;
    }
  });

  /* ─────────── سنجه‌های سرریز (سه شرط پذیرش) ─────────── */
  function measure() {
    const vw = window.innerWidth;
    const docW = document.documentElement.scrollWidth;

    const isSkippable = (el) => {
      if (!el || el.nodeType !== 1) return true;
      const cs = getComputedStyle(el);
      if (cs.position === 'absolute' || cs.position === 'fixed') return true;
      if (cs.display === 'none' || cs.visibility === 'hidden') return true;
      return false;
    };
    const rectOf = (el) => el.getBoundingClientRect();
    const visible = (r) => r.width > 0 && r.height > 0;

    // (ب) متنِ بیرون از کادرِ خودش، وقتی المان overflow:visible است
    const textOverflow = [];
    // (ج) فرزندِ بیرون از کادرِ والد (غیر absolute/fixed، بیرون از .table-wrap)
    const childOverflow = [];

    for (const el of document.querySelectorAll('body *')) {
      if (isSkippable(el)) continue;
      const r = rectOf(el);
      if (!visible(r)) continue;
      const cs = getComputedStyle(el);
      // transform (مثل translateX hover) کادر را جابه‌جا می‌کند؛ اندازهٔ چیدمانی
      // باید سنجیده شود نه کادرِ ترسیم‌شده — پس transform را نادیده می‌گیریم
      const transformed = cs.transform && cs.transform !== 'none';
      if (transformed) continue;

      /* ── (ب) متن vs کادر ──
         فقط المان‌هایی که متنِ مستقیم دارند (نه ظرفی که فرزند بلوکی/درون‌خطی‌اش
         کادر خودش را دارد). در غیر این صورت Range کل زیردرخت را می‌گیرد و
         فرزندِ بلوکیِ جای‌گرفته به‌اشتباه «سرریز متن» گزارش می‌شود. */
      const hasOwnText = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent.trim().length > 0
      );
      const range = document.createRange();
      if (hasOwnText) range.selectNodeContents(el);
      const rects = hasOwnText ? [...range.getClientRects()].filter((x) => x.width > 0 && x.height > 0) : [];
      if (rects.length) {
        const maxRight = Math.max(...rects.map((x) => x.right));
        const minLeft = Math.min(...rects.map((x) => x.left));
        const over = Math.max(maxRight - r.right, r.left - minLeft);
        // فقط اگر ظرف خودش کلیپ نمی‌کند و … هم متن را می‌برد، یعنی واقعاً بیرون زده.
        // تحمل ۲px برای گردکردن زیرپیکسلی مرورگر (۱px واقعی سرریز محسوب نمی‌شود).
        const clips = cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
        const ellipsis = cs.textOverflow === 'ellipsis' && cs.overflowX !== 'visible';
        if (over > 2 && !clips && !ellipsis) {
          textOverflow.push(
            `متن: ${el.tagName}.${String(el.className).split(' ')[0] || '-'} «${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 26)}» +${Math.round(over)}px`
          );
        }
      }

      /* ── (ج) فرزند vs والد ── */
      const parent = el.parentElement;
      if (!parent || parent === document.body || parent.tagName === 'BODY') continue;
      if (el.closest('.table-wrap')) continue; // جدول‌های اسکرول‌پذیر مستثنا
      // ستاره/نشانِ شمارنده عمداً روی لبهٔ دکمهٔ سبد می‌نشیند (طراحی، نه سرریز)
      if (el.id === 'cart-badge' || el.classList.contains('p-badge') || el.classList.contains('status-badge')) continue;
      if (parent.closest('.table-wrap')) continue;
      const pcs = getComputedStyle(parent);
      // اگر والد خودش کلیپ می‌کند، فرزندِ پهن‌تر «سرریزِ دیدنی» نیست
      if (pcs.overflowX !== 'visible' || pcs.overflowY !== 'visible') continue;
      const pr = rectOf(parent);
      if (!visible(pr)) continue;
      // التزام: کادرِ فرزند باید داخل کادرِ والد باشد (تحمل ۱px برای گردکردن)
      const outRight = r.right - pr.right;
      const outLeft = pr.left - r.left;
      const outBottom = r.bottom - pr.bottom;
      const outTop = pr.top - r.top;
      const worst = Math.max(outRight, outLeft, outBottom, outTop);
      if (worst > 1) {
        // استثنا: متنِ inline خودش کادر مستقل ندارد؛ فقط المان‌های جعبه‌ای
        if (getComputedStyle(el).display === 'inline') continue;
        childOverflow.push(
          `فرزند: ${el.tagName}.${String(el.className).split(' ')[0] || '-'} در ${parent.tagName}.${String(parent.className).split(' ')[0] || '-'} +${Math.round(worst)}px (${(el.textContent || '').trim().slice(0, 20)})`
        );
      }
    }

    return {
      vw,
      docW,
      scrollOver: docW - vw,
      textOverflow: [...new Set(textOverflow)].slice(0, 8),
      childOverflow: [...new Set(childOverflow)].slice(0, 8),
    };
  }

  /** بررسی کامل یک صفحه در عرض فعلی — سه شرط را با هم می‌سنجد. */
  async function checkPage(page, label) {
    const m = await page.evaluate(measure);
    expect(m.scrollOver, `[${label}] اسکرول افقی: scrollWidth=${m.docW} > innerWidth=${m.vw}`).toBeLessThanOrEqual(1);
    expect(m.textOverflow, `[${label}] متن بیرون از کادر`).toEqual([]);
    expect(m.childOverflow, `[${label}] فرزند بیرون از والد`).toEqual([]);
  }

  // ── گرید فروشگاه: دو ستون، نزدیک عرض صفحه، بدون اسکرول ──
  for (const w of [320, 390, 430, 431, 500, 560, 561, 640, 768]) {
    test(`گرید فروشگاه در عرض ${w}px: دو ستونه، نزدیک عرض صفحه، بدون اسکرول افقی`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto('/');
      await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();

      const m = await page.evaluate(() => {
        const grid = document.getElementById('shop-grid');
        const gr = grid.getBoundingClientRect();
        const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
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
      expect(m.cols, 'دقیقاً دو ستون').toBe(2);
      expect(m.cardW, 'عرض کارت معقول').toBeGreaterThanOrEqual(130);
      expect(m.gridW, 'گرید نزدیک عرض صفحه').toBeGreaterThanOrEqual(m.innerW - 60);
      expect(m.scrollW, 'بدون اسکرول افقی').toBeLessThanOrEqual(m.innerW + 1);
      expect(m.addInPage, 'دکمهٔ افزودن کامل داخل صفحه').toBeTruthy();
    });
  }

  /* ─── پیمایش کامل همهٔ صفحه‌ها با دادهٔ سخت‌گیرانه در ۴ عرض ─── */
  for (const w of [320, 390, 768, 1280]) {
    test(`سرریز (متن/فرزند/صفحه) در عرض ${w}px: همهٔ صفحه‌ها`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto('/');
      await expect(page.locator('#shop-grid .product-card').first()).toBeVisible();

      // ۱) فروشگاه + بخش تخفیف + فوتر + مودال ورود (به‌عنوان مهمان)
      await checkPage(page, 'فروشگاه');
      await page.locator('.site-footer').scrollIntoViewIfNeeded();
      await checkPage(page, 'فروشگاه + فوتر');
      await page.click('#auth-open');
      await expect(page.locator('#auth-backdrop')).toBeVisible();
      await checkPage(page, 'مودال ورود');
      await page.click('#auth-close');

      // ۲) جستجو
      await page.goto('/#/search?q=X');
      await expect(page.locator('#view-search')).toBeVisible();
      await page.waitForTimeout(150);
      await checkPage(page, 'جستجو');

      // ۳) صفحهٔ محصول سخت‌گیرانه (نام ۶۰ کاراکتری + توضیح ۵۰۰ کاراکتری + نظر بلند)
      await page.goto(`/#/product/${ids.hardProduct}`);
      await expect(page.locator('#product-page h2')).toBeVisible();
      await expect(page.locator('#reviews-block .rv-card').first()).toBeVisible();
      await checkPage(page, 'صفحهٔ محصول');

      // ۴) ورود خریدار → سبد → تسویه
      await login(page, 'buyer');
      await page.goto(`/#/product/${ids.hardProduct}`);
      await expect(page.locator('#product-page h2')).toBeVisible();
      await page.click('[data-action="add-qty"]');
      await expect(page.locator('#cart-badge')).not.toHaveText('۰');
      await page.click('#cart-fab');
      await expect(page.locator('#cart-items .cart-item').first()).toBeVisible();
      await checkPage(page, 'سبد');
      await page.click('#checkout');
      await expect(page.locator('#view-checkout')).toBeVisible();
      // آدرس ۲۰۰ کاراکتری را در فرم بگذار تا فیلد هم سنجیده شود
      await page.fill('#co-address', HARD.address);
      await page.check('input[name="delivery"][value="post"]');
      await checkPage(page, 'تسویه‌حساب');

      // ۵) سفارش‌های من (سفارش با نام مشتری/آدرس بلند از beforeAll)
      await page.click('#nav-orders');
      await expect(page.locator('#view-orders')).toBeVisible();
      await expect(page.locator('#orders-list .inv-card').first()).toBeVisible();
      await checkPage(page, 'سفارش‌های من');

      // ۶) پنل فروشنده: همهٔ تب‌ها
      await page.click('#logout-btn');
      await expect(page.locator('#logout-btn')).toBeHidden();
      await login(page, 'seller');
      await page.click('#nav-seller');
      await expect(page.locator('#view-seller')).toBeVisible();
      for (const tab of ['products', 'categories', 'new-invoice', 'invoices', 'orders', 'stats', 'low-stock']) {
        const btn = page.locator(`.sub-btn[data-page="${tab}"]`);
        if (!(await btn.count())) continue; // تب‌های اختیاری راندهای بعد
        await btn.click();
        await expect(page.locator(`#page-${tab}`)).toBeVisible();
        await checkPage(page, 'تب فروشنده: ' + tab);
      }

      // ۷) مودال ویرایش محصول (با فیلد تخفیف و پیش‌نمایش قیمت)
      await page.click('.sub-btn[data-page="products"]');
      const editBtn = page.locator('#products-table [data-action="edit-product"]').first();
      if (await editBtn.count()) {
        await editBtn.click();
        await expect(page.locator('#modal-backdrop')).toBeVisible();
        await checkPage(page, 'مودال ویرایش محصول');
        await page.click('#modal-cancel');
      }
    });
  }
}
