import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { Shape } from "./scene/chapters";
import { openContext, releaseContext } from "./scene/context";

const REDUCED = "(prefers-reduced-motion: reduce)";

function onReducedChange(changed: () => void) {
  const query = matchMedia(REDUCED);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

interface Props {
  /** The element the picture is centred on. */
  place: RefObject<HTMLElement | null>;
  /** Holds the sections of the page; `data-shape` of each says what the columns show beside it. */
  chapters: RefObject<HTMLElement | null>;
  /** There is no WebGL2, the drawing code cannot be fetched, or the browser took the context away. */
  onUnavailable: () => void;
}

/** The canvas behind the page. three is fetched only here, and only after the browser gave a WebGL2 context. */
export function BondCanvas({ place, chapters, onUnavailable }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const still = useSyncExternalStore(onReducedChange, () => matchMedia(REDUCED).matches);
  const unavailable = useRef(onUnavailable);
  unavailable.current = onUnavailable;

  useEffect(() => {
    // A canvas of its own for every run: after its context is released a canvas never gets a working one again,
    // and StrictMode runs this effect twice.
    const canvas = document.createElement("canvas");
    const gl = openContext(canvas);
    if (!gl) {
      unavailable.current();
      return;
    }
    host.current!.append(canvas);
    let left = false;
    let dispose: (() => void) | undefined;
    const fail = () => !left && unavailable.current();

    import("./scene").then(({ mountScene }) => {
      if (left) return;
      dispose = mountScene(canvas, gl, {
        place: place.current!,
        chapters: [...chapters.current!.querySelectorAll<HTMLElement>("[data-shape]")].map((element) => ({ element, shape: element.dataset.shape as Shape })),
        still,
        onReady: () => canvas.classList.add("is-ready"),
        onLost: fail,
      });
    }).catch(fail);

    return () => {
      left = true;
      dispose?.();
      releaseContext(gl);
      canvas.remove();
    };
  }, [place, chapters, still]);

  return <div className="welcome__canvas" ref={host} />;
}
