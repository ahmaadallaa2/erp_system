import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { TabList, tabPanelId } from "../../components/TabList";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { errorText, serverText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { SendBadge } from "./SendBadge";
import { DOCUMENTS_PATH, SEND_STATUSES, type EInvoice, type SendStatus } from "./zatca";

/** Every invoice and credit note issued to ZATCA, what waits, and what was refused. */
export function EInvoicesPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [url, setUrl] = useSearchParams();
  const tab: SendStatus | "all" = SEND_STATUSES.find((x) => x === url.get("tab")) ?? "all";
  const list = useListState();
  const [listed, setListed] = useState<string>(tab);
  if (listed !== tab) {
    setListed(tab);
    list.setPage(1);
  }
  const data = usePagedList<EInvoice>(DOCUMENTS_PATH, useMemo(() => ({ status: tab === "all" ? undefined : tab }), [tab]), list);
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    try {
      toast(await work());
      await data.reload();
    } catch (e) {
      toast(errorText(t, e));
    }
    setBusy(false);
  };
  const sendAll = () =>
    run(async () => {
      const done = await api.post<{ sent: number; rejected: number; waiting: number }>(DOCUMENTS_PATH + "send-waiting/");
      return t("zatca.sentAll", done);
    });
  const download = (e: EInvoice) =>
    run(async () => {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await api.get<Blob>(`${DOCUMENTS_PATH}${e.id}/xml/`));
      link.download = e.number + ".xml";
      link.click();
      URL.revokeObjectURL(link.href);
      return t("zatca.downloaded", { no: e.number });
    });

  const columns: Column<EInvoice>[] = [
    { key: "no", header: t("zatca.c.no"), width: 140, cell: (e) => <Link className="row-link" to={(e.kind === "invoice" ? "/sales/" : "/returns/") + e.document}><span className="num">{e.number}</span></Link> },
    { key: "customer", header: t("doc.customer"), text: (e) => e.customer_name, cell: (e) => e.customer_name },
    { key: "type", header: t("inv.c.type"), width: 170, cell: (e) => t("zatca.t." + e.subtype) },
    { key: "at", header: t("zatca.c.at"), width: 200, cell: (e) => momentText(e.issued_at, lang) },
    { key: "total", header: `${t("sales.c.total")} (${currencyLabel(t)})`, width: 150, end: true, cell: (e) => <span className="num">{decimalText(e.total_amount)}</span> },
    {
      key: "status",
      header: t("sales.c.status"),
      width: 260,
      cell: (e) => (
        <>
          <SendBadge status={e.status} />
          {e.messages[0] && <p className="fld__hint" title={e.messages.join("\n")}><bdi>{serverText(t, e.messages[0]).slice(0, 90)}</bdi></p>}
        </>
      ),
    },
    { key: "xml", header: t("zatca.c.file"), width: 90, out: null, cell: (e) => <button type="button" className="link-btn" onClick={() => void download(e)} aria-label={t("zatca.xml.of", { no: e.number })}>XML</button> },
  ];

  return (
    <PageShell session={session} active="einvoices" title={t("nav.einvoices")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("zatca.sub")}</p>
        {can(session.user, "zatca.document.send") && <button type="button" className="btn btn--primary btn--new" aria-disabled={busy || undefined} onClick={() => void sendAll()}>{t(busy ? "ui.working" : "zatca.sendAll")}</button>}
      </div>
      <div className="sales-tabs">
        <TabList id="einvoices" label={t("sales.c.status")} tabs={(["all", ...SEND_STATUSES] as const).map((id) => ({ id, label: t(id === "all" ? "sales.all" : "zatca.s." + id) }))} value={tab} onChange={(id) => setUrl(id === "all" ? {} : { tab: id }, { replace: true })} />
      </div>
      <div className="sales-filters"><SearchBox value={list.query} onChange={list.setQuery} label={t("zatca.search")} /></div>
      <div role="tabpanel" id={tabPanelId("einvoices")} aria-labelledby={"einvoices-tab-" + tab}>
        <DataTable
          {...data}
          label={t("nav.einvoices")}
          columns={columns}
          rowKey={(e) => String(e.id)}
          page={list.page}
          onPage={list.setPage}
          retry={data.reload}
          filtered={list.query !== "" || tab !== "all"}
          onClear={() => { list.setQuery(""); setUrl({}, { replace: true }); }}
          empty={{ title: t("zatca.empty.title"), body: t("zatca.empty.body") }}
        />
      </div>
    </PageShell>
  );
}
