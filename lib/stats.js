/* آمار فروش: قرارداد کامل برای پنل فروشنده — کارت‌ها، ۴ رتبه‌بندی، فروش روزانه، کم‌موجودی */

function computeStats(db) {
  const threshold = Number.isInteger(db.settings && db.settings.lowStockThreshold) ? db.settings.lowStockThreshold : 5;

  // جمع‌های فاکتور — تفکیک‌شده تا همهٔ اعداد با هم بخوانند:
  // totalSales(دریافتی کل) = goodsSales(فروش کالا) + deliveryIncome(ارسال)
  // totalProfit = goodsSales − totalCost   پس  totalSales = totalCost + totalProfit + deliveryIncome
  let totalSales = 0;
  let goodsSales = 0;
  let deliveryIncome = 0;
  let totalCost = 0;
  let totalProfit = 0;
  let itemsSold = 0;
  const soldByProduct = new Map();
  for (const inv of db.invoices) {
    if (inv.status === 'cancelled') continue;
    const fee = inv.deliveryFee != null ? inv.deliveryFee : inv.shipping ? inv.shipping.deliveryFee || 0 : 0;
    totalSales += inv.total;
    goodsSales += inv.goodsTotal != null ? inv.goodsTotal : inv.total - fee;
    deliveryIncome += fee;
    totalCost += inv.cost;
    totalProfit += inv.profit;
    for (const it of inv.items) {
      itemsSold += it.quantity;
      const cur = soldByProduct.get(it.productId) || { qty: 0, revenue: 0, profit: 0 };
      cur.qty += it.quantity;
      cur.revenue += it.total;
      cur.profit += it.total - it.cost;
      soldByProduct.set(it.productId, cur);
    }
  }

  let inventoryValue = 0;
  const lowStockList = [];
  // دسته‌ها برای نام‌گذاری ردیف‌های کم‌موجودی (فقط برای فروشنده ساخته می‌شود)
  const catName = (id) => (db.categories || []).find((c) => c.id === id)?.name || '';
  for (const p of db.products) {
    inventoryValue += p.purchasePrice * p.quantity;
    if (p.quantity <= threshold) {
      lowStockList.push({
        id: p.id,
        name: p.name,
        image: p.image || null,
        categoryId: p.categoryId || null,
        category: catName(p.categoryId),
        quantity: p.quantity,
        purchasePrice: p.purchasePrice,
        price: p.price,
        discountPercent: p.discountPercent || 0,
      });
    }
  }
  // مرتب از کمترین موجودی به بیشترین (پایدار: نام به‌عنوان مرتب‌ساز دوم)
  lowStockList.sort((a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name, 'fa'));

  const rows = db.products
    .filter((p) => soldByProduct.has(p.id))
    .map((p) => {
      const s = soldByProduct.get(p.id);
      return { id: p.id, name: p.name, image: p.image, qty: s.qty, revenue: s.revenue, profit: s.profit };
    });

  const byQtyDesc = [...rows].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
  const byProfitDesc = [...rows].sort((a, b) => b.profit - a.profit || b.revenue - a.revenue);

  return {
    totalSales,
    goodsSales,
    deliveryIncome,
    totalCost,
    totalProfit,
    invoiceCount: db.invoices.filter((i) => i.status !== 'cancelled').length,
    itemsSold,
    inventoryValue,
    productCount: db.products.length,
    lowStock: lowStockList.length,
    lowStockThreshold: threshold,
    lowStockList,
    rankings: {
      mostSales: byQtyDesc,
      leastSales: [...byQtyDesc].reverse(),
      mostProfit: byProfitDesc,
      leastProfit: [...byProfitDesc].reverse(),
    },
  };
}

// فروش روزانه برای نمودار (N روز اخیر)
function dailySales(db, days = 14) {
  const out = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    let total = 0;
    let orders = 0;
    let profit = 0;
    for (const inv of db.invoices) {
      if (inv.status === 'cancelled') continue;
      if (inv.date.slice(0, 10) !== key) continue;
      orders++;
      total += inv.total;
      profit += inv.profit;
    }
    out.push({ date: key, label: `${d.getDate()}/${d.getMonth() + 1}`, total, orders, profit });
  }
  return out;
}

module.exports = { computeStats, dailySales };
