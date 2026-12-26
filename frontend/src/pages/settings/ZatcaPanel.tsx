import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { ConfirmDialog, Submit } from "../../components/ui/Dialog";
import { FormAlert, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { dayText } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import { useRemote } from "../../lib/useRemote";
import { ADDRESS, ENVIRONMENTS, type Unit } from "../zatca/zatca";

const UNIT = "/zatca/unit/";
const FIELDS = ["environment", "branch_name", "industry", ...ADDRESS] as const;
type Values = Pick<Unit, (typeof FIELDS)[number]>;
const pick = (unit: Unit) => Object.fromEntries(FIELDS.map((f) => [f, unit[f]])) as unknown as Values;
const NONE = pick({ environment: "simulation", branch_name: "", industry: "", street: "", building_number: "", district: "", city: "", postal_code: "" } as unknown as Unit);

/** Links the company to ZATCA: its details, the one-time code, and where it stands. */
export function ZatcaPanel() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const remote = useRemote<Unit | null>(useCallback(() => api.get<Unit>(UNIT), []), null, true);
  const [open, setOpen] = useState<"link" | "unlink" | null>(null);
  const form = useForm<Values>(NONE, (v) => {
    const e: Errors = {};
    for (const f of FIELDS) if (!v[f].trim()) e[f] = t("srv.required");
    if (v.building_number && !/^\d{4}$/.test(v.building_number)) e.building_number = t("zatca.digits", { n: 4 });
    if (v.postal_code && !/^\d{5}$/.test(v.postal_code)) e.postal_code = t("zatca.digits", { n: 5 });
    return e;
  });
  const { values: v, set, errors: e, reset } = form;
  const unit = remote.data;
  useEffect(() => {
    if (unit) reset(pick(unit));
  }, [unit, reset]);
  if (remote.status === "error") return <ErrorState forbidden={remote.forbidden} retry={remote.reload} />;
  if (!unit) return <LoadingCard />;
  const linked = unit.linked_at !== null;
  const save = async (values: Values) => {
    await api.patch(UNIT, values);
    toast(t("company.saved"));
    await remote.reload();
  };
  const field = (name: (typeof ADDRESS)[number] | "branch_name" | "industry", maxLength: number) => <TextField label={t("zatca.f." + name)} required maxLength={maxLength} value={v[name]} error={e[name]} onChange={(x) => set({ [name]: x } as Partial<Values>)} />;

  return (
    <>
      <div className="panel">
        <h2 className="panel__title">{t(linked ? "zatca.linked" : "zatca.notLinked")}</h2>
        <p className="fld__hint">{t(linked ? "zatca.linked.hint" : "zatca.notLinked.hint")}</p>
        {linked && (
          <dl className="detail">
            <div><dt>{t("zatca.since")}</dt><dd>{dayText(unit.linked_at ?? "", lang)}</dd></div>
            {unit.certificate_expires && <div><dt>{t("zatca.expires")}</dt><dd>{dayText(unit.certificate_expires, lang)}</dd></div>}
            <div><dt>{t("zatca.count")}</dt><dd><span className="num">{unit.counter}</span></dd></div>
            <div><dt>{t("zatca.s.waiting")}</dt><dd><Link className="ref-link" to="/e-invoices?tab=waiting"><span className="num">{unit.waiting}</span></Link></dd></div>
            <div><dt>{t("zatca.s.rejected")}</dt><dd><Link className="ref-link" to="/e-invoices?tab=rejected"><span className="num">{unit.rejected}</span></Link></dd></div>
          </dl>
        )}
        {!linked && unit.missing.length > 0 && <p className="note">{t("zatca.missing")} {unit.missing.map((m) => t("zatca.f." + m)).join(lang === "ar" ? "، " : ", ")}.</p>}
        <div className="actions actions--panel">
          {linked ? (
            <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("unlink")}>{t("zatca.unlink")}</button>
          ) : (
            <Submit label={t("zatca.link")} busy={false} disabled={unit.missing.length > 0 || form.dirty} onClick={() => setOpen("link")} />
          )}
        </div>
      </div>
      <form ref={form.formRef} className="panel" noValidate onSubmit={(ev) => { ev.preventDefault(); void form.submit(save); }}>
        <h2 className="panel__title">{t("zatca.details")}</h2>
        <FormAlert text={form.formError} />
        <div className="form-grid">
          <SelectField label={t("zatca.environment")} required disabled={linked} value={v.environment} error={e.environment} hint={t("zatca.env.hint")} options={ENVIRONMENTS.map((x) => ({ value: x, label: t("zatca.env." + x) }))} onChange={(x) => set({ environment: x as Values["environment"] })} />
          {field("branch_name", 100)}
          {field("industry", 100)}
          {field("street", 127)}
          {field("building_number", 4)}
          {field("district", 127)}
          {field("city", 127)}
          {field("postal_code", 5)}
        </div>
        <div className="actions actions--panel"><Submit label={t("ui.save")} busy={form.busy} disabled={!form.dirty} /></div>
      </form>
      {open === "link" && <LinkDialog environment={t("zatca.env." + unit.environment)} onLinked={() => void remote.reload()} onClose={() => setOpen(null)} />}
      {open === "unlink" && (
        <ConfirmDialog
          title={t("zatca.unlink.title")}
          body={<p>{t("zatca.unlink.body")}</p>}
          confirmLabel={t("zatca.unlink")}
          danger
          errorOf={(x) => errorText(t, x)}
          onConfirm={async () => {
            await api.del(UNIT + "link/");
            toast(t("zatca.unlinked"));
            await remote.reload();
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function LinkDialog({ environment, onLinked, onClose }: { environment: string; onLinked: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ otp: "" }, (v) => (/^\d{6}$/.test(v.otp) ? ({} as Errors) : { otp: t("zatca.digits", { n: 6 }) }));
  return (
    <RecordDialog
      title={t("zatca.link")}
      form={form}
      saveLabel={t("zatca.link")}
      onClose={onClose}
      onSave={async ({ otp }) => {
        await api.post(UNIT + "link/", { otp });
        toast(t("zatca.linkedNow"));
        onLinked();
      }}
    >
      <p className="fld__hint fld--wide">{t("zatca.otp.hint", { environment })}</p>
      <TextField wide label={t("zatca.otp")} required maxLength={6} value={form.values.otp} error={form.errors.otp} onChange={(otp) => form.set({ otp })} />
    </RecordDialog>
  );
}
