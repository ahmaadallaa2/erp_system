# نموذج البيانات المحاسبي والتشغيلي — وثاق

> الحالة: مسودة تصميم للمراجعة قبل بناء أي تحليلات جديدة (أعلى المنتجات مبيعاً، تصحيح صافي الربح).
> الأرقام في الأمثلة توضيحية فقط وليست بيانات الشركة. أسماء الجداول والأعمدة مقترحة بصيغة SQL عامة وتتكيف مع تقنية الباك إند المختارة.

---

## 1. الهدف والنطاق

الداشبورد الحالي مبني على بيانات مجمعة شهرياً، وهذا لا يكفي لثلاثة أسئلة تجارية أساسية:

1. **ما المنتجات الأعلى مبيعاً؟** تحتاج بنود الفواتير (منتج، كمية، وحدة، قيمة).
2. **كم ربحنا فعلاً؟** تحتاج تكلفة البضاعة المباعة (COGS) وقت كل بيع، وليس إجمالي المشتريات.
3. **كم لنا وكم علينا؟** تحتاج فصل حالة المستند عن حالة السداد.

يغطي هذا الملف: الكيانات، طريقة تقييم المخزون، حالات المستندات، تعريفات مؤشرات الداشبورد، واستعلام أعلى المنتجات. لا يغطي: دليل الحسابات الكامل والقيود اليومية (GL)، الضرائب التفصيلية، الأصول الثابتة، الرواتب.

## 2. القرارات المعتمدة

| البند | القرار |
|---|---|
| ألوان مؤشرات الداشبورد | المبيعات: إيجابي عند الزيادة. المشتريات والذمم والمستحقات: محايدة حتى تتوفر بيانات التأخير |
| العملة | لا نفترض عملة. تُخزَّن كإعداد حقيقي للشركة في الباك إند (`company_settings.base_currency_code`) |
| طريقة حساب COGS | Moving Weighted Average كاقتراح للـ MVP، مع تصميم يسمح بإضافة FIFO لاحقاً |
| أعلى المنتجات مبيعاً | تُبنى بعد توفر بنود الفواتير |
| توزيع المبيعات حسب الفئة | يبقى حالياً في أسفل الداشبورد، وينتقل لصفحة المبيعات عند وجودها |

> تأكيد طريقة التقييم النهائية مرهون بالسياسة المحاسبية المعتمدة للشركة. التصميم أدناه يحفظ ما يلزم للتحول إلى FIFO دون إعادة بناء.

## 3. مبادئ التصميم

1. **تكلفة وقت البيع تُسجَّل ولا تُحسب لاحقاً.** كل بند بيع يحفظ `unit_cost_at_sale` و`cogs_amount` لحظة الترحيل. لا يُحسب ربح تاريخي من متوسط التكلفة الحالي.
2. **المخزون يُشتق من دفتر حركات واحد** (`stock_movements`). رصيد الصنف هو مجموع حركاته. لا يُعدَّل الرصيد مباشرة.
3. **حالة المستند منفصلة عن حالة السداد.** الفاتورة المعتمدة غير المدفوعة تبقى مبيعات مثبتة.
4. **المستندات المرحَّلة لا تُعدَّل.** التصحيح يتم بمستند عكسي (مرتجع/إشعار) ثم مستند جديد.
5. **الكميات تُخزَّن بوحدة الأساس للمنتج** ويُحتفظ بالوحدة والكمية الأصلية للعرض.
6. **المبالغ تُخزَّن بعملة المستند وبعملة الشركة الأساسية معاً.**
7. **التحليلات تقرأ المبالغ قبل الضريبة** (`*_net`)، إلا إذا حدد المنتج غير ذلك (انظر الأسئلة المفتوحة).
8. **الفئة والفرع من بيانات البند والمستند**، وليس مشتقين من رقم الفاتورة.

## 4. خريطة الكيانات

```text
company_settings            branches ──┐             product_categories
                                       │                    │
parties (customers/suppliers)          │              products ── units_of_measure
      │                                │                 │
      ├── sales_invoices ──< sales_invoice_lines >────────┤
      │         └──< payment_allocations >── payments     │
      ├── sales_returns ──< sales_return_lines >──────────┤
      │                                                   │
      ├── purchase_invoices ──< purchase_invoice_lines >──┤
      ├── purchase_returns ──< purchase_return_lines >────┤
      │                                                   │
      └──────────────  stock_movements  (دفتر الحركات)  ──┘
                              │
                       product_stock  (رصيد + متوسط التكلفة لكل صنف/مخزن)

operating_expenses            (المصروفات التشغيلية: بند، فرع، تاريخ، مبلغ)
```

## 5. تفاصيل الجداول

### 5.1 company_settings

| العمود | النوع | ملاحظات |
|---|---|---|
| company_id | PK | |
| base_currency_code | char(3) | ISO 4217. **مطلوب، بلا قيمة افتراضية.** مصدر وحيد لعملة العرض في الداشبورد |
| inventory_valuation_method | enum | `moving_average` (MVP) \| `fifo` لاحقاً |
| allow_negative_stock | bool | الافتراضي `false` |
| stock_lock_date | date \| null | لا يُرحَّل مستند مخزني بتاريخ قبلها |
| fiscal_year_start_month | int | |

### 5.2 branches, product_categories, units_of_measure

- `branches(id, name, code, is_active)`. لكل مخزن `warehouses.branch_id`.
- `product_categories(id, name, parent_id)` — هذا هو "الفئة" في فلتر الداشبورد (يقابل `segments` في البيانات التجريبية).
- `units_of_measure(id, code, name)` مثل: قطعة، لتر، عبوة، كرتونة.
- `product_uom_conversions(product_id, uom_id, factor_to_base)` — مثال: كرتونة = 12 قطعة.

### 5.3 products

| العمود | ملاحظات |
|---|---|
| id, sku, name | |
| category_id | FK إلى `product_categories` |
| base_uom_id | وحدة الأساس لكل الكميات المخزنة |
| track_inventory | false للخدمات |
| is_active | |

> لا يوجد عمود `average_cost` على `products` كمصدر للحقيقة. متوسط التكلفة الحالي يعيش في `product_stock` ويتغير مع الحركات. ما يصلح للتحليل التاريخي هو القيمة المسجَّلة على كل حركة.

### 5.4 parties

`parties(id, type: customer|supplier|both, name, tax_no, credit_limit, payment_terms_days)`.

### 5.5 المبيعات

**sales_invoices**

| العمود | ملاحظات |
|---|---|
| id, number | رقم تسلسلي لكل شركة |
| party_id, branch_id, warehouse_id | |
| issue_date, due_date | `due_date = issue_date + payment_terms_days` افتراضياً |
| doc_status | `draft` \| `posted` \| `cancelled` |
| currency_code, exchange_rate | |
| subtotal_net, discount_total, tax_total, total_gross | بعملة المستند |
| total_net_base, total_gross_base | بعملة الشركة الأساسية |
| posted_at, posted_by | |

**sales_invoice_lines**

| العمود | ملاحظات |
|---|---|
| id, invoice_id, line_no | |
| product_id | |
| qty, uom_id, qty_base | الكمية الأصلية وما يقابلها بوحدة الأساس |
| unit_price, discount_amount | |
| line_net, line_tax, line_gross | بعملة المستند |
| line_net_base | بعملة الشركة. **هذا هو مصدر "قيمة المبيعات" في التحليلات** |
| unit_cost_at_sale | متوسط التكلفة لحظة الترحيل (لكل وحدة أساس) |
| cogs_amount | `qty_base × unit_cost_at_sale`، بعملة الشركة |

**sales_returns / sales_return_lines:** نفس البنية، مع `original_invoice_line_id` (اختياري لكن موصى به). تكلفة المرتجع تُستمد من `unit_cost_at_sale` للبند الأصلي إن وُجد، وإلا من متوسط التكلفة الحالي.

### 5.6 المشتريات

`purchase_invoices` و`purchase_invoice_lines` بنفس هيكل المبيعات، مع `unit_cost` و`line_net_base` بدل أسعار البيع، ولا حاجة لـ`cogs_amount`. وكذلك `purchase_returns` وبنودها.

> تكلفة الشراء الفعلية للصنف = صافي سعر الشراء + نصيبه من تكاليف الشحن/الجمارك إن وُجدت (`landed_cost_allocation`). في الـ MVP يمكن تجاهل التكاليف الإضافية على أن يوثَّق ذلك.

### 5.7 stock_movements (دفتر الحركات)

| العمود | ملاحظات |
|---|---|
| id, occurred_at, posted_at | `occurred_at` هو تاريخ المستند |
| product_id, warehouse_id | |
| movement_type | `purchase_receipt` \| `purchase_return` \| `sale_issue` \| `sale_return` \| `adjustment_in` \| `adjustment_out` \| `transfer_in` \| `transfer_out` \| `opening_balance` |
| qty_base | موجبة للدخول وسالبة للخروج |
| unit_cost | تكلفة الوحدة المستخدمة في الحركة |
| value | `qty_base × unit_cost` (بإشارة الحركة) |
| qty_after, avg_cost_after, value_after | لقطة الرصيد بعد الحركة (تدعم التدقيق وإعادة الحساب) |
| source_type, source_id, source_line_id | المستند والبند المسبب للحركة |
| reversal_of_id | للحركات العكسية |

### 5.8 product_stock

`product_stock(product_id, warehouse_id, qty_base, total_value, avg_cost)` — `avg_cost = total_value / qty_base`. جدول مشتق يمكن إعادة بنائه بالكامل من `stock_movements`.

### 5.9 المدفوعات

- `payments(id, party_id, direction: in|out, paid_at, amount, currency_code, method, branch_id, status)`
- `payment_allocations(payment_id, invoice_type, invoice_id, allocated_amount)`

**الرصيد المفتوح للفاتورة** = `total_gross − Σ allocations − Σ returns المخصصة لها`. لا يُخزَّن، أو يُخزَّن كحقل مخبَّأ (cache) يعاد حسابه.

### 5.10 operating_expenses

`operating_expenses(id, branch_id, expense_date, category, description, amount_net_base, status)` — لحين وجود دليل حسابات كامل.

## 6. قواعد Moving Weighted Average

لكل (منتج، مخزن): `avg_cost = total_value / qty_base`.

| الحركة | الكمية | القيمة | متوسط التكلفة |
|---|---|---|---|
| شراء | `+q` | `+ q × سعر الشراء` | يُعاد حسابه |
| بيع | `−q` | `− q × avg_cost الحالي` (هذه هي COGS) | لا يتغير |
| مرتجع بيع | `+q` | `+ q × unit_cost_at_sale` للبند الأصلي | يُعاد حسابه |
| مرتجع شراء | `−q` | `− q × تكلفة بند الشراء الأصلي` | يُعاد حسابه |
| تسوية جرد (زيادة) | `+q` | `+ q × avg_cost الحالي` (أو تكلفة يحددها المستخدم) | يُعاد حسابه |
| تسوية جرد (نقص) | `−q` | `− q × avg_cost الحالي` | لا يتغير |
| تحويل بين مخزنين | خروج ثم دخول | بتكلفة المخزن المرسِل | يُعاد حسابه في المستلِم |

### مثال توضيحي (أرقام وهمية)

| الحدث | الكمية | القيمة | الرصيد (كمية / قيمة) | متوسط التكلفة |
|---|---|---|---|---|
| شراء 100 × 10 | +100 | +1,000 | 100 / 1,000 | 10.00 |
| شراء 50 × 13 | +50 | +650 | 150 / 1,650 | 11.00 |
| بيع 30 | −30 | −330 (COGS) | 120 / 1,320 | 11.00 |
| مرتجع بيع 5 (بتكلفة 11) | +5 | +55 | 125 / 1,375 | 11.00 |
| مرتجع شراء 10 (بتكلفة 13) | −10 | −130 | 115 / 1,245 | 10.83 |

### قواعد حدّية

- **الرصيد السالب:** ممنوع افتراضياً (`allow_negative_stock = false`). إن سُمح به، يُستخدم آخر متوسط تكلفة معروف، ويُعلَّم الصنف للمراجعة.
- **مستندات بتاريخ سابق (backdating):** في الـ MVP لا يُرحَّل مستند مخزني بتاريخ قبل `stock_lock_date`. الترحيل بتاريخ سابق داخل الفترة المفتوحة يستلزم إعادة حساب الحركات اللاحقة لنفس الصنف، وتحدث بمهمة خلفية تُعيد كتابة `qty_after/avg_cost_after` و`unit_cost_at_sale/cogs_amount` للبنود المتأثرة. هذا قرار يجب اعتماده قبل التنفيذ.
- **التقريب:** التكلفة تُخزَّن بأربع خانات عشرية على الأقل، والمبالغ تُقرَّب عند التجميع فقط.
- **الخدمات:** منتجات `track_inventory = false` لا تنتج حركات ولا COGS.
- **قابلية التحول إلى FIFO:** يُضاف `stock_layers(movement_id, remaining_qty, unit_cost)` ويُستبدل تحديد `unit_cost` عند الصرف. بقية الجداول لا تتغير.

## 7. حالات المستندات وقواعد الاحتساب

**doc_status** (للمبيعات والمشتريات): `draft` ← `posted` ← (`cancelled` عبر مستند عكسي).

**payment_status** (مشتقة، غير مخزنة كحقيقة): `unpaid` \| `partial` \| `paid`. و`overdue` تُشتق من `due_date < اليوم` مع رصيد مفتوح.

| الحالة | تُحتسب في المبيعات/المشتريات؟ | تُحتسب في الذمم؟ |
|---|---|---|
| draft | لا | لا |
| posted، غير مدفوعة | **نعم** | نعم |
| posted، مدفوعة جزئياً | نعم | بالرصيد المفتوح |
| posted، مدفوعة | نعم | لا |
| cancelled | لا | لا |

> الحالات الحالية في الواجهة (`paid / due / overdue / draft`) تخلط حالة المستند بحالة السداد في قائمة واحدة. في النموذج الجديد يُفصل `doc_status` عن `payment_status`، وتُبنى الشارات في الواجهة من الاثنين معاً.

## 8. تعريفات مؤشرات الداشبورد

الفترة `[from, to]` والفرع والفئة تأتي من فلاتر الداشبورد. كل الصيغ بعملة الشركة الأساسية، وبمبالغ قبل الضريبة.

| المؤشر | التعريف |
|---|---|
| صافي المبيعات | Σ `line_net_base` لبنود فواتير بيع `posted` في الفترة − Σ بنود مرتجعات البيع `posted` في الفترة |
| صافي المشتريات | Σ بنود فواتير الشراء `posted` − Σ مرتجعات الشراء |
| COGS | Σ `cogs_amount` لبنود البيع − Σ تكلفة بنود مرتجع البيع، في الفترة |
| مجمل الربح | صافي المبيعات − COGS |
| المصروفات التشغيلية | Σ `operating_expenses.amount_net_base` المعتمدة في الفترة |
| **صافي الربح** | مجمل الربح − المصروفات التشغيلية |
| ذمم العملاء المدينة | Σ الرصيد المفتوح لفواتير البيع `posted` **كما في نهاية الفترة** (مؤشر رصيد وليس تدفق) |
| مستحقات الموردين | Σ الرصيد المفتوح لفواتير الشراء `posted` كما في نهاية الفترة |
| قيمة المخزون | Σ `product_stock.total_value` كما في التاريخ |
| أصناف تحت حد الطلب | عدد الأصناف التي `qty_base <= reorder_level` |

ملاحظات:

- مؤشرا الذمم والمستحقات **أرصدة بتاريخ معين**، ويجب أن تُكتب بوضوح في الواجهة ("كما في 31 ديسمبر") بدل أن تُعرض كأنها تتبع الفترة.
- **تأثير الفئة:** الفئة على مستوى المنتج، فالفاتورة الواحدة قد تضم فئات متعددة. فلتر الفئة يُطبَّق على البنود (`products.category_id`)، وبالتالي تُحسب المبيعات وCOGS على مستوى البند. أما الذمم فلا تُجزَّأ بالفئة إلا بتوزيع نسبي، ويجب تحديد ذلك.
- **الفرع:** من `branch_id` على المستند، وللمخزون من المخزن.

## 9. استعلام أعلى المنتجات مبيعاً

ترتيب افتراضي بقيمة المبيعات (لأن الوحدات مختلفة). الكمية تُعرض بوحدة الأساس إلى جانب القيمة.

```sql
WITH lines AS (
  SELECT l.product_id, l.line_net_base AS value, l.qty_base AS qty
  FROM sales_invoice_lines l
  JOIN sales_invoices i ON i.id = l.invoice_id
  WHERE i.doc_status = 'posted'
    AND i.issue_date BETWEEN :from AND :to
    AND (:branch_id IS NULL OR i.branch_id = :branch_id)
  UNION ALL
  SELECT l.product_id, -l.line_net_base, -l.qty_base
  FROM sales_return_lines l
  JOIN sales_returns r ON r.id = l.return_id
  WHERE r.doc_status = 'posted'
    AND r.issue_date BETWEEN :from AND :to
    AND (:branch_id IS NULL OR r.branch_id = :branch_id)
)
SELECT p.id, p.name, u.code AS uom,
       SUM(lines.value) AS sales_value,
       SUM(lines.qty)   AS sold_qty
FROM lines
JOIN products p ON p.id = lines.product_id
JOIN units_of_measure u ON u.id = p.base_uom_id
WHERE (:category_id IS NULL OR p.category_id = :category_id)
GROUP BY p.id, p.name, u.code
ORDER BY sales_value DESC
LIMIT 5;
```

استجابة الـ API المقترحة:

```json
{
  "period": { "from": "2025-12-01", "to": "2025-12-31" },
  "currency_code": "<من company_settings>",
  "sort": "sales_value",
  "items": [
    { "rank": 1, "product_id": "…", "name": "…", "sales_value": 0, "sold_qty": 0, "uom": "…" }
  ]
}
```

يُعاد استخدام نفس الهيكل لـ"أعلى المنتجات ربحاً" لاحقاً بجمع `cogs_amount` بدل القيمة فقط.

## 10. الفجوات في الداشبورد الحالي مقابل النموذج

| ما هو موجود في الكود الحالي | المطلوب في النموذج |
|---|---|
| `Invoice` فيه `seg` واحد لكل فاتورة | الفئة من `products.category_id` على مستوى البند |
| الفرع يُشتق من رقم الفاتورة (`branchOf` في `data.ts`) | `branch_id` على المستند |
| حالة واحدة `paid/due/overdue/draft` | `doc_status` + `payment_status` مشتقة |
| لا توجد بنود ولا منتجات ولا وحدات | `*_lines`, `products`, `units_of_measure` |
| `net = sales − purchases − opex` (`data.ts`) | `net = (sales − COGS) − opex` |
| العملة نص ثابت `ر.س` | `company_settings.base_currency_code` (الواجهة تقرأ `COMPANY_SETTINGS.currencyCode` الآن كقيمة تجريبية) |
| ذمم/مستحقات تعرض كسلسلة شهرية | رصيد بتاريخ نهاية الفترة |

## 11. ترتيب التنفيذ المقترح

1. تثبيت `company_settings` (العملة وطريقة التقييم) و`products` و`units_of_measure` و`product_categories`.
2. بنود فواتير البيع والشراء والمرتجعات، مع فصل `doc_status`.
3. `stock_movements` و`product_stock` وقواعد Moving Weighted Average، وتسجيل `unit_cost_at_sale`.
4. API أعلى المنتجات مبيعاً (القسم 9).
5. رسم أعلى المنتجات في الداشبورد، مرتبطاً بفلاتر الفترة والفرع والفئة.
6. تصحيح قائمة الدخل وصافي الربح (القسم 8) وإظهار الفرق للمستخدم عند الانتقال.

> الخطوات 1–3 تُبنى قبل أي رسم. الخطوة 6 تغيّر الأرقام المعروضة، فيُنصح بتنبيه المستخدمين عند التبديل.

## 12. أسئلة مفتوحة تحتاج قراراً

1. **السياسة المحاسبية:** هل Moving Weighted Average مقبول لدى الشركة، أم تُلزمها سياسة أو جهة مراجعة بـ FIFO؟
2. **العملة:** ما عملة الأساس الفعلية؟ وهل ستكون هناك فواتير بعملات أجنبية في المرحلة الأولى؟
3. **الضريبة:** هل الأرقام المعروضة حالياً تشمل ضريبة القيمة المضافة؟ التصميم يفترض أرقاماً قبل الضريبة.
4. **التواريخ السابقة:** هل يُسمح بترحيل مستندات مخزنية بتاريخ سابق؟ وإلى أي حد (`stock_lock_date`)؟
5. **الرصيد السالب:** هل يُسمح بالبيع بدون مخزون؟
6. **تكاليف الشراء الإضافية:** هل تدخل الشحن والجمارك في تكلفة المنتج من البداية؟
7. **المصروفات التشغيلية:** هل تُدار حالياً كجدول بسيط أم تأتي من دليل حسابات؟
8. **المخزون الافتتاحي:** من أين تأتي أرصدة وتكاليف بداية التشغيل (`opening_balance`)؟
9. **فئة الذمم:** هل نحتاج تجزئة الذمم بالفئة، أم تُخفى عند تفعيل فلتر الفئة؟
