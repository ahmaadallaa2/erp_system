/** Inventory badge icons (Figma icon/alert, icon/x, icon/in, icon/outflow, icon/transfer; 16 px). */
const base = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export function WarnIcon() {
  return (
    <svg {...base}>
      <path d="M8 2.5l6 10.5H2L8 2.5z" />
      <path d="M8 6.5v3M8 11.3h.01" />
    </svg>
  );
}

export function XIcon() {
  return (
    <svg {...base}>
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </svg>
  );
}

/** Inbound: an arrow down into a tray. */
export function InIcon() {
  return (
    <svg {...base}>
      <path d="M8 2.5v7M5 6.8L8 9.8l3-3" />
      <path d="M2.5 10.5v2.5h11v-2.5" />
    </svg>
  );
}

/** Outbound: an arrow up out of a tray. */
export function OutIcon() {
  return (
    <svg {...base}>
      <path d="M8 9.8v-7M5 5.5l3-3 3 3" />
      <path d="M2.5 10.5v2.5h11v-2.5" />
    </svg>
  );
}

/** Transfer: two opposite arrows; mirrored in RTL like the branch arrow. */
export function TransferIcon() {
  return (
    <svg className="flip-rtl" {...base}>
      <path d="M3 5.5h9.5M10 3l2.5 2.5L10 8" />
      <path d="M13 10.5H3.5M6 8l-2.5 2.5L6 13" />
    </svg>
  );
}
