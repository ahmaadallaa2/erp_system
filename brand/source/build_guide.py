"""The brand guidelines, in Arabic and English. Run it last: it shows files that the other scripts made. `python build_guide.py`"""
import subprocess
import sys
import tempfile
from pathlib import Path

from art import *
from build_kit import COLOURS, DEEP, IMG, Press, cmyk, ground, rgb
from build_print import logo

W, H, M = 1600, 900, 96
U = f"file://{BRAND}"
CSS = f"""
section{{position:relative;width:{W}px;height:{H}px;overflow:hidden;break-after:page;background:#fff;color:{INK};font-size:21px;line-height:1.75}}
section.night{{background:{NIGHT};color:{MIST}}}
.abs{{position:absolute}} .fill{{position:absolute;inset:0}} .fill>svg{{width:100%;height:100%;display:block}}
h1{{font-size:104px;line-height:1.25;font-weight:700;letter-spacing:0}} h2{{position:absolute;top:74px;inset-inline:{M}px;font-size:50px;line-height:1.35;font-weight:700}} h3{{font-size:25px;line-height:1.5;font-weight:700}}
.night h1,.night h2,.night h3{{color:{PAPER}}}
.lead{{position:absolute;top:152px;inset-inline-start:{M}px;width:1010px;font-size:22px;color:{SLATE}}} .night .lead{{color:{MIST}}}
.foot{{position:absolute;bottom:34px;inset-inline:{M}px;display:flex;justify-content:space-between;align-items:center;font-size:15px;color:{SLATE}}} .night .foot{{color:{MIST}}}
.body{{position:absolute;top:268px;bottom:104px;inset-inline:{M}px}}
.grid{{display:grid;gap:26px;height:100%}} .cut{{clip-path:polygon(0 0,100% 0,100% 100%,38px 100%,0 calc(100% - 38px))}}
[dir=ltr] .cut{{clip-path:polygon(0 0,100% 0,100% calc(100% - 38px),calc(100% - 38px) 100%,0 100%)}}
.mid{{display:grid;place-items:center}} .q{{color:{SLATE};font-size:18px;line-height:1.7}} .night .q{{color:{MIST}}}
li{{list-style:none;position:relative;padding-inline-start:30px;margin-bottom:12px}} li:before{{content:"";position:absolute;inset-inline-start:2px;top:.62em;width:11px;height:11px;background:{GOLD};transform:rotate(45deg)}} ul{{padding:0}}
img{{display:block}} b{{font-weight:600}} .n{{direction:ltr;unicode-bidi:isolate}}
table{{border-collapse:collapse;width:100%}} td,th{{text-align:start;padding:11px 0;border-bottom:1px solid #D9DEE5;font-weight:400;vertical-align:middle}} th{{color:{SLATE};font-size:17px}}
"""


def lum(c: str) -> float:
    v = [x / 255 for x in rgb(c)]
    r, g, b = (x / 12.92 if x <= .03928 else ((x + .055) / 1.055) ** 2.4 for x in v)
    return .2126 * r + .7152 * g + .0722 * b


def ratio(a: str, b: str) -> float:
    x, y = sorted((lum(a), lum(b)), reverse=True)
    return (x + .05) / (y + .05)


def px(kind: str, version: str, height: float) -> str:
    return logo(kind, version, height, "px")


class Guide:
    def __init__(self, ar: bool, shots: Path):
        self.ar, self.shots, self.pages = ar, shots, []

    def t(self, ar: str, en: str) -> str:
        return ar if self.ar else en

    def add(self, inner: str, title: tuple[str, str] | None = None, lead: tuple[str, str] | None = None, night: bool = False, foot: bool = True) -> None:
        n = len(self.pages) + 1
        head = (f"<h2>{self.t(*title)}</h2>" if title else "") + (f'<p class="lead">{self.t(*lead)}</p>' if lead else "")
        end = f'<div class="foot">{px("horizontal-ar" if self.ar else "horizontal-en", "on-dark" if night else "on-light", 26)}<span>{n}</span></div>' if foot else ""
        self.pages.append(f'<section class="{"night" if night else ""}" dir="{"rtl" if self.ar else "ltr"}">{inner}{head}{end}</section>')

    def ul(self, *items: tuple[str, str]) -> str:
        return "<ul>" + "".join(f"<li>{self.t(*i)}</li>" for i in items) + "</ul>"

    def pic(self, name: str, w: float, h: float, pos: str = "center", extra: str = "") -> str:
        src = name if name.startswith("file:") else f"file://{IMG}/{name}"
        return f'<img src="{src}" style="width:{w}px;height:{h}px;object-fit:cover;object-position:{pos};{extra}">'

    def build(self) -> str:
        t, lang = self.t, "ar" if self.ar else "en"
        side = "right" if self.ar else "left"
        away = "left" if self.ar else "right"

        # 1 cover
        self.add(f'<div class="fill" style="background:linear-gradient(to bottom,{NIGHT} 7%,{NIGHT}00 26%,{NIGHT}00 60%,{NIGHT} 100%),url(file://{IMG}/scene-seal.jpg) 50% 60px/1600px auto no-repeat {NIGHT}"></div><div class="abs" style="top:64px;inset-inline-start:{M}px">{px("horizontal-ar" if self.ar else "horizontal-en", "on-dark", 58)}</div>'
                 f'<div class="abs" style="bottom:58px;inset-inline:{M}px;display:flex;justify-content:space-between;align-items:end"><h1 style="font-size:76px">{t("دليل الهوية البصرية", "Brand guidelines")}</h1><p>{t("الإصدار 1.0، ديسمبر 2026", "Version 1.0, December 2026")}</p></div>', night=True, foot=False)
        # 2 contents
        parts = [(("الفكرة", "The idea"), 3), (("الشعار", "The logo"), 5), (("الألوان", "Colour"), 11), (("الخط", "Type"), 14), (("الخيط والأشكال", "Thread and shapes"), 16), (("لغة وثاق", "Voice"), 19), (("المطبوعات والملفات", "Print and files"), 21), (("المنتج", "The product"), 24), (("الحركة", "Motion"), 26), (("فهرس الملفات", "File index"), 27)]
        self.add('<div class="body" style="top:220px"><div class="grid" style="grid-template-columns:1fr 1fr;column-gap:120px;gap:0 120px;grid-auto-flow:column;grid-template-rows:repeat(5,1fr)">' + "".join(f'<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #D9DEE5;font-size:30px;font-weight:600"><span>{t(*a)}</span><span style="font-weight:400;color:{SLATE};font-size:24px">{b}</span></div>' for a, b in parts) + "</div></div>", ("المحتويات", "Contents"))
        # 3 idea
        self.add(f'<div class="fill" style="background:linear-gradient(to {away},{NIGHT} {34 if self.ar else 46}%,{NIGHT}00 66%),linear-gradient(to bottom,{NIGHT} 5%,{NIGHT}00 26%),url(file://{IMG}/scene-knot.jpg) {"-420px" if self.ar else "520px"} 40px/1700px auto no-repeat {NIGHT}"></div>'
                 f'<div class="abs" style="top:236px;inset-inline-start:{M}px;width:660px"><h1 style="font-size:64px;line-height:1.4">{t("الوثاق ما يُشَدّ به الشيء فيثبت", "A wethaq is the tie that makes a thing hold")}</h1><p style="margin-top:28px;font-size:23px">{t("في كل شركة تجارة مستندات متفرقة: عرض سعر، وفاتورة، وإذن صرف، وسند قبض. وثاق هو الخيط الذي يجمعها في منظومة واحدة، فلا يضيع مستند ولا ينقطع أثره.", "Every trading company has papers apart from one another: a quotation, an invoice, a stock issue, a receipt. Wethaq is the thread that ties them into one system, so no paper is lost and each can be traced.")}</p><p style="margin-top:22px;font-size:23px;color:{GOLD}">{t("خيط واحد، وعقدة تثبت، وختم يوثّق.", "One thread, a knot that holds, a seal that confirms.")}</p></div>', night=True)
        # 4 personality
        traits = [(("واثق", "Sure"), ("يقول النتيجة أولًا، ويذكر من أين جاءت.", "Says the result first, and where it came from."), ("لا يبالغ، ولا يعد بما لم يُنجز.", "Never boasts, never promises what is not built.")), (("رصين", "Composed"), ("مساحات واسعة، وحركة واحدة هادئة، ولغة فصيحة.", "Wide space, one calm movement, formal words."), ("لا يزاحم القارئ بالألوان والزخارف.", "Never crowds the reader with colour and ornament.")), (("دقيق", "Exact"), ("كل رقم له مصدر، وكل كلمة لها معنى واحد.", "Every number has a source, every word one meaning."), ("لا يترك المستخدم يخمّن ما سيحدث.", "Never leaves a person guessing what will happen."))]
        self.add('<div class="body"><div class="grid" style="grid-template-columns:repeat(3,1fr)">' + "".join(f'<div class="cut" style="background:{PAPER};padding:46px 42px"><svg width="44" height="44" viewBox="0 0 44 44">{diamond(22, 22, 21)}</svg><div style="font-size:46px;font-weight:700;margin:34px 0 22px">{t(*a)}</div><p>{t(*b)}</p><p style="margin-top:26px;color:{SLATE}">{t(*c)}</p></div>' for a, b, c in traits) + "</div></div>", ("شخصية وثاق", "Character"), ("ثلاث صفات تُقاس بها كل كلمة وكل صورة.", "Three traits that every word and picture is held against."))
        # 5 primary logo
        self.add(f'<div class="fill">{ground(W, H)}</div><div class="abs mid" style="inset:150px 0 110px">{px("bilingual", "on-dark", 300)}</div>', ("الشعار", "The logo"), night=True)
        # 6 construction
        k = 8.4
        grid_ = "".join(f'<path d="M{i * 7 * k} 0V{56 * k}M0 {i * 7 * k}H{56 * k}" stroke="#D9DEE5"/>' for i in range(9))
        rows = [(("العروة", "The bond"), ("الضلع الأخضر يلتف ويُحكم، كما يلتف الخيط.", "The green stroke turns and closes, as a thread does."), GREEN), (("السند", "The hold"), ("الضلع الثاني يلاقيه بزاوية 45 درجة، فيثبت كلاهما.", "The second stroke meets it at 45 degrees, and both hold."), INK), (("الجوهرة", "The diamond"), ("نقطة الحرف وختم المنظومة، بلون الخيط نفسه.", "The dot of the letter and the seal of the system, in the colour of the thread."), GOLD)]
        self.add(f'<div class="abs" style="top:262px;inset-inline-start:{M}px"><svg width="{56 * k + 2}" height="{56 * k + 2}" viewBox="-1 -1 {56 * k + 2} {56 * k + 2}" fill="none">{grid_}{mark("on-light", 0, 0, k)}<path d="M{16.21 * k} {41.29 * k}L{52 * k} {5.5 * k}M{4 * k} {29.08 * k}L{39.79 * k} {64.87 * k}" stroke="{RED}" stroke-dasharray="5 5" opacity=".75"/></svg></div>'
                 f'<div class="abs" style="top:262px;inset-inline-end:{M}px;width:760px;display:grid;gap:34px">' + "".join(f'<div style="display:grid;grid-template-columns:34px 1fr;gap:22px"><svg width="26" height="26" viewBox="0 0 26 26" style="margin-top:9px">{diamond(13, 13, 12, c)}</svg><div><h3 style="font-size:32px">{t(*a)}</h3><p>{t(*b)}</p></div></div>' for a, b, c in rows) + f'<p class="q">{t("الاسم مرسوم على شبكة الرمز وبسُمكه نفسه، وليس خطًّا جاهزًا؛ فلا يُكتب بأي خط آخر.", "The name is drawn on the grid of the mark and with its weight. It is not a typeface, so it is never typed in another.")}</p></div>', ("بناء الرمز", "How the mark is built"), ("شبكة من ثمانية أقسام، وزاوية واحدة: 45 درجة.", "A grid of eight, and one angle: 45 degrees."))
        # 7 clear space
        lw, lh, lc = lockup("horizontal-ar" if self.ar else "horizontal-en", "on-light")
        u, z = 19.2, 3.5 if self.ar else 2.75
        zone = f'<svg width="{(lw + 2 * u) * z}" height="{(lh + 2 * u) * z}" viewBox="{-u} {-u} {lw + 2 * u} {lh + 2 * u}" fill="none"><rect x="{-u}" y="{-u}" width="{lw + 2 * u}" height="{lh + 2 * u}" fill="{PAPER}"/><rect width="{lw}" height="{lh}" fill="#fff"/>{lc}' + "".join(diamond(x, y, u / 2) for x, y in ((-u / 2, lh / 2), (lw + u / 2, lh / 2), (lw / 2, -u / 2), (lw / 2, lh + u / 2))) + "</svg>"
        sizes = [("mark", 16, "16 px", "5 mm"), ("horizontal-ar", 20, "20 px", "6 mm"), ("horizontal-en", 20, "20 px", "6 mm"), ("bilingual", 40, "40 px", "12 mm"), ("stacked-ar", 56, "56 px", "16 mm")]
        self.add(f'<div class="abs" style="top:280px;inset-inline-start:{M}px">{zone}</div><div class="abs" style="top:276px;inset-inline-end:{M}px;width:500px"><h3>{t("أصغر ارتفاع", "Smallest height")}</h3><table style="margin-top:10px"><tr><th></th><th>{t("الشاشة", "Screen")}</th><th>{t("الطباعة", "Print")}</th></tr>' + "".join(f'<tr style="height:74px"><td>{px(kind, "on-light", s)}</td><td class="n" style="text-align:{side}">{a}</td><td class="n" style="text-align:{side}">{b}</td></tr>' for kind, s, a, b in sizes) + "</table></div>", ("المساحة الخالية وأصغر حجم", "Clear space and smallest size"), ("مساحة بعرض الجوهرة من كل جهة، لا يدخلها نص ولا صورة ولا حافة.", "One diamond of space on every side. No text, picture or edge comes inside it."))
        # 8 lockups
        cells = [("horizontal-ar", 78, ("الأفقي العربي", "Horizontal, Arabic"), ("الأساسي في الواجهات العربية", "First choice in Arabic")), ("horizontal-en", 70, ("الأفقي الإنجليزي", "Horizontal, English"), ("الأساسي في الواجهات الإنجليزية", "First choice in English")), ("bilingual", 112, ("ثنائي اللغة", "Bilingual"), ("العقود والبطاقات والمعارض", "Contracts, cards, exhibitions")), ("stacked-ar", 138, ("الرأسي العربي", "Stacked, Arabic"), ("المساحات المربعة", "Square spaces")), ("stacked-en", 138, ("الرأسي الإنجليزي", "Stacked, English"), ("المساحات المربعة", "Square spaces")), ("mark", 104, ("الرمز وحده", "The mark alone"), ("بعد أن يُعرف الاسم: أيقونة التطبيق والختم", "Once the name is known: the app icon, the seal"))]
        self.add('<div class="body" style="top:240px"><div class="grid" style="grid-template-columns:repeat(3,1fr);grid-template-rows:1fr 1fr">' + "".join(f'<div style="display:grid;grid-template-rows:1fr auto"><div class="mid" style="background:{PAPER}">{px(kd, "on-light", h)}</div><div style="padding-top:10px;line-height:1.5"><b>{t(*a)}</b><div class="q">{t(*b)}</div></div></div>' for kd, h, a, b in cells) + "</div></div>", ("صيغ الشعار", "The six forms"), ("اختر الصيغة بحسب المساحة واللغة، ولا تنشئ صيغة سابعة.", "Choose by space and language. There is no seventh."))
        # 9 versions
        vs = [("on-dark", NIGHT, ("على الداكن", "On dark"), ("الأساسية", "The first choice")), ("on-light", WHITE, ("على الفاتح", "On light"), ("المستندات والمطبوعات", "Documents and print")), ("white", ACTION, ("أبيض", "White"), ("على لون واحد أو صورة، وللحفر والتطريز", "On one colour or a picture, for engraving and embroidery")), ("ink", GOLD, ("كحلي", "Ink"), ("على الذهبي، وللأختام والطباعة بلون واحد", "On gold, for stamps and one-colour print"))]
        self.add('<div class="body" style="top:240px"><div class="grid" style="grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr">' + "".join(f'<div style="display:grid;grid-template-rows:1fr auto"><div class="mid" style="background:{bg};{"box-shadow:inset 0 0 0 1px #D9DEE5" if bg == WHITE else ""}">{px("horizontal-ar" if self.ar else "horizontal-en", v, 92)}</div><div style="padding-top:8px"><b>{t(*a)}</b>{t("، ", ". ")}<span class="q">{t(*b)}</span></div></div>' for v, bg, a, b in vs) + "</div></div>", ("نسخ الألوان", "Colour versions"), ("أربع نسخ تغطي كل خلفية.", "Four versions cover every ground."))
        # 10 misuse
        L = lambda style="", v="on-light", kd="horizontal-ar" if self.ar else "horizontal-en": f'<div style="{style}">{px(kd, v, 62 if self.ar else 50)}</div>'
        recol = L().replace(GREEN, "#7A3FF2").replace(GOLD, "#FF5A5F")
        order = f'<div style="display:flex;flex-direction:{"row" if self.ar else "row-reverse"};gap:14px;align-items:center" dir="ltr">{px("mark", "on-light", 58)}{px("name-ar" if self.ar else "name-en", "on-light", 58)}</div>' if self.ar else f'<div style="display:flex;gap:14px;align-items:center" dir="ltr">{px("name-en", "on-light", 50)}{px("mark", "on-light", 50)}</div>'
        bad = [(L("transform:scaleX(1.45)"), WHITE, ("لا يُمَطّ ولا يُضغط", "Do not stretch it")), (L("transform:rotate(-14deg)"), WHITE, ("لا يُمال", "Do not tilt it")), (recol, WHITE, ("لا تتغير ألوانه", "Do not recolour it")), (L("filter:drop-shadow(0 10px 8px #0008)"), WHITE, ("لا ظلال ولا مؤثرات", "No shadows or effects")), (L("", "on-light"), "#22406B", ("لا يوضع على لون يخفيه", "Not on a ground that hides it")), (order, WHITE, ("لا يُعاد ترتيبه", "Do not rearrange it")), (f'<div style="font:700 60px Georgia,serif;color:{INK}">{t("وثاق", "Wethaq")}</div>', WHITE, ("لا يُكتب بخط آخر", "Do not type it in another face")), (L("", "on-dark"), f"url(file://{IMG}/app-dash-{lang}.jpg) 40% 40%/900px", ("لا يوضع على صورة مزدحمة", "Not on a busy picture"))]
        self.add('<div class="body" style="top:200px"><div class="grid" style="grid-template-columns:repeat(4,1fr);grid-template-rows:1fr 1fr">' + "".join(f'<div style="display:grid;grid-template-rows:1fr auto"><div class="mid" style="background:{bg};box-shadow:inset 0 0 0 1px #D9DEE5;overflow:hidden">{a}</div><div style="padding-top:10px;display:flex;gap:12px;align-items:center"><svg width="18" height="18" viewBox="0 0 18 18"><path d="M3 3l12 12M15 3L3 15" stroke="{RED}" stroke-width="3"/></svg><span>{t(*c)}</span></div></div>' for a, bg, c in bad) + "</div></div>", ("ما لا يُفعل بالشعار", "What is not done to the logo"))
        # 11 palette
        def chip(c, big=False):
            key, ar, en, hx, _ = c
            fg = WHITE if lum(hx) < .3 else INK
            edge = "box-shadow:inset 0 0 0 1px #ffffff2e;" if key in ("night",) else ""
            return f'<div style="background:{hx};color:{fg};{edge}padding:{"22px 24px" if big else "14px"};display:flex;flex-direction:column;justify-content:flex-end;line-height:1.5;white-space:nowrap"><b style="font-size:{27 if big else 21}px">{ar if self.ar else en}</b><span class="n" style="font-size:{17 if big else 14}px;text-align:{side}">{hx}</span><span class="n" style="font-size:{17 if big else 14}px;text-align:{side}">RGB {" ".join(map(str, rgb(hx)))}</span><span class="n" style="font-size:{17 if big else 14}px;text-align:{side}">CMYK {" ".join(map(str, cmyk(hx)))}</span></div>'
        by = {c[0]: c for c in COLOURS}
        self.add(f'<div class="body" style="top:212px;display:grid;gap:14px;grid-template-rows:1.25fr 1fr"><div style="display:grid;gap:14px;grid-template-columns:2.2fr 1.3fr 1.3fr">{chip(by["night"], True)}{chip(by["gold"], True)}{chip(by["green"], True)}</div><div style="display:grid;gap:14px;grid-template-columns:repeat(8,1fr)">' + "".join(chip(by[k]) for k in ("ink", "deep", "action-green", "paper", "mist", "slate", "light", "red")) + "</div></div>", ("لوحة الألوان", "The palette"), ("أرقام CMYK تحويل حسابي؛ تُعتمد بعد تجربة طباعة.", "The CMYK values are computed. Approve them on a proof from the printer."))
        # 12 meaning
        share = [(NIGHT, 60, ("الليل والكحلي: الأرضية", "Night and ink: the ground")), (WHITE, 28, ("الأبيض والورق: القراءة", "White and paper: reading")), (GREEN, 7, ("الأخضر", "Green")), (GOLD, 5, ("الذهبي", "Gold"))]
        mean = [(GOLD, ("ذهبي", "Gold"), ("الإجراء الواحد المطلوب، أو الموضع الذي أنت فيه.", "The one action to take, or where you are.")), (GREEN, ("أخضر", "Green"), ("خبر جيد: مستند معتمد، أو رقم في صالحك.", "Good news: a posted document, a figure in your favour.")), (RED, ("أحمر", "Red"), ("ما لا يمكن التراجع عنه، ولا شيء غيره.", "What cannot be undone, and nothing else."))]
        self.add('<div class="body" style="top:236px"><div style="display:flex;height:250px;box-shadow:inset 0 0 0 1px #D9DEE5">' + "".join(f'<div style="width:{w}%;background:{c};padding:20px;color:{WHITE if lum(c) < .2 else INK};box-shadow:inset 0 0 0 1px #00000014">{f"<b>{t(*l)}</b>" if w > 10 else ""}<div class="n" style="text-align:{side}">{w}%</div></div>' for c, w, l in share) + '</div><div class="grid" style="grid-template-columns:repeat(3,1fr);height:auto;margin-top:54px;gap:50px">' + "".join(f'<div><svg width="50" height="50" viewBox="0 0 50 50">{diamond(25, 25, 24, c)}</svg><h3 style="margin:14px 0 6px;font-size:30px">{t(*a)}</h3><p>{t(*b)}</p></div>' for c, a, b in mean) + "</div></div>", ("نسبة اللون ومعناه", "How much, and what it means"), ("لكل لون معنى واحد في الموقع والنظام والمطبوعات.", "A colour has one meaning on the site, in the system and in print."))
        # 13 contrast
        pairs = [(PAPER, NIGHT), (MIST, NIGHT), (GOLD, NIGHT), (GREEN, INK), ("#16100A", GOLD), (INK, WHITE), (SLATE, WHITE), (ACTION, WHITE), (RED, WHITE), (GOLD, WHITE), (GREEN, WHITE), (INK, PAPER)]
        def pair(a, b):
            r = ratio(a, b)
            verdict = t("لأي نص", "Any text") if r >= 4.5 else t("للأشكال والعناوين الكبيرة", "Shapes and large titles") if r >= 3 else t("لا يُكتب به", "Never for text")
            return f'<div style="background:{b};color:{a};box-shadow:inset 0 0 0 1px #0B182920;padding:18px 24px;display:flex;flex-direction:column;justify-content:space-between"><div style="display:flex;justify-content:space-between;font-size:40px;font-weight:700;line-height:1.3"><span>{t("وثاق", "Aa")}</span><span class="n">{r:.1f}</span></div><div style="font-size:18px;color:{WHITE if lum(b) < .2 else INK};display:flex;justify-content:space-between;gap:10px"><span>{verdict}</span><span class="n">{a}</span></div></div>'
        self.add('<div class="body" style="top:240px"><div class="grid" style="grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(3,1fr);gap:16px">' + "".join(pair(*p) for p in pairs) + "</div></div>", ("التباين", "Contrast"), ("محسوب بمعيار WCAG: النص العادي 4.5 فأكثر، والعناوين الكبيرة والأشكال 3 فأكثر.", "Computed by WCAG: 4.5 or more for text, 3 or more for large titles and shapes."))
        # 14 typeface
        self.add(f'<div class="abs" style="top:238px;inset-inline-start:{M}px;width:900px"><div style="font-size:176px;font-weight:700;line-height:1.3" dir="rtl">أبجد هوز</div><div style="font-size:150px;font-weight:700;line-height:1.2;text-align:{side}" dir="ltr">Aa Bb Cc</div><div style="font-size:92px;line-height:1.4;color:{SLATE};text-align:{side}" dir="ltr">0123456789</div></div><div class="abs" style="top:262px;inset-inline-end:{M}px;width:430px">' + "".join(f'<div style="font-weight:{w};font-size:38px;line-height:1.75;display:flex;justify-content:space-between"><span>{t(*n)}</span><span class="n" style="color:{SLATE};font-size:24px">{w}</span></div>' for w, n in ((400, ("عادي", "Regular")), (500, ("متوسط", "Medium")), (600, ("نصف عريض", "SemiBold")), (700, ("عريض", "Bold")))) + f'<p class="q" style="margin-top:36px">{t("خط مفتوح المصدر برخصة SIL OFL 1.1، يصلح للطباعة والشاشة والمستندات. إن لم يكن مثبتًا على الجهاز فالبديل Arial.", "Open source under the SIL OFL 1.1, for print, screens and documents. Where it is not installed, use Arial.")}</p></div>', ("IBM Plex Sans Arabic", "IBM Plex Sans"), ("خط واحد للعربية والإنجليزية، صُمّم حرفاه معًا فيتجاوران بلا تنافر.", "One family for both languages. The two scripts were drawn together, so they sit well side by side."))
        # 15 scale
        scale = [(("عنوان رئيسي", "Display"), 72, 700, "1.25", ("جميع أعمالك في منظومة واحدة", "All your work, tied together")), (("عنوان", "Title"), 46, 700, "1.35", ("من عرض السعر إلى التحصيل", "From quotation to receipt")), (("عنوان فرعي", "Heading"), 28, 600, "1.5", ("فواتير هذا الشهر", "Invoices this month")), (("نص", "Body"), 20, 400, "1.75", ("تظهر هنا الفواتير المعتمدة، مرتبة بحسب تاريخ الاستحقاق.", "Posted invoices are listed here, ordered by due date.")), (("تعليق", "Caption"), 16, 400, "1.6", ("آخر تحديث: اليوم، 09:30", "Last update: today, 09:30"))]
        self.add('<div class="body" style="top:226px"><table>' + "".join(f'<tr><td style="width:190px;color:{SLATE}">{t(*a)}</td><td style="font-size:{s}px;font-weight:{w};line-height:{lh_};padding:15px 0">{t(*x)}</td><td class="n" style="width:190px;color:{SLATE};font-size:18px;text-align:{away}">{s} / {w} / {lh_}</td></tr>' for a, s, w, lh_, x in scale) + f'</table><div style="display:grid;grid-template-columns:1fr 1fr;gap:60px;margin-top:26px">{self.ul(("المحاذاة من بداية السطر، ولا يُضبط النص من الجهتين.", "Align to the start of the line. Never justify."), ("السطر العربي أعلى من الإنجليزي؛ لا يقل عن 1.6.", "Arabic needs a taller line: 1.6 or more."))}{self.ul(("لا تباعد بين حروف العربية، ولا ميل.", "No letter spacing and no italics in Arabic."), ("الأرقام 0–9 في اللغتين.", "Digits are 0–9 in both languages."))}</div></div>', ("سُلّم الأحجام", "The scale"))
        # 16 thread
        self.add(f'<div class="fill">{ground(W, H, cord([(-60, 640), (260, 560), (620, 700), (1000, 500), (1330, 640), (1680, 520)], 15))}</div><div class="abs" style="top:236px;inset-inline:{M}px;display:grid;grid-template-columns:repeat(3,1fr);gap:50px">' + "".join(f"<div><h3>{t(*a)}</h3><p>{t(*b)}</p></div>" for a, b in ((("خيط واحد", "One thread"), ("في كل مساحة خيط واحد متصل، من حافة إلى حافة. لا يبدأ ولا ينتهي في الفراغ.", "One unbroken thread in a space, from edge to edge. It never starts or ends in mid-air.")), (("يحمل معنى", "It carries meaning"), ("يصل بين مستندين، أو يرسم مسار رقم، أو ينعقد حيث يثبت الأمر.", "It joins two documents, draws the path of a number, or knots where a thing is settled.")), (("لا يمر خلف الكلام", "Never behind words"), ("للنص مساحته وللخيط مساحته، ولا يتقاطعان.", "The words have their space and the thread has its own."))) ) + "</div>", ("الخيط", "The thread"), night=True)
        # 17 shapes
        shapes = [(f'<svg width="190" height="190" viewBox="0 0 190 190">{diamond(95, 95, 84)}</svg>', ("الجوهرة", "The diamond"), ("نقطة قائمة، أو رقم خطوة، أو موضعك الحالي. زاويتها 45 درجة دائمًا.", "A bullet, a step, or where you are. Always at 45 degrees.")), (f'<div class="cut" style="width:230px;height:180px;background:{INK}"></div>', ("الزاوية المقطوعة", "The cut corner"), ("زاوية واحدة سفلية عند نهاية السطر، بالميل نفسه. للبطاقات والأزرار الذهبية.", "One lower corner, at the end of the line, at the same angle. For cards and gold buttons.")), (f'<div style="width:100%;height:100%;background:url(file://{IMG}/scene-seal.jpg) 50% 47%/980px auto"></div>', ("الختم", "The seal"), ("لحظة الإتمام وحدها: غلاف، أو نهاية عرض، أو مستند اعتُمد.", "Only for a thing completed: a cover, the end of a talk, a posted document."))]
        self.add('<div class="body" style="top:240px"><div class="grid" style="grid-template-columns:repeat(3,1fr)">' + "".join(f'<div style="display:grid;grid-template-rows:320px 1fr;gap:26px"><div class="mid" style="background:{PAPER if i < 2 else NIGHT}">{a}</div><div><h3 style="font-size:30px">{t(*b)}</h3><p>{t(*c)}</p></div></div>' for i, (a, b, c) in enumerate(shapes)) + "</div></div>", ("ثلاثة أشكال", "Three shapes"), ("كلها مأخوذة من الرمز، فتُعرف العلامة قبل قراءة اسمها.", "All taken from the mark, so the brand is known before its name is read."))
        # 18 patterns
        pats = [("thread-on-night", ("خيط مشدود", "Thread, tight"), ("الأغلفة وخلفيات الشاشات", "Covers and screen grounds")), ("thread-loose-on-night", ("خيط يتفرّق", "Thread, loose"), ("ما قبل التنظيم، وبدايات الأقسام", "Before order, the start of a section")), ("diamonds-on-night", ("شبكة الجواهر، داكنة", "Diamonds, dark"), ("ظهر البطاقات والتغليف", "Backs of cards, wrapping")), ("diamonds-on-paper", ("شبكة الجواهر، فاتحة", "Diamonds, light"), ("بطانة الأظرف والملفات", "Linings and folders"))]
        self.add('<div class="body" style="top:200px"><div class="grid" style="grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr">' + "".join(f'<div style="display:grid;grid-template-rows:1fr auto"><div style="background:url({U}/pattern/{f}.jpg) center/cover"></div><div style="padding-top:8px"><b>{t(*a)}</b>{t("، ", ". ")}<span class="q">{t(*b)}</span></div></div>' for f, a, b in pats) + "</div></div>", ("الأنماط", "Patterns"))
        # 19 voice
        rules = [(("العربية الفصحى، بلا عامية ولا تكلّف", "Formal Arabic and plain English, with no slang")), (("النتيجة أولًا، ثم السبب", "The result first, then the reason")), (("فعل واضح على الزر: «احفظ الفاتورة» لا «موافق»", "A clear verb on the button: “Save invoice”, not “OK”")), (("كلمة واحدة للشيء الواحد في المنتج كله", "One word for one thing in the whole product")), (("لا أرقام بلا مصدر، ولا شهادات عملاء غير حقيقية", "No figures without a source, no invented customers")), (("المثال يُكتب عليه «بيانات تجريبية»", "Samples are marked “Sample data”"))]
        self.add(f'<div class="abs" style="top:230px;inset-inline-start:{M}px;width:640px"><div style="font-size:58px;font-weight:700;line-height:1.45;color:{PAPER}">{t("«جميع أعمالك<br>في منظومة واحدة»", "“All your work,<br>tied together”")}</div><p style="margin-top:22px;font-size:24px">{t("العبارة الرئيسية. تُستخدم كما هي، ولا تُختصر.", "The line of the brand. Used as it is, never shortened.")}</p><p style="margin-top:34px;font-size:30px;color:{GOLD}">{t("نظام لإدارة شركات التجارة", "A management system for trading companies")}</p><p>{t("الوصف. يأتي بعد الاسم حين لا يعرفه القارئ.", "The descriptor. It follows the name when the reader does not know it.")}</p></div><div class="abs" style="top:246px;inset-inline-end:{M}px;width:620px;font-size:23px">{self.ul(*rules)}</div>', ("لغة وثاق", "The voice"), night=True)
        # 20 examples
        ex = [(("زر", "Button"), ("موافق", "OK"), ("اعتماد الفاتورة", "Post invoice")), (("رسالة خطأ", "Error"), ("فشل الحفظ!", "Save failed!"), ("تعذّر حفظ الفاتورة لانقطاع الاتصال. بياناتك باقية؛ أعد المحاولة.", "The invoice was not saved because the connection dropped. Your entries are still here. Try again.")), (("شاشة فارغة", "Empty screen"), ("لا توجد بيانات", "No data"), ("ستظهر فواتير المبيعات هنا. أنشئ أول فاتورة.", "Sales invoices will appear here. Create the first one.")), (("تأكيد", "Confirmation"), ("هل أنت متأكد؟ نعم / لا", "Are you sure? Yes / No"), ("هل تريد إلغاء الفاتورة؟ لا يمكن التراجع عن الإلغاء.", "Cancel this invoice? This cannot be undone.")), (("إعلان", "Promotion"), ("النظام رقم 1 في المنطقة", "The no. 1 system in the region"), ("من عرض السعر إلى التحصيل، في منظومة واحدة.", "From quotation to receipt, in one system."))]
        self.add(f'<div class="body" style="top:206px"><table style="font-size:23px"><tr><th style="width:190px"></th><th style="width:430px">{t("لا نكتب", "We do not write")}</th><th>{t("نكتب", "We write")}</th></tr>' + "".join(f'<tr style="height:101px"><td style="color:{SLATE};font-size:19px">{t(*a)}</td><td style="color:{SLATE};padding-inline-end:30px">{t(*b)}</td><td style="font-weight:600">{t(*c)}</td></tr>' for a, b, c in ex) + "</table></div>", ("أمثلة على اللغة", "The voice in use"))
        # 21 stationery
        sh = "box-shadow:0 18px 44px -12px #0B182955,0 0 0 1px #0B182912"
        s = lambda f: f"file://{self.shots}/{f}.jpg"
        im = lambda f, x, y, w: f'<img src="{s(f)}" style="position:absolute;{side}:{x}px;top:{y}px;width:{w}px;{sh}">'
        self.add(f'<div class="fill" style="background:#E9ECF0"></div>{im("letter-1" if self.ar else "letter-2", M, 190, 440)}{im("card-1", M + 490, 190, 400)}{im("card-2" if self.ar else "card-3", M + 490, 448, 400)}{im("env-1", M + 940, 190, 468)}{im("env-2", M + 940, 454, 468)}<div class="abs" style="top:706px;inset-inline-end:{M}px;width:918px;background:none">{t("بطاقة العمل 90×50 مم، والظرف 220×110 مم، والخطاب A4. لكل ملف 3 مم زيادة للقص، وما بين القوسين [ ] يُملأ ببيانات المنشأة.", "Business card 90 × 50 mm, envelope 220 × 110 mm, letter A4. Every file has 3 mm of bleed. Fill in what is in [brackets].")}</div>', ("المطبوعات", "Stationery"))
        # 22 badge, stamp, roll-up, documents
        self.add(f'<div class="fill" style="background:#E9ECF0"></div>{im("roll-1", M, 190, 252)}{im("badge-1", M + 300, 190, 236)}{im("badge-2", M + 562, 190, 236)}<div class="abs mid" style="{side}:{M + 846}px;top:190px;width:262px;height:262px;background:#fff;{sh}"><img src="{U}/print/stamp.svg" style="width:222px"></div>{im("doc-quotation", M + 1156, 190, 252)}{im("doc-proposal", M + 846, 500, 200)}{im("doc-memo", M + 1072, 590, 136)}<div class="abs" style="top:620px;{side}:{M + 300}px;width:500px">{t("بطاقة التعريف 54×86 مم، والختم متجه، واللوحة 85×200 سم. وفي المستندات قوالب Word جاهزة: خطاب، وعرض سعر، وعرض مشروع، ومذكرة، ومحضر.", "Badge 54 × 86 mm, a vector stamp, a banner of 85 × 200 cm. For documents there are Word templates: letter, quotation, proposal, memo and minutes.")}</div>', ("الختم والبطاقات والمستندات", "Stamp, badges and documents"))
        # 23 presentation + social
        self.add('<div class="body" style="top:176px"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px;width:1240px">' + "".join(f'<img src="{s(f"deck-{n:02d}")}" style="width:100%;box-shadow:0 0 0 1px #D9DEE5">' for n in (1, 3, 5, 7, 9, 10, 11, 13)) + f'</div><div style="display:flex;gap:18px;margin-top:18px;height:222px">' + "".join(f'<img src="{U}/social/{f}" style="height:100%">' for f in ("post-statement-1080.png", "post-question-1080.png", "post-announcement-1080.png", "og-image-1200x630.png")) + f'<p class="q" style="align-self:end">{t("قالب PowerPoint بثلاث عشرة شريحة، ومقاسات جاهزة للمنشورات والقصص والأغلفة.", "A PowerPoint template of thirteen slides, and ready sizes for posts, stories and covers.")}</p></div></div>', ("العروض والتواصل الاجتماعي", "Presentations and social media"))
        # 24 web
        self.add(f'<div class="abs" style="top:196px;inset-inline-start:{M}px;{sh}">{self.pic(f"web-hero-{lang}.jpg", 940, 587)}</div><div class="abs" style="top:196px;inset-inline-end:{M}px;{sh}">{self.pic(f"web-login-{lang}.jpg", 440, 275)}</div><div class="abs" style="top:500px;inset-inline-end:{M}px;width:440px">{self.ul(("خيط واحد يقود الزائر من أول الصفحة إلى آخرها.", "One thread leads the visitor from top to bottom."), ("زر ذهبي واحد في كل شاشة.", "One gold button on a screen."), ("صفحة الدخول من الليل نفسه، فلا ينقطع المشهد.", "The sign-in page is the same night, so the scene goes on."))}</div>', ("الموقع وصفحة الدخول", "Website and sign-in"), night=True)
        # 25 app
        self.add(f'<div class="abs" style="top:196px;inset-inline-start:{M}px;{sh}">{self.pic(f"app-dash-{lang}.jpg", 940, 587)}</div><div class="abs" style="top:196px;inset-inline-end:{M}px;display:grid;gap:22px"><div style="{sh}">{self.pic(f"app-invoice-{lang}.jpg", 440, 244, "top")}</div><div style="{sh}">{self.pic(f"app-ask-{lang}.jpg", 440, 244, "top")}</div><p class="q" style="width:440px">{t("الأرقام والأسماء في الصور بيانات تجريبية.", "The figures and names in the pictures are sample data.")}</p></div>', ("داخل النظام", "Inside the system"), night=True)
        # 26 motion
        path = "M0 260 C 30 40, 60 0, 420 0"
        self.add(f'<div class="abs" style="top:280px;inset-inline-start:{M}px"><svg width="480" height="330" viewBox="-20 -20 480 330" fill="none"><path d="M0 0V260H420" stroke="{SLATE}" stroke-width="2"/><path d="M0 260 C 67.2 0, 126 0, 420 0" stroke="{GOLD}" stroke-width="6" stroke-linecap="round"/>{diamond(0, 260, 10)}{diamond(420, 0, 10)}</svg><p class="n" style="font-size:19px;text-align:{side}">cubic-bezier(0.16, 1, 0.3, 1)</p></div><div class="abs" style="top:270px;inset-inline-end:{M}px;width:760px;font-size:24px">{self.ul(("حركة رئيسية واحدة في المشهد، وما عداها ساكن.", "One main movement in a scene. The rest is still."), ("تبدأ سريعة وتستقر بهدوء، فلا ارتداد ولا اهتزاز.", "It starts fast and settles gently. No bounce, no shake."), ("في الموقع تتبع حركة الزائر: يتقدم الخيط بتقدمه، ويقف بوقوفه.", "On the site it follows the visitor: the thread goes as they go and stops as they stop."), ("في النظام تشرح ما تغيّر، ثم تنتهي في أقل من ثلث ثانية.", "In the system it shows what changed, and ends in under a third of a second."), ("الشعار يظهر مرة، ويبقى حتى يُقرأ.", "The logo appears once and stays until it is read."), ("من يطلب تقليل الحركة من جهازه يرى المشهد كاملًا ساكنًا.", "People who ask their device for less motion see the full scene, still."))}</div>', ("الحركة", "Motion"), ("الحركة تشرح، ولا تزيّن.", "Movement explains. It does not decorate."), night=True)
        # 27 files
        files = [("logo/", ("الشعار: 8 صيغ في 4 نسخ، SVG وPNG وPDF", "The logo: 8 forms in 4 versions, SVG, PNG, PDF")), ("icon/", ("أيقونات التطبيق والموقع", "App and website icons")), ("color/", ("الألوان: CSS وJSON وASE", "Colours: CSS, JSON, ASE")), ("typography/", ("الخط ورخصته", "The typeface and its licence")), ("pattern/", ("الخيط والجواهر", "Thread and diamonds")), ("print/", ("البطاقة والخطاب والظرف والختم واللوحة", "Card, letter, envelope, stamp, banner")), ("documents/", ("قوالب Word", "Word templates")), ("presentation/", ("قالب PowerPoint", "PowerPoint template")), ("digital/", ("توقيع البريد", "E-mail signature")), ("social/", ("صور التواصل الاجتماعي", "Social media pictures"))]
        self.add('<div class="body" style="top:226px"><div class="grid" style="grid-template-columns:1fr 1fr;gap:0 100px;grid-auto-flow:column;grid-template-rows:repeat(5,86px);height:auto">' + "".join(f'<div style="display:grid;grid-template-columns:190px 1fr;align-items:center;border-bottom:1px solid #D9DEE5"><b style="text-align:{side}"><bdi dir="ltr">{a}</bdi></b><span>{t(*b)}</span></div>' for a, b in files) + f'</div><p style="margin-top:44px;font-size:23px">{t("قبل الإرسال: هل الشعار من الملفات نفسها؟ هل حوله مساحة بعرض الجوهرة؟ هل في الشاشة إجراء ذهبي واحد؟ هل النص فصيح ومراجَع؟ هل لكل رقم مصدر؟", "Before you send: is the logo from these files? Is there a diamond of space around it? Is there one gold action? Are the words formal and checked? Has every number a source?")}</p></div>', ("فهرس الملفات", "File index"), ("كل الملفات في المجلد <bdi dir=ltr>brand/</bdi> في مستودع المشروع.", "Everything is in the folder brand/ of the repository."))
        return f"<style>{CSS}</style>" + "".join(self.pages)


def shots(out: Path) -> None:
    """Pictures of the printed matter, the documents and the slides."""
    def pages(pdf: Path, name: str, dpi: int) -> None:
        subprocess.run(["pdftoppm", "-jpeg", "-jpegopt", "quality=88", "-r", str(dpi), "-cropbox", str(pdf), str(out / name)], check=True)

    cropped = out / "pdf"
    cropped.mkdir()
    import pikepdf
    for name, f, dpi in (("card", "business-card-90x50", 260), ("letter", "letterhead-a4", 110), ("env", "envelope-dl-220x110", 130), ("badge", "id-card-54x86", 260), ("roll", "rollup-850x2000", 18)):
        with pikepdf.open(BRAND / "print" / f"{f}.pdf") as pdf:
            for p in pdf.pages:
                p.cropbox = p.trimbox
            pdf.save(cropped / f"{name}.pdf")
        pages(cropped / f"{name}.pdf", name, dpi)
    office = [*(BRAND / "documents").glob("*-ar.docx"), BRAND / "presentation" / "wethaq-presentation.pptx"]
    subprocess.run(["soffice", f"-env:UserInstallation=file://{out}/profile", "--headless", "--convert-to", "pdf", "--outdir", str(cropped), *map(str, office)], check=True, capture_output=True)
    for d in ("quotation", "proposal", "memo"):
        subprocess.run(["pdftoppm", "-jpeg", "-r", "90", "-f", "1", "-l", "1", "-singlefile", str(cropped / f"{d}-ar.pdf"), str(out / f"doc-{d}")], check=True)
    pages(cropped / "wethaq-presentation.pdf", "deck", 60)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d, Press() as press:
        shots(Path(d))
        for ar in (True, False):
            g = Guide(ar, Path(d))
            press.pdf(f"guidelines/wethaq-brand-guidelines-{'ar' if ar else 'en'}.pdf", g.build(), f"{W}px", f"{H}px")
            import pikepdf
            out = BRAND / "guidelines" / f"wethaq-brand-guidelines-{'ar' if ar else 'en'}.pdf"
            with pikepdf.open(out, allow_overwriting_input=True) as pdf:
                for page in pdf.pages:  # the browser rounds the page up by a hair
                    page.mediabox = page.cropbox = [0, 0.9, float(page.mediabox[2]) - 0.9, float(page.mediabox[3])]
                pdf.docinfo["/Title"] = "دليل الهوية البصرية، وثاق" if ar else "Wethaq brand guidelines"
                pdf.save(out)
            print(len(g.pages), "pages", file=sys.stderr)
