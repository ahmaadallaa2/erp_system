import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { LineEditor } from "../../components/documents/LineEditor";
import { checkLines, emptyLine, withLots } from "../../components/documents/lines";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { useStock } from "../../components/documents/useStock";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Submit } from "../../components/ui/Dialog";
import { FormAlert, SelectField, TextAreaField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can, seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { refList, type Warehouse } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { TRANSFERS, TRANSFERS_PATH, type TransferRequest } from "./transfer";

/** Asks for stock from another warehouse. Unlike a stock document it may reach into another branch, because its keeper decides. */
export function TransferFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { status, data, forbidden, reload } = useRemote<Warehouse[]>(useCallback(async () => (await refList("warehouses")).filter((w) => w.is_active), []), []);
  if (!can(session.user, "inventory.transfer_request.create")) return <NoAccessPage session={session} active="transfers" />;
  return (
    <PageShell session={session} active="transfers" title={t("trq.new")} back={{ to: TRANSFERS, label: t("nav.transfers") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} retry={reload} /> : status === "loading" ? <LoadingCard /> : data.length < 2 ? <ErrorState message="trq.oneWarehouse" /> : <TransferForm session={session} warehouses={data} />}
    </PageShell>
  );
}

function TransferForm({ session, warehouses }: { session: Session; warehouses: Warehouse[] }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const mine = (w: Warehouse | undefined) => w !== undefined && (seesWholeCompany(session) || w.branch === session.user?.branch_id);
  const [initial] = useState(() => {
    const own = warehouses.filter((w) => w.branch === session.user?.branch_id);
    return { source_warehouse: "", destination_warehouse: own.length === 1 ? own[0].id : "", notes: "", lines: [emptyLine()] };
  });
  const form = useForm(initial, (v) => {
    const e: Errors = checkLines(t, v.lines, "none");
    if (!v.source_warehouse) e.source_warehouse = t("doc.warehouse.required");
    if (!v.destination_warehouse) e.destination_warehouse = t("doc.warehouse.required");
    else if (v.destination_warehouse === v.source_warehouse) e.destination_warehouse = t("srv.sameWarehouse");
    const seen = new Set<string>();
    for (const l of v.lines) {
      if (l.product && seen.has(l.product.id)) e[`lines.${l.key}.product`] = t("dec.product.twice");
      if (l.product) seen.add(l.product.id);
    }
    return e;
  });
  const { values: v, set, errors: e } = form;
  const guard = useLeaveGuard(form.dirty);
  const source = warehouses.find((w) => w.id === v.source_warehouse);
  // Balances of another branch are not for this user: then the page does not say what is there.
  const stock = useStock(session, mine(source) ? v.source_warehouse : "");
  const decides = source !== undefined && (source.keeper === session.user?.id || (can(session.user, "inventory.transfer_request.decide") && mine(source)));
  const options = warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.branch_name})` }));

  const submit = async () => {
    let id = "";
    const ok = await form.submit(async (x) => {
      const lines = x.lines.filter((l) => l.product).map((l) => ({ product: l.product?.id, quantity: l.quantity, ...withLots(l) }));
      const saved = await api.post<TransferRequest>(TRANSFERS_PATH, { source_warehouse: x.source_warehouse, destination_warehouse: x.destination_warehouse, notes: x.notes, lines });
      toast(t(saved.status === "approved" ? "trq.done" : "trq.sent", { no: saved.number }));
      id = saved.id;
    });
    if (!ok) return;
    guard.allow();
    navigate(`${TRANSFERS}/${id}`, { replace: true });
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(); }}>
      <div className="panel">
        <FormAlert text={form.formError} />
        <div className="form-grid">
          <SelectField label={t("stx.source.TRANSFER")} required value={v.source_warehouse} error={e.source_warehouse} placeholder={v.source_warehouse ? undefined : t("ui.choose")} options={options} onChange={(source_warehouse) => set({ source_warehouse })} />
          <SelectField label={t("stx.destination")} required value={v.destination_warehouse} error={e.destination_warehouse} placeholder={v.destination_warehouse ? undefined : t("ui.choose")} options={options.filter((o) => o.value !== v.source_warehouse)} onChange={(destination_warehouse) => set({ destination_warehouse })} />
        </div>
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <LineEditor session={session} lines={v.lines} errors={e} stockedOnly available={stock} moves={decides ? { move: "TRANSFER", warehouse: v.source_warehouse } : undefined} onChange={(lines) => set({ lines })} />
        {e.lines && <p className="fld__error">{e.lines}</p>}
        <div className="doc-foot"><div className="doc-foot__notes"><TextAreaField label={t("ui.notes")} rows={3} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} /></div></div>
      </div>
      {source && <p className="note">{t(decides ? "trq.atOnce" : "trq.goesTo")}</p>}
      <div className="action-bar">
        <Submit label={t(decides ? "trq.move" : "trq.send")} busy={form.busy} />
        <button type="button" className="btn btn--plain" onClick={() => navigate(TRANSFERS)}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}
