import { useCallback, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { Count } from "../../components/Count";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel, moneyText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { compactValue } from "../../components/charts/format";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { OwnerDialog } from "./OwnerDialog";
import { SharesDialog } from "./SharesDialog";
import { ShareRing } from "./ShareRing";
import { at, MOVES, ownerColor, OWNERS, percentText, PROFITS, type OwnersSummary, type ShareTable } from "./owner";
import "../../components/ui/stage.css";
import "./owners.css";

interface Data {
  summary: OwnersSummary;
  tables: ShareTable[];
}

/** Who owns the company, what each owner paid and took, and the profit that is left to divide. */
export function OwnersPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { status, data, forbidden, reload } = useRemote<Data | null>(
    useCallback(async () => {
      const [summary, tables] = await Promise.all([api.get<OwnersSummary>(at(OWNERS)), api.get<ShareTable[]>(at(OWNERS + "/shares"))]);
      return { summary, tables };
    }, []),
    null,
    true
  );
  return (
    <PageShell session={session} active="owners" title={t("nav.owners.all")}>
      {status === "error" ? <ErrorState forbidden={forbidden} retry={reload} /> : data ? <Company session={session} {...data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

type Open = "owner" | "shares" | { drop: ShareTable } | null;

function Company({ session, summary, tables, reload }: Data & { session: Session; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const rtl = lang === "ar";
  const cur = currencyLabel(t);
  const { owners, books } = summary;
  const may = (action: string) => can(session.user, "owners." + action);
  const [open, setOpen] = useState<Open>(null);
  const [near, setNear] = useState<string | null>(null);
  const sum = (field: "paid" | "agreed_capital") => owners.reduce((all, o) => all + toCents(o[field]), 0n);
  const one = owners.find((o) => o.id === near);
  const compact = (value: string) => compactValue(Number(value), Number(value), t, rtl);
  const off = [["capital", books.capital_difference], ["current", books.current_difference]].filter(([, d]) => toCents(d) !== 0n);
  const dialogs = (
    <>
      {open === "owner" && <OwnerDialog owner={null} onDone={reload} onClose={() => setOpen(null)} />}
      {open === "shares" && <SharesDialog owners={owners} day={tables.length ? summary.as_of : summary.as_of.slice(0, 4) + "-01-01"} onDone={reload} onClose={() => setOpen(null)} />}
      {open && typeof open === "object" && <DeleteDialog path={at(OWNERS + "/shares", open.drop.id)} name={isoDateText(open.drop.effective_from, lang)} title={t("own.shares.drop", { date: isoDateText(open.drop.effective_from, lang) })} body={t("own.shares.drop.body")} onDone={reload} onClose={() => setOpen(null)} />}
    </>
  );

  if (!owners.length)
    return (
      <>
        <section className="first-steps">
          <h2>{t("own.start.title")}</h2>
          <p>{t("own.start.body")}</p>
          <ol>{["owners", "shares", "capital", "profit"].map((step) => <li key={step}>{t("own.start." + step)}</li>)}</ol>
          {may("owner.create") ? <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen("owner")}><PlusIcon />{t("own.add")}</button> : <p className="fld__hint">{t("own.start.admin")}</p>}
        </section>
        {dialogs}
      </>
    );

  return (
    <>
      <section className="ink-card" aria-label={t("nav.owners.all")}>
        <div className="ink-card__head">
          <div>
            <p className="ink-card__label">{t("own.available")}</p>
            <p className="ink-card__value"><Count value={Number(summary.available)} text={moneyText} /> <span className="cur">{cur}</span></p>
            <p className="ink-card__note">{t("own.year")} <b className="num">{decimalText(summary.year_profit)}</b> {cur}</p>
          </div>
          <div className="ink-card__tools">
            {may("distribution.create") && <Link className="btn btn--gold" to={PROFITS + "/new"}>{t("own.divide")}</Link>}
            {may("movement.create") && <Link className="btn btn--on-ink" to={MOVES + "/new"}>{t("own.move.new")}</Link>}
          </div>
        </div>
        <div className="ink-card__body">
          <ShareRing owners={owners} at={near} onAt={setNear} middle={one ? { value: percentText(one.ownership), label: one.name } : { value: compact(String(sum("paid") / 100n)), label: t("own.paidOf", { n: compact(String(sum("agreed_capital") / 100n)) }) }} />
          <ul className="own-list">
            {owners.map((o, i) => (
              <li key={o.id} className={"own-row" + (near === o.id ? " is-near" : "")} style={{ "--key": ownerColor(i, true) } as CSSProperties} onPointerEnter={() => setNear(o.id)} onPointerLeave={() => setNear(null)}>
                <div className="own-row__who">
                  <Link to={`${OWNERS}/${o.id}`}><bdi>{o.name}</bdi></Link>
                  <span>{t("own.holds", { own: percentText(o.ownership), profit: percentText(o.profit) })}</span>
                </div>
                <dl>
                  <div><dt>{t("own.capital")}</dt><dd><span className="num">{decimalText(o.paid)}</span></dd><dd className="own-row__sub">{toCents(o.left) > 0n ? <>{t("own.left")} <span className="num">{decimalText(o.left)}</span></> : t("own.full")}</dd></div>
                  <div><dt>{t("own.entitled")}</dt><dd><span className="num">{decimalText(o.entitled)}</span></dd><dd className="own-row__sub">{t("own.took")} <span className="num">{decimalText(o.withdrawn)}</span></dd></div>
                  <div><dt>{t(toCents(o.balance) < 0n ? "own.owes" : "own.owed")}</dt><dd className={toCents(o.balance) < 0n ? "is-bad" : undefined}><span className="num">{decimalText(o.balance.replace("-", ""))}</span></dd></div>
                </dl>
              </li>
            ))}
          </ul>
        </div>
        {summary.waiting > 0 && <p className="ink-card__waiting">{t("own.waiting", { n: String(summary.waiting) })} <Link to={MOVES + "?status=draft"}>{t("nav.owners.moves")}</Link> <Link to={PROFITS + "?status=draft"}>{t("nav.owners.profits")}</Link></p>}
      </section>

      {!tables.length && <p className="note note--in">{t("own.noShares")}</p>}
      {off.map(([side, difference]) => (
        <p key={side} className="note note--in">{t("own.books." + side, { books: decimalText(side === "capital" ? books.capital : books.current), n: decimalText(difference.replace("-", "")) })}</p>
      ))}

      <div className="panel">
        <div className="panel__head">
          <h2 className="panel__title">{t("own.shares.title")}</h2>
          {may("owner.create") && (
            <div className="panel__tools">
              <button type="button" className="btn btn--outline" onClick={() => setOpen("owner")}>{t("own.add")}</button>
              <button type="button" className="btn btn--primary" onClick={() => setOpen("shares")}>{t(tables.length ? "own.shares.change" : "own.shares.set")}</button>
            </div>
          )}
        </div>
        <p className="panel__sub">{t("own.shares.sub")}</p>
        {tables.length > 0 && (
          <ol className="own-tables">
            {tables.map((table) => (
              <li key={table.id} className={table.effective_from === summary.shares_from ? "is-now" : undefined}>
                <p className="own-tables__day">{t("own.shares.since", { date: isoDateText(table.effective_from, lang) })}{table.effective_from === summary.shares_from && <span className="status status--posted">{t("own.now")}</span>}</p>
                <div className="own-tables__strip" aria-hidden="true">{table.shares.map((s) => <span key={s.owner} style={{ flexGrow: Number(s.ownership), background: ownerColor(owners.findIndex((o) => o.id === s.owner)) }} />)}</div>
                <ul>{table.shares.map((s) => <li key={s.owner}><bdi>{s.owner_name}</bdi> <span>{s.ownership === s.profit ? <b className="num">{percentText(s.ownership)}</b> : t("own.holds", { own: percentText(s.ownership), profit: percentText(s.profit) })}</span></li>)}</ul>
                {may("owner.create") && !table.is_used && <RowActions name={isoDateText(table.effective_from, lang)} onDelete={() => setOpen({ drop: table })} />}
              </li>
            ))}
          </ol>
        )}
      </div>
      {dialogs}
    </>
  );
}
