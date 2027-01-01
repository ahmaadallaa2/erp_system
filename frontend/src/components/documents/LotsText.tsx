import { Fragment } from "react";
import { quantityText } from "../../lib/decimal";
import { useI18n } from "../../lib/i18n";
import { isoDateText } from "../../pages/invoices/lib/data";
import type { LotEntry } from "./lots";

/**
 * The numbers of a line, for a page or for paper. Each part is an element with its own direction, or an Arabic date
 * beside a Latin number loses its order. Marks inside the text would do it too, but they are copied with the number.
 */
export function LotsText({ lots, serial }: { lots: LotEntry[]; serial: boolean }) {
  const { t, lang } = useI18n();
  return lots.map((l, i) => (
    <Fragment key={l.number}>
      {i > 0 && t("ui.comma")}
      <bdi><bdi>{l.number}</bdi>{!serial && <> ({quantityText(l.quantity)}{l.expires_on && <>{t("ui.comma")}<bdi>{isoDateText(l.expires_on, lang)}</bdi></>})</>}</bdi>
    </Fragment>
  ));
}
