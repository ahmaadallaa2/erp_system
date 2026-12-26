import { useId, useState, type ReactNode } from "react";
import { ChartTable } from "../../../components/charts/ChartTable";
import type { TableView } from "../../../components/charts/types";
import { useI18n } from "../../../lib/i18n";

/** Where the figures of a card come from. Cards of one view share a request; each shows its own state. */
export interface Source {
  status: "loading" | "ready" | "error";
  forbidden: boolean;
  updating: boolean;
  reload: () => void;
}

interface Props {
  source: Source;
  title: string;
  /** The unit and what is counted, once for the whole card. */
  sub?: string;
  /** Height of the content, also while it loads, so nothing jumps. */
  height: number;
  /** The server left this part out for this user. */
  denied?: boolean;
  /** Said instead of the content when there is nothing to show. */
  empty?: string | false;
  /** The same data as rows. A button in the header changes to it. */
  table?: TableView | null;
  /** What a screen reader hears before the content. */
  summary?: string;
  action?: ReactNode;
  notes?: (string | false | null | undefined)[];
  children: ReactNode;
}

/** A card of the dashboard: title, content, table view, notes, and its own loading, empty, error and no-access states. */
export function Card({ source, title, sub, height, denied, empty, table, summary, action, notes = [], children }: Props) {
  const { t } = useI18n();
  const id = useId();
  const [asTable, setAsTable] = useState(false);
  const loading = source.status === "loading";
  const usable = source.status === "ready" && !denied && !empty;
  const shownNotes = usable ? notes.filter(Boolean) : [];
  return (
    <section className={"dash-card" + (source.updating && !loading ? " is-updating" : "")} aria-labelledby={id} aria-busy={source.updating || undefined}>
      <header className="dash-card__head">
        <div>
          <h2 className="section-title" id={id}>{title}</h2>
          {sub && <p className="section-subtitle">{sub}</p>}
        </div>
        {usable && action}
        {usable && table && (
          <button type="button" className="link-btn dash-card__toggle" onClick={() => setAsTable((on) => !on)}>
            {t(asTable ? "dv.asChart" : "dv.asTable")}<span className="sr-only">: {title}</span>
          </button>
        )}
      </header>
      {loading ? (
        <div className="dash-skel" style={{ blockSize: height }}>
          <span className="sr-only" role="status">{t("ui.loading")}</span>
        </div>
      ) : source.status === "error" || denied ? (
        <div className="dash-state" role={denied ? undefined : "alert"}>
          <p>{t(denied || source.forbidden ? "dv.denied" : "dv.failed")}</p>
          {!denied && !source.forbidden && <button type="button" className="btn btn--outline btn--row" onClick={source.reload}>{t("sales.err.retry")}<span className="sr-only">: {title}</span></button>}
        </div>
      ) : empty ? (
        <div className="dash-state"><p>{empty}</p></div>
      ) : (
        <div className="dash-card__body">
          {summary && !asTable && <p className="sr-only">{summary}</p>}
          {asTable && table ? <ChartTable table={table} caption={title} /> : children}
        </div>
      )}
      {shownNotes.map((note) => <p className="dash-note" key={note as string}>{note}</p>)}
    </section>
  );
}
