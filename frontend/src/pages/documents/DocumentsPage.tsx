import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { PageShell } from "../../components/ui/PageShell";
import { TrashIcon } from "../../components/ui/RowActions";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { api, ApiError } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { useFilter } from "../../lib/filters";
import { useI18n } from "../../lib/i18n";
import { isolate } from "../../lib/format";
import { errorText, serverText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../invoices/components/icons";
import "../dashboard/dashboard-views.css";
import "./documents.css";

const PATH = "/ai-assistant/documents/";
const ACCEPT = ".pdf,.docx";

/** A document of the assistant (GET /api/ai-assistant/documents/). It can be asked once its text was read (`ready`). */
interface Doc {
  id: string;
  original_filename: string;
  file_type: string;
  uploaded_by: string | null;
  status: "uploaded" | "processing" | "ready" | "failed";
  created_at: string;
}
interface Passage {
  chunk_id: string;
  page_number: number | null;
  text: string;
}
/** `answer` is null when the model could not be reached: the passages that match are shown instead. */
interface Turn {
  question: string;
  answer: string | null;
  passages: Passage[];
}

const readAll = async () => {
  const data = await api.get<Doc[] | { results: Doc[] }>(PATH);
  return Array.isArray(data) ? data : data.results;
};

/** Questions about the contracts and price lists of the company, answered from the text of one file by the existing document assistant. */
export function DocumentsPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { status, data: docs, forbidden, reload } = useRemote<Doc[]>(readAll, [], true);
  const [chosen, choose] = useFilter("doc");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Record<string, "sending" | "reading">>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState<Doc | null>(null);
  // What was asked of each file, while the page is open.
  const [turns, setTurns] = useState<Record<string, Turn[]>>({});
  const doc = docs.find((d) => d.id === chosen) ?? docs[0];
  const mark = (id: string, state?: "sending" | "reading") => setBusy(({ [id]: _, ...rest }) => (state ? { ...rest, [id]: state } : rest));

  /** The server reads the text and makes it searchable, within the request. */
  const read = async (id: string, name: string) => {
    mark(id, "reading");
    try {
      await api.post(`${PATH}${id}/process/`);
    } catch (e) {
      setErrors((x) => [...x, `${isolate(name)}: ${e instanceof ApiError && e.status >= 500 ? t("docs.err.server") : errorText(t, e)}`]);
    }
    mark(id);
    await reload();
  };
  const send = async (files: File[]) => {
    setErrors([]);
    for (const file of files) {
      const body = new FormData();
      body.append("file", file);
      mark(file.name, "sending");
      try {
        const made = await api.post<Doc>(PATH, body);
        mark(file.name);
        await reload();
        choose(made.id);
        await read(made.id, made.original_filename);
      } catch (e) {
        mark(file.name);
        setErrors((x) => [...x, `${isolate(file.name)}: ${errorText(t, e)}`]);
      }
    }
  };
  const drag = (inside: boolean) => (e: DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    setOver(inside);
  };

  return (
    <PageShell session={session} active="documents" title={t("nav.documents")}>
      <p className="sales-intro__sub">{t("docs.sub")}</p>
      {status === "loading" ? (
        <LoadingCard />
      ) : status === "error" ? (
        <ErrorState forbidden={forbidden} retry={reload} />
      ) : (
        <div className="docs">
          <section
            className={"docs__files files" + (over ? " is-over" : "")}
            aria-label={t("docs.files")}
            onDragEnter={drag(true)}
            onDragOver={drag(true)}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
            onDrop={(e) => { drag(false)(e); void send([...e.dataTransfer.files]); }}
          >
            <div className="files__head">
              <h2 className="panel__title">{t("docs.files")}</h2>
              <button type="button" className="tool-btn" onClick={() => input.current?.click()}><PlusIcon />{t("files.add")}</button>
              <input ref={input} type="file" multiple hidden accept={ACCEPT} onChange={(e) => { void send([...(e.target.files ?? [])]); e.target.value = ""; }} />
            </div>
            <ul className="files__list">
              {docs.map((d) => (
                <li key={d.id} className={d === doc ? "is-open" : undefined}>
                  <span className={"files__type is-" + d.file_type} aria-hidden="true">{d.file_type.toUpperCase()}</span>
                  <span className="files__name">
                    <button type="button" className="row-link" aria-current={d === doc || undefined} onClick={() => choose(d.id)}><bdi>{d.original_filename}</bdi></button>
                    <span role="status">{busy[d.id] ? t("docs.reading") : d.status === "ready" ? momentText(d.created_at, lang) : t("docs.unread")}</span>
                  </span>
                  {/* The server lets everyone delete; the page offers it for one's own files. */}
                  {d.uploaded_by === session.user?.id && !busy[d.id] && <button type="button" className="icon-btn" aria-label={`${t("ui.delete")} ${d.original_filename}`} onClick={() => setRemoving(d)}><TrashIcon /></button>}
                </li>
              ))}
              {Object.entries(busy).filter(([, s]) => s === "sending").map(([name]) => (
                <li key={name}><span className="files__type" aria-hidden="true">…</span><span className="files__name"><bdi>{name}</bdi><br />{t("files.sending")}</span></li>
              ))}
            </ul>
            <p className="files__drop">{t("docs.drop")}</p>
            {errors.length > 0 && <div className="alert" role="alert">{errors.map((e) => <p key={e}>{e}</p>)}</div>}
          </section>

          {!doc ? (
            <section className="docs__talk docs__none"><h2>{t("docs.none.title")}</h2><p>{t("docs.none.body")}</p></section>
          ) : doc.status !== "ready" ? (
            <section className="docs__talk docs__none">
              <h2><bdi>{doc.original_filename}</bdi></h2>
              <p>{t(busy[doc.id] ? "docs.reading.body" : "docs.unread.body")}</p>
              {!busy[doc.id] && <button type="button" className="btn btn--primary" onClick={() => { setErrors([]); void read(doc.id, doc.original_filename); }}>{t("docs.read")}</button>}
            </section>
          ) : (
            <Talk key={doc.id} doc={doc} turns={turns[doc.id] ?? []} onTurn={(turn) => setTurns((all) => ({ ...all, [doc.id]: [...(all[doc.id] ?? []), turn] }))} />
          )}
        </div>
      )}
      {removing && <DeleteDialog path={`${PATH}${removing.id}/`} name={removing.original_filename} body={t("docs.delete.body")} onDone={reload} onClose={() => setRemoving(null)} />}
    </PageShell>
  );
}

/** Asks one file, and shows under each answer the passages it was written from. */
function Talk({ doc, turns, onTurn }: { doc: Doc; turns: Turn[]; onTurn: (turn: Turn) => void }) {
  const { t } = useI18n();
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asked || turns.length) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [asked, turns.length]);

  const ask = useCallback(
    async (text: string): Promise<Turn> => {
      try {
        const { answer, citations } = await api.post<{ answer: string; citations: Passage[] }>(`${PATH}${doc.id}/ask/`, { question: text });
        return { question: text, answer, passages: citations };
      } catch (e) {
        if (!(e instanceof ApiError) || e.status === 401 || e.status === 403 || e.status === 404) throw e;
        // No model on this server, or it is too busy: the passages with the words of the question still help.
        return { question: text, answer: null, passages: await api.post<Passage[]>(`${PATH}${doc.id}/keyword-search/`, { query: text }) };
      }
    },
    [doc.id]
  );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = question.trim();
    if (!text || asked) return;
    setAsked(text);
    setQuestion("");
    setError("");
    try {
      onTurn(await ask(text));
    } catch (err) {
      setError(errorText(t, err));
      setQuestion(text);
    }
    setAsked("");
  };

  return (
    <section className="docs__talk" aria-label={t("docs.ask")}>
      <h2 className="panel__title"><bdi>{doc.original_filename}</bdi></h2>
      <div className="docs__turns" aria-live="polite">
        {turns.map((turn, i) => (
          <article key={i} className="docs__turn">
            <h3 dir="auto">{turn.question}</h3>
            {turn.answer === null ? <p className="note">{t(turn.passages.length ? "docs.noModel" : "docs.noModel.none")}</p> : <p className="docs__answer" dir="auto">{serverText(t, turn.answer)}</p>}
            {turn.passages.length > 0 && (
              <details open={turn.answer === null}>
                <summary>{t("docs.passages", { n: turn.passages.length })}</summary>
                <ol>{turn.passages.map((p) => <li key={p.chunk_id}>{p.page_number !== null && <b>{t("docs.page", { n: p.page_number })}</b>}<p dir="auto">{p.text}</p></li>)}</ol>
              </details>
            )}
          </article>
        ))}
        {asked && <article className="docs__turn" aria-busy="true"><h3 dir="auto">{asked}</h3><p className="docs__wait">{t("docs.thinking")}</p></article>}
        <div ref={end} />
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <form className="ask-bar docs__form" onSubmit={submit}><div className="ask-bar__form">
        <input value={question} maxLength={500} dir="auto" placeholder={t("docs.ask")} aria-label={t("docs.ask")} onChange={(e) => setQuestion(e.target.value)} />
        <button type="submit" className="ask-bar__send" disabled={!question.trim() || asked !== ""} aria-label={t("docs.send")}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 10h13M11.5 5l5 5-5 5" /></svg>
        </button>
      </div></form>
      <p className="fld__hint">{t("docs.note")}</p>
    </section>
  );
}
