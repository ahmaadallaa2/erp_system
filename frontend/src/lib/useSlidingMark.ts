import { useLayoutEffect, type RefObject } from "react";

interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where the mark of each group stood last. Outside React: the menu is a new one on every page. */
const last = new Map<string, Place>();

/**
 * The mark of the chosen item (a pseudo element) slides over from the item before it, so the eye follows the change.
 * `where` holds the group and `chosen` finds its item. Call it after everything that can move the item.
 */
export function useSlidingMark(group: string, where: RefObject<HTMLElement | null>, chosen: string, marks: ("::before" | "::after")[], change: unknown) {
  useLayoutEffect(() => {
    const box = where.current;
    const el = box?.querySelector<HTMLElement>(chosen);
    if (!box || !el || !el.offsetWidth) return;
    const [b, r] = [box.getBoundingClientRect(), el.getBoundingClientRect()];
    const now = { x: r.left - b.left + box.scrollLeft, y: r.top - b.top + box.scrollTop, w: r.width, h: r.height };
    const before = last.get(group);
    last.set(group, now);
    if (!before || (before.x === now.x && before.y === now.y) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const middle = { x: before.x + before.w / 2 - now.x - now.w / 2, y: before.y + before.h / 2 - now.y - now.h / 2 };
    for (const pseudoElement of marks) {
      // A wide mark takes the width of the item it leaves; a small one only moves.
      const wide = parseFloat(getComputedStyle(el, pseudoElement).width) > 20;
      el.animate([{ transform: `translate(${middle.x}px, ${middle.y}px)` + (wide ? ` scaleX(${before.w / now.w})` : "") }, { transform: "none" }], { pseudoElement, duration: 420, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the chosen item moves the mark
  }, [change]);
}
