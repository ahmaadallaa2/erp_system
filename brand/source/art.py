"""The parts that every file of the brand is made of: the mark, the names, the thread. No file is drawn by hand twice."""
import math
import re
from pathlib import Path

SOURCE = Path(__file__).resolve().parent
BRAND = SOURCE.parent
ASSETS = BRAND.parent / "frontend" / "shared" / "assets"

NIGHT, INK, DEEP = "#050C18", "#0B1829", "#132A49"
GOLD, LIGHT, GREEN, ACTION = "#E9BC6E", "#FFD38A", "#3FB68B", "#116A43"
PAPER, WHITE, MIST, SLATE, RED = "#F3F1EA", "#FFFFFF", "#D5DDE6", "#5C6776", "#B42318"


def _paths(name: str) -> tuple[float, list[tuple[str, str]]]:
    svg = (ASSETS / name).read_text(encoding="utf-8")
    width = float(re.search(r'viewBox="0 0 ([\d.]+) 56"', svg)[1])
    return width, re.findall(r'<path d="([^"]+)" fill="([^"]+)"', svg)


_AR_W, _ar = _paths("wethaq-lockup-ar.svg")
_EN_W, _en = _paths("wethaq-lockup-en.svg")
_COLOURED = ("#3FB68B", "white", GOLD)
_mark = [p for p in _en if p[1] in _COLOURED][:3]
MARK = dict(zip(("bond", "hold", "diamond"), (d for d, _ in _mark)))
NAME = {"ar": [d for d, f in _ar if f == "#fff"], "en": [d for d, f in _en if f == "#fff"]}
NAME_W = {"ar": _AR_W - 56 - 15, "en": _EN_W - 56 - 15}
NAME_X = {"ar": 0.0, "en": 71.0}

#: Colours of the three parts of the mark and of the name.
VERSIONS = {
    "on-dark": (GREEN, WHITE, GOLD, WHITE),
    "on-light": (GREEN, INK, GOLD, INK),
    "white": (WHITE,) * 4,
    "ink": (INK,) * 4,
}


def mark(version: str = "on-dark", x: float = 0, y: float = 0, scale: float = 1) -> str:
    bond, hold, diamond, _ = VERSIONS[version]
    parts = ((MARK["bond"], bond), (MARK["hold"], hold), (MARK["diamond"], diamond))
    return f'<g transform="translate({x:g} {y:g}) scale({scale:g})">' + "".join(f'<path d="{d}" fill="{c}"/>' for d, c in parts) + "</g>"


def name(lang: str, version: str = "on-dark", x: float = 0, y: float = 0, scale: float = 1) -> str:
    colour = VERSIONS[version][3]
    inner = "".join(f'<path d="{d}" fill="{colour}"/>' for d in NAME[lang])
    return f'<g transform="translate({x:g} {y:g}) scale({scale:g}) translate({-NAME_X[lang]:g} 0)">{inner}</g>'


def svg(width: float, height: float, inner: str, label: str = "وثاق Wethaq", scale: float = 1) -> str:
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{width * scale:g}" height="{height * scale:g}" viewBox="0 0 {width:g} {height:g}" '
            f'fill="none" role="img" aria-label="{label}">{inner}</svg>')


def lockup(kind: str, version: str = "on-dark") -> tuple[float, float, str]:
    """Width, height and content of a logo. Heights are in the units of the mark, which is 56 high."""
    if kind == "mark":
        return 56, 56, mark(version)
    if kind.startswith("name-"):
        lang = kind[5:]
        return NAME_W[lang], 56, name(lang, version)
    if kind == "horizontal-ar":
        return NAME_W["ar"] + 71, 56, name("ar", version) + mark(version, NAME_W["ar"] + 15)
    if kind == "horizontal-en":
        return NAME_W["en"] + 71, 56, mark(version) + name("en", version, 71)
    if kind.startswith("stacked-"):
        lang = kind[8:]
        big, small = 1.5, 0.92
        width = max(84.0, NAME_W[lang] * small)
        return width, 84 + 20 + 56 * small, mark(version, (width - 84) / 2, 0, big) + name(lang, version, (width - NAME_W[lang] * small) / 2, 104, small)
    if kind == "bilingual":
        s_ar, s_en = 0.98, 0.56
        width = max(NAME_W["ar"] * s_ar, NAME_W["en"] * s_en)
        s_en = width / NAME_W["en"]
        height = 56 * s_ar + 10 + 56 * s_en
        return width + 24 + 104, 104, name("ar", version, 0, (104 - height) / 2 + 2, width / NAME_W["ar"]) + name("en", version, 0, (104 - height) / 2 + 56 * s_ar + 10, s_en) + mark(version, width + 24, 0, 104 / 56)
    raise ValueError(kind)


KINDS = ("horizontal-ar", "horizontal-en", "bilingual", "stacked-ar", "stacked-en", "mark", "name-ar", "name-en")


# ---------- the thread ----------

def curve(knots: list[tuple[float, float]], steps: int = 60) -> list[tuple[float, float]]:
    """A smooth line through the knots (Catmull-Rom)."""
    out = []
    for i in range(len(knots) - 1):
        a, b, c, d = (knots[max(0, min(len(knots) - 1, i + k))] for k in (-1, 0, 1, 2))
        for s in range(steps):
            t = s / steps
            out.append(tuple(0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3) for k in (0, 1)))
    return out + [knots[-1]]


def cord(knots: list[tuple[float, float]], width: float = 9, strands: int = 3, twist: float = 5.2, loose=None, glow: bool = True, flat: str | None = None) -> str:
    """The thread as vectors: strands laid around a line, the ones behind darker. `loose(u)` opens them, 0 at a cord."""
    line = curve(knots)
    length, at = 0.0, [0.0]
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        length += math.hypot(x1 - x0, y1 - y0)
        at.append(length)
    back, front = [], []
    for k in range(strands):
        run, side, angle = [], None, k * 2 * math.pi / strands
        for i, (x, y) in enumerate(line):
            x0, y0 = line[max(0, i - 1)]
            x1, y1 = line[min(len(line) - 1, i + 1)]
            n = math.hypot(x1 - x0, y1 - y0) or 1
            nx, ny = -(y1 - y0) / n, (x1 - x0) / n
            open_ = loose(at[i] / length) if loose else 0
            # The turn is added up along the way: a loose thread turns slowly.
            angle += (at[i] - at[i - 1] if i else 0) / (width * twist) * 2 * math.pi * (1 - 0.93 * min(1, open_))
            reach = width * (0.3 + open_ * 7)
            px, py = x + nx * math.sin(angle) * reach, y + ny * math.sin(angle) * reach
            now = math.cos(angle) >= 0
            if side is not None and now != side:
                run.append((px, py))
                (front if side else back).append(run)
                run = []
            side = now
            run.append((px, py))
        (front if side else back).append(run)
    d = lambda runs: "".join("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in r) for r in runs if len(r) > 1)
    centre = "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in line[::3])
    w = width * (0.46 if not loose else 0.36)
    if flat:
        return f'<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="{d(back)}{d(front)}" stroke="{flat}" stroke-width="{w:.2f}"/></g>'
    halo = "".join(f'<path d="{centre}" stroke="{GOLD}" stroke-width="{width * (1.4 + 0.5 * i):.1f}" opacity=".022"/>' for i in range(8)) if glow and not loose else ""
    return (f'<g fill="none" stroke-linecap="round" stroke-linejoin="round">{halo}<path d="{d(back)}" stroke="#9A7038" stroke-width="{w:.2f}"/>'
            f'<path d="{d(front)}" stroke="{GOLD}" stroke-width="{w:.2f}"/><path d="{d(front)}" stroke="#FFE7B8" stroke-width="{w * .28:.2f}" opacity=".85"/></g>')


def diamond(x: float, y: float, r: float, fill: str = GOLD, stroke: str = "none", width: float = 0) -> str:
    return f'<path d="M{x:g} {y - r:g}L{x + r:g} {y:g}L{x:g} {y + r:g}L{x - r:g} {y:g}Z" fill="{fill}" stroke="{stroke}" stroke-width="{width:g}"/>'
