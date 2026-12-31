"""The columns of each file: their names in the template, and what may be written in them."""

from dataclasses import dataclass, field

TEXT, NUMBER, WHOLE, CHOICE = "text", "number", "whole", "choice"


@dataclass(frozen=True)
class Column:
    key: str
    ar: str
    en: str
    kind: str = TEXT
    required: bool = False
    # Two decimals are kept. Only a balance may be below zero.
    signed: bool = False
    # {value: (Arabic, English)}
    choices: dict = field(default_factory=dict)
    hint_ar: str = ""
    hint_en: str = ""

    def title(self, lang):
        return getattr(self, lang) + (" *" if self.required else "")


CODE_HINT = {
    "hint_ar": "اتركه فارغًا ليُنشأ كود جديد. اكتب كودًا موجودًا لتعديل صاحبه: الخانة الفارغة لا تغيّر شيئًا.",
    "hint_en": "Leave it empty for a new code. Write an existing code to change that record: an empty cell changes nothing.",
}

PRODUCTS = [
    Column("code", "كود الصنف", "Code", **CODE_HINT),
    Column("name", "اسم الصنف", "Name", required=True),
    Column(
        "product_type", "النوع", "Type", CHOICE,
        choices={"storable": ("مخزني", "Stocked"), "consumable": ("مستهلك", "Consumable"), "service": ("خدمة", "Service")},
        hint_ar="فارغ: مخزني.", hint_en="Empty: stocked.",
    ),
    Column("category", "التصنيف", "Category", hint_ar="تصنيف غير موجود يُنشأ عند الحفظ.", hint_en="One that does not exist is created."),
    Column("unit", "الوحدة", "Unit", required=True, hint_ar="باسمها أو رمزها كما في صفحة الوحدات.", hint_en="Its name or symbol, as on the Units page."),
    Column("barcode", "الباركود", "Barcode"),
    Column("cost_price", "سعر التكلفة", "Cost price", NUMBER),
    Column("sale_price", "سعر البيع", "Sale price", NUMBER),
    Column("reorder_point", "حد الطلب", "Reorder point", NUMBER),
    Column("maximum_stock", "الحد الأقصى", "Maximum stock", NUMBER),
    Column("part_number", "رقم القطعة", "Part number"),
    Column("brand", "العلامة التجارية", "Brand"),
    Column("origin_country", "بلد المنشأ", "Country of origin"),
    Column("size", "المقاس", "Size"),
    Column("color", "اللون", "Colour"),
    Column("main_supplier", "المورد الرئيسي", "Main supplier", hint_ar="باسمه أو كوده كما في صفحة الموردين.", hint_en="Its name or code, as on the suppliers page."),
    Column(
        "tax_category", "الضريبة", "VAT", CHOICE,
        choices={"S": ("خاضع للضريبة", "Standard"), "Z": ("ضريبة صفرية", "Zero-rated"), "E": ("معفى", "Exempt")},
        hint_ar="فارغ: خاضع للضريبة. لا يؤثر إلا في شركة مسجلة في الضريبة.",
        hint_en="Empty: standard. It counts only in a company registered for VAT.",
    ),
    Column("description", "الوصف", "Description"),
]  # fmt: skip

PARTNERS = [
    Column("code", "الكود", "Code", **CODE_HINT),
    Column("name", "الاسم", "Name", required=True),
    Column(
        "partner_type", "النوع", "Type", CHOICE, required=True,
        choices={"customer": ("عميل", "Customer"), "supplier": ("مورد", "Supplier"), "both": ("عميل ومورد", "Both")},
    ),
    Column("phone", "الهاتف", "Phone"),
    Column("mobile", "الجوال", "Mobile"),
    Column("email", "البريد الإلكتروني", "Email"),
    Column("tax_number", "الرقم الضريبي", "Tax number"),
    Column("commercial_record", "السجل التجاري", "Commercial record"),
    Column("city", "المدينة", "City"),
    Column("address", "العنوان", "Address"),
    Column("street", "الشارع", "Street"),
    Column("building_number", "رقم المبنى", "Building number"),
    Column("district", "الحي", "District"),
    Column("postal_code", "الرمز البريدي", "Postal code"),
    Column("credit_limit", "حد الائتمان", "Credit limit", NUMBER, hint_ar="فارغ أو 0: بلا حد.", hint_en="Empty or 0: no limit."),
    Column("payment_days", "مهلة السداد بالأيام", "Payment days", WHOLE),
    Column(
        "initial_balance", "الرصيد الافتتاحي", "Opening balance", NUMBER, signed=True,
        hint_ar="ما على العميل لك، أو ما عليك للمورد.", hint_en="What the customer owes you, or what you owe the supplier.",
    ),
    Column("notes", "ملاحظات", "Notes"),
]  # fmt: skip

STOCK = [
    Column("code", "كود الصنف", "Code", hint_ar="الكود، أو الاسم في العمود التالي.", hint_en="The code, or the name in the next column."),
    Column("name", "اسم الصنف", "Name", hint_ar="يُستخدم عندما يكون الكود فارغًا.", hint_en="Used when the code is empty."),
    Column("quantity", "الكمية", "Quantity", NUMBER, required=True),
    Column(
        "unit_cost", "تكلفة الوحدة", "Unit cost", NUMBER,
        hint_ar="فارغ: سعر تكلفة الصنف.", hint_en="Empty: the cost price of the product.",
    ),
]  # fmt: skip

COLUMNS = {"products": PRODUCTS, "partners": PARTNERS, "stock": STOCK}
