import "./decisions.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { momentText } from "../../lib/dates";
import { quantityText } from "../../lib/decimal";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import { decisions, isChanged, isUnavailable } from "./api";
import { DecidedStep, DecideStep } from "./components/DecideStep";
import { OutcomeStep } from "./components/OutcomeStep";
import { OwnPlan } from "./components/OwnPlan";
import { DecisionBadge, Money, NotAvailable, PreviewNote, ProductName, Step } from "./components/parts";
import { ProposalStep } from "./components/ProposalStep";
import { Scenarios } from "./components/Scenarios";
import type { Decision } from "./contract";
import type { DecisionPreview } from "./fixtures";

const STEPS = ["inputs", "own", "proposal", "scenarios", "decide", "outcome"] as const;

/** One purchase decision, from the owner's own quantities to the outcome. */
export function DecisionPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { id = "" } = useParams();
  const [url] = useSearchParams();
  const preview = import.meta.env.DEV && id === "sample" ? url.get("preview") : null;
  const load = useCallback(async (): Promise<Decision | "off"> => {
    if (import.meta.env.DEV && preview) {
      const f = await import("./fixtures");
      return f.sampleDecision(f.DECISION_PREVIEWS.find((x) => x === preview) ?? "proposed", lang);
    }
    try {
      return await decisions.get(id);
    } catch (e) {
      if (isUnavailable(e)) return "off";
      throw e;
    }
  }, [id, preview, lang]);
  const { status, data, forbidden, missing, reload } = useRemote<Decision | "off" | null>(load, null, true);
  const doc = data === "off" ? null : data;
  return (
    <PageShell session={session} active="decisions" title={doc ? t("dec.title", { no: doc.number }) : t("nav.decisions")} back={{ to: "/decisions", label: t("nav.decisions") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data === "off" ? <NotAvailable retry={() => void reload()} /> : doc ? (
        <>
          {preview && <PreviewNote />}
          <DecisionView key={doc.number + lang + preview} first={doc} preview={preview as DecisionPreview | null} />
        </>
      ) : <LoadingCard />}
    </PageShell>
  );
}

function DecisionView({ first, preview }: { first: Decision; preview: DecisionPreview | null }) {
  const { t, lang } = useI18n();
  const [doc, setDoc] = useState(first);
  const [stale, setStale] = useState(false);
  const [changed, setChanged] = useState(false);
  // Without the owner's quantities nothing of a proposal is shown, whatever the server sent.
  const proposal = doc.own_plan ? doc.proposal : null;
  const scenarios = doc.own_plan ? doc.scenarios : null;
  const open = doc.status === "proposed";

  /** Runs a step and shows what the server answers. When the decision changed meanwhile, it is read again. */
  const run = async (step: () => Promise<Decision>) => {
    setChanged(false);
    try {
      setDoc(await step());
    } catch (e) {
      if (!isChanged(e)) throw e;
      setDoc(await decisions.get(doc.id));
      setChanged(true);
    }
    setStale(false);
  };

  const before = useRef(doc.status);
  useEffect(() => {
    if (before.current === doc.status) return;
    before.current = doc.status;
    const next = document.getElementById(doc.status === "proposed" ? "step-proposal" : "step-decide");
    // After the dialog that asked has given the focus back.
    const timer = window.setTimeout(() => { next?.focus({ preventScroll: true }); next?.scrollIntoView({ block: "start" }); }, 50);
    return () => window.clearTimeout(timer);
  }, [doc.status]);

  const loadOutcome = useCallback(async () => {
    if (import.meta.env.DEV && preview) return (await import("./fixtures")).sampleOutcome(preview);
    return decisions.outcome(doc.id);
  }, [doc.id, preview]);

  const at = doc.status === "awaiting_own_plan" ? 1 : open ? 2 : 5;
  const there = (i: number) => (doc.status === "awaiting_own_plan" ? i <= 1 : open ? i !== 5 : true);

  return (
    <>
      <div className="doc-head"><div className="doc-head__badges"><DecisionBadge status={doc.status} /></div></div>
      <nav aria-label={t("dec.steps")}>
        <ol className="dec-steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i < at ? "is-done" : i === at ? "is-now" : undefined} aria-current={i === at ? "step" : undefined}>
              {there(i) ? <a href={"#step-" + s}>{t("dec.st." + s)}</a> : <span>{t("dec.st." + s)}</span>}
            </li>
          ))}
        </ol>
      </nav>
      {changed && <p className="alert dec-gap" role="alert">{t("dec.changed")}</p>}

      <Step id="inputs" n={1} title={t("dec.in.title")}>
        <dl className="detail">
          <div><dt>{t("dec.c.budget")}</dt><dd><Money value={doc.budget} /></dd></div>
          <div><dt>{t("dec.c.warehouse")}</dt><dd><bdi>{doc.warehouse.name}</bdi></dd></div>
          <div><dt>{t("dec.c.period")}</dt><dd>{t("dec.fromTo", { from: isoDateText(doc.start_date, lang), to: isoDateText(doc.end_date, lang) })}</dd></div>
          <div><dt>{t("dec.c.created")}</dt><dd>{t("dec.byline", { date: momentText(doc.created_at, lang), name: "\u2068" + doc.created_by.name + "\u2069" })}</dd></div>
        </dl>
        <details className="dec-more" open={doc.status === "awaiting_own_plan"}>
          <summary>{t("dec.in.productsN", { n: doc.lines.length })}</summary>
          <div className="lines lines--read">
            <table>
              <thead><tr><th scope="col">{t("dec.c.product")}</th><th scope="col" className="num-col dec-w-m">{t("dec.c.lead")}</th><th scope="col" className="num-col dec-w-m">{t("dec.c.minimum")}</th></tr></thead>
              <tbody>
                {doc.lines.map((l) => (
                  <tr key={l.id}>
                    <th scope="row"><ProductName line={l} /></th>
                    <td className="num-col" data-label={t("dec.c.lead")}><span className="num">{l.lead_time_days}</span></td>
                    <td className="num-col" data-label={t("dec.c.minimum")}>{l.minimum_order ? <span className="num">{quantityText(l.minimum_order)}</span> : t("dec.none")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Step>

      {!doc.own_plan ? (
        <OwnPlan doc={doc} onSave={(lines) => run(() => decisions.ownPlan(doc.id, lines))} />
      ) : (
        <>
          <Step id="own" n={2} title={t("dec.own.title")}>
            <div className="lines lines--read">
              <table>
                <thead><tr><th scope="col">{t("dec.c.product")}</th><th scope="col" className="num-col dec-w-m">{t("dec.c.quantity")}</th><th scope="col" className="num-col dec-w-m">{t("dec.c.total")}</th></tr></thead>
                <tbody>
                  {doc.lines.map((l) => {
                    const mine = doc.own_plan?.lines.find((x) => x.line === l.id);
                    return mine && (
                      <tr key={l.id}>
                        <th scope="row"><ProductName line={l} /></th>
                        <td className="num-col" data-label={t("dec.c.quantity")}><span className="num">{quantityText(mine.quantity)}</span> <bdi className="lines__unit">{l.product.unit}</bdi></td>
                        <td className="num-col" data-label={t("dec.c.total")}><Money value={mine.total} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <dl className="facts dec-preview">
              <div><dt>{t("dec.used")}</dt><dd><Money value={doc.own_plan.total} /></dd></div>
              <div><dt>{t("dec.left")}</dt><dd><Money value={doc.own_plan.budget_left} /></dd></div>
            </dl>
          </Step>
          {proposal && <ProposalStep key={proposal.revision + doc.status} doc={doc} proposal={proposal} open={open} onDirty={setStale} onRecalculate={(forecasts) => run(() => decisions.recalculate(doc.id, proposal.revision, forecasts))} />}
          {scenarios && <Scenarios doc={doc} scenarios={scenarios} stale={stale} />}
          {open && proposal && <DecideStep doc={doc} stale={stale} onDecide={(body) => run(() => decisions.decide(doc.id, { revision: proposal.revision, ...body }))} />}
          {doc.decision && <DecidedStep doc={doc} decision={doc.decision} />}
          {doc.decision && <OutcomeStep doc={doc} load={loadOutcome} />}
        </>
      )}
    </>
  );
}
