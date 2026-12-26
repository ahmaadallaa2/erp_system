import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { usePlaces } from "../../components/documents/usePlaces";
import { TabList, tabPanelId } from "../../components/TabList";
import { SelectField, TextField } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { forget } from "../../lib/refData";
import { errorText, serverText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { serverDay } from "../dashboard/viewsApi";
import type { ImportKind } from "./ImportLink";
import "./import.css";

const NEEDS: Record<ImportKind, string> = { products: "inventory.product.create", partners: "partners.partner.create", stock: "inventory.stock_transaction.create" };
const KINDS = Object.keys(NEEDS) as ImportKind[];
const LIST: Record<ImportKind, string> = { products: "/products", partners: "/partners", stock: "/inventory?tab=moves" };

/** What the server found in the file. */
interface Report {
  total: number;
  new: number;
  updated: number;
  error_count: number;
  errors: { row: number; column: string; message: string }[];
  ignored_columns: string[];
  new_categories: string[];
  saved: boolean;
  /** The draft receipt of opening stock. */
  document: { id: string; code: string } | null;
}

/** Brings in products, partners or opening stock from Excel. The file is checked first; it is saved whole or not at all. */
export function ImportPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const [url, setUrl] = useSearchParams();
  const kinds = KINDS.filter((k) => can(session.user, NEEDS[k]));
  const kind = kinds.find((k) => k === url.get("kind")) ?? kinds[0];
  return (
    <PageShell session={session} active="import" title={t("imp.title")} back={{ to: LIST[kind], label: t("imp.back." + kind) }}>
      <p className="sales-intro__sub">{t("imp.sub")}</p>
      <div className="sales-tabs">
        <TabList id="import" label={t("imp.title")} tabs={kinds.map((id) => ({ id, label: t("imp.k." + id) }))} value={kind} onChange={(id) => setUrl({ kind: id }, { replace: true })} />
      </div>
      <div role="tabpanel" id={tabPanelId("import")} aria-labelledby={"import-tab-" + kind}>
        <Import key={kind} session={session} kind={kind} />
      </div>
    </PageShell>
  );
}

function Import({ session, kind }: { session: Session; kind: ImportKind }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const places = usePlaces(session, kind === "stock");
  const inputId = useId();
  const [warehouse, setWarehouse] = useState("");
  const [date, setDate] = useState(serverDay);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"template" | "check" | "save" | null>(null);
  const chosen = warehouse || (places.warehouses.length === 1 ? places.warehouses[0].id : "");
  const ready = kind !== "stock" || (chosen !== "" && date !== "");

  const run = async (what: "template" | "check" | "save", work: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(t, e));
    }
    setBusy(null);
  };
  const send = async (sheet: File, save: boolean) => {
    const body = new FormData();
    body.append("file", sheet);
    body.append("save", String(save));
    if (kind === "stock") {
      body.append("warehouse", chosen);
      body.append("date", date);
    }
    const answer = await api.post<Report>(`/imports/${kind}/`, body);
    setReport(answer);
    if (answer.saved) {
      forget("categories");
      toast(t("imp.saved", { n: answer.total }));
    }
  };
  const check = (sheet: File) => {
    setFile(sheet);
    setReport(null);
    void run("check", () => send(sheet, false));
  };
  const template = () =>
    run("template", async () => {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await api.get<Blob>(`/imports/${kind}/template/?lang=${lang}`));
      link.download = `wethaq-${kind}.xlsx`;
      link.click();
      URL.revokeObjectURL(link.href);
    });

  if (report?.saved)
    return (
      <div className="panel">
        <h2 className="panel__title">{t("imp.done", { n: report.total })}</h2>
        <p>{t(kind === "stock" ? "imp.done.stock" : "imp.done.body", { new: report.new, updated: report.updated })}</p>
        <div className="actions actions--panel">
          <Link className="btn btn--primary" to={report.document ? "/inventory/transactions/" + report.document.id : LIST[kind]}>{t(report.document ? "imp.open.stock" : "imp.back." + kind)}</Link>
          <button type="button" className="btn btn--outline" onClick={() => { setReport(null); setFile(null); }}>{t("imp.another")}</button>
        </div>
      </div>
    );

  return (
    <>
      <div className="panel">
        <h2 className="panel__title">{t("imp.step1")}</h2>
        <p className="fld__hint">{t("imp.step1.hint." + kind)}</p>
        <button type="button" className="btn btn--outline imp__btn" aria-disabled={busy !== null || undefined} onClick={() => void template()}>{t(busy === "template" ? "ui.working" : "imp.template")}</button>
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("imp.step2")}</h2>
        <p className="fld__hint">{t("imp.step2.hint")}</p>
        {kind === "stock" && (
          <div className="form-grid">
            <SelectField label={t("imp.warehouse")} required value={chosen} placeholder={chosen ? undefined : t("ui.choose")} options={places.warehouses.map((w) => ({ value: w.id, label: places.branches.length > 1 ? `${w.name} (${w.branch_name})` : w.name }))} onChange={setWarehouse} />
            <TextField label={t("imp.date")} type="date" required value={date} onChange={setDate} />
          </div>
        )}
        <div className="imp__file">
          <input
            id={inputId}
            className="imp__input"
            type="file"
            accept=".xlsx"
            disabled={!ready || busy !== null}
            onChange={(e) => {
              const sheet = e.target.files?.[0];
              e.target.value = ""; // the same file can be chosen again after it was corrected
              if (sheet) check(sheet);
            }}
          />
          <label className="btn btn--primary imp__btn" htmlFor={inputId}>{t(busy === "check" ? "imp.checking" : file ? "imp.chooseAgain" : "imp.choose")}</label>
          {file && <bdi className="imp__name">{file.name}</bdi>}
          {!ready && <span className="fld__hint">{t("imp.warehouse.first")}</span>}
        </div>
        {error && <p className="alert" role="alert">{error}</p>}
      </div>
      {report && file && (
        <div className="panel" role="status">
          <h2 className="panel__title">{t(report.error_count ? "imp.step3.fix" : "imp.step3.ok")}</h2>
          <dl className="detail">
            <div><dt>{t("imp.total")}</dt><dd><span className="num">{report.total}</span></dd></div>
            {report.error_count === 0 && <div><dt>{t("imp.new." + kind)}</dt><dd><span className="num">{report.new}</span></dd></div>}
            {report.updated > 0 && <div><dt>{t("imp.updated")}</dt><dd><span className="num">{report.updated}</span></dd></div>}
            {report.error_count > 0 && <div><dt>{t("imp.errors")}</dt><dd><span className="num">{report.error_count}</span></dd></div>}
          </dl>
          {report.new_categories.length > 0 && <p className="note">{t("imp.categories")} <bdi>{report.new_categories.join(t("ui.comma"))}</bdi></p>}
          {report.ignored_columns.length > 0 && <p className="note">{t("imp.ignored")} <bdi>{report.ignored_columns.join(t("ui.comma"))}</bdi></p>}
          {report.error_count > 0 ? (
            <>
              <p className="fld__hint">{t("imp.fix.hint")}</p>
              <div className="lines lines--read">
                <table aria-label={t("imp.errors")}>
                  <thead>
                    <tr>
                      <th scope="col" className="imp__row">{t("imp.row")}</th>
                      <th scope="col" className="imp__col">{t("imp.column")}</th>
                      <th scope="col">{t("imp.problem")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.errors.map((e, i) => (
                      <tr key={i}>
                        <th scope="row"><span className="num">{e.row}</span></th>
                        <td data-label={t("imp.column")}><bdi>{e.column}</bdi></td>
                        <td data-label={t("imp.problem")}>{serverText(t, e.message)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.error_count > report.errors.length && <p className="fld__hint">{t("imp.more", { n: report.errors.length })}</p>}
            </>
          ) : (
            <div className="actions actions--panel">
              <button type="button" className="btn btn--primary" aria-disabled={busy !== null || undefined} onClick={() => void run("save", () => send(file, true))}>{t(busy === "save" ? "imp.saving" : "imp.save." + kind)}</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
