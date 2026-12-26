import "./decisions.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ProductPicker } from "../../components/documents/pickers";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { usePlaces } from "../../components/documents/usePlaces";
import { Submit } from "../../components/ui/Dialog";
import { FormAlert, NumberField, NumberInput, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { TrashIcon } from "../../components/ui/RowActions";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { isDecimal } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { PlusIcon } from "../invoices/components/icons";
import { decisions, isUnavailable } from "./api";
import { NotAvailable } from "./components/parts";

interface Row {
  key: number;
  product: { id: string; name: string } | null;
  lead: string;
  minimum: string;
}
const MAX_ROWS = 50;
const LIST = "/decisions";

/** Step 1: the budget, the warehouse, the period and the products to consider. */
export function DecisionFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const places = usePlaces(session);
  // Asked first, so nobody fills in a form that cannot be saved.
  const service = useRemote<"on" | "off" | null>(
    useCallback(async () => {
      if (import.meta.env.DEV && new URLSearchParams(window.location.search).get("preview") === "form") return "on";
      try {
        await decisions.probe();
        return "on";
      } catch (e) {
        if (isUnavailable(e)) return "off";
        throw e;
      }
    }, []),
    null
  );
  return (
    <PageShell session={session} active="decisions" title={t("dec.new")} back={{ to: LIST, label: t("nav.decisions") }}>
      {service.data === "off" ? (
        <NotAvailable retry={() => void service.reload()} />
      ) : service.status === "error" || places.status === "error" ? (
        <ErrorState forbidden={service.forbidden || places.forbidden} retry={() => { void service.reload(); void places.reload(); }} />
      ) : service.status !== "ready" || places.status !== "ready" ? (
        <LoadingCard />
      ) : places.warehouses.length === 0 ? (
        <ErrorState message="dec.noWarehouse" />
      ) : (
        <Inputs session={session} places={places} />
      )}
    </PageShell>
  );
}

function Inputs({ session, places }: { session: Session; places: ReturnType<typeof usePlaces> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const nextKey = useRef(1);
  const table = useRef<HTMLDivElement>(null);
  const focusRow = useRef<number | null>(null);
  const [start] = useState(() => ({ budget: "", warehouse: places.defaultWarehouse(places.defaultBranch), start_date: serverDay(), end_date: "", lines: [{ key: 0, product: null, lead: "", minimum: "" }] as Row[] }));
  const form = useForm(start, (v) => {
    const e: Errors = {};
    if (!isDecimal(v.budget) || !/[1-9]/.test(v.budget)) e.budget = t("dec.budget.required");
    if (!v.warehouse) e.warehouse = t("doc.warehouse.required");
    if (!v.start_date) e.start_date = t("srv.date");
    if (!v.end_date) e.end_date = t("srv.date");
    else if (v.end_date < v.start_date) e.end_date = t("dec.end.before");
    const seen = new Set<string>();
    for (const l of v.lines) {
      const at = `lines.${l.key}.`;
      if (!l.product) e[at + "product"] = t("doc.product.required");
      else if (seen.has(l.product.id)) e[at + "product"] = t("dec.product.twice");
      else seen.add(l.product.id);
      if (!/^\d{1,3}$/.test(l.lead)) e[at + "lead"] = t("dec.lead.required");
      if (l.minimum && !isDecimal(l.minimum)) e[at + "minimum"] = t("dec.minimum.wrong");
    }
    return e;
  });
  const { values: v, set, errors: e } = form;
  const guard = useLeaveGuard(form.dirty);
  const branch = new Map(places.branches.map((b) => [b.id, b.name]));

  useEffect(() => {
    if (focusRow.current === null) return;
    table.current?.querySelector<HTMLElement>(`[data-row="${focusRow.current}"] input`)?.focus();
    focusRow.current = null;
  }, [v.lines]);

  const change = (key: number, part: Partial<Row>) => set({ lines: v.lines.map((l) => (l.key === key ? { ...l, ...part } : l)) });
  const add = () => {
    focusRow.current = nextKey.current;
    set({ lines: [...v.lines, { key: nextKey.current++, product: null, lead: "", minimum: "" }] });
  };
  const remove = (key: number) => {
    const rest = v.lines.filter((l) => l.key !== key);
    focusRow.current = rest[0].key;
    set({ lines: rest });
  };

  const submit = async () => {
    let id = "";
    let off = false;
    const ok = await form.submit(async (x) => {
      try {
        const saved = await decisions.create({ warehouse: x.warehouse, budget: x.budget, start_date: x.start_date, end_date: x.end_date, lines: x.lines.map((l) => ({ product: l.product?.id ?? "", lead_time_days: Number(l.lead), minimum_order: l.minimum || null })) });
        id = saved.id;
      } catch (err) {
        off = isUnavailable(err);
        throw err;
      }
    });
    if (off) form.setFormError(t("dec.off.title"));
    if (!ok) return;
    guard.allow();
    navigate(`${LIST}/${id}`, { replace: true });
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(); }}>
      <div className="panel">
        <h2 className="panel__title">{t("dec.in.title")}</h2>
        <FormAlert text={form.formError ?? e.lines ?? null} />
        <div className="form-grid">
          <NumberField label={t("dec.c.budget")} required suffix={currencyLabel(t)} value={v.budget} error={e.budget} onChange={(budget) => set({ budget })} />
          <SelectField label={t("dec.c.warehouse")} required value={v.warehouse} error={e.warehouse} placeholder={v.warehouse ? undefined : t("ui.choose")} options={places.warehouses.map((w) => ({ value: w.id, label: places.branches.length > 1 ? `${w.name} (${branch.get(w.branch) ?? ""})` : w.name }))} onChange={(warehouse) => set({ warehouse })} />
          <TextField label={t("dec.start")} type="date" required value={v.start_date} error={e.start_date} onChange={(start_date) => set({ start_date })} />
          <TextField label={t("dec.end")} type="date" required value={v.end_date} error={e.end_date} hint={t("dec.end.hint")} onChange={(end_date) => set({ end_date })} />
        </div>
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("dec.in.products")}</h2>
        <p className="fld__hint">{t("dec.in.productsHint")}</p>
        <div className="lines" ref={table}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t("dec.c.product")}</th>
                <th scope="col" className="dec-w-m">{t("dec.c.lead")}</th>
                <th scope="col" className="dec-w-m">{t("dec.c.minimum")}</th>
                <th scope="col" className="lines__del"><span className="sr-only">{t("sales.c.actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {v.lines.map((l, i) => {
                const err = (f: string) => e[`lines.${l.key}.${f}`];
                const message = (f: string) => err(f) && <p className="fld__error" id={`l-${l.key}-${f}`}>{err(f)}</p>;
                const a11y = (f: string) => ({ "aria-invalid": err(f) ? (true as const) : undefined, "aria-describedby": err(f) ? `l-${l.key}-${f}` : undefined });
                return (
                  <tr key={l.key} data-row={l.key}>
                    <td className="lines__product" data-label={t("dec.c.product")}>
                      <ProductPicker session={session} stockedOnly value={l.product?.name ?? ""} label={t("doc.line.product", { n: i + 1 })} invalid={Boolean(err("product"))} onPick={(p) => change(l.key, { product: { id: p.id, name: p.name } })} />
                      {message("product")}
                    </td>
                    <td data-label={t("dec.c.lead")}><NumberInput value={l.lead} aria-label={t("dec.lead.of", { n: i + 1 })} {...a11y("lead")} onChange={(lead) => change(l.key, { lead })} />{message("lead")}</td>
                    <td data-label={t("dec.c.minimum")}><NumberInput value={l.minimum} aria-label={t("dec.minimum.of", { n: i + 1 })} {...a11y("minimum")} onChange={(minimum) => change(l.key, { minimum })} />{message("minimum")}</td>
                    <td className="lines__del">{v.lines.length > 1 && <button type="button" className="icon-btn icon-btn--danger" aria-label={t("doc.line.remove", { n: i + 1 })} onClick={() => remove(l.key)}><TrashIcon /></button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {v.lines.length < MAX_ROWS && <button type="button" className="btn btn--outline btn--new lines__add" onClick={add}><PlusIcon />{t("dec.product.add")}</button>}
      </div>
      <div className="action-bar">
        <Submit label={t("dec.in.save")} busy={form.busy} />
        <button type="button" className="btn btn--plain" onClick={() => navigate(LIST)}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}
