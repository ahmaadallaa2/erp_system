"""Product catalogues of the two synthetic companies (spec §7.2, §7.3).

Each sub-category lists model templates and the fictional brands that carry
them; a product name is "<brand> <model>". Brands are invented. Prices are
cost ranges in SAR per sub-category; sale prices come from the category markup.

Company A sells home appliances (English model-style names), company B office
supplies (mostly Arabic names), per decision S-06.
"""

from decimal import Decimal as D

BRANDS_A = ["Arctiva", "Breezon", "Kalvor", "Mirelta", "Ostria"]
BRANDS_B = ["نوفا", "مداد", "سطور"]

# (top code, top name, [(sub code, sub name, cost_low, cost_high, models, brand_count)])
CATEGORIES_A = [
    ("AC", "Air Conditioning", D("1.25"), [
        ("AC-SPL", "Split AC", D("1400"), D("3800"),
         ["Split AC 12000 BTU", "Split AC 12000 BTU Inverter", "Split AC 18000 BTU",
          "Split AC 18000 BTU Inverter", "Split AC 24000 BTU", "Split AC 24000 BTU Inverter"], 3),
        ("AC-WIN", "Window AC", D("1100"), D("2200"), ["Window AC 18000 BTU", "Window AC 24000 BTU"], 2),
        ("AC-POR", "Portable AC", D("1300"), D("1800"), ["Portable AC 12000 BTU"], 5),
    ]),
    ("KIT", "Kitchen Appliances", D("1.22"), [
        ("KIT-REF", "Refrigerators", D("1500"), D("4500"),
         ["Refrigerator 14 cu.ft", "Refrigerator 18 cu.ft", "Refrigerator 22 cu.ft"], 4),
        ("KIT-COO", "Cookers", D("700"), D("1600"), ["Gas Cooker 4 Burner", "Gas Cooker 5 Burner"], 3),
        ("KIT-MIC", "Microwaves", D("250"), D("600"), ["Microwave 25 L", "Microwave 30 L"], 3),
        ("KIT-FRZ", "Freezers", D("1100"), D("2000"), ["Chest Freezer 200 L", "Chest Freezer 300 L"], 3),
        ("KIT-WAT", "Water Dispensers", D("350"), D("700"), ["Water Dispenser Hot & Cold"], 3),
    ]),
    ("LAU", "Laundry", D("1.20"), [
        ("LAU-WAS", "Washers", D("1100"), D("3200"),
         ["Washing Machine 7 kg Front Load", "Washing Machine 8 kg Front Load",
          "Washing Machine 10 kg Front Load"], 3),
        ("LAU-TOP", "Top Load Washers", D("900"), D("1900"),
         ["Washing Machine 9 kg Top Load", "Washing Machine 12 kg Top Load"], 2),
        ("LAU-DRY", "Dryers", D("1500"), D("2600"), ["Dryer 8 kg", "Dryer 9 kg"], 2),
    ]),
    ("TVA", "TV & Audio", D("1.18"), [
        ("TVA-TV", "Televisions", D("600"), D("4500"),
         ["LED TV 32 inch", "LED TV 43 inch", "LED TV 50 inch", "LED TV 55 inch", "LED TV 65 inch",
          "LED TV 43 inch Smart", "LED TV 55 inch Smart", "LED TV 65 inch Smart"], 3),
        ("TVA-SND", "Sound Systems", D("350"), D("1800"),
         ["Soundbar 2.1 ch", "Soundbar 5.1 ch", "Home Theater 5.1"], 2),
    ]),
    ("SMA", "Small Appliances", D("1.45"), [
        ("SMA-KET", "Kettles", D("60"), D("180"), ["Kettle 1.0 L", "Kettle 1.7 L"], 3),
        ("SMA-BLE", "Blenders", D("120"), D("400"), ["Blender 600 W", "Blender 1000 W"], 4),
        ("SMA-IRO", "Irons", D("90"), D("250"), ["Steam Iron 2200 W", "Steam Iron 2600 W"], 4),
        ("SMA-VAC", "Vacuum Cleaners", D("300"), D("900"), ["Vacuum Cleaner 1600 W", "Vacuum Cleaner 2000 W"], 4),
        ("SMA-FRY", "Air Fryers", D("250"), D("600"), ["Air Fryer 4 L", "Air Fryer 6 L"], 4),
        ("SMA-FAN", "Fans", D("80"), D("200"), ["Stand Fan 16 inch", "Table Fan 12 inch"], 4),
    ]),
]

# Unbranded products that form the planted clusters (SC-01, SC-02, SC-05).
CLUSTER_PRODUCTS_A = [
    ("AC-SPL", "Split AC 18000 BTU", D("2300")),
    ("AC-SPL", "Split AC 18000 BTU Inverter", D("2750")),
    ("AC-SPL", "Split AC 24000 BTU", D("3100")),
    ("TVA-TV", "LED TV 55 inch", D("1650")),
    ("TVA-TV", "LED TV 55 inch Smart", D("1950")),
    ("SMA-KET", "Kettle K-200", D("85")),
    ("SMA-KET", "Kettle K-2000", D("140")),
]

SERVICES_A = [
    ("SRV", "Services", [
        ("Installation - Split AC", D("150.00")),
        ("Installation - Washing Machine", D("120.00")),
        ("Delivery - Standard", D("50.00")),
        ("Delivery - Express", D("100.00")),
        ("Extended Warranty 1 Year", D("199.00")),
        ("Extended Warranty 2 Years", D("349.00")),
    ]),
]

CATEGORIES_B = [
    ("PAP", "الورق", D("1.40"), [
        ("PAP-CPY", "ورق تصوير", D("12"), D("45"),
         ["ورق تصوير A4 70 جرام", "ورق تصوير A4 80 جرام", "ورق تصوير A3 80 جرام"], 3),
        ("PAP-NTB", "دفاتر", D("4"), D("18"),
         ["دفتر سلك 60 ورقة", "دفتر سلك 100 ورقة", "دفتر سلك 200 ورقة", "دفتر مدرسي 40 ورقة",
          "دفتر مدرسي 60 ورقة"], 2),
        ("PAP-ENV", "أظرف", D("6"), D("25"), ["ظرف رسائل صغير", "ظرف رسائل كبير"], 2),
    ]),
    ("WRI", "أدوات الكتابة", D("1.80"), [
        ("WRI-PEN", "أقلام", D("1"), D("12"),
         ["قلم جاف أزرق", "قلم جاف أسود", "قلم جاف أحمر", "قلم رصاص HB", "قلم تحديد فسفوري",
          "قلم سبورة أزرق", "قلم سبورة أسود"], 2),
    ]),
    ("FIL", "الحفظ والأرشفة", D("1.50"), [
        ("FIL-FLD", "ملفات", D("3"), D("35"),
         ["ملف بلاستيك A4", "ملف علاقي", "صندوق أرشيف", "حافظة أوراق بسوستة", "فاصل ملفات 10 ألوان"], 2),
    ]),
    ("OFF", "أدوات ومعدات مكتبية", D("1.45"), [
        ("OFF-EQP", "أدوات مكتبية", D("8"), D("900"),
         ["دباسة مكتب صغيرة", "دباسة مكتب كبيرة", "خرامة ورق", "آلة حاسبة 12 رقم", "شريط لاصق شفاف",
          "ماكينة تقطيع ورق", "سبورة بيضاء 60x90 سم", "سبورة بيضاء 90x120 سم"], 2),
    ]),
    ("SCH", "مستلزمات مدرسية", D("1.65"), [
        ("SCH-GEN", "مستلزمات مدرسية", D("3"), D("90"),
         ["حقيبة مدرسية", "أقلام تلوين 12 لون", "أقلام تلوين 24 لون", "مسطرة 30 سم", "ممحاة", "براية",
          "علبة هندسة", "ألوان مائية"], 2),
    ]),
    ("CLN", "مواد النظافة", D("1.35"), [
        ("CLN-TOO", "أدوات النظافة", D("10"), D("60"), ["ممسحة أرضيات", "دلو مع عصارة", "مكنسة يدوية"], 2),
    ]),
]

# Consumables of company B (spec §7.3): tracked in stock, used up by customers.
CONSUMABLES_B = [
    ("CLN-CON", "منظفات", D("5"), D("30"),
     ["مناديل ورقية 200 منديل", "معطر جو", "سائل تنظيف أرضيات", "سائل غسيل أطباق", "أكياس قمامة"]),
]

UNITS = [
    ("Piece", "pcs"), ("Box", "box"), ("Carton", "ctn"), ("Pack", "pk"),
    ("Ream", "rm"), ("Set", "set"), ("Service", "srv"),
]
