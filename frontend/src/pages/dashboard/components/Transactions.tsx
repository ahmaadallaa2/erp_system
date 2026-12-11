import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { Filters, Invoice } from "../lib/types";
import { intText } from "../../../lib/format";
import { PREVIEW } from "../lib/constants";
import { INVOICES, fmtDate } from "../lib/data";
import { segName } from "../lib/labels";
import { CardHead } from "./CardHead";
import { Icon } from "../../../components/Icon";
import { Money } from "../../../components/Money";

type SortKey = "no" | "date" | "party" | "segment" | "kind" | "status" | "amount";
interface Sort {
  key: SortKey;
  dir: "asc" | "desc";
}

const COLUMNS: [string, SortKey][] = [
  ["tx.no", "no"], ["tx.date", "date"], ["tx.party", "party"], ["tx.segment", "segment"],
  ["tx.kind", "kind"], ["tx.status", "status"], ["tx.amount", "amount"],
];

interface Props {
  filters: Filters;
  branch: string;
}

export function Transactions({ filters: f, branch }: Props) {
  const { t, lang } = useI18n();
  const [allTx, setAllTx] = useState(false);
  const [sort, setSort] = useState<Sort>({ key: "date", dir: "desc" });

  // A new branch starts again from the short list, as on the old page.
  useEffect(() => setAllTx(false), [branch]);

  const rows = useMemo(() => {
    const dir = sort.dir === "asc" ? 1 : -1;
    const val = (r: Invoice): string | number => {
      switch (sort.key) {
        case "no": return r.no;
        case "party": return r.customer;
        case "segment": return segName(r.seg, t);
        case "kind": return t("kind." + r.kind);
        case "status": return t("status." + r.status);
        case "amount": return r.amount;
        default: return r.ord;
      }
    };
    return INVOICES.filter(
      (i) => i.month >= f.from && i.month <= f.to && (f.seg === "all" || i.seg === f.seg) && (branch === "all" || i.branch === branch)
    ).sort((a, b) => {
      const x = val(a), y = val(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), lang, { numeric: true });
      return dir * c || b.ord - a.ord || b.no.localeCompare(a.no);
    });
  }, [f.from, f.to, f.seg, branch, sort, t, lang]);

  const visible = allTx ? rows : rows.slice(0, PREVIEW);
  const isLatest = sort.key === "date" && sort.dir === "desc";

  /** Same column again flips the direction; a new column starts newest/largest first for date and amount, A to Z otherwise. */
  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "date" || key === "amount" ? "desc" : "asc" }));

  const action =
    rows.length > PREVIEW ? (
      <button className="outline-btn" type="button" aria-expanded={allTx} onClick={() => setAllTx((v) => !v)}>
        {allTx ? t("tx.showLatest", { n: PREVIEW }) : t("tx.showAll", { n: intText(rows.length) })}
      </button>
    ) : undefined;

  return (
    <section className="card" id="transactions">
      <CardHead icon="swap" title={t("tx.title")} subtitle={t(isLatest ? "tx.subtitle" : "tx.subtitleSorted", { n: PREVIEW })} action={action} />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {COLUMNS.map(([labelKey, key]) => (
                <th
                  key={key}
                  scope="col"
                  aria-sort={sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                >
                  <button className="th-sort" type="button" onClick={() => onSort(key)}>
                    {t(labelKey)}
                    <Icon name="chevron" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td className="td-empty" colSpan={7}>{t("tx.empty")}</td>
              </tr>
            ) : (
              visible.map((r) => (
                <tr key={r.no}>
                  <td className="td-no"><span className="num">{r.no}</span></td>
                  <td className="td-muted"><span className="num">{fmtDate(r)}</span></td>
                  <td className="td-name">{r.customer}</td>
                  <td className="td-muted">{segName(r.seg, t)}</td>
                  <td><span className={"badge badge--" + r.kind}>{t("kind." + r.kind)}</span></td>
                  <td><span className={"badge badge--" + r.status}>{t("status." + r.status)}</span></td>
                  <td className="td-amount"><Money value={r.amount} /></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {rows.length > PREVIEW && (
        <p className="section-footnote">
          {allTx
            ? t("tx.countAll", { total: intText(rows.length) })
            : t("tx.countSome", { shown: visible.length, total: intText(rows.length), hidden: intText(rows.length - visible.length) })}
        </p>
      )}
    </section>
  );
}
