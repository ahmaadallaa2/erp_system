"""Logo files, icons, colours, patterns and pictures for social media. `python build_kit.py`"""
import json
import struct
import sys
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

from art import *

IMG = SOURCE / "images"
FONT = "'IBM Plex Sans Arabic','IBM Plex Sans'"
MODULES = BRAND.parent / "frontend" / "node_modules" / "@fontsource"
FONTS = "".join(f'<link rel="stylesheet" href="file://{MODULES}/{f}/{w}.css">' for f in ("ibm-plex-sans-arabic", "ibm-plex-sans") for w in (400, 500, 600, 700))


def write(path: str, text: str) -> Path:
    out = BRAND / path
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding="utf-8")
    return out


class Press:
    """A browser that turns HTML into PNG and PDF."""

    def __enter__(self):
        self.p = sync_playwright().start()
        self.b = self.p.chromium.launch(args=["--allow-file-access-from-files"])
        return self

    def __exit__(self, *_):
        self.b.close()
        self.p.stop()

    def page(self, body: str, w: float, h: float, scale: float = 1):
        page = self.b.new_page(viewport={"width": round(w), "height": round(h)}, device_scale_factor=scale)
        tmp = SOURCE / ".press.html"
        tmp.write_text(f'<!doctype html><meta charset="utf-8">{FONTS}<style>*{{box-sizing:border-box;margin:0}}html,body{{background:transparent}}body{{font-family:{FONT};-webkit-print-color-adjust:exact}}</style>{body}', encoding="utf-8")
        page.goto(tmp.as_uri())
        page.wait_for_function("document.fonts.ready.then(() => [...document.images].every((i) => i.complete))")
        tmp.unlink()
        return page

    def png(self, out: str, body: str, w: float, h: float, scale: float = 1) -> None:
        path = BRAND / out
        path.parent.mkdir(parents=True, exist_ok=True)
        page = self.page(body, w, h, scale)
        page.screenshot(path=str(path), **({"type": "jpeg", "quality": 92} if path.suffix == ".jpg" else {"omit_background": True}))
        page.close()

    def pdf(self, out: str, body: str, w: str, h: str) -> None:
        path = BRAND / out
        path.parent.mkdir(parents=True, exist_ok=True)
        page = self.page(f"<style>@page{{size:{w} {h};margin:0}}</style>" + body, 1280, 800)
        page.pdf(path=str(path), width=w, height=h, print_background=True, prefer_css_page_size=True)
        page.close()


COLOURS = [
    ("night", "ليل", "Night", NIGHT, "The ground of the public pages and the frame of the app"),
    ("ink", "كحلي", "Ink", INK, "Surfaces on the night, text on white"),
    ("deep", "أزرق عميق", "Deep", DEEP, "Light in the dark ground, cards"),
    ("gold", "ذهب وثاق", "Wethaq gold", GOLD, "The thread, the diamond, the one action"),
    ("light", "ضوء", "Light", LIGHT, "Where the thread shines. Never a surface"),
    ("green", "أخضر الرمز", "Mark green", GREEN, "The mark, good news on dark"),
    ("action-green", "أخضر النص", "Text green", ACTION, "Good news and links on white"),
    ("paper", "ورق", "Paper", PAPER, "Headlines on dark, warm surfaces"),
    ("mist", "ضباب", "Mist", MIST, "Text on dark"),
    ("slate", "رمادي", "Slate", SLATE, "Quiet text on white"),
    ("red", "أحمر", "Red", RED, "What cannot be undone. Nothing else"),
]


def rgb(c: str) -> tuple[int, int, int]:
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def cmyk(c: str) -> tuple[int, ...]:
    """A plain conversion, a start for the printer and not a proof."""
    r, g, b = (v / 255 for v in rgb(c))
    k = 1 - max(r, g, b)
    return (0, 0, 0, 100) if k == 1 else tuple(round(100 * v) for v in ((1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k))


def ase(path: Path) -> None:
    """Swatches for Illustrator, InDesign and Photoshop."""
    blocks = b""
    for _, _, en, c, _ in COLOURS:
        title = ("Wethaq " + en.replace("Wethaq ", "")).encode("utf-16-be") + b"\0\0"
        body = struct.pack(">H", len(title) // 2) + title + b"RGB " + struct.pack(">fff", *(v / 255 for v in rgb(c))) + struct.pack(">H", 0)
        blocks += struct.pack(">HI", 1, len(body)) + body
    path.write_bytes(b"ASEF" + struct.pack(">HHI", 1, 0, len(COLOURS)) + blocks)


def logos(press: Press) -> None:
    for kind in KINDS:
        for version in VERSIONS:
            w, h, inner = lockup(kind, version)
            title = f"wethaq-{kind}-{version}"
            write(f"logo/svg/{title}.svg", svg(w, h, inner) + "\n")
            big = 2000 / max(w, h)
            press.png(f"logo/png/{title}.png", f"<style>svg{{display:block}}</style>{svg(w, h, inner, scale=big)}", w * big, h * big)
            press.pdf(f"logo/pdf/{title}.pdf", f"<style>svg{{display:block;width:100vw}}</style>{svg(w, h, inner)}", f"{w * 2:.2f}px", f"{h * 2 + .5:.2f}px")


def icons(press: Press) -> None:
    def tile(size: float, share: float, radius: float = 0) -> str:
        s = size * share / 56
        at = (size - 56 * s) / 2
        return svg(size, size, f'<defs><radialGradient id="g" cx=".5" cy=".42" r=".75"><stop stop-color="{DEEP}"/><stop offset="1" stop-color="{NIGHT}"/></radialGradient></defs><rect width="{size}" height="{size}" rx="{radius}" fill="url(#g)"/>' + mark("on-dark", at, at, s))
    write("icon/app-icon.svg", tile(1024, .56) + "\n")
    write("icon/app-icon-rounded.svg", tile(1024, .56, 230) + "\n")
    for title, size, share, radius in (("app-icon-ios-1024", 1024, .56, 0), ("app-icon-android-512", 512, .56, 0), ("app-icon-maskable-512", 512, .44, 0), ("apple-touch-icon-180", 180, .58, 0), ("favicon-32", 32, .74, 7), ("favicon-16", 16, .82, 3), ("avatar-800", 800, .46, 0)):
        press.png(f"icon/{title}.png", f"<style>svg{{display:block}}</style>{tile(size, share, radius)}", size, size)
    Image.open(BRAND / "icon/favicon-32.png").save(BRAND / "icon/favicon.ico", sizes=[(16, 16), (32, 32)])


def colours() -> None:
    write("color/wethaq-colors.json", json.dumps({"color": {k: {"$type": "color", "$value": c, "$description": why, "rgb": rgb(c), "cmyk": cmyk(c)} for k, _, _, c, why in COLOURS}}, indent=2, ensure_ascii=False) + "\n")
    write("color/wethaq-colors.css", "/* The colours of the brand. The app has more, in frontend/shared/css/tokens.css. */\n:root {\n" + "".join(f"  --wethaq-{k}: {c.lower()}; /* {why} */\n" for k, _, _, c, why in COLOURS) + "}\n")
    ase(BRAND / "color/wethaq-colors.ase")
    cells = "".join(f'<rect x="{(i % 4) * 300}" y="{(i // 4) * 220}" width="300" height="220" fill="{c}"/><text x="{(i % 4) * 300 + 22}" y="{(i // 4) * 220 + 180}" font-family="IBM Plex Sans" font-size="20" font-weight="600" fill="{INK if sum(rgb(c)) > 380 else WHITE}">{en}  {c}</text>' for i, (_, _, en, c, _) in enumerate(COLOURS))
    write("color/wethaq-palette.svg", svg(1200, 660, cells) + "\n")


def ground(w: float, h: float, inner: str = "", at: tuple[float, float] = (.5, .45)) -> str:
    return svg(w, h, f'<defs><radialGradient id="n" cx="{at[0]}" cy="{at[1]}" r=".8"><stop stop-color="{DEEP}"/><stop offset=".45" stop-color="{INK}"/><stop offset="1" stop-color="{NIGHT}"/></radialGradient></defs><rect width="{w}" height="{h}" fill="url(#n)"/>' + inner)


def patterns(press: Press) -> None:
    wave = [(-60, 620), (260, 700), (620, 560), (960, 690), (1300, 520), (1700, 640), (2000, 560)]
    opened = [(-80, 200), (300, 330), (760, 420), (1200, 560), (1600, 760), (1990, 1010)]
    write("pattern/thread.svg", svg(1920, 1080, cord(wave, 16)) + "\n")
    write("pattern/thread-loose.svg", svg(1920, 1080, cord(opened, 15, 6, loose=lambda u: max(0, min(1.3, (u - .2) * 1.7)))) + "\n")
    write("pattern/thread-on-night.svg", ground(1920, 1080, cord(wave, 16)) + "\n")
    write("pattern/thread-loose-on-night.svg", ground(1920, 1080, cord(opened, 15, 6, loose=lambda u: max(0, min(1.3, (u - .2) * 1.7))), (.35, .3)) + "\n")
    grid = lambda colour, gold: "".join(diamond(x * 60 + (30 if y % 2 else 0), y * 30, 5, gold if (x * 7 + y * 3) % 23 == 0 else colour) for y in range(37) for x in range(33))
    write("pattern/diamonds-on-night.svg", ground(1920, 1080, grid("#27426A", GOLD)) + "\n")
    write("pattern/diamonds-on-paper.svg", svg(1920, 1080, f'<rect width="1920" height="1080" fill="{PAPER}"/>' + grid("#CFC8B4", GOLD)) + "\n")
    for f in ("thread-on-night", "thread-loose-on-night", "diamonds-on-night", "diamonds-on-paper"):
        press.png(f"pattern/{f}.jpg", (BRAND / f"pattern/{f}.svg").read_text(encoding="utf-8"), 1920, 1080)


def social(press: Press) -> None:
    pic = lambda n: f"file://{IMG}/{n}.jpg"
    logo = lambda kind, px: (lambda w, h, c: svg(w, h, c, scale=px / h))(*lockup(kind))
    # `fade` puts the night back where the words stand, so the thread never runs through them.
    cover = lambda w, h, img, pos, body, fade="to left, #0000, #0000": f'<div style="position:relative;width:{w}px;height:{h}px;overflow:hidden;background:linear-gradient({fade}),url({pic(img)}) {pos} no-repeat {NIGHT};color:{PAPER}">{body}</div>'
    say = lambda size, text, extra="": f'<div style="font-weight:700;font-size:{size}px;line-height:1.32;{extra}">{text}</div>'
    press.png("social/linkedin-cover-1128x191.png", cover(1128, 191, "scene-knot", "-523px -222px/1700px auto", f'<div dir="rtl" style="position:absolute;right:56px;top:46px">{say(38, "جميع أعمالك في منظومة واحدة")}<div style="font-size:18px;color:{MIST};margin-top:8px">نظام لإدارة شركات التجارة</div></div>', f"to left, {NIGHT} 40%, {NIGHT}00 70%"), 1128, 191, 2)
    press.png("social/x-cover-1500x500.png", cover(1500, 500, "scene-seal", "-640px -345px/2100px auto", f'<div dir="rtl" style="position:absolute;right:80px;top:150px;width:520px">{say(58, "جميع أعمالك<br>في منظومة واحدة")}</div>', f"to left, {NIGHT} 38%, {NIGHT}00 58%"), 1500, 500)
    press.png("social/og-image-1200x630.png", cover(1200, 630, "scene-strands", "-420px 50%/1500px auto", f'<div dir="rtl" style="position:absolute;right:72px;top:64px">{logo("horizontal-ar", 62)}</div><div dir="rtl" style="position:absolute;right:72px;bottom:72px">{say(68, "جميع أعمالك<br>في منظومة واحدة")}<div style="font-size:26px;color:{MIST};margin-top:14px">نظام لإدارة شركات التجارة</div></div>', f"to left, {NIGHT} 14%, {NIGHT}00 48%"), 1200, 630)
    foot = f'<div style="position:absolute;left:72px;right:72px;bottom:64px;display:flex;justify-content:space-between;align-items:center" dir="rtl">{logo("horizontal-ar", 58)}{logo("name-en", 34)}</div>'
    press.png("social/post-statement-1080.png", cover(1080, 1080, "scene-knot", "-188px 268px/1600px auto", f'<div dir="rtl" style="position:absolute;inset:84px 72px auto">{say(92, "كل مستند<br>مرتبط بما قبله")}</div>{foot}', f"to bottom, {NIGHT} 24%, {NIGHT}00 40%"), 1080, 1080)
    press.png("social/post-question-1080.png", cover(1080, 1080, "scene-chart", "34% 96%/1900px auto", f'<div dir="rtl" style="position:absolute;inset:84px 72px auto"><div style="color:{GOLD};font-weight:600;font-size:30px;margin-bottom:14px">اسأل وثاق</div>{say(74, "لماذا انخفضت مبيعات الرياض هذا الشهر؟")}<div style="font-size:24px;color:{MIST};margin-top:22px">بيانات تجريبية</div></div>{foot}'), 1080, 1080)
    press.png("social/post-announcement-1080.png", f'<div dir="rtl" style="position:relative;width:1080px;height:1080px;background:{PAPER};color:{INK}"><div style="position:absolute;inset:84px 72px auto">{say(84, "[عنوان الإعلان<br>في سطرين]")}<div style="font-size:34px;line-height:1.7;color:{SLATE};margin-top:26px;width:760px">[جملة واحدة تشرح الخبر وما يعنيه للعميل.]</div></div><div style="position:absolute;left:0;top:600px">{svg(1080, 240, cord([(-40, 60), (260, 150), (560, 80), (840, 170), (1130, 70)], 15, glow=False))}</div><div style="position:absolute;inset:auto 72px 64px;display:flex;justify-content:space-between;align-items:center">{(lambda w, h, c: svg(w, h, c, scale=58 / h))(*lockup("horizontal-ar", "on-light"))}{(lambda w, h, c: svg(w, h, c, scale=34 / h))(*lockup("name-en", "on-light"))}</div></div>', 1080, 1080)
    press.png("social/story-1080x1920.png", cover(1080, 1920, "scene-knot", "-552px 520px/2400px auto", f'<div dir="rtl" style="position:absolute;inset:250px 84px auto">{say(104, "جميع أعمالك<br>في منظومة<br>واحدة")}</div><div style="position:absolute;inset:auto 0 270px;text-align:center">{logo("stacked-ar", 230)}</div>', f"to bottom, {NIGHT} 28%, {NIGHT}00 40%, {NIGHT}00 74%, {NIGHT} 92%"), 1080, 1920)


if __name__ == "__main__":
    with Press() as press:
        for part in sys.argv[1:] or ("logos", "icons", "colours", "patterns", "social"):
            globals()[part](*([] if part == "colours" else [press]))
    print(sum(1 for f in BRAND.rglob("*") if f.is_file()), "files")
