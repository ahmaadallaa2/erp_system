import { Fragment, type CSSProperties, type ReactNode } from "react";
import { useI18n } from "../../../lib/i18n";
import { currencyLabel, moneyText } from "../../../lib/format";
import { isoDateText } from "../../invoices/lib/data";
import {
  sum,
  trialTotals,
  type LedgerLine,
  type Line,
  type Reports,
  type TrialGroup,
} from "../accountingData";

/** Section and total rows share one look (Figma: grey band, semibold). The rest comes from the shared table styles. */
const BAND: CSSProperties = { background: "var(--color-page)", fontWeight: 600 };
const CODE_COL: CSSProperties = { inlineSize: 142 }; // 120 + 22 start padding
const AMOUNT_COL: CSSProperties = { inlineSize: 180 };
const LAST_AMOUNT_COL: CSSProperties = { inlineSize: 204 }; // 180 + 24 end padding
const SKELETON_ROWS = 8; // Figma frame E: header plus eight rows (498px)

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

/** Frame A / H: trial balance, grouped by account type, with a grand total row. Each side shows its own totals. */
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
                  <td title={l.name[lang]}>{l.name[lang]}</td>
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

/** Frames B and C: income statement and balance sheet. One balance column, a closing row, derived lines without a code. */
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
          <td title={l.name[lang]}>{l.name[lang]}</td>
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

/** Frame D: general ledger, one row per entry line, no pagination (the endpoint returns every row). */
/**
 * The running balance is the account's balance across every partner, so it only reads correctly when the rows of
 * an account are all shown. With a partner filter it would not add up from the visible rows, so it is left out.
 */
export function LedgerTable({ rows, loading, showRunning = true }: { rows: LedgerLine[] | null; loading?: boolean; showRunning?: boolean }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  return (
    <Shell label={t("acc.tab.ledger")} loading={loading}>
      <colgroup>
        <col style={{ inlineSize: 134 }} />
        <col style={{ inlineSize: 120 }} />
        <col style={{ inlineSize: 116 }} />
        <col style={{ inlineSize: 180 }} />
        <col />
        <col style={{ inlineSize: 130 }} />
        <col style={{ inlineSize: 130 }} />
        <col style={{ inlineSize: 180 }} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">{t("acc.c.date")}</th>
          <th scope="col">{t("acc.c.entry")}</th>
          <th scope="col">{t("acc.c.ref")}</th>
          <th scope="col">{t("acc.c.account")}</th>
          <th scope="col">{t("acc.c.partner")}</th>
          <th scope="col" className="num-col">{t("acc.c.debit")} ({cur})</th>
          <th scope="col" className="num-col">{t("acc.c.credit")} ({cur})</th>
          <th scope="col" className="num-col cell-end">{t("acc.c.running")} ({cur})</th>
        </tr>
      </thead>
      {rows ? (
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.entry + r.account + i}>
              <td>{isoDateText(r.date, lang)}</td>
              <td className="cell-muted"><span className="num">{r.entry}</span></td>
              <td className="cell-muted"><span className="num">{r.ref}</span></td>
              <td title={r.account + " " + r.accountName[lang]}><span className="num">{r.account}</span> {r.accountName[lang]}</td>
              <td title={r.partner?.[lang]}>{r.partner ? r.partner[lang] : <span aria-hidden="true">—</span>}</td>
              <td className="num-col"><Amount cents={r.debitCents} /></td>
              <td className="num-col"><Amount cents={r.creditCents} /></td>
              <td className="num-col cell-end">
                {showRunning ? (
                  <span className="num">{moneyText(r.runningCents / 100)}</span>
                ) : (
                  <>
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">{t("sales.unavailable")}</span>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      ) : (
        <SkeletonRows widths={[90, 72, 72, 130, 90, 70, 70, 80]} />
      )}
    </Shell>
  );
}
