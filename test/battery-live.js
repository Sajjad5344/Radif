/* باتری تست زنده رادیف — تمام بررسی‌ها روی سرور اجرا (http://localhost:3000)
   قراردادها: checkout = { items:[{id,quantity}], customer, checkout:{name,phone,delivery,...} }
   سفارش‌های خریدار: state.myInvoices (بدون cost/profit) — فروشنده: state.invoices */
// فقط با LIVE_TEST=1 اجرا می‌شود — `npm test` (node --test) این فایل را بی‌اثر می‌یابد
// اجرای دستی: LIVE_TEST=1 node test/battery-live.js  (نیازمند سرور زنده روی :3000)
if (process.env.LIVE_TEST === '1') {
let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + (extra ? ' — ' + extra : '')); }
};
const B = 'http://localhost:3000';
const post = (url, body, tok) => fetch(B + url, { method: 'POST',
  headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) },
  body: JSON.stringify(body) });
let token, sellerToken, state, pid, cat, reviewId, orderId;

(async () => {
  try {
    // --- صفحات و هدرها ---
    ok('HTML home 200', (await fetch(B + '/')).status === 200);
    const csp = (await fetch(B + '/api/state')).headers.get('content-security-policy') || '';
    ok('CSP حاضر', csp.length > 0);
    ok("CSP script-src-attr 'none'", csp.includes("script-src-attr 'none'") && !csp.includes("script-src-attr 'unsafe-inline'"));
    ok('CSP بدون unsafe-inline روی script-src', !/script-src[^;]*unsafe-inline/.test(csp));
    ok('style.css 200', (await fetch(B + '/style.css')).status === 200);
    const js = await (await fetch(B + '/app.js')).text();
    ok('app.js بدون هندلر inline', !/\son(click|change|submit|input)=/.test(js));
    const html = await (await fetch(B + '/')).text();
    ok('HTML بدون هندلر inline', !/\son(click|change|submit|input)=/.test(html));
    ok('theme-boot.js بارگذاری می‌شود', (await fetch(B + '/theme-boot.js')).status === 200);
    ok('data-action در HTML', html.includes('data-action="go"'));

    // --- رگرسیون ۴۰۴ ---
    ok('/img ناموجود → 404', (await fetch(B + '/img/does-not-exist.png')).status === 404);
    ok('/fonts ناموجود → 404', (await fetch(B + '/fonts/nope.woff2')).status === 404);
    ok('/api ناموجود → 404', (await fetch(B + '/api/nope')).status === 404);

    // --- state و فونت‌ها ---
    state = await (await fetch(B + '/api/state')).json();
    ok('state محصولات 10', state.products.length === 10, 'got ' + state.products.length);
    ok('فروشنده در state', state.sellers.length === 1);
    const wImg = state.products.find(p => p.image);
    ok('تصویر محصول 200', (await fetch(B + wImg.image)).status === 200);
    const css = await (await fetch(B + '/style.css')).text();
    const fonts = [...css.matchAll(/url\((\/fonts\/[^)]+)\)/g)].map(m => m[1]);
    ok('url فونت در CSS ≥ 1', fonts.length >= 1, 'count=' + fonts.length);
    ok('فونت woff2 200', (await fetch(B + fonts[0])).status === 200);
    ok('بدون نشت هزینه در state خریدار', !JSON.stringify(state.products).includes('purchasePrice'));

    // --- اعتبارسنجی‌ها ---
    sellerToken = (await (await post('/api/auth/login', { username: 'seller', password: '1234' })).json()).token;
    ok('ورود فروشنده', !!sellerToken);
    const badP = await post('/api/products', { name: 'x', purchasePrice: 10, price: 5, quantity: 1, categoryId: 'c1' }, sellerToken);
    ok('قیمت خرید > فروش رد می‌شود', badP.status === 400);
    const noCat = await post('/api/products', { name: 'xx', purchasePrice: 1, price: 5, quantity: 1 }, sellerToken);
    ok('بدون دسته رد می‌شود', noCat.status === 400);

    // --- خریدار ---
    token = (await (await post('/api/auth/login', { username: 'buyer', password: '1234' })).json()).token;
    ok('ورود خریدار', !!token);
    const me = await (await fetch(B + '/api/auth/me', { headers: { authorization: 'Bearer ' + token } })).json();
    ok('me نقش خریدار', me.role === 'buyer');
    ok('me بدون هزینه', !('cost' in me) && !('profit' in me) && !('purchasePrice' in me));
    const dup = await post('/api/auth/register', { username: 'Buyer', password: '1234' });
    ok('نام کاربری تکراری رد می‌شود', dup.status === 400);
    const noRole = await post('/api/auth/register', { username: 'hacker', password: 'x', role: 'seller' });
    ok('ثبت‌نام فروشنده رد می‌شود', noRole.status === 400);

    // --- آپلود جعلی ---
    const statBefore = await (await fetch(B + '/api/stats', { headers: { authorization: 'Bearer ' + sellerToken } })).json();
    const fakeB64 = 'data:image/png;base64,' + Buffer.from('this is plain text pretending to be a png image!!').toString('base64');
    const fakeRes = await post('/api/products', { name: 'کالای جعلی', categoryId: state.categories[0].id,
      purchasePrice: 100, price: 200, quantity: 1, image: fakeB64 }, sellerToken);
    ok('آپلود متن به‌عنوان png رد می‌شود', fakeRes.status === 400);

    // --- محصول تستی ---
    cat = state.categories[0].id;
    const pr = await post('/api/products', { name: 'کالای تست راند۱۲', categoryId: cat,
      purchasePrice: 100000, price: 200000, quantity: 2 }, sellerToken);
    ok('ساخت محصول فروشنده', pr.status === 201);
    pid = (await pr.json()).id;

    // --- تسویه (ساختار واقعی client) ---
    const co = await post('/api/orders/checkout', {
      items: [{ id: pid, quantity: 2 }],
      customer: 'کاربر زنده',
      checkout: { name: 'کاربر زنده', phone: '09121234567', address: '', postalCode: '', note: '',
        delivery: 'pickup', deliveryTime: 'صبح ۹ تا ۱۲' },
    }, token);
    if (co.status !== 201) console.log('   checkout response:', co.status, JSON.stringify(await co.json()));
    ok('تسویه حضوری بدون نشانی', co.status === 201);
    const order = await co.json();
    orderId = order.id;
    ok('قیمت سفارش 400000', order.total === 400000, 'total=' + order.total);
    const st1 = await (await fetch(B + '/api/state', { headers: { authorization: 'Bearer ' + token } })).json();
    const sellerState = await (await fetch(B + '/api/state', { headers: { authorization: 'Bearer ' + sellerToken } })).json();
    ok('موجودی صفر شد (دید فروشنده)', sellerState.products.find(p => p.id === pid).quantity === 0);
    ok('خریدار lowStockQty برای صفر → null', st1.products.find(p => p.id === pid).lowStockQty === null);
    const mine = st1.myInvoices;
    ok('سفارش در «سفارش‌های من»', mine.some(o => o.id === order.id));
    const myInv = mine.find(o => o.id === order.id);
    ok('فاکتور خریدار بدون cost/profit', myInv && !('cost' in myInv) && !('profit' in myInv) && !('purchasePrice' in myInv));

    // --- وضعیت‌ها ---
    const setStatus = async (to) => (await fetch(B + `/api/orders/${order.id}/status`,
      { method: 'PUT', headers: { authorization: 'Bearer ' + sellerToken, 'content-type': 'application/json' },
        body: JSON.stringify({ status: to }) })).status;
    ok('در انتظار تأیید → تأیید شد', await setStatus('confirmed') === 200);
    ok('تأیید شد → آماده ارسال', await setStatus('ready') === 200);
    ok('سفارش پیک: در حال ارسال رد می‌شود', await setStatus('shipping') === 400);
    ok('آماده ارسال → تحویل پیک شده (پیک)', await setStatus('delivered') === 200);
    ok('نقض جهت رد می‌شود', await setStatus('shipping') === 400);
    ok('تحویل پیک شده پایان است', await setStatus('cancelled') === 400);

    // --- نظر پس از تحویل: خریدار تأییدشده + قوانین ضدسوءاستفاده ---
    const rv = await post(`/api/products/${pid}/reviews`, { rating: 5,
      comment: '<img src=x onerror="window.__pwned=1">تست' }, token);
    ok('نظر پس از تحویل ثبت می‌شود', rv.status === 201, JSON.stringify(rv.data));
    const rvData = await rv.json();
    ok('verified=true پس از تحویل', rvData.verified === true);
    reviewId = rvData.id;
    const rvlist = await (await fetch(B + `/api/products/${pid}/reviews`)).json();
    ok('comment در API خام', rvlist.items.some(i => i.comment.includes('onerror')));
    const rv2 = await post(`/api/products/${pid}/reviews`, { rating: 1, comment: 'نظر دوم' }, token);
    ok('نظر دوم همان کاربر → 409', rv2.status === 409, JSON.stringify(rv2.data));
    const rvS = await post(`/api/products/${pid}/reviews`, { rating: 5, comment: 'خودم' }, sellerToken);
    ok('فروشنده روی محصول خودش → 403', rvS.status === 403, JSON.stringify(rvS.data));
    const reactOwn = await post(`/api/reviews/${reviewId}/react`, { value: 1 }, token);
    ok('واکنش روی نظر خود → 403', reactOwn.status === 403, JSON.stringify(reactOwn.data));

    // --- شارژ موجودی + سفارش دوم (پست) ---
    const stNow = st1.products.find(p => p.id === pid);
    const restock = await fetch(B + '/api/products/' + pid, { method: 'PUT',
      headers: { authorization: 'Bearer ' + sellerToken, 'content-type': 'application/json' },
      body: JSON.stringify({ name: stNow.name, categoryId: stNow.categoryId, purchasePrice: 100000,
        price: 200000, quantity: 1, image: null, description: '' }) });
    ok('فروشنده شارژ موجودی', restock.status === 200);
    const co2 = await post('/api/orders/checkout', {
      items: [{ id: pid, quantity: 1 }],
      customer: 'کاربر زنده',
      checkout: { name: 'کاربر زنده', phone: '09121234567', address: 'خیابان آزادی، پلاک ۲',
        postalCode: '1234567890', note: '', delivery: 'post', deliveryTime: 'صبح ۹ تا ۱۲' },
    }, token);
    ok('سفارش دوم با پست ثبت شد', co2.status === 201, co2.status + '');
    const o2 = await co2.json();
    const otherTok = (await (await post('/api/auth/register', { username: 'kharidar2', password: '12345' })).json()).token;
    const delOther = await fetch(B + '/api/orders/' + o2.id + '/cancel', { method: 'POST',
      headers: { authorization: 'Bearer ' + otherTok, 'content-type': 'application/json' }, body: '{}' });
    ok('لغو غیرمالک → 403', delOther.status === 403, delOther.status + '');
    const del = await fetch(B + '/api/orders/' + o2.id + '/cancel', { method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: '{}' });
    ok('لغو خود خریدار', del.status === 200, del.status + '');
    const st2 = await (await fetch(B + '/api/state', { headers: { authorization: 'Bearer ' + token } })).json();
    ok('موجودی 1 پس از لغو', st2.products.find(p => p.id === pid).quantity === 1 ||
      st2.products.find(p => p.id === pid).lowStockQty === 1);
    const del2 = await fetch(B + '/api/orders/' + order.id + '/cancel', { method: 'POST',
      headers: { authorization: 'Bearer ' + sellerToken, 'content-type': 'application/json' }, body: '{}' });
    ok('سفارش تحویل‌شده قابل لغو نیست (400)', del2.status === 400, del2.status + '');

    // --- بازتاب سود ---
    const statRes = await fetch(B + '/api/stats', { headers: { authorization: 'Bearer ' + sellerToken } });
    const stat = await statRes.json();
    ok('آمار فروشنده200', statRes.status === 200);
    ok('سود فروشنده > 0', stat.totalProfit > 0, JSON.stringify(stat).slice(0, 200));
    ok('Δ فروش کالا = 400000 پس از تحویل', stat.goodsSales - statBefore.goodsSales === 400000,
      'delta=' + (stat.goodsSales - statBefore.goodsSales));
    ok('totalSales = کالا + ارسال', stat.totalSales === stat.goodsSales + stat.deliveryIncome,
      'total=' + stat.totalSales + ' goods=' + stat.goodsSales + ' delivery=' + stat.deliveryIncome);
    ok('خریدار بدون توکن اطلاعات نمی‌بیند', (await fetch(B + '/api/stats')).status === 401);

    // --- پاک‌سازی ---
    ok('حذف نظر خود', (await fetch(B + '/api/reviews/' + reviewId,
      { method: 'DELETE', headers: { authorization: 'Bearer ' + token } })).status === 200);
    ok('حذف محصول تستی', (await fetch(B + '/api/products/' + pid,
      { method: 'DELETE', headers: { authorization: 'Bearer ' + sellerToken } })).status === 200);

    console.log('\nنتیجه: ' + pass + '/' + (pass + fail) + (fail ? ' — ' + fail + ' خطا' : ' — همه سبز'));
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('EXCEPTION:', e);
    process.exit(1);
  }
})();
}
