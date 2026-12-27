import { useCallback, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams } from "react-router";
import { usePrint } from "../../components/documents/usePrint";
import { orBlank } from "../../components/ui/badges";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { loadContext } from "../../lib/context";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { SheetLogo } from "../../components/ui/pictures";
import "../invoices/components/print.css";
import { isoDateText } from "../invoices/lib/data";
import { OwnerDialog } from "./OwnerDialog";
import "../../components/ui/stage.css";
import "./owners.css";
import { at, MOVES, newMove, OWNERS, PROFITS, type OwnerStatement } from "./owner";

type Data = OwnerStatement & { company: string };

/** Everything between the company and one owner: capital paid, profit due, money taken. It prints on A4. */
export function OwnerPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const load = useCallback(async () => {
    const [statement, context] = await Promise.all([api.get<OwnerStatement>(at(OWNERS, id) + "statement/"), loadContext()]);
    return { ...statement, company: context.company?.name ?? "" };
  }, [id]);
  const { status, data, forbidden, missing, reload } = useRemote<Data | null>(load, null, true);
  return (
    <PageShell session={session} active="owners" title={data?.owner.name ?? t("nav.owners.all")} back={{ to: OWNERS, label: t("nav.owners.all") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <Statement session={session} data={data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

const total = (data: Data, kinds: string[]): bigint => data.rows.filter((r) => kinds.includes(r.kind)).reduce((sum, r) => sum + toCents(r.amount.replace("-", "")), 0n);

function Statement({ session, data, reload }: { session: Session; data: Data; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { owner } = data;
  const cur = currencyLabel(t);
  const may = (action: string) => can(session.user, "owners." + action);
  const [open, setOpen] = useState<"edit" | "delete" | "print" | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const left = toCents(owner.agreed_capital) - toCents(data.capital);
  const money = (value: string | bigint) => <><span className="num" dir="ltr">{decimalText(value)}</span> {cur}</>;
  const facts = (
    <dl className="facts facts--page">
      <div><dt>{t("own.agreed")}</dt><dd>{money(owner.agreed_capital)}</dd></div>
      <div><dt>{t("own.capital")}</dt><dd>{money(data.capital)}</dd></div>
      {left > 0n && <div><dt>{t("own.stillToPay")}</dt><dd className="warn-text">{money(left)}</dd></div>}
      <div><dt>{t("own.entitled")}</dt><dd>{money(total(data, ["profit"]))}</dd></div>
      <div><dt>{t("own.taken")}</dt><dd>{money(total(data, ["withdrawal"]))}</dd></div>
      <div><dt>{t(toCents(data.current) < 0n ? "own.owes" : "own.owed")}</dt><dd>{money(data.current.replace("-", ""))}</dd></div>
    </dl>
  );
  const table = (
    <table aria-label={t("own.statement")}>
      <thead>
        <tr>
          <th scope="col" className="lines__price">{t("sales.c.date")}</th>
          <th scope="col">{t("st.document")}</th>
          <th scope="col" className="num-col lines__price">{t("own.in")} ({cur})</th>
          <th scope="col" className="num-col lines__price">{t("own.out")} ({cur})</th>
          <th scope="col" className="num-col lines__price">{t("own.capital")}</th>
          <th scope="col" className="num-col lines__price">{t("own.balance")}</th>
        </tr>
      </thead>
      <tbody>
        {toCents(data.opening_capital) > 0n && (
          <tr>
            <td data-label={t("sales.c.date")}>{orBlank("")}</td>
            <th scope="row">{t("own.opening")}</th>
            <td data-label={t("own.in")} className="num-col"><span className="num">{decimalText(data.opening_capital)}</span></td>
            <td data-label={t("own.out")} className="num-col">{orBlank("")}</td>
            <td data-label={t("own.capital")} className="num-col"><span className="num">{decimalText(data.opening_capital)}</span></td>
            <td data-label={t("own.balance")} className="num-col"><span className="num">0.00</span></td>
          </tr>
        )}
        {data.rows.map((r) => {
          const taken = r.amount.startsWith("-");
          return (
            <tr key={r.id}>
              <td data-label={t("sales.c.date")}>{isoDateText(r.date, lang)}</td>
              <th scope="row"><Link className="ref-link" to={`${r.kind === "profit" ? PROFITS : MOVES}/${r.id}`}><span className="num">{r.number}</span></Link> <span className="lines__code">{t("own.k." + r.kind)}</span></th>
              <td data-label={t("own.in")} className="num-col">{taken ? orBlank("") : <span className="num">{decimalText(r.amount)}</span>}</td>
              <td data-label={t("own.out")} className="num-col">{taken ? <span className="num">{decimalText(r.amount.slice(1))}</span> : orBlank("")}</td>
              <td data-label={t("own.capital")} className="num-col"><span className="num">{decimalText(r.capital)}</span></td>
              <td data-label={t("own.balance")} className="num-col"><span className="num" dir="ltr">{decimalText(r.current)}</span></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  const none = data.rows.length === 0 && toCents(data.opening_capital) === 0n;
  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges">{owner.phone && <bdi className="num">{owner.phone}</bdi>}</div>
        <div className="doc-head__actions">
          {may("movement.create") && left > 0n && <Link className="btn btn--primary" to={newMove(owner.id, "capital_in")}>{t("own.k.capital_in")}</Link>}
          {may("movement.create") && <Link className="btn btn--outline" to={newMove(owner.id, "withdrawal")}>{t("own.k.withdrawal")}</Link>}
          <button type="button" className="btn btn--outline" onClick={() => setOpen("print")}>{t("print.button")}</button>
          {may("owner.edit") && <button type="button" className="btn btn--outline" onClick={() => setOpen("edit")}>{t("ui.edit")}</button>}
          {may("owner.delete") && none && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
        </div>
      </div>
      {facts}
      <div className="panel">
        <h2 className="panel__title">{t("own.statement")}</h2>
        {none ? <p className="fld__hint">{t("own.statement.empty")}</p> : <div className="lines lines--read">{table}</div>}
        {owner.notes && <><h2 className="fld__label detail__notes">{t("ui.notes")}</h2><p className="doc-notes" dir="auto">{owner.notes}</p></>}
      </div>
      {open === "edit" && <OwnerDialog owner={owner} onDone={reload} onClose={close} />}
      {open === "delete" && <DeleteDialog path={at(OWNERS, owner.id)} name={owner.name} body={t("own.drop.body")} onDone={() => navigate(OWNERS, { replace: true })} onClose={close} />}
      {open === "print" && (
        <Sheet name={`${t("own.statement")} ${owner.name}`} onDone={close}>
          <header className="sheet-head">
            <div><SheetLogo /><h1><bdi>{data.company}</bdi></h1></div>
            <div className="sheet-head__no"><h2>{t("own.statement")}</h2></div>
          </header>
          <section className="sheet-party"><h3>{t("own.owner")}</h3><p className="sheet-party__name"><bdi>{owner.name}</bdi></p></section>
          {table}
          <div className="sheet-foot"><div />{facts}</div>
        </Sheet>
      )}
    </>
  );
}

function Sheet({ name, onDone, children }: { name: string; onDone: () => void; children: ReactNode }) {
  usePrint(name, onDone);
  return createPortal(<article className="print-sheet sheet--facts" data-testid="print-sheet">{children}</article>, document.body);
}
