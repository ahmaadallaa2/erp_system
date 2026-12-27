import { useLayoutEffect, useRef } from "react";
import { REDUCED_MOTION } from "../lib/useMedia";

const SECONDS = 1.1;

/**
 * A figure that counts up to its value, and from the old value to a new one. The last frame is `text(value)`, exactly
 * as it would be printed without the movement, and a screen reader meets only that.
 */
export function Count({ value, text }: { value: number; text: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const start = from.current;
    from.current = value;
    if (start === value || matchMedia(REDUCED_MOTION).matches) {
      el.textContent = text(value);
      return;
    }
    const whole = Number.isInteger(value);
    let began = 0;
    let frame = 0;
    // The browser alone is enough for one number, and the first screen does not wait for GSAP.
    const step = (now: number) => {
      began ||= now;
      const part = Math.min(1, (now - began) / 1000 / SECONDS);
      const n = start + (value - start) * (1 - (1 - part) ** 4);
      el.textContent = text(part === 1 ? value : whole ? Math.round(n) : n);
      if (part < 1) frame = requestAnimationFrame(step);
    };
    el.textContent = text(start);
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      el.textContent = text(value);
    };
  }, [value, text]);
  return (
    <span className="num">
      <span className="sr-only">{text(value)}</span>
      <span aria-hidden="true" ref={ref} />
    </span>
  );
}
