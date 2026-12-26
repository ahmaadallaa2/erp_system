import { useI18n } from "../../lib/i18n";
import iconArrowDownRed from "./assets/icon-arrowdown-red.svg";
import iconArrowUp from "./assets/icon-arrowup.svg";
import { formatValue } from "./format";
import type { Delta } from "./types";
import "./charts.css";

/** Change against another period, as the server worked it out. The arrow stays on the left in both languages, as in the design. */
export function DeltaPill({ delta }: { delta: Delta }) {
  const { t } = useI18n();
  const down = delta.pct.trim().startsWith("-");
  const size = delta.pct.trim().replace(/^[-+]/, "");
  const flat = /^0*(\.0*)?$/.test(size);
  // Green when the change is good news, red when it is bad news, grey when it is neither.
  const tone = flat || delta.polarity === "neutral" ? "flat" : !down === (delta.polarity === "up-good") ? "good" : "bad";
  /* The green asset points up and the red one is drawn pointing up too; a fall turns them. */
  const arrow =
    tone === "flat" ? (
      <span className="delta-pill__dash" aria-hidden="true">{flat ? "—" : down ? "↓" : "↑"}</span>
    ) : (
      <img src={tone === "good" ? iconArrowUp : iconArrowDownRed} width={14} height={14} alt="" className={down ? "delta-pill__turn" : undefined} />
    );
  return (
    <p className={"delta-pill" + (tone === "bad" ? " delta-pill--down" : tone === "flat" ? " delta-pill--flat" : "")} dir="ltr">
      <span className="sr-only">{t(flat ? "trend.flat" : down ? "trend.down" : "trend.up")}</span>
      {arrow}
      <span dir="auto">
        <span className="num">{formatValue(size, "percent")}</span> {delta.label}
      </span>
    </p>
  );
}
