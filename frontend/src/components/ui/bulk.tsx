import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { TFn } from "../../lib/types";
import { Actions, Modal, Submit } from "./Dialog";
import { useToast } from "./Toast";
import "./stage.css";

export interface BulkAction<T> {
  id: string;
  /** The verb of the button, "Post". */
  label: string;
  /** What it means, asked before it starts. */
  body: string;
  /** Said when all of them went well; {n} is how many. */
  done: string;
  danger?: boolean;
  /** One record. It rejects when the server refuses. */
  run: (row: T) => Promise<unknown>;
}

/** What can be done to several rows of a list at once. */
export interface Bulk<T> {
  /** Only these rows can be chosen. */
  can: (row: T) => boolean;
  name: (row: T) => string;
  /** An amount to add up, as the API writes it. */
  amount?: (row: T) => string;
  /** The order in which they are done: the oldest first, as someone would do them by hand. */
  order: (row: T) => string;
  actions: BulkAction<T>[];
}

interface Draft {
  id: string;
}

/** Posting and deleting drafts, with the endpoints that do one. Undefined for a user who may do neither. */
export function draftBulk<T extends Draft>(t: TFn, path: string, may: { post: boolean; remove: boolean }, rest: Omit<Bulk<T>, "actions">): Bulk<T> | undefined {
  const actions: BulkAction<T>[] = [];
  if (may.post) actions.push({ id: "post", label: t("sales.post"), body: t("bulk.post.body"), done: t("bulk.post.done"), run: (row) => api.post(`${path}${row.id}/post/`) });
  if (may.remove) actions.push({ id: "delete", label: t("ui.delete"), body: t("bulk.delete.body"), done: t("bulk.delete.done"), danger: true, run: (row) => api.del(`${path}${row.id}/`) });
  return actions.length ? { ...rest, actions } : undefined;
}

/** The bar that rises when rows are chosen. */
export function BulkBar<T>({ rows, bulk, onAction, onClear }: { rows: T[]; bulk: Bulk<T>; onAction: (action: BulkAction<T>) => void; onClear: () => void }) {
  const { t } = useI18n();
  return (
    <div className="bulk-bar" role="region" aria-label={t("bulk.title")}>
      <p role="status">
        <b>{t("bulk.chosen", { n: rows.length })}</b>
        {bulk.amount && <span className="num">{decimalText(rows.reduce((sum, row) => sum + toCents(bulk.amount!(row)), 0n))} {currencyLabel(t)}</span>}
      </p>
      <div className="bulk-bar__do">
        {bulk.actions.map((a) => <button key={a.id} type="button" className={"btn " + (a.danger ? "btn--on-ink" : "btn--gold")} onClick={() => onAction(a)}>{a.label}</button>)}
        <button type="button" className="btn btn--on-ink btn--quiet" onClick={onClear}>{t("bulk.clear")}</button>
      </div>
    </div>
  );
}

/**
 * Does one action on each row, one after the other. Each is a request of its own, so one that is refused does not undo or
 * stop the others, and the reasons are listed at the end.
 */
export function BulkDialog<T>({ rows, bulk, action, onDone, onClose }: { rows: T[]; bulk: Bulk<T>; action: BulkAction<T>; onDone: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [state, setState] = useState<"ask" | "running" | "done">("ask");
  const [at, setAt] = useState(0);
  const [failed, setFailed] = useState<{ name: string; why: string }[]>([]);
  const stop = useRef(false);
  useEffect(() => () => void (stop.current = true), []);

  const run = async () => {
    setState("running");
    stop.current = false;
    const wrong: typeof failed = [];
    let n = 0;
    for (const row of [...rows].sort((a, b) => bulk.order(a).localeCompare(bulk.order(b)))) {
      if (stop.current) break;
      try {
        await action.run(row);
      } catch (e) {
        wrong.push({ name: bulk.name(row), why: errorText(t, e) });
        setFailed([...wrong]);
      }
      setAt(++n);
    }
    onDone();
    if (wrong.length === 0) {
      toast(action.done.replace("{n}", String(n)));
      onClose();
    } else setState("done");
  };

  const title = `${action.label}: ${t("bulk.count", { n: rows.length })}`;
  return (
    <Modal title={title} size="sm" closable={state !== "running"} onClose={onClose} role="alertdialog">
      <div className="modal__body">
        {state === "ask" ? (
          <div className="modal__text"><p>{action.body}</p></div>
        ) : (
          <>
            <progress className="bulk-progress" max={rows.length} value={at} aria-label={title} />
            <p className="modal__text" role="status">{state === "running" ? t("bulk.running", { at, n: rows.length }) : t("bulk.result", { ok: at - failed.length, failed: failed.length })}</p>
          </>
        )}
        {failed.length > 0 && <ul className="bulk-failed">{failed.map((f) => <li key={f.name}><b><bdi>{f.name}</bdi></b> {f.why}</li>)}</ul>}
      </div>
      {state === "done" ? (
        <Actions primary={<button type="button" className="btn btn--primary" data-autofocus onClick={onClose}>{t("ui.close")}</button>} />
      ) : (
        <Actions
          primary={<Submit label={action.label} busy={state === "running"} danger={action.danger} onClick={() => void run()} />}
          secondary={<button type="button" className="btn btn--outline" data-autofocus onClick={() => (state === "running" ? (stop.current = true) : onClose())}>{t(state === "running" ? "bulk.stop" : "ui.back")}</button>}
        />
      )}
    </Modal>
  );
}
