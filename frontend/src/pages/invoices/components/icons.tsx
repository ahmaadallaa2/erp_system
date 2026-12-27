/** Small inline icons for the Sales page (Figma icon set, 16 to 20 px). */
const base = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" strokeWidth="1.5" {...base}>
      <circle cx="9" cy="9" r="5.5" />
      <path d="M13.2 13.2L17 17" />
    </svg>
  );
}

export function PlusIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" strokeWidth="1.75" {...base}>
      <path d="M10 4.5v11M4.5 10h11" />
    </svg>
  );
}

export function PencilIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" strokeWidth="1.2" {...base}>
      <path d="M10.5 3.2l2.3 2.3M3 13l.6-2.6L11 3a1.6 1.6 0 0 1 2.3 2.3L5.9 12.7 3 13z" />
    </svg>
  );
}

export function CheckIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" strokeWidth="1.3" {...base}>
      <path d="M3.3 8.3l3 3L12.7 5" />
    </svg>
  );
}

export function ClockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" strokeWidth="1.3" {...base}>
      <circle cx="8" cy="8" r="5.2" />
      <path d="M8 5.2V8l1.9 1.3" />
    </svg>
  );
}

/** Points to the end of the line; flipped in RTL by CSS (.flip-rtl). */
export function ChevronIcon() {
  return (
    <svg className="flip-rtl" width="16" height="16" viewBox="0 0 16 16" strokeWidth="1.4" {...base}>
      <path d="M6 3.5L10.5 8 6 12.5" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" strokeWidth="1.4" {...base}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

export function DocIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 20 20" strokeWidth="1.4" {...base}>
      <path d="M5 3h7l3 3v11H5z" />
      <path d="M8 10h4M8 13h4" />
    </svg>
  );
}

export function AlertIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 20 20" strokeWidth="1.4" {...base}>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6.5v4.2M10 13.6h.01" />
    </svg>
  );
}

export function DownloadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" strokeWidth="1.3" {...base}>
      <path d="M8 2.5v7.2M5 7l3 3 3-3M3 12.8h10" />
    </svg>
  );
}

export function PrinterIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" strokeWidth="1.3" {...base}>
      <path d="M4.8 6V2.8h6.4V6M4.8 11.2H3.2a.9.9 0 0 1-.9-.9V6.9a.9.9 0 0 1 .9-.9h9.6a.9.9 0 0 1 .9.9v3.4a.9.9 0 0 1-.9.9h-1.6M4.8 9.4h6.4v3.9H4.8z" />
    </svg>
  );
}
