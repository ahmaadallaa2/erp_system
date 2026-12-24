import { NAV_ITEMS } from "./nav";

/** The icon of a page, by its sidebar id. */
export function NavIcon({ id, className, size = 20 }: { id: string; className?: string; size?: number }) {
  const markup = NAV_ITEMS.find((it) => it.id === id)?.icon ?? '<circle cx="10" cy="7" r="3"/><path d="M4 16.5c.6-3.2 3-4.8 6-4.8s5.4 1.6 6 4.8"/>';
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}
