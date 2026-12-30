/* The Word templates. `node build_word.cjs` (needs the package docx) */
const fs = require("fs");
const path = require("path");
const D = require("docx");

const BRAND = path.join(__dirname, "..");
const pic = (file) => fs.readFileSync(path.join(BRAND, file));
const INK = "0B1829", GOLD = "E9BC6E", SLATE = "5C6776", LINE = "D9DEE5", SOFT = "F6F4EE";
const cm = (n) => Math.round(n * 567);
const px = (n) => Math.round((n / 2.54) * 96);
const WIDTH = cm(21) - 2 * cm(2.2);

function kit(ar) {
  const font = ar ? "IBM Plex Sans Arabic" : "IBM Plex Sans";
  const run = (text, o = {}) => new D.TextRun({ text, font: { ascii: "IBM Plex Sans", hAnsi: "IBM Plex Sans", cs: "IBM Plex Sans Arabic", eastAsia: "IBM Plex Sans" }, rightToLeft: ar, ...o, ...(o.size ? { sizeComplexScript: o.size } : {}), ...(o.bold ? { boldComplexScript: true } : {}) });
  const p = (text, o = {}) => {
    const { run: r, ...rest } = o;
    return new D.Paragraph({ bidirectional: ar, spacing: { after: 140, line: 340 }, ...rest, children: Array.isArray(text) ? text : [run(text, { size: 22, color: INK, ...r })] });
  };
  const h1 = (text) => new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, bidirectional: ar, children: [run(text, { size: 34, bold: true, color: INK })] });
  const h2 = (text) => new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, bidirectional: ar, children: [run(text, { size: 26, bold: true, color: INK })] });
  const item = (text) => p(text, { numbering: { reference: "diamond", level: 0 }, spacing: { after: 80, line: 330 } });
  const title = (text, under) => [p(text, { heading: D.HeadingLevel.TITLE, spacing: { before: 0, after: under ? 40 : 260, line: 560 }, run: { size: 48, bold: true } }), ...(under ? [p(under, { spacing: { after: 300 }, run: { color: SLATE, size: 24 } })] : [])];
  const none = { style: D.BorderStyle.NONE, size: 0, color: "FFFFFF" }, line = { style: D.BorderStyle.SINGLE, size: 6, color: LINE };
  const cell = (text, w, o = {}) => new D.TableCell({
    width: { size: w, type: D.WidthType.DXA }, margins: { top: 100, bottom: 100, left: 130, right: 130 }, verticalAlign: D.VerticalAlign.CENTER,
    shading: o.fill ? { type: D.ShadingType.CLEAR, color: "auto", fill: o.fill } : undefined, columnSpan: o.span,
    borders: { top: none, left: none, right: none, bottom: o.fill ? none : line },
    children: [new D.Paragraph({ bidirectional: ar, alignment: o.end ? D.AlignmentType.END : D.AlignmentType.START, spacing: { after: 0, line: 300 }, children: [run(text, { size: 21, color: o.color ?? INK, bold: o.bold })] })],
  });
  const table = (head, rows, widths, last) => {
    const w = widths.map((x) => Math.round(WIDTH * x)); w[w.length - 1] += WIDTH - w.reduce((a, b) => a + b, 0);
    return new D.Table({ visuallyRightToLeft: ar, width: { size: WIDTH, type: D.WidthType.DXA }, columnWidths: w, borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none }, rows: [
      ...(head ? [new D.TableRow({ tableHeader: true, children: head.map((t, i) => cell(t, w[i], { fill: INK, color: "FFFFFF", bold: true })) })] : []),
      ...rows.map((r) => new D.TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, w[i], { bold: !head && i === 0 })) })),
      ...(last ?? []).map(([t, v, strong]) => new D.TableRow({ cantSplit: true, children: [cell(t, w.slice(0, -1).reduce((a, b) => a + b, 0), { span: w.length - 1, end: true, bold: strong, fill: strong ? GOLD : undefined }), cell(v, w[w.length - 1], { bold: strong, fill: strong ? GOLD : undefined })] })),
    ] });
  };
  const gap = (n = 200) => new D.Paragraph({ spacing: { after: n, line: 240 }, children: [] });
  const head = () => new D.Header({ children: [new D.Paragraph({ bidirectional: ar, spacing: { after: 0 }, children: [new D.ImageRun({ type: "png", data: pic(`logo/png/wethaq-horizontal-${ar ? "ar" : "en"}-on-light.png`), transformation: ar ? { width: 128, height: 42 } : { width: 175, height: 40 }, altText: { name: "logo", title: "Wethaq", description: "Wethaq وثاق" } })] })] });
  const words = ar ? ["[العنوان]  ·  [رقم الهاتف]  ·  [البريد الإلكتروني]  ·  [الموقع الإلكتروني]", "السجل التجاري: [الرقم]  ·  الرقم الضريبي: [الرقم]  ·  صفحة "] : ["[Address]  ·  [Phone]  ·  [E-mail]  ·  [Website]", "Commercial registration: [number]  ·  VAT number: [number]  ·  Page "];
  const foot = () => new D.Footer({ children: [
    new D.Paragraph({ spacing: { after: 40 }, children: [new D.ImageRun({ type: "png", data: pic("source/office/thread-light.png"), transformation: { width: px(21.4), height: px(21.4) * 150 / 2480 }, floating: { horizontalPosition: { relative: D.HorizontalPositionRelativeFrom.PAGE, offset: -72000 }, verticalPosition: { relative: D.VerticalPositionRelativeFrom.PAGE, offset: 9430000 }, behindDocument: true, wrap: { type: D.TextWrappingType.NONE } }, altText: { name: "thread", title: "", description: "" } })] }),
    new D.Paragraph({ bidirectional: ar, spacing: { after: 0, line: 260 }, children: [run(words[0], { size: 16, color: SLATE })] }),
    new D.Paragraph({ bidirectional: ar, spacing: { after: 0, line: 260 }, children: [run(words[1], { size: 16, color: SLATE }), new D.TextRun({ children: [D.PageNumber.CURRENT], size: 16, sizeComplexScript: 16, color: SLATE, font })] }),
  ] });
  const page = { size: { width: 11906, height: 16838 }, margin: { top: cm(4.1), bottom: cm(3.5), left: cm(2.2), right: cm(2.2), header: cm(1.6), footer: cm(1.1) } };
  const heading = (size, before, after) => ({ run: { font, size, sizeComplexScript: size, bold: true, color: INK }, paragraph: { spacing: { before, after, line: 400 }, keepNext: true } });
  const save = async (file, meta, children, first) => {
    const doc = new D.Document({
      creator: "Wethaq", title: meta, description: "", styles: { default: { document: { run: { font, size: 22, color: INK, language: { value: "en-US", bidirectional: "ar-SA" } } }, title: heading(48, 0, 200), heading1: heading(34, 420, 160), heading2: heading(26, 280, 100) } },
      numbering: { config: [{ reference: "diamond", levels: [{ level: 0, format: D.LevelFormat.BULLET, text: "\u25C6", alignment: D.AlignmentType.START, style: { run: { color: GOLD, size: 16, font: "Arial" }, paragraph: { indent: { start: 420, hanging: 420 } } } }] }] },
      sections: [...(first ? [first] : []), { properties: { page: { ...page, ...(first ? { pageNumbers: { start: 1 } } : {}) } }, headers: { default: head() }, footers: { default: foot() }, children }],
    });
    fs.mkdirSync(path.join(BRAND, "documents"), { recursive: true });
    fs.writeFileSync(path.join(BRAND, "documents", file), await D.Packer.toBuffer(doc));
  };
  return { run, p, h1, h2, item, title, table, gap, save };
}

(async () => {
  let k = kit(true);
  await k.save("letterhead-ar.docx", "خطاب رسمي", [
    k.p("التاريخ: [اليوم والشهر والسنة]", { spacing: { after: 20, line: 320 }, run: { color: SLATE } }), k.p("الرقم: [رقم الخطاب]", { spacing: { after: 420 }, run: { color: SLATE } }),
    k.p("السادة / [اسم الجهة]", { spacing: { after: 40 }, run: { bold: true } }), k.p("عناية: [الاسم والمسمى الوظيفي]", { spacing: { after: 360 } }),
    k.p("الموضوع: [موضوع الخطاب في سطر واحد]", { spacing: { after: 260 }, run: { bold: true, size: 26 } }), k.p("السلام عليكم ورحمة الله وبركاته،"),
    k.p("[الفقرة الأولى: سبب الخطاب والمطلوب من القارئ في جملتين.]"), k.p("[الفقرة الثانية: التفاصيل التي يحتاجها القارئ ليتخذ قراره.]"), k.p("[الفقرة الثالثة: الخطوة التالية وموعدها وجهة التواصل.]"), k.p("وتفضلوا بقبول فائق الاحترام والتقدير،", { spacing: { before: 200, after: 700 } }),
    k.p("[الاسم الكامل]", { spacing: { after: 20 }, run: { bold: true } }), k.p("[المسمى الوظيفي]", { run: { color: SLATE } }),
  ]);
  await k.save("quotation-ar.docx", "عرض سعر", [
    ...k.title("عرض سعر", "رقم [QT-0000]  ·  صالح حتى [التاريخ]"),
    k.table(null, [["العميل", "[اسم المنشأة]"], ["المسؤول", "[الاسم]  ·  [رقم الهاتف]"], ["تاريخ العرض", "[التاريخ]"], ["مدة التنفيذ", "[عدد الأيام] يوم عمل من تاريخ الموافقة"]], [0.24, 0.76]), k.gap(300),
    k.table(["الوصف", "الكمية", "سعر الوحدة (ر.س)", "الإجمالي (ر.س)"], [["[الخدمة أو الباقة الأولى]", "[0]", "[0.00]", "[0.00]"], ["[الخدمة أو الباقة الثانية]", "[0]", "[0.00]", "[0.00]"], ["[الخدمة أو الباقة الثالثة]", "[0]", "[0.00]", "[0.00]"]], [0.46, 0.12, 0.21, 0.21], [["المجموع قبل الضريبة", "[0.00]"], ["ضريبة القيمة المضافة ([النسبة]%)", "[0.00]"], ["الإجمالي المستحق", "[0.00]", true]]),
    k.h2("الشروط"), k.item("الدفع: [دفعات السداد ومواعيدها]."), k.item("يشمل العرض: [ما يحصل عليه العميل]."), k.item("لا يشمل العرض: [ما هو خارج النطاق]."),
    k.h2("الموافقة"), k.table(null, [["الاسم", "[الاسم]"], ["التوقيع والختم", ""], ["التاريخ", ""]], [0.24, 0.76]),
  ]);
  await k.save("memo-ar.docx", "مذكرة داخلية", [
    ...k.title("مذكرة داخلية"), k.table(null, [["إلى", "[الأسماء أو الإدارة]"], ["من", "[الاسم والمسمى الوظيفي]"], ["التاريخ", "[التاريخ]"], ["الموضوع", "[الموضوع في سطر واحد]"]], [0.2, 0.8]),
    k.h2("القرار أو المطلوب"), k.p("[جملة أو جملتان: ما تقرر، أو ما تحتاجه من القارئ، ومتى.]"), k.h2("الأسباب"), k.item("[السبب الأول]"), k.item("[السبب الثاني]"), k.h2("الخطوات التالية"), k.table(["الخطوة", "المسؤول", "الموعد"], [["[الخطوة]", "[الاسم]", "[التاريخ]"], ["[الخطوة]", "[الاسم]", "[التاريخ]"]], [0.5, 0.25, 0.25]),
  ]);
  await k.save("minutes-ar.docx", "محضر اجتماع", [
    ...k.title("محضر اجتماع", "[موضوع الاجتماع]"), k.table(null, [["التاريخ والوقت", "[اليوم والتاريخ]  ·  [من وإلى]"], ["المكان", "[القاعة أو رابط الاجتماع]"], ["الحضور", "[الأسماء]"], ["الاعتذار", "[الأسماء]"]], [0.24, 0.76]),
    k.h2("ما نوقش"), k.item("[النقطة الأولى وما انتهى إليه النقاش]"), k.item("[النقطة الثانية وما انتهى إليه النقاش]"), k.h2("القرارات"), k.table(["القرار", "المسؤول", "الموعد"], [["[القرار]", "[الاسم]", "[التاريخ]"], ["[القرار]", "[الاسم]", "[التاريخ]"], ["[القرار]", "[الاسم]", "[التاريخ]"]], [0.5, 0.25, 0.25]), k.h2("الاجتماع القادم"), k.p("[التاريخ والوقت والموضوع]"),
  ]);
  const cover = { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: cm(3), bottom: cm(2), left: cm(2.2), right: cm(2.2) } } }, children: [
    new D.Paragraph({ bidirectional: true, spacing: { after: 2600 }, children: [
      new D.ImageRun({ type: "jpg", data: pic("source/office/proposal-cover.jpg"), transformation: { width: px(21), height: px(29.7) }, floating: { horizontalPosition: { relative: D.HorizontalPositionRelativeFrom.PAGE, offset: 0 }, verticalPosition: { relative: D.VerticalPositionRelativeFrom.PAGE, offset: 0 }, behindDocument: true, wrap: { type: D.TextWrappingType.NONE } }, altText: { name: "cover", title: "", description: "" } }),
      new D.ImageRun({ type: "png", data: pic("logo/png/wethaq-horizontal-ar-on-dark.png"), transformation: { width: 171, height: 56 }, altText: { name: "logo", title: "Wethaq", description: "Wethaq وثاق" } })] }),
    k.p("[عنوان العرض]", { spacing: { after: 120, line: 900 }, run: { size: 84, bold: true, color: "F3F1EA" } }), k.p("مقدم إلى [اسم المنشأة]", { spacing: { after: 60, line: 480 }, run: { size: 32, color: "D5DDE6" } }), k.p("[الشهر والسنة]", { run: { size: 26, color: GOLD } }),
  ] };
  await k.save("proposal-ar.docx", "عرض مشروع", [
    k.h1("الملخص"), k.p("[ثلاث جمل: ما يحتاجه العميل، وما نقترحه، وما سيتغير بعد التنفيذ.]"),
    k.h1("فهمنا لاحتياجكم"), k.p("[صف الوضع الحالي بكلمات العميل نفسه، مع الأرقام التي شاركها.]"), k.item("[التحدي الأول وأثره على العمل]"), k.item("[التحدي الثاني وأثره على العمل]"),
    k.h1("ما نقترحه"), k.p("[كيف يعالج وثاق كل تحدٍّ مما سبق.]"), k.table(["المرحلة", "ما يُسلَّم", "المدة"], [["[المرحلة الأولى]", "[المخرجات]", "[المدة]"], ["[المرحلة الثانية]", "[المخرجات]", "[المدة]"], ["[المرحلة الثالثة]", "[المخرجات]", "[المدة]"]], [0.28, 0.5, 0.22]),
    k.h1("التكلفة"), k.table(["البند", "القيمة (ر.س)"], [["[البند الأول]", "[0.00]"], ["[البند الثاني]", "[0.00]"]], [0.7, 0.3], [["الإجمالي", "[0.00]", true]]),
    k.h1("فريق العمل"), k.table(["الاسم", "الدور"], [["[الاسم]", "[الدور في المشروع]"], ["[الاسم]", "[الدور في المشروع]"]], [0.4, 0.6]), k.h1("الخطوة التالية"), k.p("[ما نحتاجه من العميل للبدء، والموعد المقترح.]"),
  ], cover);
  k = kit(false);
  await k.save("letterhead-en.docx", "Letter", [
    k.p("Date: [day month year]", { spacing: { after: 20, line: 320 }, run: { color: SLATE } }), k.p("Reference: [letter number]", { spacing: { after: 420 }, run: { color: SLATE } }), k.p("[Organization]", { spacing: { after: 40 }, run: { bold: true } }), k.p("Attention: [name and title]", { spacing: { after: 360 } }),
    k.p("Subject: [one line]", { spacing: { after: 260 }, run: { bold: true, size: 26 } }), k.p("Dear [name],"), k.p("[First paragraph: why you write and what you ask for, in two sentences.]"), k.p("[Second paragraph: what the reader needs to decide.]"), k.p("[Third paragraph: the next step, its date, and whom to contact.]"), k.p("Yours sincerely,", { spacing: { before: 200, after: 700 } }), k.p("[Full name]", { spacing: { after: 20 }, run: { bold: true } }), k.p("[Job title]", { run: { color: SLATE } }),
  ]);
})();
