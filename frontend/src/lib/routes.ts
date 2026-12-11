/** Sidebar items that are real pages. Any other item still scrolls to a dashboard section. */
const ROUTES: Record<string, string> = {
  sales: "/sales",
  purchases: "/purchases",
  inventory: "/inventory",
  accounting: "/accounting",
};

export function navRoute(id: string): string | undefined {
  return ROUTES[id];
}

/** Paths a link from the agent may open. Anything else is dropped. */
const APP_PATHS = new Set(["/", "/ask", ...Object.values(ROUTES)]);

/**
 * Agent output is untrusted, so a link it returns only counts when it is a path of this app:
 * no scheme (`javascript:`, `https:`), no `//host`, no backslash tricks. Returns null otherwise.
 */
export function safeInternalPath(href: unknown): string | null {
  if (typeof href !== "string") return null;
  if (!href.startsWith("/") || href.startsWith("//") || href.includes("\\")) return null;
  const path = href.split(/[?#]/)[0];
  return APP_PATHS.has(path) ? href : null;
}
