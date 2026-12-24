/*
 * Dashboard v2 (analytics dashboard). Requires a session (see ../../shared/js/wethaq.js).
 *
 * Everything on this page is computed from the SAMPLE data below (a trading company that sells
 * auto parts, Jul-Dec 2025). It is not wired to the backend yet. The sample is built from a small
 * set of monthly totals so the default view (Jul-Dec, all segments) always reconciles:
 *   sales 2,845,000 · purchases 1,620,000 · expenses 1,950,000 · net profit 895,000
 * Replace the DATA section with reporting endpoints when they exist; the render code only reads
 * the object returned by computeMetrics().
 *
 * The accounting rules this page will need (COGS at sale time, document vs payment status,
 * company currency) are in docs/accounting-data-model.md.
 */
(function () {
  "use strict";

  var W = window.Wethaq;
  var LOGIN_URL = "../login/login.html";

  /* ---------- Require a session ---------- */
  var session = W.session.get();
  if (!session || !session.access) {
    window.location.replace(LOGIN_URL);
    return;
  }

  /* ---------- Company settings (DEMO VALUE) ----------
     The real currency must come from the company's saved settings in the backend
     (company_settings.base_currency_code in docs/accounting-data-model.md). Do not assume a default. */
  var COMPANY_SETTINGS = { currencyCode: "SAR" };

  /* ====================================================================
     DATA (sample)
     ==================================================================== */
  var MONTH_KEYS = ["m.jul", "m.aug", "m.sep", "m.oct", "m.nov", "m.dec"];
  var PARTIAL_MONTH = 5; // December is still running
  var PARTIAL_DAY = 14;
  var YEAR = 2025;

  var SEGMENTS = [
    { id: "oils", key: "seg.oils" },
    { id: "filters", key: "seg.filters" },
    { id: "mech", key: "seg.mech" },
    { id: "elec", key: "seg.elec" },
  ];
  var SEG_INDEX = { oils: 0, filters: 1, mech: 2, elec: 3 };

  var BRANCHES = [
    { id: "all", key: "branch.all" },
    { id: "riyadh", key: "branch.riyadh" },
    { id: "jeddah", key: "branch.jeddah" },
    { id: "dammam", key: "branch.dammam" },
  ];
  var BRANCH_IDS = ["riyadh", "jeddah", "dammam"];

  var SALES_TOTAL = [430000, 465000, 520000, 560000, 585000, 285000];
  var PURCH_TOTAL = [255000, 270000, 290000, 310000, 330000, 165000];
  var OPEX_TOTAL = [52000, 54000, 55000, 56000, 58000, 55000];
  var PAY_TOTAL = [8000, 14500, 25000, 38000, 62000, 91000];

  // percentage split between segments [oils, filters, mech, elec]
  var SALES_SHARE = [
    [32, 19, 37, 12],
    [29, 19, 35, 17],
    [28, 20, 34, 18],
    [31, 19, 32, 18],
    [30, 21, 31, 18],
    [32, 20, 30, 18],
  ];
  var PURCH_SHARE = [
    [22, 13, 37, 28], // July: big battery stock-up, a loss month for that segment
    [28, 17, 38, 17],
    [29, 17, 36, 18],
    [30, 18, 34, 18],
    [31, 19, 33, 17],
    [31, 19, 32, 18],
  ];

  /** Split `total` by percentage shares, rounding to 50 and giving the remainder to the last bucket. */
  function allocate(total, shares) {
    var out = [];
    var used = 0;
    shares.forEach(function (sh, i) {
      if (i === shares.length - 1) {
        out.push(total - used);
      } else {
        var v = Math.round((total * sh) / 100 / 50) * 50;
        out.push(v);
        used += v;
      }
    });
    return out;
  }

  var SALES = SALES_TOTAL.map(function (t, m) { return allocate(t, SALES_SHARE[m]); });
  var PURCH = PURCH_TOTAL.map(function (t, m) { return allocate(t, PURCH_SHARE[m]); });
  var OPEX = OPEX_TOTAL.map(function (t, m) { return allocate(t, SALES_SHARE[m]); });
  var PAY = PAY_TOTAL.map(function (t, m) { return allocate(t, PURCH_SHARE[m]); });

  // growth of this year vs the same period last year (deterministic, varied)
  function gSales(m, s) { return (6 + ((m * 7 + s * 5) % 9)) / 100; }
  function gPurch(m, s) { return (3 + ((m * 5 + s * 3) % 7)) / 100; }
  function gOpex() { return 0.04; }
  function gRecv(m, s) { return (3 + ((m * 3 + s * 2) % 7)) / 100; }
  function gPay(m, s) { return -(4 + ((m * 2 + s * 3) % 8)) / 100; }
  function prior(cur, g) { return Math.round(cur / (1 + g)); }

  /* customers: customer and supplier names are sample data (Arabic only) */
  var TOP_CUSTOMERS = [
    { id: "c1", name: "شركة الأفق للنقل البري" },
    { id: "c2", name: "مؤسسة النخبة للسيارات" },
    { id: "c3", name: "ورشة الريان الفنية" },
    { id: "c4", name: "شركة بوابة الخليج للتجارة" },
    { id: "c5", name: "مجموعة الصقر للمقاولات" },
  ];
  var OTHER_CUSTOMER_COUNT = 31;
  var OTHER_NAMES = [
    "مركز السرعة لصيانة السيارات", "مؤسسة المسار للنقل", "ورشة الأمانة للسيارات",
    "شركة الوسام للتجهيزات", "مؤسسة الندى للتجارة", "مركز الفارس للخدمة",
    "شركة رواد الطريق", "ورشة التميز الحديثة", "مؤسسة الجسر للمقاولات", "شركة المدار لقطع الغيار",
  ];
  var SUPPLIERS = [
    "مورد الخليج لقطع الغيار", "مؤسسة الأفق للمقاولات", "شركة الزيوت الوطنية",
    "مصنع الشرق للفلاتر", "مستودع الصحراء للتوريد", "مؤسسة البطاريات الحديثة",
  ];

  // outstanding balance by month the invoices were issued (Jul -> Dec)
  var CUST_BAL = {
    c1: [0, 8000, 12000, 18000, 30000, 30000], // 98,000
    c2: [0, 0, 10500, 16000, 28000, 28000], // 82,500
    c3: [5000, 6000, 8000, 12000, 15000, 15000], // 61,000
    c4: [0, 4500, 7000, 10000, 14000, 12000], // 47,500
    c5: [3000, 4000, 6000, 8000, 9000, 6000], // 36,000
    others: [6000, 9000, 12000, 16000, 24000, 23000], // 90,000
  };
  var CUST_KEYS = ["c1", "c2", "c3", "c4", "c5", "others"];
  var CUST_CELL = {};
  CUST_KEYS.forEach(function (k) {
    CUST_CELL[k] = CUST_BAL[k].map(function (v, m) { return allocate(v, SALES_SHARE[m]); });
  });
  var RECV = SALES_TOTAL.map(function (_, m) {
    return [0, 1, 2, 3].map(function (s) {
      return CUST_KEYS.reduce(function (a, k) { return a + CUST_CELL[k][m][s]; }, 0);
    });
  });

  /* inventory */
  var INVENTORY_BY_SEGMENT = { oils: 22, filters: 19, mech: 31, elec: 14 };
  // low-stock items, most critical first (qty / minimum)
  var LOW_STOCK = [
    { key: "stock.oil5w30", seg: "oils", qty: 6, min: 40, unit: "unit.can" },
    { key: "stock.airFilter", seg: "filters", qty: 9, min: 30, unit: "unit.piece" },
    { key: "stock.coolant", seg: "oils", qty: 8, min: 24, unit: "unit.pack" },
    { key: "stock.oilFilter", seg: "filters", qty: 14, min: 36, unit: "unit.piece" },
    { key: "stock.brakeFluid", seg: "oils", qty: 11, min: 24, unit: "unit.pack" },
    { key: "stock.brakePads", seg: "mech", qty: 12, min: 25, unit: "unit.set" },
    { key: "stock.battery", seg: "elec", qty: 7, min: 14, unit: "unit.piece" },
  ];

  /* invoices */
  var DAYS_IN_MONTH = [31, 31, 30, 31, 30, PARTIAL_DAY];
  var CUM_DAYS = [0, 31, 62, 92, 123, 153];
  var TODAY_ORD = CUM_DAYS[PARTIAL_MONTH] + PARTIAL_DAY - 1;

  function mulberry(seed) {
    var a = seed;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildSales() {
    var rand = mulberry(20251214);
    var pool = TOP_CUSTOMERS.map(function (c, i) { return { name: c.name, w: [3, 2.5, 2, 1.5, 1.2][i] }; })
      .concat(OTHER_NAMES.map(function (n) { return { name: n, w: 0.6 }; }));
    var totalW = pool.reduce(function (a, p) { return a + p.w; }, 0);
    function pick() {
      var x = rand() * totalW;
      for (var i = 0; i < pool.length; i++) {
        x -= pool[i].w;
        if (x <= 0) return pool[i].name;
      }
      return pool[0].name;
    }
    var raw = [];
    for (var m = 0; m < 6; m++) {
      for (var s = 0; s < 4; s++) {
        var total = SALES[m][s];
        var n = 4 + Math.floor(rand() * 4) + (total > 150000 ? 1 : 0);
        var weights = [];
        for (var k = 0; k < n; k++) weights.push(0.55 + rand());
        var sw = weights.reduce(function (a, b) { return a + b; }, 0);
        var used = 0;
        for (var i = 0; i < n; i++) {
          var amount = i === n - 1 ? total - used : Math.round((total * weights[i]) / sw / 25) * 25;
          used += amount;
          var day = 1 + Math.floor(rand() * DAYS_IN_MONTH[m]);
          var ord = CUM_DAYS[m] + day - 1;
          var age = TODAY_ORD - ord;
          var pPaid = age > 75 ? 0.96 : age > 45 ? 0.86 : age > 20 ? 0.62 : 0.28;
          var status = rand() < pPaid ? "paid" : age > 30 ? "overdue" : "due";
          raw.push({ kind: "sale", month: m, day: day, ord: ord, customer: pick(), seg: SEGMENTS[s].id, amount: amount, status: status });
        }
      }
    }
    raw.sort(function (a, b) { return a.ord - b.ord; });
    return raw.map(function (r, i) { r.no = "INV-" + (10241 + i); return r; });
  }

  function buildPurchases() {
    var rand = mulberry(20251215);
    var raw = [];
    for (var m = 0; m < 6; m++) {
      for (var s = 0; s < 4; s++) {
        var total = PURCH[m][s];
        var n = 2 + Math.floor(rand() * 3);
        var weights = [];
        for (var k = 0; k < n; k++) weights.push(0.55 + rand());
        var sw = weights.reduce(function (a, b) { return a + b; }, 0);
        var used = 0;
        for (var i = 0; i < n; i++) {
          var amount = i === n - 1 ? total - used : Math.round((total * weights[i]) / sw / 25) * 25;
          used += amount;
          var day = 1 + Math.floor(rand() * DAYS_IN_MONTH[m]);
          var ord = CUM_DAYS[m] + day - 1;
          var age = TODAY_ORD - ord;
          var pPaid = age > 45 ? 0.9 : age > 20 ? 0.6 : 0.3;
          var status = rand() < pPaid ? "paid" : age > 30 ? "overdue" : "due";
          raw.push({
            kind: "purchase", month: m, day: day, ord: ord,
            customer: SUPPLIERS[Math.floor(rand() * SUPPLIERS.length)],
            seg: SEGMENTS[s].id, amount: amount, status: status,
          });
        }
      }
    }
    raw.sort(function (a, b) { return a.ord - b.ord; });
    return raw.map(function (r, i) { r.no = "PUR-" + (1101 + i); return r; });
  }

  var DRAFTS = [
    { no: "DRF-0034", kind: "sale", month: 5, day: 12, customer: "شركة الأفق للنقل البري", seg: "oils", amount: 42300, status: "draft", ord: 164 },
    { no: "DRF-0033", kind: "sale", month: 5, day: 10, customer: "ورشة الريان الفنية", seg: "filters", amount: 18750, status: "draft", ord: 162 },
    { no: "DRF-0032", kind: "sale", month: 5, day: 8, customer: "مؤسسة النخبة للسيارات", seg: "mech", amount: 67200, status: "draft", ord: 160 },
    { no: "DRF-0031", kind: "sale", month: 4, day: 29, customer: "مجموعة الصقر للمقاولات", seg: "elec", amount: 24900, status: "draft", ord: 149 },
  ];

  /** Sample data has no branch field, so each transaction gets a stable branch from its number. */
  function branchOf(no) {
    var sum = 0;
    for (var i = 0; i < no.length; i++) sum += no.charCodeAt(i);
    return BRANCH_IDS[sum % BRANCH_IDS.length];
  }

  var INVOICES = buildSales().concat(DRAFTS, buildPurchases());
  INVOICES.forEach(function (i) { i.branch = branchOf(i.no); });

  function fmtDate(inv) {
    return String(inv.day).padStart(2, "0") + "/" + String(inv.month + 7).padStart(2, "0") + "/" + YEAR;
  }

  /* ====================================================================
     METRICS
     ==================================================================== */
  function pct(cur, prev) { return prev === 0 ? 0 : ((cur - prev) / prev) * 100; }

  function computeMetrics(f) {
    var idx = f.seg === "all" ? [0, 1, 2, 3] : [SEG_INDEX[f.seg]];
    var months = [];
    for (var m = f.from; m <= f.to; m++) months.push(m);

    function sum(mat, mo) { return idx.reduce(function (a, s) { return a + mat[mo][s]; }, 0); }
    function sumG(mat, mo, g) { return idx.reduce(function (a, s) { return a + prior(mat[mo][s], g(mo, s)); }, 0); }

    var pSales = 0, pPurch = 0, pOpex = 0, pRecv = 0, pPay = 0;
    var rows = months.map(function (mo) {
      var sales = sum(SALES, mo);
      var purchases = sum(PURCH, mo);
      var opex = sum(OPEX, mo);
      var ps = sumG(SALES, mo, gSales);
      var pp = sumG(PURCH, mo, gPurch);
      var po = sumG(OPEX, mo, gOpex);
      pSales += ps; pPurch += pp; pOpex += po;
      pRecv += sumG(RECV, mo, gRecv);
      pPay += sumG(PAY, mo, gPay);
      return {
        m: mo, key: MONTH_KEYS[mo], partial: mo === PARTIAL_MONTH,
        sales: sales, purchases: purchases, opex: opex,
        net: sales - purchases - opex, priorNet: ps - pp - po,
        recv: sum(RECV, mo), pay: sum(PAY, mo),
      };
    });

    function tot(k) { return rows.reduce(function (a, r) { return a + r[k]; }, 0); }
    var sales = tot("sales"), purchases = tot("purchases"), opex = tot("opex");
    var recv = tot("recv"), pay = tot("pay");
    var expenses = purchases + opex;
    var net = sales - expenses;
    var pNet = pSales - pPurch - pOpex;

    function balanceOf(key) {
      return months.reduce(function (a, mo) {
        return a + idx.reduce(function (b, s) { return b + CUST_CELL[key][mo][s]; }, 0);
      }, 0);
    }
    var customers = TOP_CUSTOMERS.map(function (c) { return { id: c.id, name: c.name, balance: balanceOf(c.id) }; })
      .sort(function (a, b) { return b.balance - a.balance; })
      .map(function (c) { c.pct = recv ? (c.balance / recv) * 100 : 0; return c; });
    var othersBal = balanceOf("others");

    // sales mix across all segments, so the selected one can be highlighted
    var mixTotal = months.reduce(function (a, mo) { return a + SALES_TOTAL[mo]; }, 0);
    var mix = SEGMENTS.map(function (s, i) {
      var value = months.reduce(function (a, mo) { return a + SALES[mo][i]; }, 0);
      return { id: s.id, key: s.key, idx: i, value: value, pct: mixTotal ? (value / mixTotal) * 100 : 0 };
    });

    var shares = [["opex.payroll", 0.56], ["opex.rent", 0.18], ["opex.freight", 0.16], ["opex.other", 0.1]];
    var usedO = 0;
    var opexBreakdown = shares.map(function (p, i) {
      var value = i === shares.length - 1 ? opex - usedO : Math.round(opex * p[1]);
      usedO += value;
      return { key: p[0], value: value };
    });

    var segIds = idx.map(function (i) { return SEGMENTS[i].id; });
    var lowStock = LOW_STOCK.filter(function (i) { return segIds.indexOf(i.seg) >= 0; });
    var inventoryTotal = segIds.reduce(function (a, id) { return a + INVENTORY_BY_SEGMENT[id]; }, 0);
    var drafts = INVOICES.filter(function (i) {
      return i.status === "draft" && segIds.indexOf(i.seg) >= 0 && i.month >= f.from && i.month <= f.to;
    });

    return {
      rows: rows, sales: sales, purchases: purchases, opex: opex, expenses: expenses, net: net, recv: recv, pay: pay,
      trend: {
        sales: pct(sales, pSales), purchases: pct(purchases, pPurch), recv: pct(recv, pRecv),
        pay: pct(pay, pPay), net: pct(net, pNet),
      },
      customers: customers, others: { balance: othersBal, pct: recv ? (othersBal / recv) * 100 : 0 },
      mix: mix, opexBreakdown: opexBreakdown, lowStock: lowStock, inventoryTotal: inventoryTotal,
      drafts: drafts, hasPartial: f.to >= PARTIAL_MONTH,
    };
  }

  /* ====================================================================
     COPY (ar, en). Customer and supplier names are sample data and stay Arabic.
     ==================================================================== */
  var DICT = {
    ar: {
      "nav.dashboard": "لوحة التحكم", "nav.sales": "المبيعات", "nav.purchases": "المشتريات",
      "nav.transactions": "المعاملات", "nav.inventory": "المخزون", "nav.customers": "العملاء",
      "nav.accounting": "المحاسبة", "nav.suppliers": "الموردون", "nav.settings": "الإعدادات", "nav.assistant": "مساعد وثاق",
      "nav.g.main": "الرئيسية", "nav.g.ops": "العمليات", "nav.g.accounts": "الحسابات", "nav.g.system": "النظام",
      "nav.soon": "قريباً",
      "chat.title": "مساعد وثاق", "chat.subtitle": "مساعد مالي ذكي · يجيب من بيانات اللوحة", "chat.close": "إغلاق المحادثة",
      "chat.open": "مساعد وثاق: افتح المحادثة", "chat.placeholder": "اكتب سؤالك هنا…", "chat.typing": "جارٍ الكتابة",
      "ask.q5": "كم عدد الفواتير المسودة؟",
      "user.role": "[الدور]",
      "topbar.title": "لوحة التحكم", "topbar.subtitle": "نظرة عامة على أداء الشركة التجارية",
      "topbar.branch": "الفرع:", "topbar.fresh": "بيانات تجريبية", "topbar.switchLang": "تغيير اللغة",
      "branch.all": "كل الفروع", "branch.riyadh": "فرع الرياض", "branch.jeddah": "فرع جدة", "branch.dammam": "فرع الدمام",
      "m.jul": "يوليو", "m.aug": "أغسطس", "m.sep": "سبتمبر", "m.oct": "أكتوبر", "m.nov": "نوفمبر", "m.dec": "ديسمبر",
      "seg.oils": "زيوت وسوائل", "seg.filters": "فلاتر", "seg.mech": "قطع ميكانيكية", "seg.elec": "بطاريات وكهرباء",
      "filter.thisMonth": "هذا الشهر", "filter.sixMonths": "6 أشهر", "filter.q3": "الربع الثالث", "filter.q4": "الربع الرابع",
      "filter.from": "من", "filter.to": "إلى", "filter.fromAria": "من شهر", "filter.toAria": "إلى شهر",
      "filter.segment": "الفئة:", "filter.allSegments": "جميع الفئات", "filter.reset": "إعادة ضبط الفلاتر",
      "filter.showing": "يعرض الآن:", "filter.allShort": "كل الفئات", "filter.partialNote": "ديسمبر حتى {day} (شهر جزئي)",
      "kpi.sales": "إجمالي المبيعات", "kpi.purchases": "إجمالي المشتريات",
      "kpi.recv": "ذمم العملاء المدينة", "kpi.pay": "مستحقات الموردين",
      "kpi.note": "مقارنة بنفس الفترة من العام السابق",
      "trend.up": "ارتفاع", "trend.down": "انخفاض", "trend.flat": "بدون تغيير",
      "ask.title": "اسأل وثاق عن أداء شركتك", "ask.subtitle": "الإجابة من بيانات اللوحة حسب الفلاتر",
      "ask.placeholder": "مثال: ما أكبر عميل مدين؟", "ask.inputAria": "اكتب سؤالك", "ask.send": "إرسال",
      "ask.q1": "ما هو صافي الربح؟", "ask.q2": "من أكبر عميل مدين؟", "ask.q3": "ما الأصناف المنخفضة؟", "ask.q4": "قارن المبيعات بالمشتريات",
      "sales.title": "المبيعات مقابل المشتريات", "sales.subtitle": "مقارنة شهرية بـ{cur}",
      "legend.sales": "المبيعات", "legend.purchases": "المشتريات", "legend.partial": "شهر جزئي",
      "sales.partialNote": "* شهر ديسمبر جزئي، البيانات حتى {day} ديسمبر.",
      "tip.until": "حتى {day} ديسمبر", "tip.diff": "الفرق",
      "fu.title": "قائمة المتابعة", "fu.subtitle": "عناصر تحتاج إلى إجراء منك",
      "fu.lowStock": "أصناف منخفضة المخزون", "fu.drafts": "فواتير مسودة", "fu.view": "عرض", "fu.review": "مراجعة",
      "fu.latestDrafts": "آخر الفواتير المسودة", "fu.noDrafts": "لا توجد مسودات ضمن الفترة والفئة المحددة.",
      "trend.title": "اتجاه صافي الربح الشهري", "trend.subtitle": "مقارنة مع نفس الفترة من العام السابق",
      "trend.thisYear": "هذا العام", "trend.lastYear": "العام السابق", "trend.loss": "خسارة",
      "trend.partial": "جزئي", "trend.change": "التغير", "trend.aria": "مخطط خطي لصافي الربح الشهري",
      "trend.partialNote": "* ديسمبر جزئي: الخط المنقط والنقطة المفرغة تمثلان الشهر غير المكتمل.",
      "pnl.title": "ملخص الأرباح والخسائر", "pnl.revenue": "الإيرادات (إجمالي المبيعات)", "pnl.expenses": "المصروفات",
      "pnl.cogs": "تكلفة المشتريات", "pnl.opex": "مصروفات تشغيلية", "pnl.netProfit": "صافي الربح", "pnl.netLoss": "صافي الخسارة",
      "pnl.margin": "هامش", "pnl.vsLast": "مقارنة بنفس الفترة من العام السابق", "pnl.partial": "(ديسمبر جزئي)",
      "opex.payroll": "رواتب وأجور", "opex.rent": "إيجارات", "opex.freight": "نقل وشحن", "opex.other": "مرافق ومصروفات أخرى",
      "cust.title": "أعلى 5 أرصدة مستحقة للعملاء", "cust.subtitle": "الذمم المدينة المستحقة على فواتير الفترة",
      "cust.others": "عملاء آخرون", "cust.count": "({n} عميلاً)", "cust.total": "إجمالي ذمم العملاء", "cust.ofTotal": "من إجمالي الذمم",
      "inv.title": "المخزون", "inv.subtitle": "الوضع الحالي للمستودعات", "inv.items": "صنف في المخزون",
      "inv.belowReorder": "أصناف تحت حد الطلب", "inv.lowest": "أقل الأصناف مخزوناً", "inv.allLow": "كل الأصناف المنخفضة",
      "inv.none": "لا توجد أصناف منخفضة في هذه الفئة.", "inv.showAll": "عرض كل الأصناف المنخفضة", "inv.showLowest": "عرض الأقل مخزوناً فقط",
      "inv.qty": "{qty} من {min} {unit}",
      "stock.oil5w30": "زيت محرك 5W-30", "stock.airFilter": "فلتر هواء", "stock.coolant": "سائل تبريد 4 لتر",
      "stock.oilFilter": "فلتر زيت", "stock.brakeFluid": "سائل فرامل DOT4", "stock.brakePads": "تيل فرامل أمامي",
      "stock.battery": "بطارية 12 فولت 70 أمبير",
      "unit.can": "علبة", "unit.piece": "قطعة", "unit.pack": "عبوة", "unit.set": "طقم",
      "mix.title": "توزيع المبيعات حسب الفئة", "mix.subtitle": "اضغط على فئة لتصفية لوحة التحكم",
      "mix.aria": "مخطط دائري لتوزيع المبيعات", "mix.total": "إجمالي المبيعات",
      "tx.title": "آخر المعاملات", "tx.subtitle": "أحدث {n} معاملات حسب الفلاتر المحددة",
      "tx.subtitleSorted": "أول {n} معاملات حسب الترتيب المحدد",
      "tx.showAll": "عرض كل المعاملات ({n})", "tx.showLatest": "عرض أحدث {n} فقط",
      "tx.empty": "لا توجد معاملات مطابقة للفلاتر الحالية.", "tx.countAll": "يعرض {total} معاملة مطابقة للفلاتر",
      "tx.countSome": "يعرض {shown} من {total} معاملة · {hidden} مخفية",
      "tx.no": "رقم الفاتورة", "tx.date": "التاريخ", "tx.party": "العميل / المورد", "tx.segment": "الفئة",
      "tx.kind": "النوع", "tx.status": "الحالة", "tx.amount": "المبلغ",
      "kind.sale": "مبيعات", "kind.purchase": "مشتريات",
      "status.paid": "مدفوعة", "status.due": "معلّقة", "status.overdue": "متأخرة", "status.draft": "مسودة",
      "unit.k": "ألف", "unit.m": "مليون",
      "cur.SAR": "ر.س", "cur.EGP": "ج.م", "cur.AED": "د.إ", "cur.USD": "$",
      "footer.text": "وثاق — نظام تخطيط موارد المؤسسات للشركات التجارية · بيانات تجريبية لأغراض العرض فقط",
      "ans.hello": "أهلاً بك! أنا «اسأل وثاق». اسألني عن المبيعات أو المشتريات أو الذمم أو المخزون أو صافي الربح وسأجيبك من بيانات اللوحة الحالية.",
      "ans.profit": "{label} خلال {scope}: {net} بهامش {margin}%.\n• الإيرادات: {sales}\n• المصروفات: {expenses}\nالتغير عن نفس الفترة من العام السابق: {trend}.",
      "ans.compare": "مقارنة {scope}:\n• المبيعات: {sales}\n• المشتريات: {purchases}\n• الفرق: {diff}\nتمثل المشتريات {ratio}% من المبيعات.",
      "ans.sales": "إجمالي المبيعات خلال {scope}: {sales}، بتغير {trend} عن نفس الفترة من العام السابق.",
      "ans.purchases": "إجمالي المشتريات خلال {scope}: {purchases}، بتغير {trend} عن نفس الفترة من العام السابق.",
      "ans.pay": "إجمالي مستحقات الموردين خلال {scope}: {pay}، بتغير {trend} عن نفس الفترة من العام السابق.",
      "ans.customers": "إجمالي ذمم العملاء خلال {scope}: {recv}.\nأكبر رصيد: {name} بمبلغ {balance} ({pct}%).",
      "ans.lowStock": "هناك {n} أصناف منخفضة من أصل {total} صنفاً. الأكثر حرجاً:\n{items}",
      "ans.noLowStock": "لا توجد أصناف منخفضة المخزون ضمن هذه الفئة. إجمالي الأصناف: {total}.",
      "ans.drafts": "لديك {n} فواتير مسودة ضمن {scope}.",
      "ans.noDrafts": "لا توجد فواتير مسودة ضمن {scope}.",
      "ans.unknown": "لم أفهم سؤالك تماماً. جرّب أن تسأل عن صافي الربح، المبيعات والمشتريات، أرصدة العملاء والموردين، الأصناف المنخفضة أو الفواتير المسودة.",
      "ans.partial": "\n(ديسمبر شهر جزئي، حتى {day} ديسمبر)",
    },
    en: {
      "nav.dashboard": "Dashboard", "nav.sales": "Sales", "nav.purchases": "Purchases",
      "nav.transactions": "Transactions", "nav.inventory": "Inventory", "nav.customers": "Customers",
      "nav.accounting": "Accounting", "nav.suppliers": "Suppliers", "nav.settings": "Settings", "nav.assistant": "Wethaq Assistant",
      "nav.g.main": "Main", "nav.g.ops": "Operations", "nav.g.accounts": "Accounts", "nav.g.system": "System",
      "nav.soon": "Coming soon",
      "chat.title": "Wethaq Assistant", "chat.subtitle": "Smart finance assistant · answers from the dashboard data", "chat.close": "Close chat",
      "chat.open": "Wethaq Assistant: open chat", "chat.placeholder": "Type your question here…", "chat.typing": "Typing",
      "ask.q5": "How many draft invoices are there?",
      "user.role": "[Role]",
      "topbar.title": "Dashboard", "topbar.subtitle": "Overview of the trading company's performance",
      "topbar.branch": "Branch:", "topbar.fresh": "Sample data", "topbar.switchLang": "Switch language",
      "branch.all": "All branches", "branch.riyadh": "Riyadh branch", "branch.jeddah": "Jeddah branch", "branch.dammam": "Dammam branch",
      "m.jul": "July", "m.aug": "August", "m.sep": "September", "m.oct": "October", "m.nov": "November", "m.dec": "December",
      "seg.oils": "Oils and fluids", "seg.filters": "Filters", "seg.mech": "Mechanical parts", "seg.elec": "Batteries and electrical",
      "filter.thisMonth": "This month", "filter.sixMonths": "6 months", "filter.q3": "Q3", "filter.q4": "Q4",
      "filter.from": "From", "filter.to": "To", "filter.fromAria": "From month", "filter.toAria": "To month",
      "filter.segment": "Segment:", "filter.allSegments": "All segments", "filter.reset": "Reset filters",
      "filter.showing": "Showing:", "filter.allShort": "All segments", "filter.partialNote": "December up to day {day} (partial month)",
      "kpi.sales": "Total sales", "kpi.purchases": "Total purchases",
      "kpi.recv": "Customer receivables", "kpi.pay": "Supplier payables",
      "kpi.note": "Compared with the same period last year",
      "trend.up": "Up", "trend.down": "Down", "trend.flat": "No change",
      "ask.title": "Ask Wethaq about your company", "ask.subtitle": "Answers come from the dashboard data, using the filters",
      "ask.placeholder": "Example: Who owes the most?", "ask.inputAria": "Type your question", "ask.send": "Send",
      "ask.q1": "What is the net profit?", "ask.q2": "Who is the biggest debtor?", "ask.q3": "Which items are low?", "ask.q4": "Compare sales with purchases",
      "sales.title": "Sales vs purchases", "sales.subtitle": "Monthly comparison in {cur}",
      "legend.sales": "Sales", "legend.purchases": "Purchases", "legend.partial": "Partial month",
      "sales.partialNote": "* December is a partial month, data up to December {day}.",
      "tip.until": "Up to Dec {day}", "tip.diff": "Difference",
      "fu.title": "Follow-ups", "fu.subtitle": "Items that need your action",
      "fu.lowStock": "Low-stock items", "fu.drafts": "Draft invoices", "fu.view": "View", "fu.review": "Review",
      "fu.latestDrafts": "Latest draft invoices", "fu.noDrafts": "No drafts in the selected period and segment.",
      "trend.title": "Monthly net profit trend", "trend.subtitle": "Compared with the same period last year",
      "trend.thisYear": "This year", "trend.lastYear": "Last year", "trend.loss": "Loss",
      "trend.partial": "Partial", "trend.change": "Change", "trend.aria": "Line chart of monthly net profit",
      "trend.partialNote": "* December is partial: the dotted line and hollow point show the unfinished month.",
      "pnl.title": "Profit and loss summary", "pnl.revenue": "Revenue (total sales)", "pnl.expenses": "Expenses",
      "pnl.cogs": "Cost of purchases", "pnl.opex": "Operating expenses", "pnl.netProfit": "Net profit", "pnl.netLoss": "Net loss",
      "pnl.margin": "Margin", "pnl.vsLast": "vs the same period last year", "pnl.partial": "(December partial)",
      "opex.payroll": "Salaries and wages", "opex.rent": "Rent", "opex.freight": "Transport and freight", "opex.other": "Utilities and other",
      "cust.title": "Top 5 customer balances", "cust.subtitle": "Receivables due on the period's invoices",
      "cust.others": "Other customers", "cust.count": "({n} customers)", "cust.total": "Total customer receivables", "cust.ofTotal": "of total receivables",
      "inv.title": "Inventory", "inv.subtitle": "Current state of the warehouses", "inv.items": "items in stock",
      "inv.belowReorder": "items below reorder level", "inv.lowest": "Lowest stock", "inv.allLow": "All low-stock items",
      "inv.none": "No low-stock items in this segment.", "inv.showAll": "Show all low-stock items", "inv.showLowest": "Show lowest only",
      "inv.qty": "{qty} of {min} {unit}",
      "stock.oil5w30": "Engine oil 5W-30", "stock.airFilter": "Air filter", "stock.coolant": "Coolant 4 L",
      "stock.oilFilter": "Oil filter", "stock.brakeFluid": "Brake fluid DOT4", "stock.brakePads": "Front brake pads",
      "stock.battery": "Battery 12 V 70 Ah",
      "unit.can": "cans", "unit.piece": "pcs", "unit.pack": "packs", "unit.set": "sets",
      "mix.title": "Sales by segment", "mix.subtitle": "Select a segment to filter the dashboard",
      "mix.aria": "Donut chart of sales by segment", "mix.total": "Total sales",
      "tx.title": "Latest transactions", "tx.subtitle": "Latest {n} transactions for the selected filters",
      "tx.subtitleSorted": "First {n} transactions in the selected order",
      "tx.showAll": "Show all transactions ({n})", "tx.showLatest": "Show latest {n} only",
      "tx.empty": "No transactions match the current filters.", "tx.countAll": "Showing {total} transactions that match the filters",
      "tx.countSome": "Showing {shown} of {total} transactions · {hidden} hidden",
      "tx.no": "Invoice no.", "tx.date": "Date", "tx.party": "Customer / supplier", "tx.segment": "Segment",
      "tx.kind": "Type", "tx.status": "Status", "tx.amount": "Amount",
      "kind.sale": "Sales", "kind.purchase": "Purchases",
      "status.paid": "Paid", "status.due": "Due", "status.overdue": "Overdue", "status.draft": "Draft",
      "unit.k": "K", "unit.m": "M",
      "cur.SAR": "SAR", "cur.EGP": "EGP", "cur.AED": "AED", "cur.USD": "USD",
      "footer.text": "Wethaq: ERP for trading companies · Sample data for demonstration only",
      "ans.hello": "Hello! I'm Ask Wethaq. Ask me about sales, purchases, receivables, inventory or net profit and I'll answer from the current dashboard data.",
      "ans.profit": "{label} for {scope}: {net}, margin {margin}%.\n• Revenue: {sales}\n• Expenses: {expenses}\nChange vs the same period last year: {trend}.",
      "ans.compare": "Comparison for {scope}:\n• Sales: {sales}\n• Purchases: {purchases}\n• Difference: {diff}\nPurchases are {ratio}% of sales.",
      "ans.sales": "Total sales for {scope}: {sales}, {trend} vs the same period last year.",
      "ans.purchases": "Total purchases for {scope}: {purchases}, {trend} vs the same period last year.",
      "ans.pay": "Supplier payables for {scope}: {pay}, {trend} vs the same period last year.",
      "ans.customers": "Customer receivables for {scope}: {recv}.\nLargest balance: {name}, {balance} ({pct}%).",
      "ans.lowStock": "{n} items are low out of {total} items. Most critical:\n{items}",
      "ans.noLowStock": "No low-stock items in this segment. Total items: {total}.",
      "ans.drafts": "You have {n} draft invoices in {scope}.",
      "ans.noDrafts": "There are no draft invoices in {scope}.",
      "ans.unknown": "I didn't quite get that. Try asking about net profit, sales and purchases, customer and supplier balances, low-stock items or draft invoices.",
      "ans.partial": "\n(December is a partial month, up to December {day})",
    },
  };

  /* ====================================================================
     HELPERS
     ==================================================================== */
  var lang = W.i18n.current();
  var $ = function (id) { return document.getElementById(id); };

  function t(key, vars) {
    var s = (DICT[lang] && DICT[lang][key]) || DICT.ar[key] || key;
    if (vars) {
      s = s.replace(/\{(\w+)\}/g, function (_, k) { return vars[k] !== undefined ? vars[k] : "{" + k + "}"; });
    }
    return s;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var CURRENCY = function () { return t("cur." + COMPANY_SETTINGS.currencyCode) === "cur." + COMPANY_SETTINGS.currencyCode ? COMPANY_SETTINGS.currencyCode : t("cur." + COMPANY_SETTINGS.currencyCode); };

  function moneyText(n, digits) {
    var d = digits === undefined ? 2 : digits;
    return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function intText(n) { return Math.round(n).toLocaleString("en-US"); }
  function money(n, withCur, digits) {
    return '<span class="num">' + moneyText(n, digits) + "</span>" + (withCur === false ? "" : '<span class="cur">' + esc(CURRENCY()) + "</span>");
  }
  function pctText(n, signed, digits) {
    if (signed === undefined) signed = true;
    return (signed && n > 0 ? "+" : "") + n.toFixed(digits === undefined ? 1 : digits) + "%";
  }
  function compactText(n) {
    var a = Math.abs(n);
    var sign = n < 0 ? "-" : "";
    function trim(v) { return (Math.round(v * 10) / 10).toString(); }
    if (a >= 1000000) return sign + Math.round(a / 10000) / 100 + " " + t("unit.m");
    if (a >= 1000) return sign + trim(a / 1000) + " " + t("unit.k");
    return String(n);
  }

  /** A "nice" axis scale: step and max covering `maxV` with about `count` intervals. */
  function niceScale(maxV, minV, count) {
    minV = minV || 0;
    count = count || 4;
    var span = Math.max(maxV, 0) - Math.min(minV, 0) || 1;
    var rough = span / count;
    var pow = Math.pow(10, Math.floor(Math.log10(rough)));
    var f = rough / pow;
    var step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
    var max = Math.ceil(Math.max(maxV, 0) / step) * step;
    var min = Math.floor(Math.min(minV, 0) / step) * step;
    var ticks = [];
    for (var v = min; v <= max + step / 1000; v += step) ticks.push(Math.round(v * 100) / 100);
    return { min: min, max: max, step: step, ticks: ticks };
  }

  function normalizeAr(s) {
    return s.toLowerCase()
      .replace(/[ً-ْـ]/g, "")
      .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
      .trim();
  }

  function svgIcon(name) {
    var p = {
      bars: '<path d="M4 16V9M10 16V4M16 16v-5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
      list: '<path d="M7 5h9M7 10h9M7 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
      line: '<path d="M3 15l4.5-5 3 3L17 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
      scale: '<path d="M10 3v14M5 17h10M4 6h12M4 6l-2 5a2.5 2.5 0 0 0 4 0L4 6zM16 6l-2 5a2.5 2.5 0 0 0 4 0l-2-5z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
      users: '<circle cx="8" cy="7" r="3" stroke="currentColor" stroke-width="1.6"/><path d="M2.5 16c.5-3 2.7-4.5 5.5-4.5s5 1.5 5.5 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
      box: '<path d="M3 6.5l7-3.5 7 3.5-7 3.5-7-3.5zM3 6.5V14l7 3.5 7-3.5V6.5M10 10v7.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
      pie: '<path d="M10 3a7 7 0 1 0 7 7h-7V3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12.5 2.5A7 7 0 0 1 17.5 7.5h-5v-5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
      swap: '<path d="M4 7h11l-3-3M16 13H5l3 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
      cash: '<rect x="2.5" y="5" width="15" height="10" rx="1.5" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="10" r="2.3" stroke="currentColor" stroke-width="1.6"/>',
      cart: '<path d="M3 4h2l1.6 8.2a1.5 1.5 0 0 0 1.5 1.3h6a1.5 1.5 0 0 0 1.47-1.2L17 7H5.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8.5" cy="16" r="1" fill="currentColor"/><circle cx="14" cy="16" r="1" fill="currentColor"/>',
      hand: '<path d="M3 11h3l3 2.5h4a1.5 1.5 0 0 0 0-3H9.5M6 11v5M17 8.5c-1.5 0-2.5-.8-3.5-1.8L10 3.5 8 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
      bank: '<path d="M3 8l7-4 7 4M5 8v7M9 8v7M13 8v7M17 8v7M3 17h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
      chevron: '<path d="M4 7l4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
      up: '<path d="M6 14l8-8M7 6h7v7" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
      down: '<path d="M6 6l8 8M14 7v7H7" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
      flat: '<path d="M4 10h12M12 6l4 4-4 4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
    }[name];
    var vb = name === "chevron" ? "0 0 16 16" : name === "up" || name === "down" ? "0 0 20 20" : "0 0 20 20";
    return '<svg viewBox="' + vb + '" fill="none" aria-hidden="true">' + p + "</svg>";
  }

  function cardHead(icon, title, subtitle, action) {
    return '<header class="card__head"><div class="card__title"><span class="icon-chip">' + svgIcon(icon) + "</span><div>" +
      '<h2 class="section-title">' + esc(title) + "</h2>" +
      (subtitle ? '<p class="section-subtitle">' + esc(subtitle) + "</p>" : "") +
      "</div></div>" + (action || "") + "</header>";
  }

  /* ====================================================================
     STATE
     ==================================================================== */
  var PRESETS = [
    { key: "filter.thisMonth", from: 5, to: 5 },
    { key: "filter.sixMonths", from: 0, to: 5 },
    { key: "filter.q3", from: 0, to: 2 },
    { key: "filter.q4", from: 3, to: 5 },
  ];
  var DEFAULT_FILTERS = { from: 0, to: 5, seg: "all" };
  var PREVIEW = 10;

  var state = {
    filters: { from: 0, to: 5, seg: "all" },
    branch: "all",
    openOpex: false,
    allLow: false,
    allTx: false,
    sort: { key: "date", dir: "desc" },
    hoverLine: null,
    hoverSeg: null,
    metrics: null,
  };

  function periodLabel(f) {
    return f.from === f.to ? t(MONTH_KEYS[f.from]) : t(MONTH_KEYS[f.from]) + " – " + t(MONTH_KEYS[f.to]);
  }
  function segLabel(f) {
    return f.seg === "all" ? t("filter.allShort") : t(SEGMENTS[SEG_INDEX[f.seg]].key);
  }

  /* ====================================================================
     RENDER: filters, KPIs
     ==================================================================== */
  function fillSelects() {
    $("branch-select").innerHTML = BRANCHES.map(function (b) {
      return '<option value="' + b.id + '">' + esc(t(b.key)) + "</option>";
    }).join("");
    var months = MONTH_KEYS.map(function (k, i) { return '<option value="' + i + '">' + esc(t(k)) + "</option>"; }).join("");
    $("from-select").innerHTML = months;
    $("to-select").innerHTML = months;
    $("seg-select").innerHTML = '<option value="all">' + esc(t("filter.allSegments")) + "</option>" +
      SEGMENTS.map(function (s) { return '<option value="' + s.id + '">' + esc(t(s.key)) + "</option>"; }).join("");
    function chips(keys, action) {
      return keys.map(function (k) {
        return '<button class="chip" type="button" data-action="' + action + '" data-q="' + esc(t(k)) + '">' + esc(t(k)) + "</button>";
      }).join("");
    }
    $("ask-chips").innerHTML = chips(["ask.q1", "ask.q2", "ask.q3", "ask.q4"], "ask-chip");
    $("chat-chips").innerHTML = chips(["ask.q1", "ask.q2", "ask.q3", "ask.q4", "ask.q5"], "chat-chip");
  }

  /** Replaces the browser's select popup with an on-brand menu; the native select stays the source of truth. */
  function enhanceSelects() {
    document.querySelectorAll(".field select").forEach(function (sel) {
      var field = sel.parentNode;
      var btn = field.querySelector(".field__btn");
      var menu = field.querySelector(".field__menu");
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "field__btn";
        btn.setAttribute("aria-haspopup", "listbox");
        menu = document.createElement("ul");
        menu.className = "field__menu";
        menu.setAttribute("role", "listbox");
        menu.hidden = true;
        sel.insertAdjacentElement("afterend", btn);
        btn.insertAdjacentElement("afterend", menu);
        btn.addEventListener("click", function () {
          var open = menu.hidden;
          closeMenus();
          menu.hidden = !open;
          btn.setAttribute("aria-expanded", String(open));
        });
        menu.addEventListener("click", function (e) {
          var li = e.target.closest("[data-v]");
          if (!li) return;
          sel.value = li.getAttribute("data-v");
          sel.dispatchEvent(new Event("change"));
          closeMenus();
          btn.focus();
        });
        btn.addEventListener("keydown", function (e) {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          closeMenus();
          menu.hidden = false;
          btn.setAttribute("aria-expanded", "true");
          var o = menu.querySelector('[aria-selected="true"]') || menu.querySelector(".field__opt");
          if (o) o.focus();
        });
        menu.addEventListener("keydown", function (e) {
          var opts = Array.prototype.slice.call(menu.querySelectorAll(".field__opt"));
          var i = opts.indexOf(document.activeElement);
          var next = null;
          if (e.key === "ArrowDown") next = opts[Math.min(i + 1, opts.length - 1)];
          else if (e.key === "ArrowUp") next = opts[Math.max(i - 1, 0)];
          else if (e.key === "Home") next = opts[0];
          else if (e.key === "End") next = opts[opts.length - 1];
          else if (e.key === "Tab") { closeMenus(); return; }
          if (next) { e.preventDefault(); next.focus(); }
        });
      }
      btn.setAttribute("aria-label", sel.getAttribute("aria-label") || "");
      var cur = sel.value;
      btn.textContent = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : "";
      menu.innerHTML = Array.prototype.map.call(sel.options, function (o) {
        return '<li class="field__opt" role="option" tabindex="-1" data-v="' + esc(o.value) + '" aria-selected="' + (o.value === cur) + '">' + esc(o.text) + "</li>";
      }).join("");
    });
  }
  function closeMenus() {
    document.querySelectorAll(".field__menu").forEach(function (m) { m.hidden = true; });
    document.querySelectorAll(".field__btn").forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
  }
  document.addEventListener("click", function (e) { if (!e.target.closest(".field")) closeMenus(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      var ae = document.activeElement;
      var fld = ae && ae.closest ? ae.closest(".field") : null;
      var fb = fld ? fld.querySelector(".field__btn") : null;
      closeMenus();
      if (fb && ae !== fb) fb.focus();
    }
    if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("field__opt")) { e.preventDefault(); e.target.click(); }
  });

  function renderFilters() {
    var f = state.filters;
    $("branch-select").value = state.branch;
    $("from-select").value = f.from;
    $("to-select").value = f.to;
    $("seg-select").value = f.seg;
    enhanceSelects();
    $("presets").innerHTML = PRESETS.map(function (p) {
      var on = f.from === p.from && f.to === p.to;
      return '<button class="preset" type="button" data-action="preset" data-from="' + p.from + '" data-to="' + p.to +
        '" aria-pressed="' + on + '">' + esc(t(p.key)) + "</button>";
    }).join("");
    var isDefault = f.from === DEFAULT_FILTERS.from && f.to === DEFAULT_FILTERS.to && f.seg === DEFAULT_FILTERS.seg;
    $("reset-filters").disabled = isDefault;
    $("filters-summary").innerHTML = "<span>" + esc(t("filter.showing")) + '</span><span class="tag tag--green">' + esc(periodLabel(f)) + '</span><span class="tag">' +
      esc(segLabel(f)) + "</span>" + (f.to === PARTIAL_MONTH ? '<span class="tag tag--note">' + esc(t("filter.partialNote", { day: PARTIAL_DAY })) + "</span>" : "");
    $("today-pill").textContent = PARTIAL_DAY + " " + t(MONTH_KEYS[PARTIAL_MONTH]) + " " + YEAR;
  }

  function sparkline(data, tone) {
    if (data.length < 2) return "";
    var w = 84, h = 34;
    var min = Math.min.apply(null, data), max = Math.max.apply(null, data);
    var span = max - min || 1;
    var pts = data.map(function (v, i) {
      var step = lang === "ar" ? data.length - 1 - i : i; // time flows with the reading direction
      return [(step / (data.length - 1)) * (w - 8) + 4, h - 5 - ((v - min) / span) * (h - 12)];
    });
    var d = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
    var last = pts[pts.length - 1];
    return '<svg class="spark spark--' + tone + '" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" aria-hidden="true">' +
      '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="3" fill="var(--color-white)" stroke="currentColor" stroke-width="2"/></svg>';
  }

  /** polarity: "good" (a rise is good), "bad" (a rise is bad) or "neutral".
      The arrow and the sign come from the same rounded number that is printed. */
  function trendPill(value, polarity) {
    var r = Math.round(value * 10) / 10;
    var dir = r > 0 ? "up" : r < 0 ? "down" : "flat";
    var tone = polarity === "neutral" || dir === "flat" ? "" : (dir === "up") === (polarity === "good") ? " trend--good" : " trend--bad";
    return '<span class="trend' + tone + '" data-dir="' + dir + '"><span class="sr-only">' + esc(t("trend." + dir)) + '</span>' +
      '<span style="display:inline-flex;inline-size:14px;block-size:14px">' + svgIcon(dir) + '</span><span class="num">' + pctText(r) + "</span></span>";
  }

  function renderKpis(m) {
    /* Trend colour rule (pol): green when the change helps the company, red when it hurts, grey when
       it depends on context.
         sales      "good"    a rise is good.
         purchases  "neutral" spend follows sales volume, so a rise is neither good nor bad on its own.
         recv       "bad"     more unpaid customer invoices means slower cash collection.
         pay        "bad"     a larger balance owed to suppliers is a growing liability. */
    var cards = [
      { title: "kpi.sales", value: m.sales, trend: m.trend.sales, pol: "good", key: "sales", icon: "cash", tone: "green" },
      { title: "kpi.purchases", value: m.purchases, trend: m.trend.purchases, pol: "neutral", key: "purchases", icon: "cart", tone: "slate" },
      { title: "kpi.recv", value: m.recv, trend: m.trend.recv, pol: "bad", key: "recv", icon: "hand", tone: "green" },
      { title: "kpi.pay", value: m.pay, trend: m.trend.pay, pol: "bad", key: "pay", icon: "bank", tone: "slate" },
    ];
    $("kpis").innerHTML = cards.map(function (c) {
      return '<article class="kpi"><div class="kpi__head"><span class="icon-chip">' + svgIcon(c.icon) + '</span><h3 class="kpi__title">' +
        esc(t(c.title)) + '</h3></div><p class="kpi__value">' + money(c.value, true, 0) + '</p><div class="kpi__foot"><div>' +
        trendPill(c.trend, c.pol) + '<p class="kpi__note">' + esc(t("kpi.note")) + "</p></div>" +
        sparkline(m.rows.map(function (r) { return r[c.key]; }), c.tone) + "</div></article>";
    }).join("");
  }

  /* ====================================================================
     RENDER: sales vs purchases (bars)
     ==================================================================== */
  function renderSales(m) {
    var rows = m.rows;
    var maxV = Math.max.apply(null, rows.map(function (r) { return Math.max(r.sales, r.purchases); }).concat([1]));
    var sc = niceScale(maxV, 0, 4);
    var n = rows.length;
    var legend = '<ul class="legend"><li><span class="swatch swatch--sales"></span>' + esc(t("legend.sales")) +
      '</li><li><span class="swatch swatch--purchases"></span>' + esc(t("legend.purchases")) +
      '</li><li><span class="swatch swatch--partial"></span><span class="swatch swatch--partial-slate"></span>' + esc(t("legend.partial")) + "</li></ul>";

    var grid = sc.ticks.map(function (tk) {
      return '<div class="gl' + (tk === 0 ? " gl--zero" : "") + '" style="bottom:' + (tk / sc.max) * 100 + '%"><span class="gl__label"><span class="num">' +
        esc(compactText(tk)) + '</span></span><span class="gl__line"></span></div>';
    }).join("");

    var groups = rows.map(function (r, i) {
      var align = n < 3 ? "tip--mid" : i < n / 3 ? "tip--start" : i >= n - n / 3 ? "tip--end" : "tip--mid";
      var p = r.partial ? " bar--partial" : "";
      var label = t(r.key) + (r.partial ? "*" : "");
      return '<div class="bgroup" tabindex="0" role="img" aria-label="' + esc(t(r.key) + ": " + t("legend.sales") + " " + moneyText(r.sales) + ", " + t("legend.purchases") + " " + moneyText(r.purchases)) + '">' +
        '<div class="bgroup__bars"><div class="bar bar--sales' + p + '" style="height:' + (r.sales / sc.max) * 100 + '%"></div>' +
        '<div class="bar bar--purchases' + p + '" style="height:' + (r.purchases / sc.max) * 100 + '%"></div></div>' +
        '<div class="bgroup__label">' + esc(label) + "</div>" +
        '<div class="tip ' + align + '"><div class="tip__title"><span>' + esc(t(r.key)) + "</span>" +
        (r.partial ? "<span>" + esc(t("tip.until", { day: PARTIAL_DAY })) + "</span>" : "") + "</div>" +
        '<div class="tip__row"><span class="tip__key"><span class="tip__dot tip__dot--green"></span>' + esc(t("legend.sales")) + '</span><b class="num">' + moneyText(r.sales) + "</b></div>" +
        '<div class="tip__row"><span class="tip__key"><span class="tip__dot tip__dot--slate"></span>' + esc(t("legend.purchases")) + '</span><b class="num">' + moneyText(r.purchases) + "</b></div>" +
        '<div class="tip__row tip__row--total"><span>' + esc(t("tip.diff")) + '</span><b class="num">' + moneyText(r.sales - r.purchases) + "</b></div></div></div>";
    }).join("");

    $("sales").innerHTML = cardHead("bars", t("sales.title"), t("sales.subtitle", { cur: CURRENCY() }), legend) +
      '<div class="bchart"><div class="bchart__grid">' + grid + '</div><div class="bgroups">' + groups + "</div></div>" +
      (rows.some(function (r) { return r.partial; }) ? '<p class="section-footnote">' + esc(t("sales.partialNote", { day: PARTIAL_DAY })) + "</p>" : "");
  }

  /* ====================================================================
     RENDER: follow-ups
     ==================================================================== */
  function renderFollowUp(m) {
    function row(label, count, action, target) {
      return '<li class="fu-row"><span class="icon-chip">' + svgIcon(label === "fu.drafts" ? "list" : "box") + '</span><div class="fu-row__text"><div class="fu-row__label">' +
        esc(t(label)) + '</div><div class="fu-row__count num">' + count + '</div></div><button class="link-btn" type="button" data-action="goto" data-target="' +
        target + '">' + esc(t(action)) + "</button></li>";
    }
    var drafts = m.drafts.slice().sort(function (a, b) { return b.ord - a.ord; });
    var draftHtml = drafts.length === 0
      ? '<p class="empty">' + esc(t("fu.noDrafts")) + "</p>"
      : '<ul class="plain-list">' + drafts.map(function (d) {
        return '<li class="fu-draft"><div style="min-inline-size:0"><div class="fu-draft__name">' + esc(d.customer) + '</div><div class="fu-draft__meta"><span class="num">' +
          esc(d.no) + '</span> · <span class="num">' + fmtDate(d) + "</span> · " + esc(t(SEGMENTS[SEG_INDEX[d.seg]].key)) + '</div></div><div class="fu-draft__amount">' + money(d.amount) + "</div></li>";
      }).join("") + "</ul>";
    $("followup").innerHTML = cardHead("list", t("fu.title"), t("fu.subtitle")) +
      '<ul class="fu-list">' + row("fu.lowStock", m.lowStock.length, "fu.view", "inventory") + row("fu.drafts", m.drafts.length, "fu.review", "transactions") + "</ul>" +
      '<h3 class="subhead">' + esc(t("fu.latestDrafts")) + "</h3>" + draftHtml;
  }

  /* ====================================================================
     RENDER: net profit line chart
     ==================================================================== */
  function monotone(p) {
    var n = p.length;
    if (n === 0) return "";
    if (n === 1) return "M" + p[0][0] + " " + p[0][1];
    if (n === 2) return "M" + p[0][0] + " " + p[0][1] + " L" + p[1][0] + " " + p[1][1];
    var dx = [], s = [], i;
    for (i = 0; i < n - 1; i++) {
      dx[i] = p[i + 1][0] - p[i][0];
      s[i] = (p[i + 1][1] - p[i][1]) / (dx[i] || 1);
    }
    var tg = new Array(n).fill(0);
    tg[0] = s[0];
    tg[n - 1] = s[n - 2];
    for (i = 1; i < n - 1; i++) tg[i] = s[i - 1] * s[i] <= 0 ? 0 : (s[i - 1] + s[i]) / 2;
    for (i = 0; i < n - 1; i++) {
      if (s[i] === 0) { tg[i] = 0; tg[i + 1] = 0; }
      else {
        var a = tg[i] / s[i], b = tg[i + 1] / s[i], h = a * a + b * b;
        if (h > 9) { var k = 3 / Math.sqrt(h); tg[i] = k * a * s[i]; tg[i + 1] = k * b * s[i]; }
      }
    }
    var d = "M" + p[0][0].toFixed(2) + " " + p[0][1].toFixed(2);
    for (i = 0; i < n - 1; i++) {
      d += " C" + (p[i][0] + dx[i] / 3).toFixed(2) + " " + (p[i][1] + (tg[i] * dx[i]) / 3).toFixed(2) + " " +
        (p[i + 1][0] - dx[i] / 3).toFixed(2) + " " + (p[i + 1][1] - (tg[i + 1] * dx[i]) / 3).toFixed(2) + " " +
        p[i + 1][0].toFixed(2) + " " + p[i + 1][1].toFixed(2);
    }
    return d;
  }

  var LC = { W: 720, H: 270, l: 8, r: 70, t: 16, b: 34, inner: 22 };

  function lineGeom(rows) {
    var n = rows.length;
    var all = rows.map(function (r) { return r.net; }).concat(rows.map(function (r) { return r.priorNet; }));
    var sc = niceScale(Math.max.apply(null, all), Math.min.apply(null, all), 4);
    var plotW = LC.W - LC.l - LC.r, plotH = LC.H - LC.t - LC.b;
    return {
      n: n, sc: sc, plotH: plotH,
      x: function (i) {
        if (n === 1) return LC.l + plotW / 2;
        var step = lang === "ar" ? n - 1 - i : i; // first month sits at the reading start
        return LC.l + LC.inner + (step / (n - 1)) * (plotW - LC.inner * 2);
      },
      y: function (v) { return LC.t + (1 - (v - sc.min) / (sc.max - sc.min || 1)) * plotH; },
    };
  }

  function renderTrend(m) {
    var rows = m.rows;
    var g = lineGeom(rows);
    var n = g.n, x = g.x, y = g.y;
    var hover = state.hoverLine !== null && state.hoverLine < n ? state.hoverLine : null;
    var hasPartial = rows[n - 1].partial && n > 1;
    var fullEnd = hasPartial ? n - 2 : n - 1;
    var byX = rows.map(function (_, i) { return i; }).sort(function (a, b) { return x(a) - x(b); });
    var mainPts = byX.filter(function (i) { return i <= fullEnd; }).map(function (i) { return [x(i), y(rows[i].net)]; });
    var priorPts = byX.map(function (i) { return [x(i), y(rows[i].priorNet)]; });
    var hasLoss = rows.some(function (r) { return r.net < 0; });

    var legend = '<ul class="legend"><li><span class="legend-line"></span>' + esc(t("trend.thisYear")) +
      '</li><li><span class="legend-line legend-line--dash"></span>' + esc(t("trend.lastYear")) + "</li>" +
      (hasLoss ? '<li><span class="legend-dot"></span>' + esc(t("trend.loss")) + "</li>" : "") + "</ul>";

    var svg = '<svg viewBox="0 0 ' + LC.W + " " + LC.H + '" role="img" aria-label="' + esc(t("trend.aria")) + '">';
    g.sc.ticks.forEach(function (tk) {
      svg += '<line class="l-grid' + (tk === 0 ? " l-grid--zero" : "") + '" x1="' + LC.l + '" x2="' + (LC.W - LC.r) + '" y1="' + y(tk) + '" y2="' + y(tk) + '"/>';
      svg += '<text class="l-text" x="' + (LC.W - 4) + '" y="' + (y(tk) + 4) + '" text-anchor="end">' + esc(compactText(tk)) + "</text>";
    });
    if (hover !== null) svg += '<line class="l-guide" x1="' + x(hover) + '" x2="' + x(hover) + '" y1="' + LC.t + '" y2="' + (LC.t + g.plotH) + '"/>';
    svg += '<path class="l-prior" d="' + monotone(priorPts) + '"/>';
    svg += '<path class="l-main" d="' + monotone(mainPts) + '"/>';
    if (hasPartial) svg += '<line class="l-partial" x1="' + x(n - 2) + '" y1="' + y(rows[n - 2].net) + '" x2="' + x(n - 1) + '" y2="' + y(rows[n - 1].net) + '"/>';
    rows.forEach(function (r, i) {
      var cls = r.partial ? "l-pt--partial" : r.net < 0 ? "l-pt--loss" : "l-pt";
      svg += '<circle class="' + (r.partial ? "l-pt l-pt--partial" : cls) + '" cx="' + x(i) + '" cy="' + y(r.net) + '" r="' + (hover === i ? 7 : 5) + '"/>';
    });
    if (hover !== null) svg += '<circle class="l-ring' + (rows[hover].net < 0 ? " l-ring--loss" : "") + '" cx="' + x(hover) + '" cy="' + y(rows[hover].net) + '" r="9"/>';
    rows.forEach(function (r, i) {
      svg += '<text class="l-text' + (hover === i ? " l-text--on" : "") + '" x="' + x(i) + '" y="' + (LC.H - LC.b + 22) + '" text-anchor="middle">' + esc(t(r.key) + (r.partial ? "*" : "")) + "</text>";
    });
    svg += "</svg>";

    var tip = "";
    if (hover !== null) {
      var hr = rows[hover];
      var delta = hr.priorNet ? ((hr.net - hr.priorNet) / Math.abs(hr.priorNet)) * 100 : 0;
      tip = '<div class="lchart__tip" style="left:clamp(0px, calc(' + ((x(hover) / LC.W) * 100).toFixed(2) + '% - 110px), calc(100% - 220px))"><div class="tip">' +
        '<div class="tip__title"><span>' + esc(t(hr.key)) + "</span>" + (hr.partial ? "<span>" + esc(t("trend.partial")) + "</span>" : "") + "</div>" +
        '<div class="tip__row"><span>' + esc(hr.net < 0 ? t("pnl.netLoss") : t("pnl.netProfit")) + '</span><b class="num">' + moneyText(hr.net) + "</b></div>" +
        '<div class="tip__row"><span>' + esc(t("trend.lastYear")) + '</span><b class="num">' + moneyText(hr.priorNet) + "</b></div>" +
        '<div class="tip__row tip__row--total"><span>' + esc(t("trend.change")) + '</span><b class="num">' + pctText(delta) + "</b></div></div></div>";
    }

    $("trend").innerHTML = cardHead("line", t("trend.title"), t("trend.subtitle"), legend) +
      '<div class="lchart">' + svg + tip + "</div>" +
      (hasPartial ? '<p class="section-footnote">' + esc(t("trend.partialNote")) + "</p>" : "");
  }

  /* ====================================================================
     RENDER: profit and loss
     ==================================================================== */
  function renderPnl(m) {
    var f = state.filters;
    var period = periodLabel(f) + (f.to === PARTIAL_MONTH ? " " + t("pnl.partial") : "");
    var loss = m.net < 0;
    var margin = m.sales ? (m.net / m.sales) * 100 : 0;
    function sub(label, value) {
      return '<div class="pl-line pl-line--sub"><span>' + esc(label) + "</span><strong>" + money(value) + "</strong></div>";
    }
    $("pnl").innerHTML = cardHead("scale", t("pnl.title"), period) +
      '<div class="pl-divide"><div class="pl-line"><span>' + esc(t("pnl.revenue")) + "</span><strong>" + money(m.sales) + "</strong></div>" +
      '<div><div class="pl-line"><button class="pl-toggle" type="button" data-action="toggle-opex" aria-expanded="' + state.openOpex + '">' +
      esc(t("pnl.expenses")) + svgIcon("chevron") + "</button><strong>" + money(m.expenses) + '</strong></div><div class="pl-sub">' +
      sub(t("pnl.cogs"), m.purchases) + sub(t("pnl.opex"), m.opex) +
      (state.openOpex ? '<div class="pl-breakdown">' + m.opexBreakdown.map(function (o) { return sub(t(o.key), o.value); }).join("") + "</div>" : "") +
      "</div></div></div>" +
      '<div class="pl-net' + (loss ? " pl-net--loss" : "") + '" aria-live="polite"><div class="pl-net__head"><span>' + esc(loss ? t("pnl.netLoss") : t("pnl.netProfit")) +
      '</span><span class="pl-net__margin">' + esc(t("pnl.margin")) + ' <span class="num">' + pctText(margin, false) + '</span></span></div><p class="pl-net__value">' + money(m.net) +
      '</p><p class="pl-net__note"><b class="num">' + pctText(m.trend.net) + "</b> " + esc(t("pnl.vsLast")) + "</p></div>";
  }

  /* ====================================================================
     RENDER: customers, inventory, segments
     ==================================================================== */
  function renderCustomers(m) {
    var maxBal = Math.max.apply(null, m.customers.map(function (c) { return c.balance; }).concat([m.others.balance, 1]));
    var items = m.customers.map(function (c, i) {
      return '<li title="' + esc(c.name + " — " + c.pct.toFixed(1) + "% " + t("cust.ofTotal")) + '"><div class="rank__top"><div class="rank__name"><span class="rank__no num">' + (i + 1) + "</span><span>" +
        esc(c.name) + '</span></div><div class="rank__amount">' + money(c.balance) + '</div></div><div class="rank__bar"><div class="track"><div class="track__fill" style="width:' +
        (c.balance / maxBal) * 100 + '%"></div></div><span class="rank__pct num">' + c.pct.toFixed(1) + "%</span></div></li>";
    }).join("");
    var others = '<li class="rank__others"><div class="rank__top"><div class="rank__name"><span>' + esc(t("cust.others")) + ' <span style="color:var(--color-text-muted)">' +
      esc(t("cust.count", { n: OTHER_CUSTOMER_COUNT })) + '</span></span></div><div class="rank__amount">' + money(m.others.balance) +
      '</div></div><div class="rank__bar"><div class="track"><div class="track__fill track__fill--slate" style="width:' + (m.others.balance / maxBal) * 100 +
      '%"></div></div><span class="rank__pct num">' + m.others.pct.toFixed(1) + "%</span></div></li>";
    $("customers").innerHTML = cardHead("users", t("cust.title"), t("cust.subtitle")) + '<ul class="rank">' + items + others + "</ul>" +
      '<div class="total-box"><span>' + esc(t("cust.total")) + "</span><strong>" + money(m.recv) + "</strong></div>";
  }

  function renderInventory(m) {
    var items = state.allLow ? m.lowStock : m.lowStock.slice(0, 3);
    var list = items.length === 0
      ? '<p class="empty">' + esc(t("inv.none")) + "</p>"
      : '<ul class="stock">' + items.map(function (it) {
        var ratio = Math.min(it.qty / it.min, 1);
        return '<li><div class="stock__top"><div><div class="stock__name">' + esc(t(it.key)) + '</div><div class="stock__seg">' + esc(t(SEGMENTS[SEG_INDEX[it.seg]].key)) +
          '</div></div><div class="stock__qty">' + esc(t("inv.qty", { qty: it.qty, min: it.min, unit: t(it.unit) })) + '</div></div><div class="track" role="progressbar" aria-valuenow="' +
          it.qty + '" aria-valuemin="0" aria-valuemax="' + it.min + '" aria-label="' + esc(t(it.key)) + '"><div class="track__fill" style="width:' + ratio * 100 + '%"></div></div></li>';
      }).join("") + "</ul>";
    $("inventory").innerHTML = cardHead("box", t("inv.title"), t("inv.subtitle")) +
      '<div class="inv-total"><div><div class="inv-total__big num">' + m.inventoryTotal + '</div><div class="inv-total__small">' + esc(t("inv.items")) +
      '</div></div><div class="inv-total__small"><b class="num" style="font-size:18px">' + m.lowStock.length + "</b> " + esc(t("inv.belowReorder")) + "</div></div>" +
      '<h3 class="subhead">' + esc(state.allLow ? t("inv.allLow") : t("inv.lowest")) + "</h3>" + list +
      (m.lowStock.length > 3 ? '<button class="link-btn" type="button" data-action="toggle-low" style="margin-block-start:12px">' +
        esc(state.allLow ? t("inv.showLowest") : t("inv.showAll") + " (" + m.lowStock.length + ")") + "</button>" : "");
  }

  var R = 70, CIRC = 2 * Math.PI * R, GAP = 3;

  function donutCenter(m) {
    var f = state.filters;
    var total = m.mix.reduce(function (a, s) { return a + s.value; }, 0);
    var hv = state.hoverSeg ? m.mix.filter(function (s) { return s.id === state.hoverSeg; })[0] : null;
    var sel = m.mix.filter(function (s) { return s.id === f.seg; })[0];
    if (hv) return '<div class="donut__label">' + esc(t(hv.key)) + '</div><div class="donut__value num">' + hv.pct.toFixed(1) + "%</div>";
    return '<div class="donut__label">' + esc(sel ? t(sel.key) : t("mix.total")) + '</div><div class="donut__value num">' + esc(compactText(sel ? sel.value : total)) +
      '</div><div class="donut__label">' + esc(CURRENCY()) + "</div>";
  }

  function renderMix(m) {
    var f = state.filters;
    var total = m.mix.reduce(function (a, s) { return a + s.value; }, 0);
    var cum = 0;
    var slices = m.mix.map(function (s) {
      var frac = total ? s.value / total : 0;
      var start = cum;
      cum += frac;
      return { s: s, frac: frac, start: start };
    });
    var circles = slices.map(function (sl) {
      var len = Math.max(sl.frac * CIRC - GAP, 0);
      var dimmed = f.seg !== "all" && f.seg !== sl.s.id;
      var active = state.hoverSeg === sl.s.id || f.seg === sl.s.id;
      return '<circle class="seg-' + sl.s.idx + '" data-action="seg" data-seg="' + sl.s.id + '" cx="100" cy="100" r="' + R + '" fill="none" stroke-width="' + (active ? 32 : 26) +
        '" stroke-dasharray="' + len.toFixed(2) + " " + (CIRC - len).toFixed(2) + '" stroke-dashoffset="' + (-(sl.start * CIRC) - GAP / 2).toFixed(2) + '" opacity="' + (dimmed && state.hoverSeg !== sl.s.id ? 0.3 : 1) + '"/>';
    }).join("");
    var list = m.mix.map(function (s) {
      var on = f.seg === s.id;
      return '<li><button class="seg-btn seg-' + s.idx + '" type="button" data-action="seg" data-seg="' + s.id + '" aria-pressed="' + on + '"><span class="seg-sw"></span><span class="seg-btn__name">' +
        esc(t(s.key)) + '</span><span class="seg-btn__pct num">' + s.pct.toFixed(1) + '%</span><span class="seg-btn__val num">' + esc(compactText(s.value)) + "</span></button></li>";
    }).join("");
    $("mix").innerHTML = cardHead("pie", t("mix.title"), t("mix.subtitle")) +
      '<div class="donut"><svg viewBox="0 0 200 200" role="img" aria-label="' + esc(t("mix.aria")) + '"><circle class="donut__track" cx="100" cy="100" r="' + R + '" fill="none" stroke-width="26" style="cursor:default"/>' +
      circles + '</svg><div class="donut__center" id="donut-center"><div>' + donutCenter(m) + "</div></div></div>" + '<ul class="seg-list">' + list + "</ul>";
  }

  /* ====================================================================
     RENDER: transactions
     ==================================================================== */
  var TX_COLUMNS = [["tx.no", "no"], ["tx.date", "date"], ["tx.party", "party"], ["tx.segment", "segment"], ["tx.kind", "kind"], ["tx.status", "status"], ["tx.amount", "amount"]];

  function txComparator() {
    var key = state.sort.key;
    var dir = state.sort.dir === "asc" ? 1 : -1;
    function val(r) {
      switch (key) {
        case "no": return r.no;
        case "party": return r.customer;
        case "segment": return t(SEGMENTS[SEG_INDEX[r.seg]].key);
        case "kind": return t("kind." + r.kind);
        case "status": return t("status." + r.status);
        case "amount": return r.amount;
        default: return r.ord;
      }
    }
    return function (a, b) {
      var x = val(a), y = val(b);
      var c = typeof x === "number" ? x - y : String(x).localeCompare(String(y), lang, { numeric: true });
      return dir * c || b.ord - a.ord || b.no.localeCompare(a.no);
    };
  }

  /** Same column again flips the direction; a new column starts newest/largest first for date and amount, A to Z otherwise. */
  function setSort(key) {
    var s = state.sort;
    if (s.key === key) state.sort = { key: key, dir: s.dir === "asc" ? "desc" : "asc" };
    else state.sort = { key: key, dir: key === "date" || key === "amount" ? "desc" : "asc" };
    renderTransactions();
  }

  function renderTransactions() {
    var f = state.filters;
    var rows = INVOICES.filter(function (i) {
      return i.month >= f.from && i.month <= f.to && (f.seg === "all" || i.seg === f.seg) && (state.branch === "all" || i.branch === state.branch);
    }).sort(txComparator());
    var visible = state.allTx ? rows : rows.slice(0, PREVIEW);
    var action = rows.length > PREVIEW
      ? '<button class="outline-btn" type="button" data-action="toggle-tx" aria-expanded="' + state.allTx + '">' +
        esc(state.allTx ? t("tx.showLatest", { n: PREVIEW }) : t("tx.showAll", { n: intText(rows.length) })) + "</button>"
      : "";
    var head = TX_COLUMNS.map(function (c) {
      var on = state.sort.key === c[1];
      return '<th scope="col"' + (on ? ' aria-sort="' + (state.sort.dir === "asc" ? "ascending" : "descending") + '"' : "") + '><button class="th-sort" type="button" data-action="sort" data-key="' +
        c[1] + '">' + esc(t(c[0])) + svgIcon("chevron") + "</button></th>";
    }).join("");
    var isLatest = state.sort.key === "date" && state.sort.dir === "desc";
    var body = visible.length === 0
      ? '<tr><td class="td-empty" colspan="7">' + esc(t("tx.empty")) + "</td></tr>"
      : visible.map(function (r) {
        return "<tr><td class=\"td-no\"><span class=\"num\">" + esc(r.no) + '</span></td><td class="td-muted"><span class="num">' + fmtDate(r) + '</span></td><td class="td-name">' + esc(r.customer) +
          '</td><td class="td-muted">' + esc(t(SEGMENTS[SEG_INDEX[r.seg]].key)) + '</td><td><span class="badge badge--' + r.kind + '">' + esc(t("kind." + r.kind)) +
          '</span></td><td><span class="badge badge--' + r.status + '">' + esc(t("status." + r.status)) + '</span></td><td class="td-amount">' + money(r.amount) + "</td></tr>";
      }).join("");
    var foot = rows.length > PREVIEW
      ? '<p class="section-footnote">' + esc(state.allTx ? t("tx.countAll", { total: intText(rows.length) })
        : t("tx.countSome", { shown: visible.length, total: intText(rows.length), hidden: intText(rows.length - visible.length) })) + "</p>"
      : "";
    $("transactions").innerHTML = cardHead("swap", t("tx.title"), t(isLatest ? "tx.subtitle" : "tx.subtitleSorted", { n: PREVIEW }), action) +
      '<div class="table-wrap"><table><thead><tr>' + head + "</tr></thead><tbody>" + body + "</tbody></table></div>" + foot;
  }

  /* ====================================================================
     ASK WETHAQ (rule-based, answers only from the numbers on this page)
     ==================================================================== */
  function scopeText() { return periodLabel(state.filters) + " · " + segLabel(state.filters); }
  function cur(n) { return moneyText(n) + " " + CURRENCY(); }

  function answer(question) {
    var m = state.metrics;
    var q = normalizeAr(question);
    var has = function (re) { return re.test(q); };
    var scope = scopeText();
    var partial = m.hasPartial ? t("ans.partial", { day: PARTIAL_DAY }) : "";

    if (has(/^(مرحبا|اهلا|السلام|هلا|صباح|مساء|hi\b|hello|hey)/) && q.length < 25) return t("ans.hello");
    if (has(/قارن|مقارنه|compare/)) {
      return t("ans.compare", { scope: scope, sales: cur(m.sales), purchases: cur(m.purchases), diff: cur(m.sales - m.purchases),
        ratio: (m.sales ? (m.purchases / m.sales) * 100 : 0).toFixed(1) }) + partial;
    }
    if (has(/ربح|ارباح|خساره|صافي|هامش|profit|net|margin|loss/)) {
      return t("ans.profit", { label: m.net < 0 ? t("pnl.netLoss") : t("pnl.netProfit"), scope: scope, net: cur(m.net),
        margin: (m.sales ? (m.net / m.sales) * 100 : 0).toFixed(1), sales: cur(m.sales), expenses: cur(m.expenses), trend: pctText(m.trend.net) }) + partial;
    }
    if (has(/مسود|draft/)) {
      return m.drafts.length ? t("ans.drafts", { n: m.drafts.length, scope: scope }) : t("ans.noDrafts", { scope: scope });
    }
    if (has(/مخزون|منخفض|نفاد|نفد|اصناف|صنف|نقص|ناقص|stock|inventory|low/)) {
      if (!m.lowStock.length) return t("ans.noLowStock", { total: m.inventoryTotal });
      return t("ans.lowStock", {
        n: m.lowStock.length, total: m.inventoryTotal,
        items: m.lowStock.slice(0, 3).map(function (i) { return "• " + t(i.key) + ": " + t("inv.qty", { qty: i.qty, min: i.min, unit: t(i.unit) }); }).join("\n"),
      });
    }
    if (has(/عميل|عملاء|ذمم|مدين|زبون|زبائن|customer|debtor|owe|receivable/)) {
      var top = m.customers[0];
      return t("ans.customers", { scope: scope, recv: cur(m.recv), name: top.name, balance: cur(top.balance), pct: top.pct.toFixed(1) });
    }
    if (has(/مورد|دائن|التزام|supplier|payable/)) return t("ans.pay", { scope: scope, pay: cur(m.pay), trend: pctText(m.trend.pay) });
    if (has(/مشتريات|شراء|purchase/)) return t("ans.purchases", { scope: scope, purchases: cur(m.purchases), trend: pctText(m.trend.purchases) }) + partial;
    if (has(/مبيعات|ايراد|بيع|دخل|sales|revenue/)) return t("ans.sales", { scope: scope, sales: cur(m.sales), trend: pctText(m.trend.sales) }) + partial;
    return t("ans.unknown");
  }

  /* ====================================================================
     SIDE CHAT
     ==================================================================== */
  var chat = { open: false, typing: false, timer: null, msgs: [{ role: "bot", key: "ans.hello" }] };

  // keep numbers and codes (5W-30, -26,000.00) as left-to-right runs inside Arabic text
  var TOKEN = /-?[A-Za-z0-9](?:[A-Za-z0-9.,+%-]*[A-Za-z0-9%])?/g;

  function richInto(el, text) {
    var last = 0, m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(text)) !== null) {
      if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
      var span = document.createElement("span");
      span.className = "num";
      span.textContent = m[0];
      el.appendChild(span);
      last = m.index + m[0].length;
    }
    if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
  }

  function updateSend() {
    $("chat-send").disabled = chat.typing || !$("chat-input").value.trim();
  }

  function renderChat() {
    var box = $("chat-msgs");
    box.textContent = "";
    chat.msgs.forEach(function (msg) {
      var d = document.createElement("div");
      d.className = "msg msg--" + msg.role;
      richInto(d, msg.key ? t(msg.key) : msg.text);
      box.appendChild(d);
    });
    if (chat.typing) {
      var ty = document.createElement("div");
      ty.className = "msg msg--bot msg--typing";
      ty.setAttribute("aria-label", t("chat.typing"));
      ty.innerHTML = "<span></span><span></span><span></span>";
      box.appendChild(ty);
    }
    box.scrollTop = box.scrollHeight;
    updateSend();
  }

  function setChatOpen(open) {
    chat.open = open;
    $("chat").hidden = !open;
    $("chat-fab").setAttribute("aria-expanded", String(open));
    $("chat-fab-open").hidden = open;
    $("chat-fab-close").hidden = !open;
    if (open) { renderChat(); $("chat-input").focus(); }
  }

  function sendChat(text) {
    var q = text.trim();
    if (!q || chat.typing) return;
    chat.msgs.push({ role: "user", text: q });
    $("chat-input").value = "";
    chat.typing = true;
    renderChat();
    window.clearTimeout(chat.timer);
    chat.timer = window.setTimeout(function () {
      chat.msgs.push({ role: "bot", text: answer(q) });
      chat.typing = false;
      renderChat();
    }, 650);
  }

  /** The inline "Ask Wethaq" card hands its question to the side chat. */
  function ask(text) {
    if (!text.trim()) return;
    setChatOpen(true);
    sendChat(text);
  }

  /* ====================================================================
     RENDER ALL + EVENTS
     ==================================================================== */
  function render() {
    state.metrics = computeMetrics(state.filters);
    var m = state.metrics;
    renderFilters();
    renderKpis(m);
    renderSales(m);
    renderFollowUp(m);
    renderTrend(m);
    renderPnl(m);
    renderCustomers(m);
    renderInventory(m);
    renderMix(m);
    renderTransactions();
  }

  function setFilters(patch) {
    var f = state.filters;
    var next = { from: f.from, to: f.to, seg: f.seg };
    Object.keys(patch).forEach(function (k) { next[k] = patch[k]; });
    state.filters = next;
    state.hoverLine = null;
    render();
  }

  function scrollToId(id) {
    var el = document.getElementById(id);
    if (!id || id === "top" || !el) window.scrollTo({ top: 0, behavior: "smooth" });
    else el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function applyLang() {
    W.i18n.apply(lang, DICT[lang]);
    $("lang-toggle-label").textContent = lang === "ar" ? "EN" : "AR";
    document.title = t("topbar.title") + " · Wethaq";
    var logo = document.querySelector(".sidebar__logo img");
    if (logo) logo.src = "../../shared/assets/wethaq-lockup-" + lang + ".svg";
    fillSelects();
    document.querySelectorAll('.navitem[aria-disabled="true"]').forEach(function (n) { n.title = t("nav.soon"); });
    render();
    renderChat();
    syncTopbarOffset();
  }

  /** Selector that finds an element again after its card was re-rendered (all data-* except the question text). */
  function refindSelector(el) {
    var s = "";
    Array.prototype.forEach.call(el.attributes, function (at) {
      if (at.name.indexOf("data-") === 0 && at.name !== "data-q") s += "[" + at.name + '="' + at.value.replace(/"/g, '\\"') + '"]';
    });
    return s;
  }

  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-action]");
    if (!el) return;
    var a = el.getAttribute("data-action");
    var again = refindSelector(el);
    if (a === "preset") setFilters({ from: Number(el.getAttribute("data-from")), to: Number(el.getAttribute("data-to")) });
    else if (a === "seg") setFilters({ seg: state.filters.seg === el.getAttribute("data-seg") ? "all" : el.getAttribute("data-seg") });
    else if (a === "toggle-opex") { state.openOpex = !state.openOpex; renderPnl(state.metrics); }
    else if (a === "toggle-low") { state.allLow = !state.allLow; renderInventory(state.metrics); }
    else if (a === "toggle-tx") { state.allTx = !state.allTx; renderTransactions(); }
    else if (a === "sort") setSort(el.getAttribute("data-key"));
    else if (a === "goto") scrollToId(el.getAttribute("data-target"));
    else if (a === "ask-chip") ask(el.getAttribute("data-q"));
    else if (a === "chat-chip") sendChat(el.getAttribute("data-q"));
    // A re-render replaces the clicked button; give keyboard focus back to its new twin.
    if (!el.isConnected && document.activeElement === document.body) {
      var twin = document.querySelector(again);
      if (twin) twin.focus();
    }
  });

  $("from-select").addEventListener("change", function (e) {
    var from = Number(e.target.value);
    setFilters({ from: from, to: Math.max(from, state.filters.to) });
  });
  $("to-select").addEventListener("change", function (e) {
    var to = Number(e.target.value);
    setFilters({ to: to, from: Math.min(to, state.filters.from) });
  });
  $("seg-select").addEventListener("change", function (e) { setFilters({ seg: e.target.value }); });
  $("branch-select").addEventListener("change", function (e) { state.branch = e.target.value; state.allTx = false; renderTransactions(); enhanceSelects(); });
  $("reset-filters").addEventListener("click", function () { setFilters({ from: DEFAULT_FILTERS.from, to: DEFAULT_FILTERS.to, seg: DEFAULT_FILTERS.seg }); });
  $("ask-form").addEventListener("submit", function (e) { e.preventDefault(); ask($("ask-input").value); $("ask-input").value = ""; });
  $("chat-form").addEventListener("submit", function (e) { e.preventDefault(); sendChat($("chat-input").value); });
  $("chat-input").addEventListener("input", updateSend);
  $("chat-fab").addEventListener("click", function () { setChatOpen(!chat.open); });
  $("chat-close").addEventListener("click", function () { setChatOpen(false); $("chat-fab").focus(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && chat.open) { setChatOpen(false); $("chat-fab").focus(); }
  });
  $("lang-toggle").addEventListener("click", function () {
    lang = lang === "ar" ? "en" : "ar";
    W.i18n.save(lang);
    applyLang();
  });

  document.querySelectorAll(".navitem").forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      var nav = a.getAttribute("data-nav");
      if (nav === "assistant") { setChatOpen(true); return; }
      if (a.getAttribute("aria-disabled") === "true") return; // no page or section for it yet
      document.querySelectorAll(".navitem").forEach(function (n) { n.removeAttribute("aria-current"); });
      a.setAttribute("aria-current", "page");
      if (nav !== "settings") scrollToId((a.getAttribute("href") || "").slice(1)); // settings page does not exist yet
    });
  });

  /* line chart hover: nearest month to the pointer */
  document.addEventListener("pointermove", function (e) {
    var svg = e.target.closest && e.target.closest(".lchart svg");
    if (!svg || !state.metrics) return;
    var rect = svg.getBoundingClientRect();
    var px = ((e.clientX - rect.left) / rect.width) * LC.W;
    var g = lineGeom(state.metrics.rows);
    var best = 0, bd = Infinity;
    for (var i = 0; i < g.n; i++) {
      var d = Math.abs(g.x(i) - px);
      if (d < bd) { bd = d; best = i; }
    }
    if (best !== state.hoverLine) { state.hoverLine = best; renderTrend(state.metrics); }
  });
  document.addEventListener("pointerout", function (e) {
    var svg = e.target.closest && e.target.closest(".lchart");
    if (svg && state.hoverLine !== null && !(e.relatedTarget && svg.contains(e.relatedTarget))) {
      state.hoverLine = null;
      renderTrend(state.metrics);
    }
  });

  /* donut hover: highlight a slice and show its share in the centre */
  document.addEventListener("mouseover", function (e) {
    var el = e.target.closest && e.target.closest("#mix [data-seg]");
    var id = el ? el.getAttribute("data-seg") : null;
    if (id !== state.hoverSeg) { state.hoverSeg = id; if (state.metrics) renderMix(state.metrics); }
  });
  document.addEventListener("mouseout", function (e) {
    var el = e.target.closest && e.target.closest("#mix [data-seg]");
    if (el && state.hoverSeg !== null && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("#mix [data-seg]"))) {
      state.hoverSeg = null;
      renderMix(state.metrics);
    }
  });

  /* The sticky table header sits right under the topbar, whose height changes with wrapping and language. */
  function syncTopbarOffset() {
    document.documentElement.style.setProperty("--topbar-offset", $("top").offsetHeight + "px");
  }
  window.addEventListener("resize", syncTopbarOffset);

  /* ---------- Init ---------- */
  var user = session.user || {};
  $("user-name").textContent = user.name || user.full_name || user.email || "—";
  var roleEl = document.querySelector(".user-card__role");
  if (user.role) { roleEl.removeAttribute("data-i18n"); roleEl.textContent = String(user.role); } // no placeholder text when the role is unknown
  else roleEl.hidden = true;
  applyLang();
})();
