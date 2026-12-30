const byName = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split("/").pop()!.replace(".webp", ""), url]));

/** Captures of the app and the papers of the third scene, by name. */
export const PAGES = byName(import.meta.glob<string>("./assets/ui/*.webp", { query: "?url", import: "default", eager: true }));

/** Pictures of the scenes, for a browser that shows no 3D and for a visitor who wants no movement. */
export const STILLS = byName(import.meta.glob<string>("./assets/still/*.webp", { query: "?url", import: "default", eager: true }));
