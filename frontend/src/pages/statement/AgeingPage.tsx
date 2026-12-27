import { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { TabList, tabPanelId } from "../../components/TabList";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { api } from "../../lib/api";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel, foldSearch } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { PAGE_SIZE } from "../../lib/paged";
import type { Session } from "../../lib/session";
import { useListState } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import type { Ageing } from "./statement";

const SIDES = ["customer", "supplier"] as const;
const AGES = ["not_due", "d30", "d60", "d90", "older"] as const;
const NONE: Ageing | null = null;

/** Who owes the company, and whom it owes, by how late the invoices are. */
export function AgeingPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useSearchParams();
  const side = SIDES.find((x) => x === url.get("side")) ?? "customer";
  const list = useListState();
  const [listed, setListed] = useState<string>(side);
  if (listed !== side) {
    setListed(side);
    list.setPage(1);
  }
  const remote = useRemote<Ageing | null>(useCallback(() => api.get<Ageing>("/partners/ageing/?side=" + side), [side]), NONE, true);
  const cur = currencyLabel(t);
  const q = foldSearch(list.query);
  const found = (remote.data?.rows ?? []).filter((r) => foldSearch(r.name + " " + r.code).includes(q));
  const money = (value: string, late = false) => (toCents(value) === 0n ? orBlank("") : <span className={"num" + (late ? " warn-text" : "")}>{decimalText(value)}</span>);

  const columns: Column<Ageing["rows"][number]>[] = [
    { key: "name", header: t("doc." + side), text: (r) => r.name, cell: (r) => <Link className="row-link" to={`/partners/${r.id}/statement`}><bdi>{r.name}</bdi></Link> },
    ...AGES.map((age): Column<Ageing["rows"][number]> => ({ key: age, header: t("age." + age), width: 125, end: true, cell: (r) => money(r[age], age === "older") })),
    { key: "total", header: t("acc.total"), width: 130, end: true, cell: (r) => <strong className="num">{decimalText(r.total)}</strong> },
    { key: "free", header: t("age.unallocated"), width: 130, end: true, cell: (r) => money(r.unallocated) },
  ];
  const totals = remote.data?.totals;

  return (
    <PageShell session={session} active="ageing" title={t("nav.ageing")}>
      <p className="sales-intro__sub">{t("age.sub")}{remote.data && " " + t("age.asOf", { date: isoDateText(remote.data.as_of, lang) })}</p>
      <div className="sales-tabs">
        <TabList id="ageing" label={t("nav.ageing")} tabs={SIDES.map((id) => ({ id, label: t(id === "customer" ? "partners.tab.customers" : "partners.tab.suppliers") }))} value={side} onChange={(id) => setUrl(id === "customer" ? {} : { side: id }, { replace: true })} />
      </div>
      {totals && (
        <dl className="facts facts--page">
          {[...AGES, "total" as const, "unallocated" as const].map((k) => <div key={k}><dt>{t(k === "total" ? "acc.total" : "age." + k)}</dt><dd><span className="num">{decimalText(totals[k])}</span> {cur}</dd></div>)}
        </dl>
      )}
      <div className="sales-filters"><SearchBox value={list.query} onChange={list.setQuery} label={t("partners.search")} /></div>
      <div role="tabpanel" id={tabPanelId("ageing")} aria-labelledby={"ageing-tab-" + side}>
        <DataTable
          {...remote}
          rows={found.slice((list.page - 1) * PAGE_SIZE, list.page * PAGE_SIZE)}
          total={found.length}
          every={() => Promise.resolve(found)}
          label={t("nav.ageing")}
          columns={columns}
          rowKey={(r) => r.id}
          page={list.page}
          onPage={list.setPage}
          retry={remote.reload}
          filtered={list.query !== ""}
          onClear={() => list.setQuery("")}
          empty={{ title: t("age.empty.title"), body: t("age.empty.body") }}
        />
      </div>
    </PageShell>
  );
}
