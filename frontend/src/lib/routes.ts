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
