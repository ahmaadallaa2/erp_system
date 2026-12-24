import { navRoute } from "../../lib/routes";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { Sidebar } from "../../components/Sidebar";
import { AskUnavailableError, askWethaq, type AskOptions } from "./api";
import type { Candidate, Turn } from "./types";
import { currencyUnit, formatNumber } from "./format";
import { PREVIEW_FRAMES } from "./fixtures";
import { PageTopbar } from "../../components/PageTopbar";
import iconAsk from "./assets/icon-ask.svg";
import { ExampleGroups } from "./components/ExampleGroups";
import { QuestionBox, ReadOnlyNote } from "./components/QuestionBox";
import { TurnView, type TurnActions } from "./components/TurnView";
import { EarlierAnswers } from "./components/FollowUps";
import "./ask-wethaq.css";

/** When a question counts as slow (frame O). The request itself may run up to the server budget. */
const SLOW_AFTER_MS = 10_000;

/** Dev only: /ask?preview=B shows the design fixture of that frame. Production builds ignore it. */
function previewKey(): string | null {
  if (!import.meta.env.DEV) return null;
  return new URLSearchParams(window.location.search).get("preview");
}

/** Ask Wethaq. No turns: the empty state (frame A). Otherwise the newest turn on top, earlier answers below. */
export function AskWethaqPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  // The conversation survives a refresh or a visit to another page, for this browser tab only.
  const storeKey = "wethaq.ask.turns:" + (session.user?.email ?? "");
  const [turns, setTurns] = useState<Turn[]>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storeKey) ?? "[]") as Turn[];
      return saved.filter((x) => x.status === "done");
    } catch {
      return [];
    }
  });
  const [question, setQuestion] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const preview = previewKey();
  const previewTurns = useMemo(() => {
    // import.meta.env.DEV is false in production builds, so the fixtures are dropped from the bundle.
    const frames = import.meta.env.DEV ? PREVIEW_FRAMES : null;
    return frames && preview && frames[preview] ? frames[preview](lang) : null;
  }, [preview, lang]);
  const shown = previewTurns ?? turns;
  const [current, ...older] = shown;
  // Only answers are worth listing again; failed or refused turns are not.
  // Answers, and questions that failed (so they can be run again); refused or unavailable turns are not repeated.
  const earlier = older.filter((x) => x.summary || x.result?.outcome === "answered" || x.result?.outcome === "failed");
  const busy = current?.status === "loading";

  // One place that tells screen readers how a question ended (the loading text is removed when it does).
  const [announce, setAnnounce] = useState({ status: "", alert: "" });
  const resultKey = current?.status === "done" ? current.id + ":" + (current.result?.outcome ?? "") : "";
  useEffect(() => {
    if (previewTurns || !current || current.status !== "done" || !current.result) return;
    const r = current.result;
    let status = "";
    let alert = "";
    if (r.outcome === "answered") {
      const a = r.answer;
      const value = a.main
        ? " " + formatNumber(a.main.value, a.main.format) + (a.main.format === "currency" ? " " + currencyUnit(a.currency, t) : "")
        : "";
      status = a.empty ? t("askpage.empty.title") : t("askpage.sr.ready") + " " + a.title + ":" + value;
    } else if (r.outcome === "clarification") status = t("askpage.sr.clar") + " " + r.prompt;
    else if (r.outcome === "not_available") status = t("askpage.na.title");
    else if (r.outcome === "refused") status = t("askpage.refused.title");
    else if (r.unavailable) alert = t("askpage.off.title") + " " + t("askpage.off.body");
    else alert = t("askpage.failed.title") + " " + t("askpage.failed.body");
    // Clear first, so the same message twice in a row is still read out.
    setAnnounce({ status: "", alert: "" });
    const timer = window.setTimeout(() => setAnnounce({ status, alert }), 50);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultKey]);

  useEffect(() => {
    document.title = t("askpage.title") + " · Wethaq";
  }, [t]);

  // In the preview, the box shows the question of the frame, as in the design.
  useEffect(() => {
    if (previewTurns?.[0]) setQuestion(previewTurns[0].question);
  }, [previewTurns]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // A question handed over from the dashboard's Ask card: ask it once, then drop it from the history entry
  // so going back or refreshing does not ask it again.
  const location = useLocation();
  const handedOver = useRef(false);
  useEffect(() => {
    const q = (location.state as { question?: unknown } | null)?.question;
    if (handedOver.current || typeof q !== "string" || !q.trim()) return;
    handedOver.current = true;
    navigate(location.pathname, { replace: true, state: null });
    ask(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs for the arrival only
  }, [location.state]);

  useEffect(() => {
    try {
      sessionStorage.setItem(storeKey, JSON.stringify(turns.filter((x) => x.status === "done")));
    } catch {
      /* storage full or unavailable: the conversation just does not survive a refresh */
    }
  }, [turns, storeKey]);

  // The sticky top bar and question box must not cover what keyboard focus scrolls to.
  const dockRef = useRef<HTMLDivElement>(null);
  const threadOpen = !!current;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const dock = dockRef.current;
    if (!dock) return;
    const sync = () => root.style.setProperty("scroll-padding-block-start", 72 + dock.offsetHeight + "px");
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(dock);
    return () => {
      ro.disconnect();
      root.style.removeProperty("scroll-padding-block-start");
    };
  }, [threadOpen]);

  // After a while, say that it is taking longer than usual (frame O); the person can keep waiting or stop.
  const loadingId = !previewTurns && current?.status === "loading" && !current.slow ? current.id : null;
  useEffect(() => {
    if (!loadingId) return;
    const timer = window.setTimeout(() => setTurn(loadingId, { slow: true }), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [loadingId]);

  const setTurn = (id: string, patch: Partial<Turn>) => setTurns((ts) => ts.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const run = async (id: string, q: string, options: AskOptions = {}) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const result = await askWethaq(q, session.access, { ...options, signal: ac.signal });
      setTurn(id, { status: "done", result });
    } catch (e) {
      if (ac.signal.aborted) return; // stopped by the person
      // The API is not wired yet, or it failed: the turn ends as a failure, never with made-up numbers. When the
      // service is not there at all the page says so, instead of "try again in a moment".
      setTurn(id, { status: "done", result: { outcome: "failed", unavailable: e instanceof AskUnavailableError } });
    }
  };

  const ask = (text: string, options: AskOptions = {}) => {
    const q = text.trim();
    if (!q) {
      inputRef.current?.focus();
      return;
    }
    if (previewTurns || busy) return; // the preview is a still picture of a frame
    setQuestion(q);
    const id = crypto.randomUUID();
    setTurns((ts) => [{ id, question: q, status: "loading" }, ...ts]);
    void run(id, q, options);
    // The large box, or the chip that was pressed, goes away: keep the keyboard in the question box.
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select(); // typing replaces the question just asked
    }, 0);
  };

  /** Stop the running question (frame D): it is dropped and stays in the box to edit. */
  const stop = () => {
    if (previewTurns || !current) return;
    abortRef.current?.abort();
    setTurns((ts) => ts.filter((x) => x.id !== current.id));
  };

  // Esc stops a running question, unless something else (the language menu) already used the key.
  useEffect(() => {
    if (!busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) stop();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  /** New conversation: the sidebar's Ask Wethaq item, pressed on this page, goes back to the empty state. */
  const reset = () => {
    if (previewTurns) return;
    abortRef.current?.abort();
    setTurns([]);
    setQuestion("");
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  /** A failed question from Earlier answers runs again as the newest turn. */
  const retryEarlier = (turn: Turn) => {
    if (previewTurns || busy) return;
    setTurns((ts) => ts.filter((x) => x.id !== turn.id));
    ask(turn.question);
  };

  const edit = (turn: Turn) => {
    setQuestion(turn.question);
    inputRef.current?.focus();
  };

  const actions: TurnActions = {
    onAsk: (q) => ask(q),
    onChoose: (turn: Turn, c: Candidate) => ask(`${turn.question} (${c.label})`, { candidateId: c.id }),
    onRetry: (turn: Turn) => {
      if (previewTurns) return;
      setTurn(turn.id, { status: "loading", result: undefined });
      void run(turn.id, turn.question);
      window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select(); // typing replaces the question just asked
    }, 0);
    },
    onEdit: edit,
    onShowExamples: () => reset(),
  };

  /** An example fills the box (it does not send). A part in [brackets] is selected, so typing replaces it. */
  const pick = (text: string) => {
    setQuestion(text);
    window.setTimeout(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const a = text.indexOf("[");
      const b = text.indexOf("]", a);
      if (a >= 0 && b > a) el.setSelectionRange(a, b + 1);
    }, 0);
  };

  const box = (variant: "large" | "compact") => (
    <QuestionBox
      value={question}
      onChange={setQuestion}
      onSubmit={() => ask(question)}
      inputRef={inputRef}
      variant={variant}
      busy={busy}
      onStop={stop}
      selectOnFocus={!!current && question === current.question}
    />
  );

  return (
    <div className="shell">
      <Sidebar
        session={session}
        active="assistant"
        onNavigate={(id, target) => navigate(navRoute(id) ?? "/", navRoute(id) ? undefined : { state: { navId: id, scrollTo: target } })}
        onOpenAssistant={reset}
      />
      <div className="main">
        <PageTopbar title={t("askpage.title")} icon={iconAsk} wholeCompany={!session.user?.branch_id} />
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announce.status}</p>
        <p className="sr-only" role="alert" aria-atomic="true">{announce.alert}</p>
        {current ? (
          <main className="ask-content ask-content--thread">
            <div className="ask-dock" ref={dockRef}>{box("compact")}</div>
            <ReadOnlyNote />
            <TurnView key={current.id} turn={current} actions={actions} />
            <EarlierAnswers turns={earlier} onRetry={retryEarlier} />
          </main>
        ) : (
          <>
            <main className="ask-content">
              <div className="ask-hero">
                <h2 className="ask-hero__title">{t("askpage.heading")}</h2>
                <p className="ask-hero__sub">{t("askpage.sub")}</p>
              </div>
              {box("large")}
              <ExampleGroups onPick={pick} />
            </main>
            {/* The data time comes from the backend; until it is wired, show a dash, never a made-up time. */}
            <footer className="ask-foot">
              {t("askpage.updated")} <span className="num">—</span>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
