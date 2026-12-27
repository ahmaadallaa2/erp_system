import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { REDUCED_MOTION, useMedia } from "../../../lib/useMedia";
import type { FieldHandle, FieldOptions } from "./yearField";
import type { Floor } from "./calendar";
import { openContext, releaseContext } from "./context";

type Place = Parameters<FieldOptions["onDraw"]>[0];

interface Props {
  floor: Floor;
  values: number[];
  rtl: boolean;
  /** Seen from above. */
  flat: boolean;
  /** What a screen reader says when it meets the field. */
  label: string;
  /** The card of a day, for the pointer and the arrow keys. */
  card: (i: number) => ReactNode;
  /** The highest day carries this note until another one is read. */
  best: { i: number; note: ReactNode } | null;
  onPick?: (i: number) => void;
  /** There is no 3D here. */
  fallback: ReactNode;
}

/** The canvas of the field with its words. The words are HTML, so they stay sharp and follow the direction of the text. */
export function Field({ floor, values, rtl, flat, label, card, best, onPick, fallback }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const field = useRef<FieldHandle | null>(null);
  const [none, setNone] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const still = useMedia(REDUCED_MOTION);
  const pick = useRef(onPick);
  pick.current = onPick;
  const days = floor.places.map((p, i) => ({ ...p, value: values[i] }));
  const facts = JSON.stringify(days);
  const now = useRef({ floor, at, best, flat, rtl, days });
  now.current = { floor, at, best, flat, rtl, days };
  const place = useRef<Place | null>(null);

  /** Puts the words where the field says that their days are. */
  const layWords = () => {
    const box = words.current;
    const p = place.current;
    const canvas = host.current?.querySelector("canvas");
    if (!box || !p || !canvas) return;
    const { floor: f, at: day, best: top, rtl: toLeft } = now.current;
    const put = (el: Element | null, { x, y }: { x: number; y: number }, more: string) => el && ((el as HTMLElement).style.transform = `translate(${x + canvas.offsetLeft}px, ${y + canvas.offsetTop}px) ${more}`);
    box.querySelectorAll("[data-col]").forEach((el, i) => f.ticks[i] && put(el, p.front(f.ticks[i].col), "translate(-50%, 6px)"));
    box.querySelectorAll("[data-row]").forEach((el, i) => put(el, p.side(i), `translate(${toLeft ? "0" : "-100%"}, -60%)`));
    if (top && top.i < f.places.length) put(box.querySelector("[data-best]"), p.top(top.i), "translate(-50%, -100%)");
    if (day === null || day >= f.places.length) return;
    const { x, y } = p.top(day);
    const inside = Math.min(Math.max(x + canvas.offsetLeft, 110), box.clientWidth - 110) - canvas.offsetLeft;
    put(box.querySelector("[data-card]"), { x: inside, y }, y + canvas.offsetTop > 96 ? "translate(-50%, calc(-100% - 12px))" : "translate(-50%, 22px)");
  };

  useEffect(() => {
    if (none) return;
    // A canvas of its own for every run: a released context never comes back to its canvas.
    const canvas = document.createElement("canvas");
    const gl = openContext(canvas);
    if (!gl) return setNone(true);
    host.current!.append(canvas);
    let left = false;
    import("./yearField")
      .then(({ mountField }) => {
        if (left) return;
        field.current = mountField(canvas, gl, {
          days: now.current.days, rtl: now.current.rtl, still,
          onHover: setAt,
          onPick: (i) => pick.current?.(i),
          onReady: () => canvas.classList.add("is-ready"),
          onLost: () => !left && setNone(true),
          onDraw(p) {
            place.current = p;
            layWords();
          },
        });
        if (now.current.flat) field.current.setFlat(true);
      })
      .catch(() => !left && setNone(true));
    return () => {
      left = true;
      field.current?.dispose();
      field.current = place.current = null;
      releaseContext(gl);
      canvas.remove();
    };
    // New figures, the direction and the view go to the field that stands; only these two start another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [none, still]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else field.current?.setDays(days);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facts]);
  useEffect(() => field.current?.setRtl(rtl), [rtl]);
  useEffect(() => field.current?.setFlat(flat), [flat]);
  // The card of a new day is put in its place before it is seen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(layWords, [at, facts, flat]);

  if (none) return <>{fallback}</>;

  const read = (i: number | null) => {
    setAt(i);
    field.current?.setActive(i);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1 }[e.key];
    const last = values.length - 1;
    if (step) read(Math.min(last, Math.max(0, (at ?? (step > 0 ? -1 : last + 1)) + step)));
    else if (e.key === "Home") read(0);
    else if (e.key === "End") read(last);
    else if (e.key === "Enter" && at !== null) onPick?.(at);
    else if (e.key === "Escape") read(null);
    else return;
    e.preventDefault();
  };

  return (
    <div className="field3d" ref={host} role="img" aria-label={label} tabIndex={0} onKeyDown={onKey} onBlur={() => read(null)}>
      <div className="field3d__words" ref={words} dir={rtl ? "rtl" : "ltr"}>
        {floor.ticks.map((tick) => <span key={tick.col + tick.text} data-col className="field3d__tick" aria-hidden="true">{tick.text}</span>)}
        {floor.rows.map((name, i) => <span key={i} data-row className="field3d__tick" aria-hidden="true">{name}</span>)}
        {best && !flat && at === null && <span data-best className="field3d__best" aria-hidden="true">{best.note}</span>}
        {at !== null && at < values.length && <div data-card className="field3d__card" role="status">{card(at)}</div>}
      </div>
    </div>
  );
}
