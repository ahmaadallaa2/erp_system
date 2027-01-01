import { useCallback, useRef } from "react";
import { Link } from "react-router";
import { CheckField, NumberField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { usePriceLevels } from "../../components/documents/prices";
import { useReps } from "../../components/documents/RepField";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { inSaudi, useSession, type Session } from "../../lib/session";
import { useVat } from "../../lib/vat";
import { refList, type Named } from "../../lib/refData";
import { useRemote } from "../../lib/useRemote";
import { PlaceRows, checkPlaces, placeRows, savePlaces, type PlaceRow } from "./PlaceRows";
import { PARTNER_TYPES, type Partner, type PartnerType, type Place } from "./partner";

interface Props {
  /** The partner to change or to look at; null for a new one. */
  partner: Partner | null;
  /** Type and name of a new partner. */
  start?: { partner_type?: PartnerType; name?: string };
  readOnly?: boolean;
  onSaved: (partner: Partner) => void;
  onClose: () => void;
}

export function PartnerDialog({ partner, start, readOnly, onSaved, onClose }: Props) {
  const { t } = useI18n();
  const toast = useToast();
  const cur = currencyLabel(t);
  const session = useSession();
  const user = session?.user;
  const reps = useReps(session as Session);
  const levels = usePriceLevels(session as Session);
  // A price level changes what everything costs them, so it needs the right to change prices.
  const setsLevel = levels.length > 0 && can(user, "sales.price.edit");
  const vat = useVat();
  const canSetLimit = can(user, "partners.credit.edit");
  const categories = useRemote<Named[]>(useCallback(() => refList("partnerCategories"), []), []).data;
  const places = useRemote<Place[] | null>(useCallback(() => (partner ? api.get<Place[]>(`/partners/places/?partner=${partner.id}`) : Promise.resolve([])), [partner]), null).data;
  // A new customer that was saved while a place of theirs was refused: the next try changes them, and does not add them again.
  const made = useRef(partner);
  const knownPlaces = useRef<Map<string, Place> | null>(null);
  const initial = {
    name: partner?.name ?? start?.name ?? "",
    partner_type: partner?.partner_type ?? start?.partner_type ?? "customer",
    phone: partner?.phone ?? "",
    mobile: partner?.mobile ?? "",
    email: partner?.email ?? "",
    website: partner?.website ?? "",
    city: partner?.city ?? "",
    street: partner?.street ?? "",
    building_number: partner?.building_number ?? "",
    district: partner?.district ?? "",
    postal_code: partner?.postal_code ?? "",
    address: partner?.address ?? "",
    tax_number: partner?.tax_number ?? "",
    commercial_record: partner?.commercial_record ?? "",
    credit_limit: inputText(partner?.credit_limit ?? "0"),
    payment_days: partner?.payment_days?.toString() ?? "",
    initial_balance: inputText(partner?.initial_balance ?? "0"),
    sales_rep: partner?.sales_rep ?? "",
    price_level: partner?.price_level ?? "",
    category: partner?.category ?? "",
    sales_stopped: partner?.sales_stopped ?? false,
    sales_stopped_reason: partner?.sales_stopped_reason ?? "",
    /** Null until they are read. */
    places: null as PlaceRow[] | null,
    notes: partner?.notes ?? "",
    is_active: partner?.is_active ?? true,
  };
  const repChoices = reps.filter((r) => r.is_active || r.id === partner?.sales_rep).map((r) => ({ value: r.id, label: r.name }));
  // A rep of another branch is not on the list of this user, and is still the one of the customer.
  if (partner?.sales_rep && !repChoices.some((r) => r.value === partner.sales_rep)) repChoices.push({ value: partner.sales_rep, label: partner.sales_rep_name ?? "" });
  const form = useForm(initial, (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    Object.assign(e, checkPlaces(t, v.places ?? []));
    if (!isDecimal(v.credit_limit || "0")) e.credit_limit = t("srv.number");
    if (v.payment_days && !/^\d{1,3}$/.test(v.payment_days)) e.payment_days = t("credit.days.wrong");
    if (v.building_number && !/^\d{4}$/.test(v.building_number)) e.building_number = t("zatca.digits", { n: 4 });
    if (v.postal_code && !/^\d{5}$/.test(v.postal_code)) e.postal_code = t("zatca.digits", { n: 5 });
    if (!isDecimal((v.initial_balance || "0").replace(/^-/, ""))) e.initial_balance = t("srv.number");
    return e;
  });
  const { values: v, set, errors: e } = form;

  const save = async (values: typeof initial) => {
    const { sales_rep, price_level, places: rows, sales_stopped, sales_stopped_reason, ...fields } = values;
    const customer = values.partner_type !== "supplier";
    const stop = canSetLimit ? { sales_stopped: customer && sales_stopped, sales_stopped_reason: customer && sales_stopped ? sales_stopped_reason.trim() : "" } : {};
    const level = setsLevel ? { price_level: values.partner_type === "supplier" ? null : price_level || null } : {};
    const body = { ...fields, ...level, ...stop, category: values.category || null, ...(repChoices.length ? { sales_rep: values.partner_type === "supplier" ? null : sales_rep || null } : {}), name: values.name.trim(), credit_limit: values.credit_limit || "0", payment_days: values.payment_days ? Number(values.payment_days) : null, initial_balance: values.initial_balance || "0" };
    const saved = made.current ? await api.patch<Partner>(`/partners/partners/${made.current.id}/`, body) : await api.post<Partner>("/partners/partners/", body);
    made.current = saved;
    if (customer && rows) await savePlaces(saved.id, rows, (knownPlaces.current ??= new Map((places ?? []).map((p) => [p.id, p]))));
    toast(t(partner ? "ui.saved" : "ui.created", { name: saved.name }));
    onSaved(saved);
  };

  return (
    <RecordDialog title={partner ? partner.name : t(v.partner_type === "supplier" ? "partners.new.supplier" : v.partner_type === "both" ? "partners.new" : "partners.new.customer")} form={form} onSave={save} onClose={onClose} readOnly={readOnly} size="lg">
      {partner && (
        <dl className="facts fld--wide">
          <div><dt>{t("ui.code")}</dt><dd><span className="num">{partner.code}</span></dd></div>
          <div><dt>{t("partners.balance")}</dt><dd><span className="num">{decimalText(partner.current_balance)}</span> {cur}</dd></div>
          {partner.partner_type !== "supplier" && can(user, "sales.invoice.view") && <div><dt>{t("bought.title")}</dt><dd><Link className="ref-link" to={`/partners/${partner.id}/bought`}>{t("bought.open")}</Link></dd></div>}
          {can(user, "partners.statement.view") && <div><dt>{t("st.title")}</dt><dd><Link className="ref-link" to={`/partners/${partner.id}/statement`}>{t("st.open")}</Link></dd></div>}
        </dl>
      )}
      <TextField label={t("ui.name")} required maxLength={150} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <SelectField label={t("partners.type")} required value={v.partner_type} error={e.partner_type} options={PARTNER_TYPES.map((x) => ({ value: x, label: t("partners.t." + x) }))} onChange={(x) => set({ partner_type: x as PartnerType })} />
      <TextField label={t("ui.phone")} type="tel" maxLength={20} value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
      <TextField label={t("partners.mobile")} type="tel" maxLength={20} value={v.mobile} error={e.mobile} onChange={(mobile) => set({ mobile })} />
      <TextField label={t("ui.email")} type="email" value={v.email} error={e.email} onChange={(email) => set({ email })} />
      <TextField label={t("ui.website")} type="url" value={v.website} error={e.website} onChange={(website) => set({ website })} />
      <TextField label={t("partners.tax")} maxLength={50} value={v.tax_number} error={e.tax_number} onChange={(tax_number) => set({ tax_number })} />
      <TextField label={t("partners.cr")} maxLength={50} value={v.commercial_record} error={e.commercial_record} onChange={(commercial_record) => set({ commercial_record })} />
      <TextField label={t("partners.city")} maxLength={50} value={v.city} error={e.city} onChange={(city) => set({ city })} />
      <TextField label={t("ui.address")} value={v.address} error={e.address} onChange={(address) => set({ address })} />
      {vat.registered && inSaudi() && (
        <>
          <TextField label={t("zatca.f.street")} maxLength={127} value={v.street} error={e.street} hint={t("zatca.address.hint")} onChange={(street) => set({ street })} />
          <TextField label={t("zatca.f.building_number")} maxLength={4} value={v.building_number} error={e.building_number} onChange={(building_number) => set({ building_number })} />
          <TextField label={t("zatca.f.district")} maxLength={127} value={v.district} error={e.district} onChange={(district) => set({ district })} />
          <TextField label={t("zatca.f.postal_code")} maxLength={5} value={v.postal_code} error={e.postal_code} onChange={(postal_code) => set({ postal_code })} />
        </>
      )}
      {repChoices.length > 0 && v.partner_type !== "supplier" && (
        <SelectField label={t("rep.one")} value={v.sales_rep} error={e.sales_rep} hint={t("rep.usual.hint")} placeholder={t("rep.none")} options={repChoices} onChange={(sales_rep) => set({ sales_rep })} />
      )}
      {setsLevel && v.partner_type !== "supplier" && (
        <SelectField label={t("price.level")} value={v.price_level} error={e.price_level} hint={t("price.level.hint")} placeholder={t("price.level.none")} options={levels.filter((l) => l.is_active || l.id === partner?.price_level).map((l) => ({ value: l.id, label: l.name }))} onChange={(price_level) => set({ price_level })} />
      )}
      {categories.length > 0 && <SelectField label={t("products.category")} value={v.category} error={e.category} placeholder={t("products.category.none")} options={categories.filter((c) => c.is_active || c.id === partner?.category).map((c) => ({ value: c.id, label: c.name }))} onChange={(category) => set({ category })} />}
      <NumberField label={t("partners.limit")} suffix={cur} value={v.credit_limit} error={e.credit_limit} hint={t(canSetLimit ? "partners.limit.hint" : "credit.limit.who")} disabled={!canSetLimit} onChange={(credit_limit) => set({ credit_limit })} />
      <TextField label={t("credit.days")} maxLength={3} value={v.payment_days} error={e.payment_days} hint={t("credit.days.hint")} onChange={(payment_days) => set({ payment_days })} />
      <NumberField label={t("partners.opening")} suffix={cur} value={v.initial_balance} error={e.initial_balance} hint={t("partners.opening.hint")} onChange={(initial_balance) => set({ initial_balance })} />
      <TextAreaField wide label={t("ui.notes")} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} />
      {v.partner_type !== "supplier" && (canSetLimit || v.sales_stopped) && <CheckField wide label={t("stop.label")} hint={t("stop.hint")} checked={v.sales_stopped} disabled={!canSetLimit} onChange={(sales_stopped) => set({ sales_stopped })} />}
      {v.partner_type !== "supplier" && v.sales_stopped && <TextField wide label={t("stop.reason")} maxLength={200} value={v.sales_stopped_reason} error={e.sales_stopped_reason} hint={t("stop.reason.hint")} disabled={!canSetLimit} onChange={(sales_stopped_reason) => set({ sales_stopped_reason })} />}
      {v.partner_type !== "supplier" && places && <PlaceRows rows={v.places ?? placeRows(places)} errors={e} onChange={(rows) => set({ places: rows })} />}
      <CheckField wide label={t("ui.active")} hint={t("partners.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
    </RecordDialog>
  );
}
