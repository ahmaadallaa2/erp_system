"""Fictional trade names for customers and suppliers (spec §7.4, S-06).

Generic names are built as pattern × stem; the stems avoid every word used by the
planted clusters (Noor, الأمل, إتقان, Gulf Cooling, Jazeera, Waha), and the
catalog checks that no generic name matches a cluster query.
"""

ARABIC_STEMS = [
    "الريادة", "البيان", "السلام", "الوفاء", "النخبة", "الصفوة", "الرواد", "المجد",
    "الفجر", "الهدى", "الضياء", "الإبداع", "التميز", "الأصالة", "الرخاء", "الازدهار",
    "الثقة", "الشروق", "الواحة الخضراء", "الندى", "الأركان", "المنارة", "القمة", "البركة",
    "الرحاب", "السنابل", "الجود", "الفلاح", "المسار", "الدانة", "الياسمين", "الربيع",
    "الحصن", "البوادي", "الركائز", "العقيق", "اللؤلؤة", "الماسة", "الخليل", "الشامخ",
    "الكرم", "الرضا", "الأمانة", "الصدارة", "المدار", "النماء", "الراية", "الوسام",
]

ARABIC_PATTERNS = [
    "مؤسسة {stem} للتجارة",
    "شركة {stem} التجارية",
    "مؤسسة {stem} للأجهزة",
    "شركة {stem} للمقاولات",
    "مؤسسة {stem} الحديثة",
]

ENGLISH_STEMS = [
    "Al Riyada", "Al Bayan", "Al Salam", "Al Wafa", "Al Nukhba", "Al Safwa", "Al Ruwad",
    "Al Majd", "Al Fajr", "Al Huda", "Al Diyaa", "Al Ibdaa", "Al Tamayoz", "Al Asala",
    "Al Rakha", "Al Shorouq", "Al Manara", "Al Qimma", "Al Baraka", "Al Rehab", "Al Sanabel",
    "Al Jood", "Al Falah", "Al Masar", "Al Dana", "Al Yasmin", "Al Rabea", "Al Hisn",
    "Al Aqeeq", "Al Lulua", "Al Almas", "Al Shamikh", "Al Karam", "Al Reda", "Al Amana",
    "Al Sadara", "Al Madar", "Al Namaa", "Al Raya", "Al Wisam",
]

ENGLISH_PATTERNS = [
    "{stem} Trading Est.",
    "{stem} General Trading",
    "{stem} Contracting",
    "{stem} Home Center",
]

SUPPLIER_STEMS = [
    "Arabian Peninsula", "Red Sea", "Eastern Province", "Najd", "Hijaz", "Tihama", "Asir",
    "Qassim", "Jubail", "Yanbu", "Tabuk", "Hail", "Al Kharj", "Al Ula", "Dhahran", "Rabigh",
    "Al Ahsa", "Unayzah", "Taif", "Jazan", "Najran", "Al Baha", "Sakaka", "Arar",
    "Duba", "Umluj", "Khaybar", "Al Qurayyat",
]

SUPPLIER_PATTERNS = [
    "{stem} Supplies Co.",
    "{stem} Electronics Trading",
    "{stem} Distribution Co.",
    "{stem} Import & Export",
]
