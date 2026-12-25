"""Every sentence and label the server writes, in both languages. The model never writes a label or a refusal."""

AR, EN = 0, 1


def pick(pair, language: str) -> str:
    return pair[AR if language == "ar" else EN]


# Columns and figures of the facts: title and format. The balances of the dashboard also subtract payments that are not
# allocated to an invoice, so they are smaller than what open_receivables adds up; their names say so.
FIELDS = {
    "total": (("الإجمالي", "Total"), None),
    "value": (("القيمة", "Value"), None),
    "count": (("العدد", "Count"), "integer"),
    "code": (("الكود", "Code"), None),
    "name": (("الاسم", "Name"), None),
    "status": (("الحالة", "Status"), None),
    "invoice_count": (("عدد الفواتير", "Invoices"), "integer"),
    "oldest_invoice_date": (("أقدم فاتورة", "Oldest invoice"), None),
    "inbound": (("المقبوضات", "Received"), "currency"),
    "outbound": (("المدفوعات", "Paid"), "currency"),
    "net": (("الصافي", "Net"), "currency"),
    "warehouse": (("المخزن", "Warehouse"), None),
    "quantity": (("الكمية", "Quantity"), "quantity"),
    "reorder_point": (("حد إعادة الطلب", "Reorder point"), "quantity"),
    "estimated_value": (("القيمة التقديرية", "Estimated value"), "currency"),
    "low_stock_count": (("أرصدة عند الحد أو تحته", "At or below reorder point"), "integer"),
    "quantity_in": (("وارد", "In"), "quantity"),
    "quantity_out": (("منصرف", "Out"), "quantity"),
    "date": (("التاريخ", "Date"), None),
    "number": (("رقم المستند", "Document"), None),
    "type": (("النوع", "Type"), None),
    "section": (("القسم", "Section"), None),
    "account": (("الحساب", "Account"), None),
    "partner": (("الطرف", "Partner"), None),
    "debit": (("مدين", "Debit"), "currency"),
    "credit": (("دائن", "Credit"), "currency"),
    "balance": (("الرصيد", "Balance"), "currency"),
    "net_profit": (("صافي الربح", "Net profit"), "currency"),
    "income": (("الإيرادات", "Income"), "currency"),
    "expenses": (("المصروفات", "Expenses"), "currency"),
    "assets": (("الأصول", "Assets"), "currency"),
    "liabilities": (("الالتزامات", "Liabilities"), "currency"),
    "equity": (("حقوق الملكية", "Equity"), "currency"),
    "total_sales": (("إجمالي المبيعات", "Total sales"), "currency"),
    "total_purchases": (("إجمالي المشتريات شامل الشحن والتخليص", "Total purchases with shipping and clearance"), "currency"),
    "customers_receivable": (("رصيد العملاء بعد كل المقبوضات", "Customer balance after all receipts"), "currency"),
    "suppliers_payable": (("رصيد الموردين بعد كل المدفوعات", "Supplier balance after all payments"), "currency"),
    "low_stock_products": (("أصناف عند حد إعادة الطلب", "Products at reorder point"), "integer"),
}

# What a total of each tool is, by metric.
MEASURES = {
    ("sales_summary", "revenue"): ("المبيعات", "Sales"),
    ("sales_summary", "quantity"): ("الكمية المباعة", "Units sold"),
    ("sales_summary", "invoice_count"): ("عدد فواتير المبيعات", "Sales invoices"),
    ("purchases_summary", "amount"): ("المشتريات", "Purchases"),
    ("purchases_summary", "quantity"): ("الكمية المشتراة", "Units bought"),
    ("purchases_summary", "invoice_count"): ("عدد فواتير المشتريات", "Purchase invoices"),
    ("payments_summary", "inbound"): ("المقبوضات", "Payments received"),
    ("payments_summary", "outbound"): ("المدفوعات", "Payments made"),
    ("payments_summary", None): ("المقبوضات والمدفوعات", "Payments received and made"),
    ("open_receivables", None): ("المستحق على العملاء", "Owed by customers"),
    ("open_payables", None): ("المستحق للموردين", "Owed to suppliers"),
    ("income_statement", None): ("قائمة الدخل", "Income statement"),
    ("balance_sheet", None): ("الميزانية العمومية", "Balance sheet"),
    ("trial_balance", None): ("ميزان المراجعة", "Trial balance"),
    ("general_ledger", None): ("دفتر الأستاذ", "General ledger"),
    ("warehouse_balances", "low_stock"): ("أصناف عند حد إعادة الطلب أو تحته", "Products at or below their reorder point"),
    ("warehouse_balances", None): ("أرصدة المخزون", "Stock balances"),
    ("product_movements", None): ("حركات المخزون", "Stock movements"),
    ("dashboard_summary", None): ("ملخص الشركة", "Company summary"),
    ("lookup_entity", None): ("نتائج البحث", "Search results"),
}

GROUPS = {
    "month": ("الشهر", "Month"),
    "customer": ("العميل", "Customer"),
    "supplier": ("المورد", "Supplier"),
    "product": ("الصنف", "Product"),
    "category": ("التصنيف", "Category"),
    "branch": ("الفرع", "Branch"),
    "method": ("طريقة الدفع", "Method"),
    "partner": ("الطرف", "Partner"),
}
BY = ("حسب", "by")

SOURCES = {
    "sales_summary": ("فواتير المبيعات المرحّلة", "Posted sales invoices"),
    "purchases_summary": ("فواتير المشتريات المرحّلة", "Posted purchase invoices"),
    "open_receivables": ("فواتير المبيعات المرحّلة والمدفوعات المخصصة لها", "Posted sales invoices and the payments allocated to them"),
    "open_payables": ("فواتير المشتريات المرحّلة والمدفوعات المخصصة لها", "Posted purchase invoices and the payments allocated to them"),
    "payments_summary": ("سندات القبض والصرف المرحّلة", "Posted receipts and payments"),
    "income_statement": ("القيود المرحّلة", "Posted journal entries"),
    "balance_sheet": ("القيود المرحّلة", "Posted journal entries"),
    "trial_balance": ("القيود المرحّلة", "Posted journal entries"),
    "general_ledger": ("القيود المرحّلة", "Posted journal entries"),
    "warehouse_balances": ("أرصدة المخزون الحالية", "Current stock balances"),
    "product_movements": ("حركات المخزون المرحّلة", "Posted stock movements"),
    "dashboard_summary": ("المستندات المرحّلة", "Posted documents"),
    "lookup_entity": ("سجلات الشركة", "Company records"),
}

# Values inside the rows that are codes, not names.
WORDS = {
    "uncategorized": ("بدون تصنيف", "Uncategorized"),
    "net_profit": ("صافي الربح", "Net profit"),
    "asset": ("أصول", "Asset"),
    "liability": ("التزامات", "Liability"),
    "equity": ("حقوق ملكية", "Equity"),
    "income": ("إيرادات", "Income"),
    "expense": ("مصروفات", "Expense"),
    "IN": ("وارد", "In"),
    "OUT": ("منصرف", "Out"),
    "TRANSFER": ("تحويل", "Transfer"),
    "cash": ("نقدًا", "Cash"),
    "bank": ("تحويل بنكي أو شيك", "Bank transfer or cheque"),
    "active": ("نشط", "Active"),
    "inactive": ("موقوف", "Inactive"),
}

COMPARED_WITH = {
    "day": ("عن اليوم السابق", "vs previous day"),
    "month": ("عن الشهر السابق", "vs previous month"),
    "month_days": ("عن نفس الأيام من الشهر السابق", "vs same days of previous month"),
    "quarter": ("عن الربع السابق", "vs previous quarter"),
    "quarter_days": ("عن نفس الأيام من الربع السابق", "vs same days of previous quarter"),
    "year": ("عن السنة السابقة", "vs previous year"),
    "year_days": ("عن نفس الأيام من السنة السابقة", "vs same days of previous year"),
    "days": ("عن الفترة السابقة بنفس الطول", "vs previous period of the same length"),
}

NOTES = {
    "branch_excludes_company_expenses": (
        "الأرقام لفرعك فقط، ولا تشمل المصروفات المسجّلة على مستوى الشركة.",
        "The figures cover your branch only, without expenses recorded for the whole company.",
    ),
    "own_branch_only": ("ترى أرقام فرعك فقط: {branch}.", "You see the figures of your own branch only: {branch}."),
    "not_balanced": ("تنبيه: الإجماليات غير متوازنة، راجع القيود.", "Note: the totals do not balance. Check the entries."),
}
CUT = ("يعرض الجدول {shown} من {all}.", "The table shows {shown} of {all}.")

NO_DOCUMENTS = ("لا توجد مستندات مرحّلة {period}.", "There are no posted documents {period}.")
MONTHS = (
    ("يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"),
    ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"),
)


def period(start, end, language: str) -> str:
    """The days of an answer as people say them: a month by its name, a year by its number, otherwise from and to."""
    ar, names = language == "ar", pick(MONTHS, language)
    last = f"{end.day} {names[end.month - 1]} {end.year}"
    if start is None:
        return f"حتى {last}" if ar else f"up to {last}"
    if start == end:
        return f"يوم {last}" if ar else f"on {last}"
    if start.day == 1 and (end + end.resolution).day == 1 and start.year == end.year:
        if start.month == end.month:
            return f"في {names[end.month - 1]} {end.year}" if ar else f"in {names[end.month - 1]} {end.year}"
        if (start.month, end.month) == (1, 12):
            return f"في {end.year}" if ar else f"in {end.year}"
    first = f"{start.day} {names[start.month - 1]}" + (f" {start.year}" if start.year != end.year else "")
    return f"من {first} إلى {last}" if ar else f"from {first} to {last}"


CLARIFY = {
    "missing_period": ("عن أي فترة؟ مثلًا: هذا الشهر، أو الربع الماضي، أو من 2026-01-01 إلى 2026-03-31.", "For which period? For example: this month, last quarter, or 2026-01-01 to 2026-03-31."),
    "ambiguous_entity": ("وجدت أكثر من نتيجة. أيها تقصد؟", "I found more than one match. Which one do you mean?"),
    "entity_not_found": ("لم أجد «{name}». اكتب الاسم أو الكود كما هو في النظام.", "I could not find “{name}”. Write the name or code as it is in the system."),
    "unknown_metric": ("ما الرقم الذي تريده؟ مثلًا: قيمة المبيعات، أو الكمية، أو عدد الفواتير.", "Which figure do you need? For example: sales value, units, or number of invoices."),
    "too_broad": ("اختر حسابًا أو طرفًا واحدًا، أو فترة لا تزيد على شهر.", "Choose one account or partner, or a period of one month or less."),
}
