import type { CSSProperties } from "react";
import { ownerColor, type OwnerRow } from "./owner";

const GAP = 0.9; // percent of the ring between two owners

/**
 * The company as a ring. The wide band is who owns it; the thin one inside is how much of the agreed capital each owner
 * has paid. Decoration for the eye: the list beside it says the same in words.
 */
export function ShareRing({ owners, at, onAt, middle }: { owners: OwnerRow[]; at: string | null; onAt: (id: string | null) => void; middle: { label: string; value: string } }) {
  const held = owners.filter((o) => Number(o.ownership) > 0);
  const gap = held.length > 1 ? GAP : 0;
  let start = 0;
  return (
    <div className="ring" onPointerLeave={() => onAt(null)}>
      <svg viewBox="0 0 240 240" aria-hidden="true">
        {held.map((o) => {
          const size = Math.max(0.4, Number(o.ownership) - gap);
          const paid = Number(o.agreed_capital) > 0 ? Math.min(1, Math.max(0, Number(o.paid) / Number(o.agreed_capital))) : 0;
          const turn = { "--from": start, "--size": size, "--paid": size * paid, color: ownerColor(owners.indexOf(o), true) } as CSSProperties;
          start += Number(o.ownership);
          return (
            <g key={o.id} className={"ring__part" + (at && at !== o.id ? " is-dim" : "")} style={turn} onPointerEnter={() => onAt(o.id)}>
              <circle className="ring__own" cx="120" cy="120" r="100" pathLength={100} />
              <circle className="ring__track" cx="120" cy="120" r="78" pathLength={100} />
              <circle className="ring__paid" cx="120" cy="120" r="78" pathLength={100} />
            </g>
          );
        })}
      </svg>
      <p className="ring__middle"><b>{middle.value}</b><span>{middle.label}</span></p>
    </div>
  );
}
