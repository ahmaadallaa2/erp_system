/* The PowerPoint template. `node build_deck.cjs` (needs the packages pptxgenjs and jszip) */
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const JSZip = require("jszip");

const BRAND = path.join(__dirname, "..");
const at = (f) => path.join(BRAND, f);
const OUT = at("presentation/wethaq-presentation.pptx");
const COLOURS = { dk1: "0B1829", lt1: "FFFFFF", dk2: "050C18", lt2: "F3F1EA", accent1: "E9BC6E", accent2: "3FB68B", accent3: "132A49", accent4: "5C6776", accent5: "D5DDE6", accent6: "116A43", hlink: "116A43", folHlink: "5C6776" };

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";
pres.rtlMode = true;
pres.title = "وثاق: قالب العروض";
pres.company = "Wethaq";
pres.theme = { headFontFace: "IBM Plex Sans Arabic", bodyFontFace: "IBM Plex Sans Arabic" };
const C = pres.SchemeColor;
const AR = { align: "right", rtlMode: true, lang: "ar-SA", margin: 0 };
const W = 13.333, M = 0.75;
const ph = (name, type, x, y, w, h, o, text) => ({ placeholder: { options: { name, type, x, y, w, h, ...AR, ...o }, text } });
const logo = (v, x, y, h) => ({ image: { path: at(`logo/png/wethaq-horizontal-ar-${v}.png`), x, y, w: h * 3.05, h } });
const ratio = (() => { const b = fs.readFileSync(at("logo/png/wethaq-horizontal-ar-on-dark.png")); return b.readUInt32BE(16) / b.readUInt32BE(20); })();
const fixed = (v, h, x, y) => { const l = logo(v, x, y, h); l.image.w = h * ratio; return l; };
const right = (h) => W - M - h * ratio;
const number = (color) => ({ x: M, y: 6.93, w: 0.8, h: 0.3, fontSize: 11, color, align: "left", margin: 0 });
const small = 0.36;

const dark = (title, image, objects) => pres.defineSlideMaster({ title, background: { path: at(`source/office/slide-${image}.jpg`) }, objects });
const light = (title, objects) => pres.defineSlideMaster({ title, background: { color: "FFFFFF" }, objects: [ph("title", "title", M, 0.62, W - 2 * M, 0.95, { fontSize: 36, bold: true, color: C.text1, valign: "middle" }, "عنوان الشريحة"), ...objects, fixed("on-light", small, right(small), 6.86)], slideNumber: number(C.accent4) });

dark("Cover", "cover", [fixed("on-dark", 0.72, right(0.72), 0.8), ph("title", "title", 5.6, 2.45, W - M - 5.6, 1.9, { fontSize: 54, bold: true, color: C.background2, valign: "bottom" }, "عنوان العرض"), ph("body", "body", 5.6, 4.5, W - M - 5.6, 1.1, { fontSize: 22, color: C.accent5, valign: "top" }, "مقدّم العرض والتاريخ")]);
dark("Section", "section", [ph("title", "title", 5.6, 2.7, W - M - 5.6, 1.5, { fontSize: 48, bold: true, color: C.background2, valign: "bottom" }, "عنوان القسم"), ph("body", "body", 5.6, 4.35, W - M - 5.6, 1.1, { fontSize: 20, color: C.accent5, valign: "top" }, "جملة واحدة عن القسم"), fixed("on-dark", small, right(small), 6.86)]);
dark("Statement", "content", [ph("title", "title", 1.6, 1.2, W - 3.2, 2.6, { fontSize: 46, bold: true, color: C.background2, align: "center", valign: "middle" }, "الرسالة في جملة واحدة"), ph("body", "body", 2.6, 3.9, W - 5.2, 0.9, { fontSize: 20, color: C.accent5, align: "center", valign: "top" }, "ما يدعمها")]);
light("Title and text", [ph("body", "body", 5.4, 1.95, W - M - 5.4, 4.5, { fontSize: 20, color: C.text1, valign: "top" }, "النص")]);
light("Two columns", [ph("right", "body", 6.92, 2.65, 5.66, 3.8, { fontSize: 18, color: C.text1, valign: "top" }, "العمود الأول"), ph("left", "body", M, 2.65, 5.66, 3.8, { fontSize: 18, color: C.text1, valign: "top" }, "العمود الثاني")]);
light("Title only", []);
light("Chart", [ph("body", "body", 8.75, 1.95, W - M - 8.75, 4.5, { fontSize: 18, color: C.text1, valign: "top" }, "ما يقوله الرسم")]);
dark("Close", "close", [ph("title", "title", 1.6, 0.85, W - 3.2, 1.0, { fontSize: 44, bold: true, color: C.background2, align: "center", valign: "middle" }, "شكرًا لكم"), ph("body", "body", 2.6, 1.85, W - 5.2, 0.7, { fontSize: 20, color: C.accent5, align: "center", valign: "top" }, "وسيلة التواصل")]);

const text = (s, t, x, y, w, h, o = {}) => s.addText(t, { x, y, w, h, isTextBox: true, ...AR, valign: "top", color: C.text1, fontSize: 16, ...o });
const gem = (s, x, y, d, color = C.accent1) => s.addShape(pres.ShapeType.diamond, { x, y, w: d, h: d, fill: { color }, line: { color, width: 0 }, objectName: "Diamond" });
// The corner cut at 45°, as in the product.
const card = (s, x, y, w, h, color) => s.addShape(pres.ShapeType.snip1Rect, { x, y, w, h, flipH: true, flipV: true, fill: { color }, line: { color, width: 0 }, objectName: "Card" });
let section = "";
const open = (title) => { section = title; pres.addSection({ title }); };
const slide = (masterName, title, body, bodyName = "body") => { const s = pres.addSlide({ masterName, sectionTitle: section }); if (title) s.addText(title, { placeholder: "title" }); if (body) s.addText(body, { placeholder: bodyName }); return s; };
const list = (items) => items.map((t, i) => ({ text: t, options: { bullet: { characterCode: "25C6", indent: 26 }, breakLine: i < items.length - 1, paraSpaceAfter: 14, ...AR, margin: undefined } }));

open("الافتتاح");
slide("Cover", "[عنوان العرض]", "[اسم المقدّم]  ·  [الشهر والسنة]");
{
  const s = slide("Title only", "المحتويات");
  ["[القسم الأول]", "[القسم الثاني]", "[القسم الثالث]", "[القسم الرابع]"].forEach((t, i) => {
    const y = 2.05 + i * 1.12;
    gem(s, W - M - 0.62, y + 0.05, 0.62); text(s, String(i + 1), W - M - 0.62, y + 0.05, 0.62, 0.62, { align: "center", valign: "middle", bold: true, fontSize: 18 });
    text(s, t, 5.2, y, W - M - 0.95 - 5.2, 0.72, { fontSize: 26, bold: true, valign: "middle" });
  });
}
open("الشرائح الداكنة");
slide("Section", "[عنوان القسم]", "[جملة واحدة تقول ما سيعرفه الحضور]");
slide("Statement", "[الرسالة التي يخرج بها الحضور في جملة واحدة]", "[الدليل عليها في سطر]");
open("الشرائح الفاتحة");
{
  const s = slide("Title and text", "[العنوان يقول النتيجة لا الموضوع]", list(["[النقطة الأولى في سطر واحد]", "[النقطة الثانية في سطر واحد]", "[النقطة الثالثة في سطر واحد]", "[النقطة الرابعة في سطر واحد]"]));
  s.addImage({ path: at("source/images/scene-fan.jpg"), x: M, y: 1.95, w: 4.1, h: 4.5, sizing: { type: "cover", w: 4.1, h: 4.5 }, altText: "الخيط الذهبي" });
}
{
  const s = slide("Two columns", "[مقارنة بين حالتين]", list(["[النقطة الأولى]", "[النقطة الثانية]", "[النقطة الثالثة]"]), "right");
  s.addText(list(["[النقطة الأولى]", "[النقطة الثانية]", "[النقطة الثالثة]"]), { placeholder: "left" });
  text(s, "[الوضع الحالي]", 6.92, 1.95, 5.66, 0.5, { fontSize: 22, bold: true, color: C.accent4 }); text(s, "[بعد التنفيذ]", M, 1.95, 5.66, 0.5, { fontSize: 22, bold: true, color: C.accent6 });
}
{
  const s = slide("Title only", "[ثلاثة محاور متساوية الأهمية]");
  const w = 3.74, g = 0.305;
  ["[المحور الأول]", "[المحور الثاني]", "[المحور الثالث]"].forEach((t, i) => {
    const x = W - M - w - i * (w + g);
    card(s, x, 1.95, w, 4.4, C.background2); gem(s, x + w - 0.75, 2.3, 0.42);
    text(s, t, x + 0.35, 2.95, w - 0.7, 0.55, { fontSize: 24, bold: true }); text(s, "[شرح المحور في جملتين قصيرتين.]", x + 0.35, 3.6, w - 0.7, 2.2, { fontSize: 18, lineSpacingMultiple: 1.25 });
  });
}
{
  const s = slide("Title only", "[أرقام تدعم الرسالة، مع مصدرها]");
  [["[00]", "[وحدة القياس وما يعنيه الرقم]"], ["[00]", "[وحدة القياس وما يعنيه الرقم]"], ["[00]", "[وحدة القياس وما يعنيه الرقم]"]].forEach(([n, t], i) => {
    const w = 3.74, x = W - M - w - i * (w + 0.305);
    text(s, n, x, 2.2, w, 1.6, { fontSize: 88, bold: true, valign: "middle" }); text(s, t, x, 3.95, w, 1.1, { fontSize: 18, color: C.accent4, lineSpacingMultiple: 1.2 });
  });
  text(s, "المصدر: [اسم المصدر وتاريخه]", M, 5.9, W - 2 * M, 0.35, { fontSize: 12, color: C.accent4 });
}
{
  const s = slide("Title only", "[المراحل بترتيبها]");
  const n = 4, w = (W - 2 * M) / n;
  s.addShape(pres.ShapeType.line, { x: M + w / 2, y: 2.75, w: W - 2 * M - w, h: 0, line: { color: C.accent1, width: 4 }, objectName: "Thread" });
  ["[الأولى]", "[الثانية]", "[الثالثة]", "[الرابعة]"].forEach((t, i) => {
    const x = W - M - w * (i + 1);
    gem(s, x + w / 2 - 0.42, 2.33, 0.84); text(s, String(i + 1), x + w / 2 - 0.42, 2.33, 0.84, 0.84, { align: "center", valign: "middle", bold: true, fontSize: 20 });
    text(s, t, x + 0.15, 3.5, w - 0.3, 0.5, { fontSize: 22, bold: true, align: "center" }); text(s, "[ما يُنجز فيها، والمدة]", x + 0.15, 4.1, w - 0.3, 1.4, { fontSize: 16, color: C.accent4, align: "center" });
  });
}
{
  const s = slide("Title only", "[جدول يجيب عن سؤال واحد]");
  const head = (t) => ({ text: t, options: { bold: true, color: C.background1, fill: { color: C.text1 } } });
  // A right-to-left table is written with its columns turned round, so that every version of PowerPoint shows it alike.
  const row = (a, i) => a.slice().reverse().map((t, k) => ({ text: t, options: { bold: k === a.length - 1, fill: { color: i % 2 ? C.background2 : C.background1 } } }));
  s.addTable([["البند", "[العمود الأول]", "[العمود الثاني]", "[العمود الثالث]"].slice().reverse().map(head), ...[1, 2, 3, 4].map((_, i) => row(["[البند]", "[القيمة]", "[القيمة]", "[القيمة]"], i))],
    { x: M, y: 1.95, w: W - 2 * M, colW: [2.7, 2.7, 2.7, W - 2 * M - 8.1], rowH: 0.72, fontSize: 18, color: C.text1, align: "right", valign: "middle", margin: [0.05, 0.2, 0.05, 0.2], border: { type: "none" }, objectName: "Table" });
}
{
  const s = slide("Chart", "[الرسم يثبت العنوان]", [{ text: "[ما يلاحظه القارئ أولًا]", options: { bold: true, fontSize: 22, breakLine: true, paraSpaceAfter: 10 } }, { text: "[السبب في جملتين، وما ينبغي فعله.]", options: {} }]);
  s.addChart(pres.charts.BAR, [{ name: "بيانات تجريبية", labels: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو"], values: [42, 48, 45, 57, 61, 74] }],
    { x: M, y: 1.95, w: 7.6, h: 4.5, altText: "رسم بياني ببيانات تجريبية", barDir: "col", barGapWidthPct: 55, chartColors: [COLOURS.accent3], showTitle: true, title: "بيانات تجريبية", titleFontFace: "+mn-lt", titleFontSize: 14, titleColor: C.accent4, showValue: true, dataLabelPosition: "outEnd", dataLabelFontFace: "+mn-lt", dataLabelFontSize: 14, dataLabelColor: C.text1, dataLabelFormatCode: "0", catAxisLabelFontFace: "+mn-lt", catAxisLabelFontSize: 14, catAxisLabelColor: C.accent4, valAxisHidden: true, valGridLine: { style: "none" }, catGridLine: { style: "none" }, catAxisOrientation: "maxMin", showLegend: false });
}
{
  const s = slide("Title only", "لوحة التحكم");
  s.addImage({ path: at("source/images/app-dash-ar.jpg"), x: M, y: 1.85, w: 7.52, h: 4.7, altText: "لوحة التحكم في وثاق ببيانات تجريبية" });
  text(s, "[ما تعرضه الشاشة]", 8.75, 1.95, W - M - 8.75, 0.5, { fontSize: 22, bold: true }); text(s, "[ما الذي يستطيع المستخدم معرفته أو إنجازه من هنا.]", 8.75, 2.6, W - M - 8.75, 2.4, { fontSize: 18, lineSpacingMultiple: 1.25 }); text(s, "الأرقام في الصورة بيانات تجريبية.", 8.75, 6.15, W - M - 8.75, 0.35, { fontSize: 12, color: C.accent4 });
}
open("الختام");
slide("Close", "شكرًا لكم", "[البريد الإلكتروني]  ·  [الموقع الإلكتروني]");

(async () => {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  await pres.writeFile({ fileName: OUT });
  // pptxgenjs writes neither the colours of the theme nor its Arabic typeface.
  const zip = await JSZip.loadAsync(fs.readFileSync(OUT));
  for (const f of Object.keys(zip.files)) {
    if (zip.files[f].dir) { delete zip.files[f]; continue; }
    if (/^ppt\/slides\/slide\d+\.xml$/.test(f)) {
      zip.file(f, (await zip.file(f).async("string")).replace(/(<a:pPr[^>]*>(?:<a:(?:lnSpc|spcBef|spcAft)>.*?<\/a:(?:lnSpc|spcBef|spcAft)>)*)(<a:buSzPct[^>]*\/>)/g, '$1<a:buClr><a:schemeClr val="accent1"/></a:buClr>$2'), { createFolders: false });
      continue;
    }
    if (!/^ppt\/theme\/theme\d+\.xml$/.test(f)) continue;
    let x = await zip.file(f).async("string");
    x = x.replace(/<a:clrScheme[\s\S]*?<\/a:clrScheme>/, `<a:clrScheme name="Wethaq">${Object.entries(COLOURS).map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join("")}</a:clrScheme>`)
      .replace(/<a:cs typeface="[^"]*"\/>/g, '<a:cs typeface="IBM Plex Sans Arabic"/>').replace(/(<a:font script="Arab" typeface=")[^"]*/g, "$1IBM Plex Sans Arabic").replace(/(<a:fontScheme name=")[^"]*/, "$1Wethaq");
    zip.file(f, x, { createFolders: false });
  }
  fs.writeFileSync(OUT, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
})();
