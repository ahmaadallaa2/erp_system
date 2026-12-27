import type { CSSProperties, ReactNode } from "react";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { ownerColor, percentText, type Part } from "./owner";

/** An amount cut between the owners: a strip for the eye, and the exact parts under it. */
export function ProfitSplit({ lines, action }: { lines: Part[]; action?: (part: Part) => ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="split">
      <div className="split__strip" aria-hidden="true">{lines.map((l, i) => Number(l.percent) > 0 && <span key={l.owner} style={{ flexGrow: Number(l.percent), background: ownerColor(i) }} />)}</div>
      <ul>
        {lines.map((l, i) => (
          <li key={l.owner} style={{ "--key": ownerColor(i) } as CSSProperties}>
            <bdi className="split__name">{l.owner_name}</bdi>
            <span className="split__percent num">{percentText(l.percent)}</span>
            <b className="split__amount"><span className="num">{decimalText(l.amount)}</span> <span className="cur">{currencyLabel(t)}</span></b>
            {action?.(l)}
          </li>
        ))}
      </ul>
    </div>
  );
}
