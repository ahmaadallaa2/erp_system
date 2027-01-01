import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import { documentListHref } from "../../../lib/routes";
import { useI18n } from "../../../lib/i18n";
import { currencyLabel, moneyText } from "../../../lib/format";
import { isoDateText } from "../../invoices/lib/data";
import {
  sum,
  trialTotals,
  type LedgerGroup,
  type Line,
  type Reports,
  type TrialGroup,
} from "../accountingData";

/** Section and total rows share one look (grey band, semibold). The rest comes from the shared table styles. */
const BAND: CSSProperties = { background: "var(--color-page)", fontWeight: 600 };
const CODE_COL: CSSProperties = { inlineSize: 142 }; // 120 + 22 start padding
const AMOUNT_COL: CSSProperties = { inlineSize: 180 };
const LAST_AMOUNT_COL: CSSProperties = { inlineSize: 204 }; // 180 + 24 end padding
const SKELETON_ROWS = 8; // header plus eight rows (498px)

function Amount({ cents }: { cents: number }) {
  return cents ? <span className="num">{moneyText(cents / 100)}</span> : <span aria-hidden="true">—</span>;
}

function Shell({ label, loading, children }: { label: string; loading?: boolean; children: ReactNode }) {
  return (
    <div className="invoice-table inv-table" style={{ fontVariantNumeric: "tabular-nums" }} aria-busy={loading || undefined}>
      <table aria-label={label}>{children}</table>
    </div>
  );
}

function SkeletonRows({ widths }: { widths: number[] }) {
  return (
    <tbody aria-hidden="true">
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <tr key={i}>
          {widths.map((w, c) => (
            <td key={c} className={[c >= widths.length - 2 && w <= 90 ? "num-col" : "", c === widths.length - 1 ? "cell-end" : ""].join(" ").trim() || undefined}>
              <span className="skel" style={{ inlineSize: w }} />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

/** Trial balance, grouped by account type, with a grand total row. Each side shows its own totals. */
export function TrialBalanceTable({ groups, loading }: { groups: TrialGroup[] | null; loading?: boolean }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const totals = trialTotals(groups ?? []);
  return (
    <Shell label={t("acc.tab.trial")} loading={loading}>
      <colgroup>
        <col style={CODE_COL} />
        <col />
        <col style={AMOUNT_COL} />
        <col style={LAST_AMOUNT_COL} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">{t("acc.c.code")}</th>
          <th scope="col">{t("acc.c.name")}</th>
          <th scope="col" className="num-col">{t("acc.c.debit")} ({cur})</th>
          <th scope="col" className="num-col cell-end">{t("acc.c.credit")} ({cur})</th>
        </tr>
      </thead>
      {groups ? (
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.type}>
              <tr style={BAND}>
                <th scope="rowgroup" colSpan={2}>{t("acc.sec." + g.type)}</th>
                <td className="num-col"><Amount cents={g.lines.reduce((s, l) => s + l.debitCents, 0)} /></td>
                <td className="num-col cell-end"><Amount cents={g.lines.reduce((s, l) => s + l.creditCents, 0)} /></td>
              </tr>
              {g.lines.map((l) => (
                <tr key={l.code}>
                  <td className="cell-muted"><span className="num">{l.code}</span></td>
                  <td className="cell-bidi" dir="auto" title={l.name[lang]}>{l.name[lang]}</td>
                  <td className="num-col"><Amount cents={l.debitCents} /></td>
                  <td className="num-col cell-end"><Amount cents={l.creditCents} /></td>
                </tr>
              ))}
            </Fragment>
          ))}
          <tr style={BAND}>
            <th scope="row" colSpan={2}>{t("acc.total")}</th>
            <td className="num-col"><Amount cents={totals.debit} /></td>
            <td className="num-col cell-end"><Amount cents={totals.credit} /></td>
          </tr>
        </tbody>
      ) : (
        <SkeletonRows widths={[48, 160, 80, 80]} />
      )}
    </Shell>
  );
}

interface StatementSection {
  key: string;
  label: string;
  lines: Line[];
}

/** Income statement and balance sheet. One balance column, a closing row, derived lines without a code. */
export function StatementTable({
  label,
  sections,
  closing,
  loading,
}: {
  label: string;
  sections: StatementSection[] | null;
  closing: { label: string; cents: number };
  loading?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Shell label={label} loading={loading}>
      <colgroup>
        <col style={CODE_COL} />
        <col />
        <col style={LAST_AMOUNT_COL} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">{t("acc.c.code")}</th>
          <th scope="col">{t("acc.c.name")}</th>
          <th scope="col" className="num-col cell-end">{t("acc.c.balance")} ({currencyLabel(t)})</th>
        </tr>
      </thead>
      {sections ? (
        <tbody>
          {sections.map((s) => (
            <SectionBlock key={s.key} section={s} />
          ))}
          <tr style={BAND}>
            <th scope="row" colSpan={2}>{closing.label}</th>
            <td className="num-col cell-end"><Amount cents={closing.cents} /></td>
          </tr>
        </tbody>
      ) : (
        <SkeletonRows widths={[48, 160, 80]} />
      )}
    </Shell>
  );
}

function SectionBlock({ section }: { section: StatementSection }) {
  const { lang } = useI18n();
  return (
    <>
      <tr style={BAND}>
        <th scope="rowgroup" colSpan={2}>{section.label}</th>
        <td className="num-col cell-end"><Amount cents={sum(section.lines)} /></td>
      </tr>
      {section.lines.map((l, i) => (
        <tr key={l.code ?? "derived-" + i}>
          <td className="cell-muted">{l.code ? <span className="num">{l.code}</span> : <span aria-hidden="true">—</span>}</td>
          <td className="cell-bidi" dir="auto" title={l.name[lang]}>{l.name[lang]}</td>
          <td className="num-col cell-end"><Amount cents={l.cents} /></td>
        </tr>
      ))}
    </>
  );
}

export function incomeSections(r: Reports, labels: { income: string; expenses: string }): StatementSection[] {
  return [
    { key: "income", label: labels.income, lines: r.income.income },
    { key: "expenses", label: labels.expenses, lines: r.income.expenses },
  ];
}

export function balanceSections(r: Reports, labels: { assets: string; liabilities: string; equity: string }): StatementSection[] {
  return [
    { key: "assets", label: labels.assets, lines: r.balance.assets },
    { key: "liabilities", label: labels.liabilities, lines: r.balance.liabilities },
    { key: "equity", label: labels.equity, lines: r.balance.equity },
  ];
}

/**
 * General ledger, grouped by account (no pagination: the endpoint returns every row). Each account opens
 * with its balance on the day before the period and closes with its balance at the period's end, so the running
 * balance always reads within one account and includes what came before the period.
 *
 * With a partner filter only that partner's lines show, so a running balance would not add up from the visible rows:
 * the running column, the opening and the closing balance are left out then.
 */
export function LedgerTable({ groups, loading, showRunning = true }: { groups: LedgerGroup[] | null; loading?: boolean; showRunning?: boolean }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const dash = (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("sales.unavailable")}</span>
    </>
  );
  const centers = groups?.some((g) => g.rows.some((r) => r.center));
  const balance = (cents: number) => (showRunning ? <span className="num">{moneyText(cents / 100)}</span> : dash);
  return (
    <Shell label={t("acc.tab.ledger")} loading={loading}>
      <colgroup>
        <col style={{ inlineSize: 134 }} />
        <col style={{ inlineSize: 120 }} />
        <col style={{ inlineSize: 130 }} />
        <col />
        <col style={{ inlineSize: 140 }} />
        <col style={{ inlineSize: 140 }} />
        <col style={{ inlineSize: 180 }} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">{t("acc.c.date")}</th>
          <th scope="col">{t("acc.c.entry")}</th>
          <th scope="col">{t("acc.c.ref")}</th>
          <th scope="col">{t("acc.c.partner")}{centers && " / " + t("cc.one")}</th>
          <th scope="col" className="num-col">{t("acc.c.debit")} ({cur})</th>
          <th scope="col" className="num-col">{t("acc.c.credit")} ({cur})</th>
          <th scope="col" className="num-col cell-end">{t("acc.c.running")} ({cur})</th>
        </tr>
      </thead>
      {groups ? (
        groups.map((g) => {
          const debit = g.rows.reduce((s, r) => s + r.debitCents, 0);
          const credit = g.rows.reduce((s, r) => s + r.creditCents, 0);
          const name = g.account + " " + g.accountName[lang];
          return (
            <tbody key={g.account}>
              <tr style={BAND}>
                <th scope="rowgroup" colSpan={7} className="cell-bidi" dir="auto" title={name}>
                  <span className="num">{g.account}</span> {g.accountName[lang]}
                </th>
              </tr>
              {showRunning && (
                <tr>
                  <th scope="row" colSpan={6} className="ledger-note">{t("acc.ledger.opening")}</th>
                  <td className="num-col cell-end">{balance(g.openingCents)}</td>
                </tr>
              )}
              {g.rows.map((r, i) => {
                const href = documentListHref(r.ref);
                return (
                  <tr key={r.entry + i}>
                    <td>{isoDateText(r.date, lang)}</td>
                    <td className="cell-muted"><Link className="ref-link" to={"/journal?q=" + encodeURIComponent(r.entry)}><span className="num">{r.entry}</span></Link></td>
                    <td className="cell-muted">
                      {href ? <Link className="ref-link" to={href}><span className="num">{r.ref}</span></Link> : <span className="num">{r.ref}</span>}
                    </td>
                    <td className="cell-bidi" dir="auto" title={r.partner?.[lang]}>{r.partner ? r.partner[lang] : !r.center && <span aria-hidden="true">—</span>}{r.partner && r.center && t("ui.comma")}{r.center && <span className="cell-muted">{r.center}</span>}</td>
                    <td className="num-col"><Amount cents={r.debitCents} /></td>
                    <td className="num-col"><Amount cents={r.creditCents} /></td>
                    <td className="num-col cell-end">{balance(r.runningCents)}</td>
                  </tr>
                );
              })}
              <tr className="ledger-close">
                <th scope="row" colSpan={4} className="ledger-note">{t(showRunning ? "acc.ledger.closing" : "acc.ledger.totals")}</th>
                <td className="num-col"><Amount cents={debit} /></td>
                <td className="num-col"><Amount cents={credit} /></td>
                <td className="num-col cell-end">{balance(g.closingCents)}</td>
              </tr>
            </tbody>
          );
        })
      ) : (
        <SkeletonRows widths={[90, 72, 72, 130, 70, 70, 80]} />
      )}
    </Shell>
  );
}
