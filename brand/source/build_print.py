"""Printed matter as PDF. Every page has its bleed, and its trim box is set. `python build_print.py`"""
import pikepdf

from art import *
from build_kit import DEEP, IMG, Press, ground, write

MM = 96 / 25.4


def box(path: str, bleed: float) -> None:
    """Tells the printer where to cut."""
    out = BRAND / path
    with pikepdf.open(out, allow_overwriting_input=True) as pdf:
        for page in pdf.pages:
            x0, y0, x1, y1 = (float(v) for v in page.mediabox)
            b = bleed * 72 / 25.4
            page.trimbox = [x0 + b, y0 + b, x1 - b, y1 - b]
            # A browser rounds the page up by a hair, which would be a white line at the edge of the bleed.
            page.mediabox = page.cropbox = page.bleedbox = [x0, y0 + 0.9, x1 - 0.9, y1]
        pdf.docinfo["/Title"] = "Wethaq " + out.stem
        pdf.save(out)


def logo(kind: str, version: str, height: float, unit: str = "mm") -> str:
    w, h, c = lockup(kind, version)
    s = svg(w, h, c)
    return s.replace(f'width="{w:g}" height="{h:g}"', f'style="display:block;height:{height}{unit};width:{height * w / h:.3f}{unit}"', 1)


def sheet(w: float, h: float, inner: str, back: str, direction: str = "rtl", bleed: float = 3) -> str:
    return (f'<section dir="{direction}" style="position:relative;width:{w + 2 * bleed}mm;height:{h + 2 * bleed}mm;overflow:hidden;background:{back};break-after:page">'
            f'<div style="position:absolute;inset:{bleed}mm">{inner}</div></section>')


def full(inner: str) -> str:
    """Drawn to the edge of the bleed."""
    return f'<div style="position:absolute;inset:-3mm;line-height:0">{inner}</div>'


def at(style: str, inner: str) -> str:
    return f'<div style="position:absolute;{style}">{inner}</div>'


def fit(svg_text: str) -> str:
    return svg_text.replace("<svg ", '<svg preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%" ', 1)


def card(press: Press) -> None:
    front = full(fit(ground(960, 560, cord([(-40, 440), (170, 500), (400, 400), (640, 486), (1010, 380)], 9), (.5, .35)))) + at("left:0;right:0;top:10.5mm;display:flex;justify-content:center", logo("bilingual", "on-dark", 17))
    line = lambda label, value: f'<div style="display:flex;gap:2.2mm;align-items:center;font-size:7.4pt;line-height:4.5mm;color:{INK}"><svg viewBox="0 0 10 10" style="width:1.5mm;height:1.5mm">{diamond(5, 5, 5)}</svg><span dir="{"ltr" if label != "ar" else "rtl"}">{value}</span></div>'
    ar = (at("left:7mm;top:7mm", logo("horizontal-ar", "on-light", 7.4)) +
          at("right:7mm;bottom:6.4mm;left:7mm", f'<div style="font-size:12.5pt;font-weight:700;color:{INK}">[الاسم الكامل]</div><div style="font-size:8pt;color:{SLATE};margin:.4mm 0 2.4mm">[المسمى الوظيفي]</div>' + line("en", "[رقم الهاتف]") + line("en", "[البريد الإلكتروني]") + line("en", "[الموقع الإلكتروني]")))
    en = (at("right:7mm;top:7mm", logo("horizontal-en", "on-light", 7.4)) +
          at("left:7mm;bottom:6.4mm;right:7mm", f'<div style="font-size:12.5pt;font-weight:700;color:{INK}">[Full name]</div><div style="font-size:8pt;color:{SLATE};margin:.4mm 0 2.4mm">[Job title]</div>' + line("en", "[Phone]") + line("en", "[E-mail]") + line("en", "[Website]")))
    press.pdf("print/business-card-90x50.pdf", sheet(90, 50, front, NIGHT) + sheet(90, 50, ar, WHITE) + sheet(90, 50, en, WHITE, "ltr"), "96mm", "56mm")
    box("print/business-card-90x50.pdf", 3)


def letter(press: Press) -> None:
    def page(ar: bool) -> str:
        side, other = ("right", "left") if ar else ("left", "right")
        foot = ("[العنوان]  ·  [رقم الهاتف]  ·  [البريد الإلكتروني]  ·  [الموقع الإلكتروني]", "السجل التجاري: [الرقم]     الرقم الضريبي: [الرقم]") if ar else ("[Address]  ·  [Phone]  ·  [E-mail]  ·  [Website]", "Commercial registration: [number]     VAT number: [number]")
        return sheet(210, 297, at(f"{side}:22mm;top:17mm", logo("horizontal-ar" if ar else "horizontal-en", "on-light", 11.5)) + at(f"{other}:22mm;top:20.5mm", logo("name-en" if ar else "name-ar", "on-light", 5.6)) +
                     full(f'<svg viewBox="0 0 2160 3030" style="width:100%;height:100%">{cord([(-60, 2742), (380, 2776), (840, 2728), (1330, 2776), (1800, 2730), (2220, 2760)], 7, glow=False)}</svg>') +
                     at(f"{side}:22mm;{other}:22mm;bottom:9.5mm;font-size:8pt;line-height:4.6mm;color:{SLATE}", f"<div>{foot[0]}</div><div>{foot[1]}</div>"), WHITE, "rtl" if ar else "ltr")
    press.pdf("print/letterhead-a4.pdf", page(True) + page(False), "216mm", "303mm")
    box("print/letterhead-a4.pdf", 3)


def envelope(press: Press) -> None:
    front = at("right:12mm;top:11mm", logo("horizontal-ar", "on-light", 10)) + at(f"right:12mm;bottom:11mm;font-size:8pt;line-height:4.6mm;color:{SLATE}", "[العنوان]<br>[الموقع الإلكتروني]") + full(f'<svg viewBox="0 0 2260 1160" style="width:100%;height:100%">{cord([(-60, 960), (330, 1010), (720, 940), (1010, 1040), (1240, 1230)], 9, glow=False)}</svg>')
    back = full(fit(ground(2260, 1160, cord([(-60, 700), (500, 820), (1130, 640), (1760, 800), (2330, 620)], 17), (.5, .3)))) + at("left:0;right:0;top:22mm;display:flex;justify-content:center", logo("mark", "on-dark", 26))
    press.pdf("print/envelope-dl-220x110.pdf", sheet(220, 110, front, WHITE) + sheet(220, 110, back, NIGHT), "226mm", "116mm")
    box("print/envelope-dl-220x110.pdf", 3)


def badge(press: Press) -> None:
    front = full(fit(ground(600, 920, cord([(-40, 250), (140, 320), (330, 240), (640, 330)], 9), (.5, .25)))) + at("left:0;right:0;top:7mm;display:flex;justify-content:center", logo("horizontal-ar", "on-dark", 8)) + \
        at(f"left:50%;top:27mm;width:26mm;height:30mm;transform:translateX(-50%);background:{DEEP};clip-path:polygon(0 0,100% 0,100% 100%,3.4mm 100%,0 calc(100% - 3.4mm));display:grid;place-items:center;color:{MIST};font-size:7.5pt", "[الصورة]") + \
        at(f"left:4mm;right:4mm;bottom:7.5mm;text-align:center;color:{PAPER}", f'<div style="font-size:12.5pt;font-weight:700">[الاسم الكامل]</div><div style="font-size:8pt;color:{MIST};margin-top:.6mm">[المسمى الوظيفي]</div><div style="font-size:7.5pt;color:{GOLD};margin-top:1.6mm">[الرقم الوظيفي]</div>')
    back = at("left:0;right:0;top:14mm;display:flex;justify-content:center", logo("stacked-ar", "on-light", 26)) + at(f"left:6mm;right:6mm;bottom:9mm;text-align:center;font-size:7.4pt;line-height:4.4mm;color:{SLATE}", "هذه البطاقة ملك للشركة.<br>من يجدها، يُرجى إعادتها إلى:<br>[العنوان]<br>[رقم الهاتف]")
    press.pdf("print/id-card-54x86.pdf", sheet(54, 86, front, NIGHT) + sheet(54, 86, back, WHITE), "60mm", "92mm")
    box("print/id-card-54x86.pdf", 3)


def rollup(press: Press) -> None:
    pic = f"file://{IMG}/scene-knot.jpg"
    inner = full(f'<div style="width:100%;height:100%;background:linear-gradient(to bottom,{NIGHT} 40%,{NIGHT}00 54%,{NIGHT}00 76%,{NIGHT} 90%),url({pic}) -780mm 790mm/2100mm auto no-repeat {NIGHT}"></div>') + \
        at("right:80mm;top:110mm", logo("horizontal-ar", "on-dark", 92)) + at(f"right:80mm;left:80mm;top:330mm;color:{PAPER}", f'<div style="font-size:252pt;font-weight:700;line-height:1.3">جميع أعمالك<br>في منظومة واحدة</div><div style="font-size:112pt;line-height:1.7;color:{MIST};margin-top:26mm">نظام لإدارة شركات التجارة، من عرض السعر إلى التحصيل.</div>') + \
        at(f"right:80mm;left:80mm;bottom:150mm;display:flex;justify-content:space-between;align-items:center;color:{PAPER};font-size:88pt", f'<span dir="ltr">[الموقع الإلكتروني]</span>{logo("name-en", "on-dark", 46)}')
    press.pdf("print/rollup-850x2000.pdf", sheet(850, 2000, inner, NIGHT), "856mm", "2006mm")
    box("print/rollup-850x2000.pdf", 3)


def stamp() -> None:
    ring = "".join(f'<circle cx="200" cy="200" r="{r}" stroke="{INK}" stroke-width="{w}"/>' for r, w in ((192, 5), (178, 1.6), (120, 1.6)))
    text = (f'<defs><path id="up" d="M56 200a144 144 0 0 1 288 0"/><path id="down" d="M44 200a156 156 0 0 0 312 0"/></defs>'
            f'<g font-family="IBM Plex Sans Arabic, IBM Plex Sans" font-weight="700" fill="{INK}" text-anchor="middle"><text font-size="25" direction="rtl"><textPath href="#up" startOffset="50%">[اسم المنشأة كما في السجل]</textPath></text>'
            f'<text font-size="19"><textPath href="#down" startOffset="50%">[CR number]</textPath></text></g>')
    write("print/stamp.svg", svg(400, 400, ring + text + diamond(42, 200, 6, INK) + diamond(358, 200, 6, INK) + mark("ink", 200 - 56 * 1.35, 200 - 56 * 1.35, 2.7)) + "\n")


def signature() -> None:
    for lang, d, a, name_, job, tel, mail, web, line in (("ar", "rtl", "right", "[الاسم الكامل]", "[المسمى الوظيفي]", "[رقم الهاتف]", "[البريد الإلكتروني]", "[الموقع الإلكتروني]", "نظام لإدارة شركات التجارة"), ("en", "ltr", "left", "[Full name]", "[Job title]", "[Phone]", "[E-mail]", "[Website]", "A management system for trading companies")):
        write(f"digital/email-signature-{lang}.html", f'''<!-- Put logo/png/wethaq-horizontal-{lang}-on-light.png on the website and its address in "src". Mail programs do not show pictures that are inside the message. -->
<table dir="{d}" cellpadding="0" cellspacing="0" border="0" style="font-family:'IBM Plex Sans Arabic','IBM Plex Sans',Tahoma,Arial,sans-serif;color:{INK};text-align:{a}">
  <tr><td style="padding-bottom:12px"><img src="[LOGO URL]" alt="Wethaq وثاق" height="36" style="display:block;height:36px;border:0"></td></tr>
  <tr><td style="font-size:17px;line-height:24px;font-weight:700">{name_}</td></tr>
  <tr><td style="font-size:14px;line-height:21px;color:{SLATE};padding-bottom:10px">{job}</td></tr>
  <tr><td style="border-top:2px solid {GOLD};padding-top:10px;font-size:13px;line-height:21px"><span dir="ltr">{tel}</span> &nbsp;<span style="color:{GOLD}">&#9670;</span>&nbsp; <span dir="ltr">{mail}</span> &nbsp;<span style="color:{GOLD}">&#9670;</span>&nbsp; <span dir="ltr">{web}</span></td></tr>
  <tr><td style="font-size:12px;line-height:19px;color:{SLATE};padding-top:4px">{line}</td></tr>
</table>
''')


if __name__ == "__main__":
    with Press() as press:
        for part in (card, letter, envelope, badge, rollup):
            part(press)
    stamp()
    signature()
