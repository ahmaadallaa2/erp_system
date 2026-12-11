/* Static SVG path markup (no user content), kept as strings so the icon set stays identical to the old page. */
export type IconName =
  | "bars" | "list" | "line" | "scale" | "users" | "box" | "pie" | "swap" | "cash" | "cart" | "hand" | "bank"
  | "chevron" | "up" | "down" | "flat";

const PATHS: Record<IconName, string> = {
  bars: '<path d="M4 16V9M10 16V4M16 16v-5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  list: '<path d="M7 5h9M7 10h9M7 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  line: '<path d="M3 15l4.5-5 3 3L17 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  scale: '<path d="M10 3v14M5 17h10M4 6h12M4 6l-2 5a2.5 2.5 0 0 0 4 0L4 6zM16 6l-2 5a2.5 2.5 0 0 0 4 0l-2-5z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  users: '<circle cx="8" cy="7" r="3" stroke="currentColor" stroke-width="1.6"/><path d="M2.5 16c.5-3 2.7-4.5 5.5-4.5s5 1.5 5.5 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  box: '<path d="M3 6.5l7-3.5 7 3.5-7 3.5-7-3.5zM3 6.5V14l7 3.5 7-3.5V6.5M10 10v7.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  pie: '<path d="M10 3a7 7 0 1 0 7 7h-7V3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12.5 2.5A7 7 0 0 1 17.5 7.5h-5v-5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  swap: '<path d="M4 7h11l-3-3M16 13H5l3 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  cash: '<rect x="2.5" y="5" width="15" height="10" rx="1.5" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="10" r="2.3" stroke="currentColor" stroke-width="1.6"/>',
  cart: '<path d="M3 4h2l1.6 8.2a1.5 1.5 0 0 0 1.5 1.3h6a1.5 1.5 0 0 0 1.47-1.2L17 7H5.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8.5" cy="16" r="1" fill="currentColor"/><circle cx="14" cy="16" r="1" fill="currentColor"/>',
  hand: '<path d="M3 11h3l3 2.5h4a1.5 1.5 0 0 0 0-3H9.5M6 11v5M17 8.5c-1.5 0-2.5-.8-3.5-1.8L10 3.5 8 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  bank: '<path d="M3 8l7-4 7 4M5 8v7M9 8v7M13 8v7M17 8v7M3 17h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  chevron: '<path d="M4 7l4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  up: '<path d="M6 14l8-8M7 6h7v7" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  down: '<path d="M6 6l8 8M14 7v7H7" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  flat: '<path d="M4 10h12M12 6l4 4-4 4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox={name === "chevron" ? "0 0 16 16" : "0 0 20 20"}
      fill="none"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  );
}

/** Raw markup for the sidebar and chat glyphs that use their own stroke settings. */
export const SPARKLE_FILLED = '<path d="M10 3l1.4 4.1L15.5 8.5l-4.1 1.4L10 14l-1.4-4.1L4.5 8.5l4.1-1.4L10 3z" fill="currentColor"/>';
export const SPARKLE_OUTLINE = '<path d="M10 3l1.4 4.1L15.5 8.5l-4.1 1.4L10 14l-1.4-4.1L4.5 8.5l4.1-1.4L10 3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>';
export const SEND_PATH = '<path d="M17 3L3 9.5l5 2 2 5L17 3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>';
export const CLOSE_PATH = '<path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';

export function Glyph({ markup, size, className }: { markup: string; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}
