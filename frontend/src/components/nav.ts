/** The sidebar: one entry per page. Icons are static SVG inner markup, drawn on a 20 px grid. */
export interface NavEntry {
  id: string;
  labelKey: string;
  href: string;
  icon: string;
}

export const NAV_GROUPS: { titleKey: string; items: NavEntry[] }[] = [
  {
    titleKey: "nav.g.main",
    items: [
      { id: "dashboard", labelKey: "nav.dashboard", href: "/", icon: '<rect x="3" y="3" width="6.5" height="6.5" rx="1.5"/><rect x="10.5" y="3" width="6.5" height="6.5" rx="1.5"/><rect x="3" y="10.5" width="6.5" height="6.5" rx="1.5"/><rect x="10.5" y="10.5" width="6.5" height="6.5" rx="1.5"/>' },
      { id: "assistant", labelKey: "nav.assistant", href: "/ask", icon: '<path d="M10 3l1.4 4.1L15.5 8.5l-4.1 1.4L10 14l-1.4-4.1L4.5 8.5l4.1-1.4L10 3z"/><path d="M15.5 13.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>' },
    ],
  },
  {
    titleKey: "nav.g.ops",
    items: [
      { id: "sales", labelKey: "nav.sales", href: "/sales", icon: '<path d="M5 3h10v14l-1.7-1.2L11.7 17 10 15.8 8.3 17l-1.6-1.2L5 17V3z"/><path d="M8 7h4M8 10h4"/>' },
      { id: "purchases", labelKey: "nav.purchases", href: "/purchases", icon: '<path d="M3 4h2l1.6 8.2a1.5 1.5 0 0 0 1.5 1.3h6a1.5 1.5 0 0 0 1.47-1.2L17 7H5.4"/><circle cx="8.5" cy="16" r="1"/><circle cx="14" cy="16" r="1"/>' },
      { id: "inventory", labelKey: "nav.inventory", href: "/inventory", icon: '<path d="M3 6.5l7-3.5 7 3.5-7 3.5-7-3.5zM3 6.5V14l7 3.5 7-3.5V6.5M10 10v7.5"/>' },
    ],
  },
  {
    titleKey: "nav.g.data",
    items: [
      { id: "partners", labelKey: "nav.partners", href: "/partners", icon: '<circle cx="7.5" cy="7" r="2.8"/><path d="M2.5 16c.4-2.9 2.4-4.4 5-4.4s4.6 1.5 5 4.4"/><path d="M12.5 4.6a2.6 2.6 0 0 1 0 4.8M14.5 12c1.7.6 2.7 1.9 3 4"/>' },
      { id: "products", labelKey: "nav.products", href: "/products", icon: '<path d="M10.5 3H16a1 1 0 0 1 1 1v5.5l-7.3 7.3a1 1 0 0 1-1.4 0l-5.1-5.1a1 1 0 0 1 0-1.4L10.5 3z"/><circle cx="13.4" cy="6.6" r="1"/>' },
      { id: "warehouses", labelKey: "nav.warehouses", href: "/warehouses", icon: '<path d="M3 17V7.5L10 3l7 4.5V17"/><path d="M6.5 17v-6h7v6M6.5 14h7"/>' },
    ],
  },
  {
    titleKey: "nav.g.accounts",
    items: [
      { id: "payments", labelKey: "nav.payments", href: "/payments", icon: '<rect x="2.5" y="5" width="15" height="10.5" rx="1.5"/><circle cx="10" cy="10.2" r="2.2"/><path d="M5.2 8v.01M14.8 12.5v.01"/>' },
      { id: "accounting", labelKey: "nav.accounting", href: "/accounting", icon: '<rect x="4.5" y="2.5" width="11" height="15" rx="1.5"/><path d="M7 6h6M7.5 10h.01M10 10h.01M12.5 10h.01M7.5 13h.01M10 13h.01M12.5 13h.01"/>' },
      { id: "journal", labelKey: "nav.journal", href: "/journal", icon: '<path d="M5 3h9.5a1 1 0 0 1 1 1v12.5a.5.5 0 0 1-.5.5H5.5A1.5 1.5 0 0 1 4 15.5V4a1 1 0 0 1 1-1z"/><path d="M7.5 7h5M7.5 10h5M7.5 13h3"/>' },
      { id: "accounts", labelKey: "nav.accounts", href: "/accounts", icon: '<path d="M4 4h4v3H4zM12 8.5h4v3h-4zM12 14h4v3h-4z"/><path d="M6 7v8.5h6M6 10h6"/>' },
    ],
  },
  {
    titleKey: "nav.g.system",
    items: [
      { id: "settings", labelKey: "nav.settings", href: "/settings", icon: '<path d="M3 6h8M15 6h2M3 14h2M9 14h8"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>' },
    ],
  },
];

export const NAV_ITEMS: NavEntry[] = NAV_GROUPS.flatMap((g) => g.items);
