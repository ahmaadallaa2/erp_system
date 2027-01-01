import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { LotsField } from "../../components/documents/LotsField";
import { isTracked, type LotEntry } from "../../components/documents/lots";
import { ProductPicker } from "../../components/documents/pickers";
import { StatusBadge } from "../../components/documents/status";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { Select } from "../../components/Select";
import { orBlank } from "../../components/ui/badges";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { ConfirmDialog, Submit } from "../../components/ui/Dialog";
import { FormAlert, NumberInput } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { decimalText, inputText, isDecimal, quantityText, toCents } from "../../lib/decimal";
import { currencyLabel, foldSearch } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import { COUNTS, COUNTS_PATH, type CountLine, type StockCount } from "./count";

export function CountPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const { status, data, forbidden, missing, reload } = useRemote<StockCount | null>(useCallback(() => api.get<StockCount>(`${COUNTS_PATH}${id}/`), [id]), null, true);
  return (
    <PageShell session={session} active="counts" title={data ? t("cnt.title", { no: data.number }) : t("nav.counts")} back={{ to: COUNTS, label: t("nav.counts") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <CountView session={session} doc={data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

type Show = "all" | "left" | "different";

function CountView({ session, doc, reload }: { session: Session; doc: StockCount; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const cur = currencyLabel(t);
  const draft = doc.status === "draft";
  const may = (action: string) => can(session.user, "inventory.stock_count." + action);
  const editable = draft && may("edit");
  const sees = doc.summary !== null;
  /** What was typed and is not saved yet, by product. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<"post" | "delete" | null>(null);
  const dirty = Object.keys(typed).length > 0;
  const guard = useLeaveGuard(dirty);
  const path = `${COUNTS_PATH}${doc.id}/`;

  const rows = useMemo(() => {
    const q = foldSearch(query);
    return doc.lines.filter((l) => {
      if (q && !foldSearch(l.product_name + " " + l.product_sku).includes(q)) return false;
      if (show === "left") return l.counted === null;
      if (show === "different") return l.difference !== null && toCents(l.difference.replace("-", "")) !== 0n;
      return true;
    });
  }, [doc.lines, query, show]);

  const put = async (lines: { product: string; counted: string | null; lots?: LotEntry[] }[]) => {
    setBusy(true);
    setError(null);
    try {
      await api.put(path + "lines/", { lines });
      await reload();
      return true;
    } catch (e) {
      setError(errorText(t, e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async (): Promise<boolean> => {
    if (Object.values(typed).some((q) => q !== "" && !isDecimal(q))) {
      setError(t("cnt.number"));
      return false;
    }
    if (!(await put(Object.entries(typed).map(([product, q]) => ({ product, counted: q === "" ? null : q }))))) return false;
    setTyped({});
    toast(t("cnt.saved"));
    return true;
  };
  const type = (l: CountLine, q: string) =>
    setTyped((now) => {
      const { [l.product]: _, ...rest } = now;
      return q === inputText(l.counted) ? rest : { ...rest, [l.product]: q };
    });

  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><StatusBadge voucher status={doc.status} /></div>
        <div className="doc-head__actions">
          {draft && may("post") && <button type="button" className="btn btn--primary" aria-disabled={busy || undefined} onClick={async () => { if (!busy && (!dirty || (await save()))) setOpen("post"); }}>{t("cnt.post")}</button>}
          {draft && may("delete") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
        </div>
      </div>
      <div className="panel">
        <dl className="detail">
          <div><dt>{t("inv.c.branch")}</dt><dd><bdi>{doc.warehouse_name}</bdi></dd></div>
          <div><dt>{t("cnt.date")}</dt><dd>{isoDateText(doc.date, lang)}</dd></div>
          <div><dt>{t("cnt.category")}</dt><dd>{doc.category_name ? <bdi>{doc.category_name}</bdi> : t("cnt.everything")}</dd></div>
          {doc.created_by_name && <div><dt>{t("cnt.by")}</dt><dd><bdi>{doc.created_by_name}</bdi></dd></div>}
          {doc.posted_at && <div><dt>{t("doc.postedOn")}</dt><dd>{momentText(doc.posted_at, lang)}</dd></div>}
          {doc.receipt && <div><dt>{t("cnt.receipt")}</dt><dd><Link className="ref-link" to={"/inventory/transactions/" + doc.receipt}>{t("cnt.open")}</Link></dd></div>}
          {doc.issue && <div><dt>{t("cnt.issue")}</dt><dd><Link className="ref-link" to={"/inventory/transactions/" + doc.issue}>{t("cnt.open")}</Link></dd></div>}
        </dl>
        {doc.notes && <><h2 className="fld__label detail__notes">{t("ui.notes")}</h2><p className="doc-notes" dir="auto">{doc.notes}</p></>}
      </div>
      {editable && !may("post") && <p className="note">{t("cnt.blind")}</p>}
      <form className="panel" noValidate onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
        <h2 className="panel__title">{t("cnt.lines")}</h2>
        <FormAlert text={error} />
        <div className="sales-filters">
          <SearchBox value={query} onChange={setQuery} label={t("cnt.find")} />
          <Select value={show} label={t("cnt.show")} options={[{ value: "all", label: t("sales.all") }, { value: "left", label: t("cnt.show.left") }, ...(sees ? [{ value: "different", label: t("cnt.show.different") }] : [])]} onChange={(x) => setShow(x as Show)} />
        </div>
        <div className="lines lines--read">
          <table aria-label={t("cnt.lines")}>
            <thead>
              <tr>
                <th scope="col">{t("sales.dlg.c.product")}</th>
                {sees && <th scope="col" className="num-col lines__qty">{t("cnt.expected")}</th>}
                <th scope="col" className="lines__qty">{t("cnt.counted")}</th>
                {sees && <th scope="col" className="num-col lines__qty">{t("cnt.difference")}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => {
                const value = typed[l.product] ?? inputText(l.counted);
                const off = l.difference !== null && typed[l.product] === undefined ? l.difference : null;
                return (
                  <tr key={l.product}>
                    <th scope="row"><bdi className="lines__name">{l.product_name}</bdi> <span className="lines__code num">{l.product_sku}</span></th>
                    {sees && <td data-label={t("cnt.expected")} className="num-col"><span className="num">{quantityText(l.expected ?? "0")}</span></td>}
                    <td data-label={t("cnt.counted")}>{editable ? <NumberInput className="line-qty" aria-label={t("cnt.counted.of", { name: l.product_name })} aria-invalid={value !== "" && !isDecimal(value) ? true : undefined} value={value} onChange={(q) => type(l, q)} /> : l.counted === null ? orBlank("") : <span className="num">{quantityText(l.counted)}</span>}</td>
                    {sees && <td data-label={t("cnt.difference")} className="num-col">{off === null ? orBlank("") : <span className={"num" + (off.startsWith("-") ? " warn-text" : "")} dir="ltr">{(Number(off) > 0 ? "+" : "") + quantityText(off)}</span>}{off !== null && toCents(off.replace("-", "")) > 0n && isTracked(l) && (editable ? <LotsField product={{ ...l, id: l.product, name: l.product_name }} move={off.startsWith("-") ? "OUT" : "IN"} warehouse={doc.warehouse} needed={toCents(off.replace("-", ""))} lots={l.lots} onChange={(lots) => void put([{ product: l.product, counted: l.counted, lots }])} /> : l.lots.length > 0 && <p className="fld__hint"><bdi>{l.lots.map((x) => x.number).join("، ")}</bdi></p>)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && <p className="fld__hint">{t(doc.lines.length ? "cnt.noMatch" : "cnt.noLines")}</p>}
        </div>
        {editable && (
          <div className="form-grid">
            <div className="fld">
              <span className="fld__label">{t("cnt.addProduct")}</span>
              <ProductPicker session={session} value="" label={t("cnt.addProduct")} stockedOnly onPick={(p) => { setQuery(p.name); setShow("all"); if (!doc.lines.some((l) => l.product === p.id)) void put([{ product: p.id, counted: null }]); }} />
              <p className="fld__hint">{t("cnt.addProduct.hint")}</p>
            </div>
          </div>
        )}
        {doc.summary && (
          <dl className="facts facts--dialog">
            <div><dt>{t("cnt.over")}</dt><dd>{t("cnt.items.value", { n: doc.summary.over, value: decimalText(doc.summary.over_value), cur })}</dd></div>
            <div><dt>{t("cnt.under")}</dt><dd>{t("cnt.items.value", { n: doc.summary.under, value: decimalText(doc.summary.under_value), cur })}</dd></div>
            <div><dt>{t("cnt.uncounted")}</dt><dd>{t("cnt.items", { n: doc.summary.uncounted })}</dd></div>
          </dl>
        )}
        {editable && <div className="actions actions--panel"><Submit label={t("cnt.save")} busy={busy} disabled={!dirty} /></div>}
      </form>
      {open === "post" && doc.summary && (
        <ConfirmDialog
          title={t("cnt.post.title", { no: doc.number })}
          body={<><p>{t("cnt.post.body")}</p>{doc.summary.uncounted > 0 && <p>{t("cnt.post.uncounted", { n: doc.summary.uncounted })}</p>}</>}
          confirmLabel={t("cnt.post")}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async () => {
            await api.post(path + "post/");
            toast(t("cnt.posted", { no: doc.number }));
            await reload();
          }}
          onClose={() => setOpen(null)}
        >
          <dl className="facts facts--dialog">
            <div><dt>{t("cnt.over")}</dt><dd><span className="num">{decimalText(doc.summary.over_value)}</span> {cur}</dd></div>
            <div><dt>{t("cnt.under")}</dt><dd><span className="num">{decimalText(doc.summary.under_value)}</span> {cur}</dd></div>
          </dl>
        </ConfirmDialog>
      )}
      {open === "delete" && <DeleteDialog path={path} name={doc.number} body={t("doc.delete.body")} onDone={() => { guard.allow(); navigate(COUNTS, { replace: true }); }} onClose={() => setOpen(null)} />}
      {guard.dialog}
    </>
  );
}
