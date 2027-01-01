import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { LotsField } from "../../components/documents/LotsField";
import { isTracked, type LotEntry } from "../../components/documents/lots";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { usePlaces } from "../../components/documents/usePlaces";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Submit } from "../../components/ui/Dialog";
import { CheckField, FormAlert, NumberInput, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { inputText, isDecimal, quantityText, toCents } from "../../lib/decimal";
import { useI18n } from "../../lib/i18n";
import { queryString } from "../../lib/paged";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { loadInvoice, SIDE, type InvoiceDetail } from "../invoices/lib/invoice";
import type { InvoiceKind } from "../invoices/lib/kind";
import { RETURNS_PATH, type InvoiceReturn, type ReturnableLine } from "./return";

interface Start {
  kind: InvoiceKind;
  draft: InvoiceReturn | null;
  invoice: InvoiceDetail;
  lines: ReturnableLine[];
}

/** Writes the return of an invoice (/returns/new?kind=sales&invoice=...) or changes its draft (/returns/:id/edit). */
export function ReturnFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id } = useParams();
  const [url] = useSearchParams();
  const places = usePlaces(session);
  const [start, setStart] = useState<Start | null>(null);
  const asked = { kind: (url.get("kind") === "purchases" ? "purchases" : "sales") as InvoiceKind, invoice: url.get("invoice") ?? "" };
  const remote = useRemote<Start | null>(
    useCallback(async () => {
      const draft = id ? await api.get<InvoiceReturn>(`${RETURNS_PATH}${id}/`) : null;
      const kind = draft?.kind ?? asked.kind;
      const invoiceId = draft?.invoice ?? asked.invoice;
      const [invoice, lines] = await Promise.all([loadInvoice(kind, invoiceId), api.get<ReturnableLine[]>(`${RETURNS_PATH}returnable/` + queryString({ kind, invoice: invoiceId }))]);
      return { kind, draft, invoice, lines };
    }, [id, asked.kind, asked.invoice]),
    null
  );
  useEffect(() => {
    if (remote.data) setStart((s) => s ?? remote.data);
  }, [remote.data]);
  const kind = start?.kind ?? asked.kind;
  if (!can(session.user, `${kind}.return.create`)) return <NoAccessPage session={session} active="returns" />;
  return (
    <PageShell session={session} active="returns" title={id ? t("doc.edit", { no: start?.draft?.number ?? "" }) : t("ret.of", { no: start?.invoice.number ?? "" })} back={start ? { to: `${SIDE[kind].nav}/${start.invoice.id}`, label: t("doc.backTo", { no: start.invoice.number }) } : undefined}>
      {remote.status === "error" || places.status === "error" ? (
        <ErrorState forbidden={remote.forbidden || places.forbidden} missing={remote.missing} retry={() => { void remote.reload(); void places.reload(); }} />
      ) : !start || places.status !== "ready" ? (
        <LoadingCard />
      ) : start.invoice.status !== "posted" || (start.draft && start.draft.status !== "draft") ? (
        <ErrorState message="doc.notDraft" />
      ) : (
        <ReturnForm session={session} start={start} places={places} />
      )}
    </PageShell>
  );
}

function ReturnForm({ session, start, places }: { session: Session; start: Start; places: ReturnType<typeof usePlaces> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const { kind, draft, invoice, lines } = start;
  const before = new Map(draft?.lines.map((l) => [l.item, inputText(l.quantity)]));
  const goods = lines.some((l) => !l.is_service);
  const form = useForm(
    {
      date: draft?.date ?? serverDay(),
      reason: draft?.reason ?? "",
      moves: goods && (draft ? draft.warehouse !== null : true),
      warehouse: draft?.warehouse ?? invoice.warehouse?.id ?? "",
      quantities: Object.fromEntries(lines.map((l) => [l.item, before.get(l.item) ?? ""])) as Record<string, string>,
      lots: Object.fromEntries(draft?.lines.map((l) => [l.item, l.lots]) ?? []) as Record<string, LotEntry[]>,
    },
    (v) => {
      const e: Errors = {};
      if (!v.date) e.date = t("srv.date");
      else if (v.date < invoice.date) e.date = t("ret.before");
      if (!v.reason.trim()) e.reason = t("srv.required");
      if (v.moves && !v.warehouse) e.warehouse = t("doc.warehouse.required");
      for (const l of lines) {
        const q = v.quantities[l.item];
        if (q && (!isDecimal(q, 8) || toCents(q) > toCents(l.left))) e["q." + l.item] = t("ret.tooMany", { n: quantityText(l.left) });
      }
      if (!lines.some((l) => { const q = v.quantities[l.item]; return isDecimal(q || "0") && toCents(q || "0") > 0n; })) e.lines = t("ret.none");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const guard = useLeaveGuard(form.dirty);
  const put = (item: string, q: string) => set({ quantities: { ...v.quantities, [item]: q } });
  const whole = () => set({ quantities: Object.fromEntries(lines.map((l) => [l.item, toCents(l.left) ? inputText(l.left) : ""])) });

  const submit = async (thenPost: boolean) => {
    let id = draft?.id ?? "";
    const ok = await form.submit(async (x) => {
      const body = {
        kind,
        invoice: invoice.id,
        date: x.date,
        reason: x.reason,
        warehouse: x.moves ? x.warehouse : null,
        lines: Object.entries(x.quantities).filter(([, q]) => q && toCents(q) > 0n).map(([item, quantity]) => ({ item, quantity, lots: x.moves ? (x.lots[item] ?? []) : [] })),
      };
      id = (draft ? await api.put<InvoiceReturn>(`${RETURNS_PATH}${id}/`, body) : await api.post<InvoiceReturn>(RETURNS_PATH, body)).id;
    });
    if (!ok) return;
    guard.allow();
    toast(t(draft ? "doc.saved" : "doc.created"));
    navigate("/returns/" + id, { replace: true, state: thenPost ? { post: true } : null });
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(false); }}>
      <div className="panel">
        <FormAlert text={form.formError ?? e.lines ?? null} />
        <div className="form-grid">
          <TextField label={t("ret.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date })} />
          <TextAreaField wide required label={t("ret.reason")} value={v.reason} error={e.reason} onChange={(reason) => set({ reason })} />
          {goods && <CheckField wide label={t(`ret.moves.${kind}`)} hint={t(`ret.moves.${kind}.hint`)} checked={v.moves} onChange={(moves) => set({ moves })} />}
          {v.moves && <SelectField label={t(kind === "sales" ? "doc.warehouse.in" : "doc.warehouse.out")} required value={v.warehouse} error={e.warehouse} placeholder={v.warehouse ? undefined : t("ui.choose")} options={places.warehouses.map((w) => ({ value: w.id, label: places.branches.length > 1 ? `${w.name} (${w.branch_name})` : w.name }))} onChange={(warehouse) => set({ warehouse })} />}
        </div>
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("ret.what")}</h2>
        <div className="lines lines--read">
          <table aria-label={t("ret.what")}>
            <thead>
              <tr>
                <th scope="col">{t("sales.dlg.c.product")}</th>
                <th scope="col" className="num-col lines__qty">{t("ret.sold." + kind)}</th>
                <th scope="col" className="num-col lines__qty">{t("ret.left")}</th>
                <th scope="col" className="lines__price">{t("ret.quantity")}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.item}>
                  <th scope="row"><bdi className="lines__name">{l.product_name}</bdi> <span className="lines__code num">{l.product_sku}</span></th>
                  <td data-label={t("ret.sold." + kind)} className="num-col"><span><span className="num">{quantityText(l.quantity)}</span> <bdi className="lines__unit">{l.unit_name}</bdi></span></td>
                  <td data-label={t("ret.left")} className="num-col"><span className="num">{quantityText(l.left)}</span></td>
                  <td data-label={t("ret.quantity")}>
                    <NumberInput className="line-qty" aria-label={t("ret.quantity.of", { name: l.product_name })} aria-invalid={e["q." + l.item] ? true : undefined} disabled={toCents(l.left) === 0n} value={v.quantities[l.item]} onChange={(q) => put(l.item, q)} />
                    {e["q." + l.item] && <p className="fld__error">{e["q." + l.item]}</p>}
                    {v.moves && isTracked(l) && isDecimal(v.quantities[l.item] || "0") && toCents(v.quantities[l.item] || "0") > 0n && <LotsField product={{ ...l, id: l.product, name: l.product_name }} move={kind === "sales" ? "IN" : "OUT"} warehouse={v.warehouse} needed={toCents(v.quantities[l.item])} lots={v.lots[l.item] ?? []} from={l.lots.length ? l.lots : undefined} onChange={(lots) => set({ lots: { ...v.lots, [l.item]: lots } })} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn btn--outline lines__add" onClick={whole}>{t("ret.whole")}</button>
        </div>
        <p className="fld__hint">{t("ret.value.hint")}</p>
      </div>
      <div className="action-bar">
        <Submit label={t("doc.saveDraft")} busy={form.busy} />
        {can(session.user, `${kind}.return.post`) && <button type="button" className="btn btn--outline" aria-disabled={form.busy || undefined} onClick={() => !form.busy && void submit(true)}>{t("doc.savePost")}</button>}
        <button type="button" className="btn btn--plain" onClick={() => navigate(draft ? "/returns/" + draft.id : `${SIDE[kind].nav}/${invoice.id}`)}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}
