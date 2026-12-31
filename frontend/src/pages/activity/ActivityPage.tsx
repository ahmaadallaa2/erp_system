import { useCallback, useEffect, useRef, useState } from "react";
import { Select } from "../../components/Select";
import { DateRange, NO_RANGE } from "../../components/ui/DateRange";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { dayText } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { NoResultsCard, StateCard } from "../invoices/components/InvoiceStates";
import { AlertIcon } from "../invoices/components/icons";
import { Steps, type Activity, type Step } from "./steps";

const KINDS = [
  "sales_invoice", "purchase_invoice", "return", "order", "payment", "expense", "journal_entry", "stock_transaction", "stock_count", "transfer_request",
  "partner", "sales_rep", "sales_target", "price_level", "product_price", "customer_price", "product", "product_unit", "product_attribute", "partner_category", "cost_center", "delivery_place", "category", "warehouse", "account", "owner", "owner_movement", "distribution", "employee", "salary", "advance", "payroll", "user", "branch", "company", "fiscal_year", "numbering",
];
const ACTIONS = ["create", "update", "delete"];
const NONE: Activity = { rows: [], next: null, people: [] };

/** Who changed what in the company, newest first (ADR-0017). It is only read: nothing here can be changed or deleted. */
export function ActivityPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [asked, setAsked] = useState({ user: "", kind: "", action: "" });
  const [range, setRange] = useState(NO_RANGE);
  const query = new URLSearchParams(Object.entries({ ...asked, date_from: range.from, date_to: range.to }).filter(([, v]) => v)).toString();
  const { status, data, forbidden, updating, reload } = useRemote<Activity>(useCallback(() => api.get<Activity>("/activity/?" + query), [query]), NONE, true);
  /** The parts read after the first. They belong to it: a new first part starts again. */
  const [more, setMore] = useState<{ rows: Step[]; next: number | null } | null>(null);
  const [reading, setReading] = useState(false);
  const first = useRef(data);
  first.current = data;
  useEffect(() => setMore(null), [data]);

  const rows = [...data.rows, ...(more?.rows ?? [])];
  const next = more ? more.next : data.next;
  const readOn = async () => {
    const mine = data;
    setReading(true);
    try {
      const part = await api.get<Activity>(`/activity/?${query}&before=${next}`);
      if (first.current !== mine) return;
      setMore((m) => ({ rows: [...(m?.rows ?? []), ...part.rows], next: part.next }));
    } catch (e) {
      toast(errorText(t, e), "error");
    } finally {
      setReading(false);
    }
  };

  const days: { day: string; rows: Step[] }[] = [];
  for (const row of rows) {
    const day = dayText(row.at, lang);
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1)!.rows.push(row);
  }
  const clear = () => { setAsked({ user: "", kind: "", action: "" }); setRange(NO_RANGE); };
  const all = { value: "", label: t("sales.all") };

  return (
    <PageShell session={session} active="activity" title={t("nav.activity")}>
      <p className="sales-intro__sub">{t("act.sub")}</p>
      <div className="sales-filters">
        <Select value={asked.user} label={t("act.who") + ":"} options={[all, ...data.people.map((p) => ({ value: p.id, label: p.name }))]} onChange={(user) => setAsked((a) => ({ ...a, user }))} />
        <Select value={asked.kind} label={t("act.what") + ":"} options={[all, ...KINDS.map((k) => ({ value: k, label: t("act.k." + k) }))]} onChange={(kind) => setAsked((a) => ({ ...a, kind }))} />
        <Select value={asked.action} label={t("act.action") + ":"} options={[all, ...ACTIONS.map((a) => ({ value: a, label: t("act.do." + a) }))]} onChange={(action) => setAsked((a) => ({ ...a, action }))} />
        <DateRange value={range} onChange={setRange} />
      </div>
      {status === "loading" ? (
        <LoadingCard />
      ) : status === "error" ? (
        <ErrorState forbidden={forbidden} retry={reload} />
      ) : rows.length === 0 ? (
        query ? <NoResultsCard onClear={clear} /> : <StateCard icon={<AlertIcon />} title={t("act.empty.title")} body={t("act.empty.body")} action={null} />
      ) : (
        <div className="activity" aria-busy={updating}>
          {days.map(({ day, rows: of }) => (
            <section key={day} aria-label={day}>
              <h2 className="activity__day">{day}</h2>
              <Steps rows={of} user={session.user} onPerson={(user) => setAsked((a) => ({ ...a, user }))} />
            </section>
          ))}
          {next !== null ? (
            <button type="button" className="btn btn--outline activity__more" aria-disabled={reading} onClick={() => !reading && void readOn()}>{t(reading ? "ui.loading" : "act.more")}</button>
          ) : (
            <p className="activity__end">{t("act.end")}</p>
          )}
        </div>
      )}
    </PageShell>
  );
}
