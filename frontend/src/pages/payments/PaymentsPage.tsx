import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { StatusBadge } from "../../components/documents/status";
import { Select } from "../../components/Select";
import { nextSort, type SortState } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import type { Payment } from "./payment";

const TABS = ["all", "draft", "posted", "cancelled"] as const;
const TYPES = ["inbound", "outbound"] as const;

export function PaymentsPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useSearchParams();
  const list = useListState(url.get("q") ?? "");
  const tab = TABS.find((x) => x === url.get("tab")) ?? "all";
  // The type is in the address too, because the menu links to receipts and to supplier payments.
  const type = TYPES.find((x) => x === url.get("type")) ?? "";
  const [sort, setSort] = useState<SortState<string>>({ key: "date", dir: "desc" });
  const params = useMemo(() => ({ status: tab === "all" ? undefined : tab, payment_type: type || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [tab, type, sort]);
  const data = usePagedList<Payment>("/accounting/payments/", params, list);
  const cur = currencyLabel(t);
  const show = (next: { tab?: string; type?: string }) => {
    const params = new URLSearchParams(url);
    for (const [key, value] of Object.entries(next)) {
      if (value && value !== "all") params.set(key, value);
      else params.delete(key);
    }
    setUrl(params, { replace: true });
  };
  const shown = tab + "/" + type;
  const [listed, setListed] = useState(shown);
  if (listed !== shown) {
    setListed(shown);
    list.setPage(1);
  }

  const columns: Column<Payment>[] = [
    { key: "no", header: t("pay.no"), width: 140, sort: "number", cell: (p) => <Link className="row-link" to={"/payments/" + p.id}><span className="num">{p.voucher_number}</span></Link> },
    { key: "date", header: t("sales.c.date"), width: 150, sort: "date", cell: (p) => isoDateText(p.date, lang) },
    { key: "type", header: t("inv.c.type"), width: 110, cell: (p) => t(p.is_refund ? "pay.t.refund" : "pay.t." + p.payment_type) },
    { key: "partner", header: t("pay.partner"), sort: "partner", text: (p) => p.partner_name, cell: (p) => p.partner_name },
    { key: "method", header: t("pay.method"), extra: true, cell: (p) => t("pay.m." + p.payment_method) },
    { key: "account", header: t("pay.moneyAccount"), extra: true, cell: (p) => p.account_name },
    { key: "branch", header: t("ui.branch"), extra: true, cell: (p) => p.branch_name },
    { key: "reference", header: t("pay.reference"), extra: true, cell: (p) => p.reference },
    { key: "amount", header: `${t("pay.amount")} (${cur})`, width: 160, end: true, sort: "amount", cell: (p) => <span className="num">{decimalText(p.amount)}</span> },
    // What is left matters on a posted payment only.
    { key: "left", header: `${t("pay.left")} (${cur})`, width: 170, end: true, cell: (p) => (p.status === "posted" && !p.is_refund ? <span className="num">{decimalText(p.unallocated_amount)}</span> : orBlank("")) },
    { key: "status", header: t("sales.c.status"), width: 130, cell: (p) => <StatusBadge voucher status={p.status} /> },
  ];
  const add = can(session.user, "accounting.payment.create") && (
    <span className="btn-group">
      <Link className="btn btn--primary btn--new" to="/payments/new?type=inbound"><PlusIcon />{t("pay.new.inbound")}</Link>
      <Link className="btn btn--outline btn--new" to="/payments/new?type=outbound"><PlusIcon />{t("pay.new.outbound")}</Link>
    </span>
  );

  return (
    <PageShell session={session} active="payments" title={t("nav.payments")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("pay.sub")}</p>
        {add}
      </div>
      <div className="sales-tabs">
        <TabList id="payments" label={t("sales.c.status")} tabs={TABS.map((id) => ({ id, label: t(id === "cancelled" || id === "posted" ? "status.v." + id : "sales.tab." + id) }))} value={tab} onChange={(id) => show({ tab: id })} />
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("pay.search")} />
        <Select value={type} label={t("inv.type")} options={[{ value: "", label: t("sales.all") }, { value: "inbound", label: t("pay.t.inbound") }, { value: "outbound", label: t("pay.t.outbound") }]} onChange={(x) => show({ type: x })} />
      </div>
      <div role="tabpanel" id={tabPanelId("payments")} aria-labelledby={"payments-tab-" + tab}>
        <DataTable
          {...data}
          label={t("nav.payments")}
          columns={columns}
          rowKey={(p) => p.id}
          page={list.page}
          onPage={list.setPage}
          retry={data.reload}
          filtered={list.query !== "" || type !== "" || tab !== "all"}
          onClear={() => { list.setQuery(""); setUrl({}, { replace: true }); }}
          empty={{ title: t("pay.empty.title"), body: t("pay.empty.body"), action: add }}
          sort={sort}
          onSort={(key) => { setSort((s) => nextSort(s, key, key === "date" || key === "amount" ? "desc" : "asc")); list.setPage(1); }}
        />
      </div>
    </PageShell>
  );
}
