import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import type { Lang } from "../../lib/types";
import { Sidebar } from "../../components/Sidebar";
import { askWethaq } from "./api";
import { PREVIEWS } from "./fixtures";
import { figureText, withoutMarks } from "../../components/charts/format";
import { toReply } from "./mapper";
import type { Candidate, Turn } from "./types";
import { PageTopbar } from "../../components/PageTopbar";
import iconAsk from "./assets/icon-ask.svg";
import { ExampleGroups } from "./components/ExampleGroups";
import { QuestionBox, ReadOnlyNote } from "./components/QuestionBox";
import { TurnView, type TurnActions } from "./components/TurnView";
import { EarlierAnswers } from "./components/FollowUps";
import "./ask-wethaq.css";

/** When a question counts as slow (frame O). The request itself may run up to the server budget. */
const SLOW_AFTER_MS = 10_000;

/** Saved conversations of an older shape are left alone. */
const SAVED_AS = 2;

/** Dev only: /ask?preview=bar shows a sample reply (fixtures.ts). Production builds have neither the samples nor this. */
function previewTurnsOf(lang: Lang): Turn[] | null {
  if (!import.meta.env.DEV) return null;
  const frame = PREVIEWS[new URLSearchParams(window.location.search).get("preview") ?? ""];
  return (
    frame?.(lang).map((f, i): Turn => {
      const turn = { id: "preview-" + i, question: f.question };
      if (f.unavailable) return { ...turn, status: "done", result: { outcome: "failed", cause: "unavailable" } };
      return f.reply ? { ...turn, status: "done", ...toReply(f.reply) } : { ...turn, status: "loading", slow: f.slow };
    }) ?? null
  );
}

/** Ask Wethaq. No turns: the empty state (frame A). Otherwise the newest turn on top, earlier answers below. */
export function AskWethaqPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  // The conversation survives a refresh or a visit to another page, for this browser tab only.
  const storeKey = "wethaq.ask.turns:" + (session.user?.email ?? "");
  const [turns, setTurns] = useState<Turn[]>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storeKey) ?? "null") as { v?: number; turns?: Turn[] } | null;
      return saved?.v === SAVED_AS && Array.isArray(saved.turns) ? saved.turns : [];
    } catch {
      return [];
    }
  });
  const [question, setQuestion] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const previewTurns = useMemo(() => previewTurnsOf(lang), [lang]);
  const shown = previewTurns ?? turns;
  const [current, ...older] = shown;
  // Answers, and questions that failed (so they can be run again); refused or unavailable turns are not repeated.
  const earlier = older.filter((x) => x.result?.outcome === "answered" || x.result?.outcome === "failed");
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
      const main = r.answer.kpis[0];
      status = r.answer.empty ? t("askpage.empty.title") : t("askpage.sr.ready") + " " + r.answer.title + (main ? ": " + withoutMarks(figureText(main, t)) : "");
    } else if (r.outcome === "clarification") status = t("askpage.sr.clar") + " " + (r.prompt || t("askpage.clar.title"));
    else if (r.outcome === "not_available") status = t("askpage.na.title");
    else if (r.outcome === "refused") status = t(`askpage.refused.${r.reason}.title`);
    else alert = t(`askpage.fail.${r.cause}.title`) + " " + t(`askpage.fail.${r.cause}.body`);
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
  useEffect(() => {
    const q = (location.state as { question?: unknown } | null)?.question;
    if (typeof q !== "string" || !q.trim()) return;
    // Not during the mount itself: in development React mounts twice, and leaving the page aborts the request.
    const timer = window.setTimeout(() => {
      navigate(location.pathname, { replace: true, state: null });
      ask(q);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs for the arrival only
  }, [location.state]);

  useEffect(() => {
    try {
      sessionStorage.setItem(storeKey, JSON.stringify({ v: SAVED_AS, turns: turns.filter((x) => x.status === "done") }));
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

  /** The question goes with the conversation it continues, so "and last month?" is understood. */
  const run = async (turn: Turn) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const reply = await askWethaq(turn.question, { conversationId: turn.conversationId, candidateId: turn.candidate?.id, signal: ac.signal });
      setTurn(turn.id, { status: "done", ...reply });
    } catch {
      // Stopped by the person, or the session ended and the sign-in page opens.
    }
  };

  const focusBox = () =>
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select(); // typing replaces the question just asked
    }, 0);

  const ask = (text: string, candidate?: Turn["candidate"]) => {
    const q = text.trim();
    if (!q) {
      inputRef.current?.focus();
      return;
    }
    if (previewTurns || busy) return; // the preview is a still picture
    setQuestion(q);
    const turn: Turn = { id: crypto.randomUUID(), question: q, status: "loading", candidate, conversationId: turns[0]?.conversationId };
    setTurns((ts) => [turn, ...ts]);
    void run(turn);
    focusBox(); // the large box, or the chip that was pressed, goes away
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
    ask(turn.question, turn.candidate);
  };

  const edit = (turn: Turn) => {
    setQuestion(turn.question);
    inputRef.current?.focus();
  };

  const actions: TurnActions = {
    onAsk: (q) => ask(q),
    // The same question again, with the match: the server checks it against the ones it offered.
    onChoose: (turn: Turn, c: Candidate) => ask(turn.question, { id: c.id, name: c.name }),
    onRetry: (turn: Turn) => {
      if (previewTurns || busy) return;
      setTurn(turn.id, { status: "loading", slow: false, result: undefined, lang: undefined, dir: undefined });
      void run(turn);
      focusBox();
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
      <Sidebar session={session} active="assistant" onActive={reset} />
      <div className="main">
        <PageTopbar title={t("askpage.title")} icon={iconAsk} session={session} />
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announce.status}</p>
        <p className="sr-only" role="alert" aria-atomic="true">{announce.alert}</p>
        {current ? (
          <main className="ask-content ask-content--thread">
            <div className="ask-dock" ref={dockRef}>{box("compact")}</div>
            <ReadOnlyNote />
            {previewTurns && <p className="ask-preview" role="note">{t("askpage.preview")}</p>}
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
