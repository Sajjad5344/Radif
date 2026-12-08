/* تست محاسبات آمار، فاکتور و فروش روزانه */
const { test } = require('node:test');
const assert = require('node:assert');
const { computeStats, dailySales, lowStock } = require('../lib/stats');

const db = {
  settings: { lowStockThreshold: 5 },
  products: [
    { id: 'p1', name: 'الف', quantity: 3, purchasePrice: 1000, image: null },
    { id: 'p2', name: 'ب', quantity: 20, purchasePrice: 2000, image: null },
  ],
  invoices: [
    {
      id: 3, type: 'buyer', date: new Date().toISOString(), status: 'cancelled',
      items: [{ productId: 'p2', quantity: 5, total: 500000, cost: 250000 }],
      total: 500000, cost: 250000, profit: 250000,
    },
    {
      id: 1, type: 'buyer', date: new Date().toISOString(), status: undefined,
      items: [{ productId: 'p1', quantity: 2, total: 200000, cost: 120000 }],
      total: 200000 + 89000, // جمع کل شامل حمل
      goodsTotal: 200000,
      deliveryFee: 89000,
      cost: 120000,
      profit: 200000 - 120000, // سود فقط از کالا — ارسال جزو سود نیست
    },
    {
      id: 2, type: 'seller', date: new Date().toISOString(), status: undefined,
      items: [{ productId: 'p2', quantity: 1, total: 50000, cost: 30000 }],
      total: 50000, cost: 30000, profit: 20000,
    },
  ],
};

test('آمار سراسری: جمع درآمد/سود شامل حمل است', () => {
  const s = computeStats(db);
  assert.equal(s.productCount, 2);
  assert.equal(s.invoiceCount, 2); // فاکتور لغو‌شده (id=3) خارج است
  assert.equal(s.itemsSold, 3);
  assert.equal(s.totalSales, 289000 + 50000); // لغو‌شده حساب نمی‌شود
  assert.equal(s.totalCost, 150000);
  assert.equal(s.totalProfit, (200000 - 120000) + 20000); // سود کالایی، بدون ارسال
  // تطبیق کامل: دریافتی کل = بهای تمام‌شده + سود + درآمد ارسال
  assert.equal(s.goodsSales, 200000 + 50000);
  assert.equal(s.deliveryIncome, 89000);
  assert.equal(s.totalSales, s.totalCost + s.totalProfit + s.deliveryIncome);
  assert.equal(s.itemsSold, 3); // آیتم‌های فاکتور لغو‌شده شمرده نمی‌شود
  assert.equal(s.inventoryValue, 3 * 1000 + 20 * 2000); // بهای خرید موجودی
});

test('رتبه‌بندی‌ها', () => {
  const s = computeStats(db);
  assert.equal(s.rankings.mostSales[0].id, 'p1'); // ۲ فروش
  assert.equal(s.rankings.mostSales[0].qty, 2);
  assert.equal(s.rankings.leastSales[s.rankings.leastSales.length - 1].id, 'p1');
  assert.equal(s.rankings.mostProfit[0].id, 'p1');
  assert.equal(s.rankings.mostProfit[0].profit, 80000); // ۲۰۰٬۰۰۰ − ۱۲۰٬۰۰۰
  assert.equal(s.rankings.leastProfit[0].id, 'p2'); // سود کمتر اول
});

test('فروش روزانه: امروز با مبالغ', () => {
  const days = dailySales(db, 7);
  assert.equal(days.length, 7);
  const today = days[days.length - 1];
  assert.equal(today.orders, 2);
  assert.equal(today.total, 339000);
});

test('هشدار کم‌موجودی با آستانه', () => {
  const r = computeStats(db);
  assert.equal(r.lowStockThreshold, 5);
  assert.equal(r.lowStock, 1); // p1 با موجودی ۳ ≤ ۵
  assert.deepEqual(r.lowStockList.map((x) => x.id), ['p1']);
});
