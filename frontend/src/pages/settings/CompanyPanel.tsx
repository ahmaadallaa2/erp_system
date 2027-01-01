import { useCallback, useEffect, useState } from "react";
import { PictureField } from "../../components/ui/pictures";
import { Submit } from "../../components/ui/Dialog";
import { CheckField, FormAlert, NumberField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { inputText, isDecimal } from "../../lib/decimal";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { ErrorState, LoadingCard } from "../../components/ui/states";

const FIELDS = ["name", "tax_number", "commercial_record", "email", "phone", "website", "address"] as const;
/** Rules a company turns on for itself. */
const RULES = ["enforce_credit_limit", "lock_prices", "post_stock_entries"] as const;
const SWITCHES = [...RULES, "vat_registered"] as const;
type Company = { logo: string | null } & Record<(typeof FIELDS)[number], string> & Record<(typeof SWITCHES)[number], boolean> & { vat_rate: string; expiry_notice_days: string };
const NONE: Company = { logo: null, name: "", tax_number: "", commercial_record: "", email: "", phone: "", website: "", address: "", enforce_credit_limit: false, post_stock_entries: false, lock_prices: false, vat_registered: false, vat_rate: "15", expiry_notice_days: "30" };

export async function loadCompany(): Promise<Company> {
  const company = await api.get<Record<string, string | boolean | null>>("/company/");
  return { logo: company.logo ?? null, ...Object.fromEntries(FIELDS.map((f) => [f, company[f] ?? ""])), ...Object.fromEntries(SWITCHES.map((r) => [r, company[r] === true])), vat_rate: inputText(String(company.vat_rate ?? "15")), expiry_notice_days: String(company.expiry_notice_days ?? 30) } as Company;
}

/** The details that print on invoices. The legal ones (name, tax number, commercial record) are for system administrators. */
export function CompanyPanel({ session }: { session: Session }) {
  const { t } = useI18n();
  const toast = useToast();
  const remote = useRemote<Company>(loadCompany, NONE);
  const canEdit = can(session.user, "core.company.edit");
  const canEditLegal = canEdit && can(session.user, "core.company.edit_legal");
  const form = useForm(NONE, (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    if (!isDecimal(v.vat_rate) || Number(v.vat_rate) > 100) e.vat_rate = t("vat.percent.wrong");
    if (!/^\d{1,3}$/.test(v.expiry_notice_days) || Number(v.expiry_notice_days) > 365) e.expiry_notice_days = t("lot.notice.wrong");
    return e;
  });
  const { values: v, set, errors: e, reset } = form;
  const [logo, setLogo] = useState<File | null | undefined>(undefined);
  const [logoError, setLogoError] = useState<string>();

  useEffect(() => {
    if (remote.status === "ready") reset(remote.data);
  }, [remote.status, remote.data, reset]);

  const save = useCallback(
    async (values: Company) => {
      const { logo: _, name, tax_number, commercial_record, ...contact } = values;
      await api.patch("/company/", canEditLegal ? { name, tax_number, commercial_record, ...contact } : contact);
      toast(t("company.saved"));
    },
    [canEditLegal, toast, t]
  );

  /** The logo is saved as soon as it is chosen: it is not a part of the form. */
  const saveLogo = async (file: File | null | undefined) => {
    setLogo(file);
    setLogoError(undefined);
    try {
      const body = new FormData();
      if (file) body.append("file", file);
      await (file ? api.put("/company/logo/", body) : api.del("/company/logo/"));
      toast(t(file ? "company.logo.saved" : "company.logo.removed"));
    } catch (e) {
      setLogo(undefined);
      setLogoError(errorText(t, e));
    }
  };

  if (remote.status === "loading") return <LoadingCard />;
  if (remote.status === "error") return <ErrorState forbidden={remote.forbidden} retry={remote.reload} />;

  return (
    <form ref={form.formRef} className="panel" noValidate onSubmit={(ev) => { ev.preventDefault(); void form.submit(save); }}>
      <FormAlert text={form.formError} />
      <h2 className="panel__title">{t("company.legal")}</h2>
      {!canEditLegal && <p className="fld__hint">{t("company.legal.hint")}</p>}
      <fieldset className="form-grid" disabled={!canEditLegal}>
        <TextField label={t("company.name")} required value={v.name} error={e.name} onChange={(name) => set({ name })} />
        <TextField label={t("partners.tax")} value={v.tax_number} error={e.tax_number} onChange={(tax_number) => set({ tax_number })} />
        <TextField label={t("partners.cr")} value={v.commercial_record} error={e.commercial_record} onChange={(commercial_record) => set({ commercial_record })} />
      </fieldset>
      <h2 className="panel__title">{t("company.logo")}</h2>
      <PictureField label={t("company.logo")} hint={t("company.logo.hint")} path={v.logo} value={logo} error={logoError} disabled={!canEdit} onChange={(file) => void saveLogo(file)} />
      <h2 className="panel__title">{t("company.contact")}</h2>
      <fieldset className="form-grid" disabled={!canEdit}>
        <TextField label={t("ui.phone")} type="tel" maxLength={50} value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
        <TextField label={t("ui.email")} type="email" value={v.email} error={e.email} onChange={(email) => set({ email })} />
        <TextField label={t("ui.website")} type="url" value={v.website} error={e.website} onChange={(website) => set({ website })} />
        <TextAreaField wide label={t("ui.address")} value={v.address} error={e.address} onChange={(address) => set({ address })} />
      </fieldset>
      <h2 className="panel__title">{t("vat.tax")}</h2>
      <fieldset className="form-grid" disabled={!canEdit}>
        <CheckField wide label={t("vat.registered")} hint={t("vat.registered.hint")} checked={v.vat_registered} onChange={(vat_registered) => set({ vat_registered })} />
        {v.vat_registered && <NumberField label={t("vat.rate")} required suffix="%" value={v.vat_rate} error={e.vat_rate} onChange={(vat_rate) => set({ vat_rate })} />}
      </fieldset>
      {v.vat_registered && !v.tax_number && <p className="alert" role="status">{t("vat.noNumber")}</p>}
      <h2 className="panel__title">{t("company.rules")}</h2>
      <fieldset className="form-grid" disabled={!canEdit}>
        {RULES.map((rule) => <CheckField key={rule} wide label={t("rule." + rule)} hint={t(`rule.${rule}.hint`)} checked={v[rule]} onChange={(on) => set({ [rule]: on } as Partial<Company>)} />)}
        <TextField label={t("lot.notice")} maxLength={3} value={v.expiry_notice_days} error={e.expiry_notice_days} hint={t("lot.notice.hint")} onChange={(expiry_notice_days) => set({ expiry_notice_days })} />
      </fieldset>
      {canEdit && <div className="actions actions--panel"><Submit label={t("ui.save")} busy={form.busy} disabled={!form.dirty} /></div>}
    </form>
  );
}
