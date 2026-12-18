import { useI18n } from "../../../lib/i18n";
import { currencyLabel, moneyText } from "../../../lib/format";
import { isoDateText } from "../../invoices/lib/data";
import { CheckIcon } from "../../invoices/components/icons";
import type { Balance, Movement, MoveType, Named, StockStatus } from "../inventoryData";
import { InIcon, OutIcon, TransferIcon, WarnIcon, XIcon } from "./icons";
import { Link } from "react-router";
import { SortHeader, type SortState } from "../../../components/SortHeader";
import { invoiceListHref } from "../../../lib/routes";

export type BalanceSort = "name" | "code" | "qty" | "value";
export type MoveSort = "no" | "date";

/** A header that sorts when the table has rows, and a plain one while the placeholders show. */
function Head<K extends string>({ label, column, sort, onSort, className }: { label: string; column: K; sort: SortState<K>; onSort?: (k: K) => void; className?: string }) {
  return onSort ? <SortHeader label={label} column={column} sort={sort} onSort={onSort} className={className} /> : <th scope="col" className={className}>{label}</th>;
}

const SKELETON_ROWS = 10;

function StockBadge({ status }: { status: StockStatus }) {
  const { t } = useI18n();
  const icon = status === "in" ? <CheckIcon /> : status === "low" ? <WarnIcon /> : <XIcon />;
  return <span className={"status stock--" + status}>{icon}{t("inv.s." + status)}</span>;
}

function TypeBadge({ type }: { type: MoveType }) {
  const { t } = useI18n();
  const icon = type === "in" ? <InIcon /> : type === "out" ? <OutIcon /> : <TransferIcon />;
  return <span className="status move-type">{icon}{t("inv.t." + type)}</span>;
}

/** Frame A: item balances. `rows` null draws the loading placeholders (frame C). */
export function BalancesTable({ rows, places, sort, onSort }: { rows: Balance[] | null; places?: Record<string, Named>; sort: SortState<BalanceSort>; onSort?: (k: BalanceSort) => void }) {
  const { t, lang } = useI18n();
  return (
    <div className="invoice-table inv-table" aria-busy={rows ? undefined : true}>
      <table aria-label={t("inv.tab.balances")}>
        <colgroup>
          <col />
          <col className="col-code" />
          <col className="col-branch" />
          <col className="col-stock" />
          <col className="col-qty" />
          <col className="col-value" />
        </colgroup>
        <thead>
          <tr>
            <Head label={t("inv.c.item")} column="name" sort={sort} onSort={onSort} />
            <Head label={t("inv.c.code")} column="code" sort={sort} onSort={onSort} />
            <th scope="col">{t("inv.c.branch")}</th>
            <th scope="col">{t("inv.c.status")}</th>
            <Head label={t("inv.c.qty")} column="qty" sort={sort} onSort={onSort} className="num-col" />
            <Head label={`${t("inv.c.value")} (${currencyLabel(t)})`} column="value" sort={sort} onSort={onSort} className="num-col cell-end" />
          </tr>
        </thead>
        {rows ? (
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="cell-item cell-bidi" dir="auto" title={r.name[lang]}>{r.name[lang]}</th>
                <td className="cell-muted"><span className="num">{r.code}</span></td>
                <td className="cell-bidi" dir="auto" title={places?.[r.branch]?.[lang]}>{places?.[r.branch]?.[lang] ?? <span aria-hidden="true">—</span>}</td>
                <td><StockBadge status={r.status} /></td>
                <td className="num-col"><span className="num">{r.qty.toLocaleString("en-US")}</span> <bdi>{r.unit[lang]}</bdi></td>
                <td className="num-col cell-end"><span className="num">{moneyText(r.valueCents / 100)}</span></td>
              </tr>
            ))}
          </tbody>
        ) : (
          <tbody aria-hidden="true">
            {Array.from({ length: SKELETON_ROWS }, (_, i) => (
              <tr key={i}>
                <td><span className="skel" style={{ inlineSize: 140 }} /></td>
                <td><span className="skel" style={{ inlineSize: 48 }} /></td>
                <td><span className="skel" style={{ inlineSize: 96 }} /></td>
                <td><span className="skel skel--pill" style={{ inlineSize: 80 }} /></td>
                <td className="num-col"><span className="skel" style={{ inlineSize: 72 }} /></td>
                <td className="num-col cell-end"><span className="skel" style={{ inlineSize: 72 }} /></td>
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}

/** Frame B: stock movements. Transfers show "from → to"; the arrow follows the reading direction. */
export function MovementsTable({ rows, places, sort, onSort }: { rows: Movement[] | null; places?: Record<string, Named>; sort: SortState<MoveSort>; onSort?: (k: MoveSort) => void }) {
  const { t, lang } = useI18n();
  return (
    <div className="invoice-table inv-table" aria-busy={rows ? undefined : true}>
      <table aria-label={t("inv.tab.moves")}>
        <colgroup>
          <col className="col-move" />
          <col className="col-mdate" />
          <col className="col-type" />
          <col />
          <col className="col-items" />
          <col className="col-ref" />
        </colgroup>
        <thead>
          <tr>
            <Head label={t("inv.c.no")} column="no" sort={sort} onSort={onSort} />
            <Head label={t("sales.c.date")} column="date" sort={sort} onSort={onSort} />
            <th scope="col">{t("inv.c.type")}</th>
            <th scope="col">{t("inv.c.branch")}</th>
            <th scope="col" className="num-col">{t("inv.c.items")}</th>
            <th scope="col" className="num-col cell-end">{t("inv.c.ref")}</th>
          </tr>
        </thead>
        {rows ? (
          <tbody>
            {rows.map((r) => (
              <tr key={r.no}>
                <th scope="row" className="cell-no"><span className="num">{r.no}</span></th>
                <td className="cell-date">{isoDateText(r.date, lang)}</td>
                <td><TypeBadge type={r.type} /></td>
                <td>
                  {places?.[r.branch]?.[lang]}
                  {r.to && (
                    <>
                      {" "}<span aria-hidden="true">{t("inv.arrow")}</span>
                      <span className="sr-only">{t("inv.to")}</span>{" "}
                      {places?.[r.to]?.[lang]}
                    </>
                  )}
                </td>
                <td className="num-col"><span className="num">{r.items}</span></td>
                <td className="num-col cell-end">
                  {r.ref ? (
                    invoiceListHref(r.ref) ? (
                      <Link className="ref-link" to={invoiceListHref(r.ref)!}><span className="num">{r.ref}</span></Link>
                    ) : (
                      <span className="num">{r.ref}</span>
                    )
                  ) : (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">{t("inv.noRef")}</span>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        ) : (
          <tbody aria-hidden="true">
            {Array.from({ length: SKELETON_ROWS }, (_, i) => (
              <tr key={i}>
                <td><span className="skel" style={{ inlineSize: 64 }} /></td>
                <td><span className="skel" style={{ inlineSize: 96 }} /></td>
                <td><span className="skel skel--pill" style={{ inlineSize: 72 }} /></td>
                <td><span className="skel" style={{ inlineSize: 110 }} /></td>
                <td className="num-col"><span className="skel" style={{ inlineSize: 24 }} /></td>
                <td className="num-col cell-end"><span className="skel" style={{ inlineSize: 72 }} /></td>
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}
