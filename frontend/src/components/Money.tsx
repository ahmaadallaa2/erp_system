import { useI18n } from "../lib/i18n";
import { currencyLabel, moneyText } from "../lib/format";

/** An amount with its currency. Digits stay left-to-right inside Arabic text via the .num class. */
export function Money({ value, withCur = true, digits }: { value: number; withCur?: boolean; digits?: number }) {
  const { t } = useI18n();
  return (
    <>
      <span className="num">{moneyText(value, digits)}</span>
      {withCur && <span className="cur">{currencyLabel(t)}</span>}
    </>
  );
}
