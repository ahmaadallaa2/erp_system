import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { gsap } from "gsap";
import { niceScale } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { barPath, monotone, type Shape } from "./curves";
import { compactValue, figureText } from "./format";
import { toneColor } from "./tone";
import type { ChartView, Series } from "./types";

/* The drawing side of Chart: plain SVG, moved by GSAP, loaded when the first chart is shown (ADR-0013). React draws what
   stands still, and `paint` writes the shapes that move, so a frame never passes through React. Right to left is one
   function, `side`; the SVG itself stays left to right, so that a text anchor means the same in both languages. */

const PLOT_HEIGHT = 260;
const GUTTER = 56; // the figures of the axis stand here, on their lines
const LETTER = 7.2; // average width of a 12 px letter
const MAX_VERTICAL = 8; // above this the bars lie down (architecture §7.2)
const MAX_LABELLED = 6;
const ROW = 38;
const DANGER = "var(--color-danger)";
const GOLD = "var(--color-mark-gold)";
const REDUCED = "(prefers-reduced-motion: reduce)";

const isolate = (s: string) => "\u2068" + s + "\u2069";
const cut = (text: string, letters: number) => (text.length > letters ? text.slice(0, Math.max(1, letters - 1)).trimEnd() + "…" : text);

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.floor(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function Key({ series, line }: { series: Series; line: boolean }) {
  return <span className={"viz-key" + (line ? " viz-key--line" : "")} style={{ "--key": toneColor(series.tone) } as CSSProperties} aria-hidden="true" />;
}

/** What is on screen now, so that the next figures move on from it. */
interface Shown {
  values: number[][];
  min: number;
  max: number;
}

export default function Plot({ chart, rtl, label, height: asked }: { chart: ChartView; rtl: boolean; label: string; height?: number }) {
  const { t } = useI18n();
  const [ref, width] = useWidth();
  const svg = useRef<SVGSVGElement>(null);
  const shown = useRef<Shown | null>(null);
  const id = useId().replace(/[^\w-]/g, "");
  const [at, setAt] = useState<number | null>(null);
  const [spoken, setSpoken] = useState(false);
  const { series, points, mark } = chart;
  const n = points.length;

  /* Only the drawing uses numbers; every figure that is read is the text the server sent. A missing one is NaN. */
  const values = useMemo(() => series.map((_, s) => points.map((p) => (p.values[s] === null || p.values[s] === undefined ? NaN : Number(p.values[s])))), [series, points]);
  const isLine = (s: number) => mark === "line" || series[s].line === true;
  const isDown = (s: number) => mark === "mirror" && s === 1;

  const { min, max, ticks } = useMemo(() => {
    const drawn = values.map((row, s) => (mark === "mirror" && s === 1 ? row.map((v) => -v) : row));
    const bars = drawn.filter((_, s) => !series[s].line);
    const ends = mark === "stack" ? points.flatMap((_, i) => [1, -1].map((sign) => bars.reduce((sum, row) => sum + (row[i] * sign > 0 ? row[i] : 0), 0))) : [];
    const all = [...drawn.flat(), ...ends].filter((v) => !Number.isNaN(v));
    return niceScale(Math.max(0, ...all), Math.min(0, ...all));
  }, [values, series, points, mark]);
  const largest = Math.max(Math.abs(min), Math.abs(max));
  const short = (v: number) => compactValue(v, largest, t, rtl);

  const several = series.length > 1;
  const longest = Math.max(0, ...points.map((p) => p.label.length));
  const lying = mark === "bar" && (n > MAX_VERTICAL || longest * LETTER > (width - GUTTER) / Math.max(1, n));
  const legend = several ? 32 : 0;
  const subs = points.some((p) => p.sub);
  const height = lying ? n * ROW + 8 : (asked ?? PLOT_HEIGHT) - legend;
  const top = lying ? 4 : 18;
  const bottom = lying ? 4 : subs ? 44 : 28;

  /* ---------- Places ---------- */

  const side = (x: number) => (rtl ? width - x : x);
  const slot = (width - GUTTER) / Math.max(1, n);
  const x = (i: number) => side(GUTTER + (i + 0.5) * slot);
  const yOf = (v: number, lo: number, hi: number) => top + ((hi - v) / (hi - lo || 1)) * (height - top - bottom);
  const names = Math.min(Math.max(longest * LETTER + 16, 60), width * 0.4);
  const alongOf = (v: number, lo: number, hi: number) => side(names + ((v - lo) / (hi - lo || 1)) * Math.max(20, width - names - 78));
  const thick = lying ? 14 : Math.min(mark === "mirror" ? 26 : 40, slot * 0.58);

  /** Writes every moving shape for these figures. */
  const paint = (now: Shown) => {
    const root = svg.current;
    if (!root || !width) return;
    shown.current = now;
    const { min: lo, max: hi } = now;
    const y = (v: number) => yOf(v, lo, hi);
    const set = (name: string, d: string) => root.querySelector(`[data-shape="${name}"]`)?.setAttribute("d", d);
    const up = points.map(() => 0);
    const under = points.map(() => 0);
    now.values.forEach((row, s) => {
      if (isLine(s)) {
        const pieces = monotone(row.map((v, i) => [x(i), y(v)] as const));
        const dashed = (i: number) => points[i].partial || points[i + 1]?.partial;
        const join = (keep: (i: number) => unknown) => pieces.map((p, i) => (p && keep(i) ? `M${p.from}${p.curve}` : "")).join("");
        set("line" + s, join((i) => !dashed(i)));
        set("halo" + s, join(() => true));
        set("dash" + s, join(dashed));
        if (s === 0) {
          let area = "";
          pieces.forEach((p, i) => (area += p ? `M${p.from}${p.curve}V${y(0)}H${x(i)}Z` : ""));
          set("area", area);
        }
        let end = row.length - 1;
        while (end >= 0 && Number.isNaN(row[end])) end--;
        const dot = root.querySelector<SVGGElement>(`[data-shape="end${s}"]`);
        if (dot && end >= 0) dot.setAttribute("transform", `translate(${x(end)} ${y(row[end])})`);
      } else {
        row.forEach((raw, i) => {
          const v = Number.isNaN(raw) ? 0 : isDown(s) ? -raw : raw;
          let shape: Shape;
          if (lying) shape = { from: alongOf(0, lo, hi), to: alongOf(v, lo, hi), middle: top + (i + 0.5) * ROW, thick, lying: true };
          else {
            const pile = mark === "stack" ? (v >= 0 ? up : under) : null;
            const from = pile ? pile[i] : 0;
            if (pile) pile[i] += v;
            shape = { from: y(from), to: y(from + v), middle: x(i), thick, lying: false, square: mark === "stack" };
          }
          set(`bar${s}-${i}`, barPath(shape));
          const text = root.querySelector<SVGTextElement>(`[data-shape="text${s}-${i}"]`);
          if (text) lying ? text.setAttribute("x", String(shape.to + (rtl === v >= 0 ? -8 : 8))) : text.setAttribute("y", String(shape.to + (v >= 0 ? -8 : 17)));
        });
      }
    });
  };

  /* New figures move on from the ones on screen. The first ones rise from zero, from the oldest to the newest. */
  const drawn = useRef("");
  const facts = JSON.stringify([mark, values]);
  useLayoutEffect(() => {
    if (!width) return;
    const goal: Shown = { values, min, max };
    const before = shown.current;
    const same = drawn.current === facts;
    drawn.current = facts;
    if (same || matchMedia(REDUCED).matches) return paint(goal);
    const goesOn = before && before.values.length === values.length && before.values.every((row, s) => row.length === values[s].length);
    const state = { p: 0 };
    const step = () => {
      const mix = (from: number, to: number, p: number) => (Number.isNaN(to) ? to : (Number.isNaN(from) ? 0 : from) * (1 - p) + to * p);
      if (goesOn) paint({ values: values.map((row, s) => row.map((v, i) => mix(before.values[s][i], v, state.p))), min: mix(before.min, min, state.p), max: mix(before.max, max, state.p) });
      else
        paint({
          ...goal,
          values: values.map((row) => row.map((v, i) => {
            const part = Math.min(1, Math.max(0, state.p * 1.7 - 0.7 * (i / Math.max(1, n - 1))));
            return mix(0, v, 1 - (1 - part) ** 3);
          })),
        });
    };
    step();
    const move = gsap.to(state, { p: 1, duration: goesOn ? 0.7 : 1.1, ease: goesOn ? "power3.inOut" : "power1.out", onUpdate: step });
    return () => {
      // Whoever comes next, a new width or new figures, starts from a finished picture.
      if (move.progress() < 1) paint(goal);
      move.kill();
    };
    // `paint` is made of the same values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facts, width, height, rtl]);

  useEffect(() => setAt(null), [facts]);

  /* ---------- Reading a point ---------- */

  const find = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = side(e.clientX - box.left);
    const i = lying ? Math.floor((e.clientY - box.top - top) / ROW) : Math.floor((px - GUTTER) / slot);
    setSpoken(false);
    setAt(i >= 0 && i < n ? i : null);
  };
  const onKey = (e: KeyboardEvent) => {
    const forward = lying ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight";
    const back = lying ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft";
    const from = at ?? (e.key === back ? n : -1);
    const next = e.key === forward ? Math.min(n - 1, from + 1) : e.key === back ? Math.max(0, from - 1) : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : e.key === "Escape" ? null : undefined;
    if (next === undefined) return;
    e.preventDefault();
    setSpoken(true);
    setAt(next);
  };

  const point = at === null ? undefined : points[at];
  const highest = at === null ? 0 : Math.min(...series.map((_, s) => (Number.isNaN(values[s][at]) ? Infinity : yOf(isDown(s) ? 0 : values[s][at], min, max))));
  const tip = point && at !== null && (
    <div
      className={"viz-tip" + (several ? " viz-tip--rows" : "")}
      role={spoken ? "status" : undefined}
      dir={rtl ? "rtl" : "ltr"}
      style={
        lying
          ? { transform: `translate(${rtl ? 0 : width}px, ${legend + top + (at + 0.5) * ROW}px) translate(${rtl ? 0 : -100}%, -50%)` }
          : { transform: `translate(${Math.min(Math.max(x(at), 90), width - 90)}px, ${legend + Math.max(8, highest - 14)}px) translate(-50%, ${highest > 90 ? "-100%" : "28px"})` }
      }
    >
      <p className="viz-tip__label" dir="auto">{point.full ?? point.label}</p>
      {series.map((s, i) => {
        const v = point.values[i];
        const text = <bdi>{v === null || v === undefined ? t("ui.blank") : figureText({ value: v, format: chart.format, unit: chart.unit }, t)}</bdi>;
        return several ? <p className="viz-tip__row" key={s.label}><Key series={s} line={isLine(i)} />{s.label}<b>{text}</b></p> : <p className="viz-tip__value" key={s.label}>{text}</p>;
      })}
    </div>
  );

  /* ---------- What stands still ---------- */

  const colour = (s: number, i: number) => (i === chart.answer ? GOLD : chart.signed && values[s][i] < 0 ? DANGER : toneColor(series[s].tone));
  const step = Math.max(1, Math.ceil((longest * LETTER + 14) / Math.max(1, slot)));
  const named = (i: number) => i % step === (n - 1) % step;
  /** The word under a name, such as the year: under the first name that is shown since it began. */
  const under = (i: number) => (named(i) ? points.slice(Math.max(0, i - step + 1), i + 1).reduce<string | undefined>((year, p) => p.sub ?? year, undefined) : undefined);
  const faded = (i: number) => (at !== null && at !== i ? 0.38 : 1);
  const labelled = lying || (mark === "bar" && n <= MAX_LABELLED);

  return (
    <div ref={ref} className={"viz-plot" + (lying ? " viz-plot--lying" : "")} style={{ minBlockSize: Math.min(height + legend, 560) }} tabIndex={height > 560 ? 0 : undefined}>
      {width > 0 && legend > 0 && (
        <ul className="viz-legend" style={{ blockSize: legend }}>
          {series.map((s, i) => <li key={s.label}><Key series={s} line={isLine(i)} />{s.label}</li>)}
        </ul>
      )}
      {width > 0 && (
        <svg
          ref={svg} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} tabIndex={0}
          onPointerMove={find} onPointerDown={find} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={onKey}
        >
          <defs>
            <linearGradient id={id + "area"} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={toneColor("main")} stopOpacity="0.26" />
              <stop offset="1" stopColor={toneColor("main")} stopOpacity="0" />
            </linearGradient>
            {/* An unfinished month is hatched, in the colour it would have. */}
            {(["main", "compare", "strong", "bad"] as const).map((tone) => (
              <pattern key={tone} id={id + tone} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill={tone === "bad" ? DANGER : toneColor(tone)} opacity="0.22" />
                <rect width="2.6" height="6" fill={tone === "bad" ? DANGER : toneColor(tone)} />
              </pattern>
            ))}
          </defs>

          {!lying &&
            ticks.map((v) => (
              <g key={v}>
                <line x1={0} x2={width} y1={yOf(v, min, max)} y2={yOf(v, min, max)} className={v === 0 ? "viz-base" : "viz-grid"} />
                <text x={side(0)} y={yOf(v, min, max) - 6} textAnchor={rtl ? "end" : "start"} className="viz-tick">{short(mark === "mirror" ? Math.abs(v) : v)}</text>
              </g>
            ))}
          {at !== null && !lying && <rect className="viz-band" x={x(at) - slot / 2} y={top} width={slot} height={height - top - bottom} rx={6} />}

          {!lying &&
            points.map((p, i) => (
              <g key={i} className={"viz-tick" + (at === i ? " is-at" : "")}>
                {(named(i) || at === i) && (at === null || at === i || Math.abs(at - i) >= step) && <text x={x(i)} y={height - bottom + 18} textAnchor="middle">{isolate(cut(p.label, Math.max(7, Math.floor((slot * step) / LETTER))) + (p.partial ? "*" : ""))}</text>}
                {under(i) && <text x={x(i)} y={height - bottom + 35} textAnchor="middle">{under(i)}</text>}
              </g>
            ))}
          {lying &&
            points.map((p, i) => (
              <text key={i} x={side(names - 14)} y={top + (i + 0.5) * ROW} dy="0.35em" textAnchor={rtl ? "start" : "end"} className="viz-name" opacity={faded(i)}>
                <title>{p.full ?? p.label}</title>
                {isolate(cut(p.label, Math.floor((names - 14) / LETTER)))}
              </text>
            ))}

          {/* Bars first and lines over them. The main series lies on top. */}
          {series.map((s, k) =>
            isLine(k) ? null : (
              <g key={s.label}>
                {points.map((p, i) => (
                  <path key={i} data-shape={`bar${k}-${i}`} className="viz-bar" opacity={faded(i)} fill={p.partial ? `url(#${id}${chart.signed && values[k][i] < 0 ? "bad" : s.tone})` : colour(k, i)} />
                ))}
                {labelled && points.map((_, i) => !Number.isNaN(values[k][i]) && (
                  <text key={i} data-shape={`text${k}-${i}`} className="viz-value" opacity={faded(i)} {...(lying ? { y: top + (i + 0.5) * ROW, dy: "0.35em", textAnchor: rtl === values[k][i] >= 0 ? "end" : "start" } : { x: x(i), textAnchor: "middle" })}>{short(values[k][i])}</text>
                ))}
              </g>
            )
          )}
          {series.some((_, k) => k === 0 && isLine(k)) && mark === "line" && <path data-shape="area" fill={`url(#${id}area)`} />}
          {series.map((s, k) => [s, k] as const).reverse().map(([s, k]) =>
            isLine(k) ? (
              <g key={s.label} fill="none" stroke={toneColor(s.tone)} strokeWidth={k === 0 ? 2.75 : 2} strokeLinecap="round" strokeLinejoin="round">
                {mark !== "line" && <path data-shape={"halo" + k} className="viz-halo" strokeWidth={6} />}
                <path data-shape={"line" + k} />
                <path data-shape={"dash" + k} strokeDasharray="2 6" />
                {(k === 0 || s.line) && (
                  <g data-shape={"end" + k} opacity={at === null ? 1 : 0}>
                    <circle r={5} className="viz-pulse" fill={toneColor(s.tone)} stroke="none" />
                    <circle r={4.5} fill={points[n - 1]?.partial ? "var(--color-white)" : toneColor(s.tone)} stroke={points[n - 1]?.partial ? toneColor(s.tone) : "var(--color-white)"} strokeWidth={2.25} />
                  </g>
                )}
              </g>
            ) : null
          )}
          {at !== null &&
            series.map((s, k) => isLine(k) && !Number.isNaN(values[k][at]) && <circle key={s.label} cx={x(at)} cy={yOf(values[k][at], min, max)} r={5.5} fill={colour(k, at)} stroke="var(--color-white)" strokeWidth={2.5} />)}
        </svg>
      )}
      {tip}
    </div>
  );
}
