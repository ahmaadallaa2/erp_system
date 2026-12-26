import { Color } from "three";

/** The colours of the scene, read from tokens.css. */
export function readColors() {
  const root = getComputedStyle(document.documentElement);
  const token = (name: string) => new Color(root.getPropertyValue(name).trim());
  return {
    ink: token("--color-ink"),
    navy: token("--color-navy-mid"),
    white: token("--color-white"),
    green: token("--color-mark-green"),
    gold: token("--color-mark-gold"),
  };
}

export type SceneColors = ReturnType<typeof readColors>;
