import { NumberInput, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { isoDateText } from "../invoices/lib/data";
import { at, OWNERS, percentText, plain, type OwnerRow } from "./owner";

const COLUMNS = ["ownership", "profit"] as const;
type Column = (typeof COLUMNS)[number];
type Row = Record<Column, string>;

/** Ten-thousandths of a percent, so that thirds add up without the noise of floating point. */
const units = (text: string): number => (/^\d{1,3}(\.\d{1,4})?$/.test(text) ? Math.round(Number(text) * 10000) : NaN);
const FULL = 1000000;
const back = (n: number): string => plain((n / 10000).toFixed(4));

/** The shares of every owner from a day on. Both columns must add up to 100. */
export function SharesDialog({ owners, day, onDone, onClose }: { owners: OwnerRow[]; day: string; onDone: () => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const form = useForm(
    { effective_from: day, shares: Object.fromEntries(owners.map((o): [string, Row] => [o.id, { ownership: plain(o.ownership), profit: plain(o.profit) }])) },
    (v) => {
      const e: Errors = {};
      if (!v.effective_from) e.effective_from = t("srv.date");
      if (COLUMNS.some((c) => total(v.shares, c) !== FULL)) e.shares = t("own.shares.not100");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const put = (id: string, change: Partial<Row>) => set({ shares: { ...v.shares, [id]: { ...v.shares[id], ...change } } });
  const evenly = () => {
    const each = Math.floor(FULL / owners.length);
    // The first one takes what is left over, a ten-thousandth of a percent.
    set({ shares: Object.fromEntries(owners.map((o, i): [string, Row] => { const part = back(i ? each : FULL - each * (owners.length - 1)); return [o.id, { ownership: part, profit: part }]; })) });
  };
  return (
    <RecordDialog
      title={t("own.shares.set")}
      size="lg"
      form={form}
      onSave={async ({ effective_from, shares }) => {
        const held = Object.entries(shares).filter(([, r]) => COLUMNS.some((c) => units(r[c]) > 0));
        await api.post(at(OWNERS + "/shares"), { effective_from, shares: held.map(([owner, r]) => ({ owner, ownership: r.ownership || "0", profit: r.profit || "0" })) });
        toast(t("own.shares.done", { date: isoDateText(effective_from, lang) }));
        onDone();
      }}
      onClose={onClose}
    >
      <TextField label={t("own.shares.from")} type="date" required value={v.effective_from} error={e.effective_from} hint={t("own.shares.from.hint")} onChange={(effective_from) => set({ effective_from })} />
      <div className="fld fld--end"><button type="button" className="btn btn--outline" onClick={evenly}>{t("own.shares.even")}</button></div>
      <div className="lines fld--wide shares">
        <table aria-label={t("own.shares.set")}>
          <thead>
            <tr><th scope="col">{t("own.owner")}</th>{COLUMNS.map((c) => <th scope="col" key={c} className="lines__price">{t("own." + c)}</th>)}</tr>
          </thead>
          <tbody>
            {owners.map((o) => (
              <tr key={o.id}>
                <th scope="row"><bdi>{o.name}</bdi></th>
                {COLUMNS.map((c) => (
                  <td key={c} data-label={t("own." + c)}>
                    <span className="with-unit"><NumberInput value={v.shares[o.id][c]} aria-label={`${t("own." + c)} ${o.name}`} aria-invalid={e.shares && total(v.shares, c) !== FULL ? true : undefined} onChange={(value) => put(o.id, { [c]: value })} /><span aria-hidden="true">%</span></span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t("acc.total")}</th>
              {COLUMNS.map((c) => {
                const sum = total(v.shares, c);
                return <td key={c} className={sum === FULL ? "is-right" : "warn-text"}><span className="num">{Number.isNaN(sum) ? "—" : percentText((sum / 10000).toFixed(4))}</span>{sum !== FULL && !Number.isNaN(sum) && <> {t(sum < FULL ? "own.shares.left" : "own.shares.over", { n: percentText((Math.abs(FULL - sum) / 10000).toFixed(4)) })}</>}</td>;
              })}
            </tr>
          </tfoot>
        </table>
        {e.shares && <p className="fld__error" role="alert">{e.shares}</p>}
      </div>
    </RecordDialog>
  );
}

const total = (shares: Record<string, Row>, column: Column): number => Object.values(shares).reduce((sum, r) => sum + units(r[column] || "0"), 0);
