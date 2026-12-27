import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { isolate } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../../pages/invoices/components/icons";
import { DeleteDialog } from "../ui/DeleteDialog";
import { Actions, Modal } from "../ui/Dialog";
import { TrashIcon } from "../ui/RowActions";
import { useToast } from "../ui/Toast";
import "../ui/ui.css";

/** What a file can be put on; the server knows the same names. */
export type AttachTo = "sales_invoice" | "purchase_invoice" | "return" | "order" | "payment" | "expense" | "journal_entry" | "stock_transaction" | "partner" | "owner_movement" | "employee" | "advance";

interface FileRow {
  id: string;
  name: string;
  note: string | null;
  file_type: string;
  size: number | null;
  added_by: string | null;
  created_at: string;
  may_delete: boolean;
}

const PATH = "/attachments/";
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.docx";
const MAX_MB = 10;
const PICTURES = ["jpg", "jpeg", "png", "webp"];

/** Bytes as people read them. */
function sizeText(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The files of a document: a receipt, the invoice of the supplier. Files are dropped on it or chosen, and open on the page. */
export function Attachments({ on, id, canAdd }: { on: AttachTo; id: string; canAdd: boolean }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const { status, data, reload } = useRemote<FileRow[]>(useCallback(() => api.get<FileRow[]>(`${PATH}?on=${on}&id=${id}`), [on, id]), [], true);
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState<{ show: FileRow } | { drop: FileRow } | null>(null);
  // Nothing to read and nothing to add: the page is quieter without the panel.
  if (status !== "ready" || (!canAdd && data.length === 0)) return null;

  const send = async (files: File[]) => {
    if (!files.length || sending) return;
    const wrong: string[] = [];
    setErrors([]);
    setSending(files.length);
    for (const file of files) {
      const body = new FormData();
      body.append("on", on);
      body.append("id", id);
      body.append("file", file);
      try {
        if (file.size > MAX_MB * 1024 * 1024) wrong.push(`${isolate(file.name)}: ${t("srv.file.size", { 1: MAX_MB })}`);
        else await api.post(PATH, body);
      } catch (e) {
        wrong.push(`${isolate(file.name)}: ${errorText(t, e)}`);
      }
      setSending((n) => n - 1);
    }
    if (wrong.length < files.length) toast(t(files.length - wrong.length === 1 ? "files.added.one" : "files.added", { n: files.length - wrong.length }));
    setErrors(wrong);
    await reload();
  };
  const drag = (inside: boolean) => (e: DragEvent) => {
    if (!canAdd || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    setOver(inside);
  };

  return (
    <section
      className={"panel files" + (over ? " is-over" : "")}
      aria-label={t("files.title")}
      onDragEnter={drag(true)}
      onDragOver={drag(true)}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => { drag(false)(e); if (canAdd) void send([...e.dataTransfer.files]); }}
    >
      <div className="files__head">
        <h2 className="panel__title">{t("files.title")}</h2>
        {canAdd && (
          <button type="button" className="tool-btn" aria-disabled={sending > 0 || undefined} aria-busy={sending > 0 || undefined} onClick={() => input.current?.click()}>
            <PlusIcon />
            {sending ? t("files.sending") : t("files.add")}
          </button>
        )}
        <input ref={input} type="file" multiple hidden accept={ACCEPT} onChange={(e) => { void send([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>
      {data.length > 0 && (
        <ul className="files__list">
          {data.map((f) => (
            <li key={f.id}>
              <span className={"files__type is-" + (PICTURES.includes(f.file_type) ? "picture" : f.file_type)} aria-hidden="true">{f.file_type.toUpperCase().slice(0, 4)}</span>
              <span className="files__name">
                <button type="button" className="row-link" onClick={() => setOpen({ show: f })}><bdi>{f.name}</bdi></button>
                <span>{f.size === null ? t("files.missing") : <bdi>{sizeText(f.size)}</bdi>}{t("ui.comma")}{f.added_by && <><bdi>{f.added_by}</bdi>{t("ui.comma")}</>}{momentText(f.created_at, lang)}</span>
              </span>
              {f.may_delete && <button type="button" className="icon-btn" aria-label={`${t("ui.delete")} ${f.name}`} onClick={() => setOpen({ drop: f })}><TrashIcon /></button>}
            </li>
          ))}
        </ul>
      )}
      {canAdd && data.length === 0 && <p className="files__drop">{t("files.drop")}</p>}
      {errors.length > 0 && <div className="alert" role="alert">{errors.map((e) => <p key={e}>{e}</p>)}</div>}
      {open && "show" in open && <FileDialog file={open.show} onClose={() => setOpen(null)} />}
      {open && "drop" in open && <DeleteDialog path={`${PATH}${open.drop.id}/`} name={open.drop.name} body={t("files.delete.body")} onDone={reload} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Shows a picture or a PDF on the page. Another type can only be downloaded. */
function FileDialog({ file, onClose }: { file: FileRow; onClose: () => void }) {
  const { t } = useI18n();
  const { status, data } = useRemote<Blob | null>(useCallback(() => api.get<Blob>(`${PATH}${file.id}/`), [file.id]), null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    const url = URL.createObjectURL(data);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [data]);
  const picture = PICTURES.includes(file.file_type);
  return (
    <Modal title={file.name} onClose={onClose} size="lg">
      <div className="modal__body file-view">
        {status === "error" ? <p className="alert" role="alert">{t("files.missing")}</p> : !src ? <p role="status">{t("ui.loading")}</p> : picture ? <img src={src} alt={file.name} /> : file.file_type === "pdf" ? <iframe src={src} title={file.name} /> : <p>{t("files.noPreview")}</p>}
        {file.note && <p className="fld__hint" dir="auto">{file.note}</p>}
      </div>
      <Actions
        primary={src ? <a className="btn btn--primary" href={src} download={file.name}>{t("files.download")}</a> : <span />}
        secondary={<button type="button" className="btn btn--outline" onClick={onClose}>{t("ui.close")}</button>}
      />
    </Modal>
  );
}
