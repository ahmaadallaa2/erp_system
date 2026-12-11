import { useI18n } from "../../../lib/i18n";
import { useKind } from "../lib/kind";

const ROWS = 10;

/** Frame B: the table header stays, the ten rows are placeholders. */
export function InvoiceSkeleton() {
  const { t } = useI18n();
  const { ns } = useKind();
  return (
    <>
      <div className="invoice-table" aria-busy="true">
        <table aria-label={t(`${ns}page.title`)}>
          <colgroup>
            <col className="col-no" />
            <col className="col-date" />
            <col />
            <col className="col-status" />
            <col className="col-total" />
            <col className="col-action" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{t("sales.c.no")}</th>
              <th scope="col">{t("sales.c.date")}</th>
              <th scope="col">{t(`${ns}.c.customer`)}</th>
              <th scope="col">{t("sales.c.status")}</th>
              <th scope="col" className="num-col">{t("sales.c.total")}</th>
              <th scope="col"><span className="sr-only">{t("sales.c.actions")}</span></th>
            </tr>
          </thead>
          <tbody aria-hidden="true">
            {Array.from({ length: ROWS }, (_, i) => (
              <tr key={i}>
                <td><span className="skel" style={{ inlineSize: 84 }} /></td>
                <td><span className="skel" style={{ inlineSize: 100 }} /></td>
                <td><span className="skel" style={{ inlineSize: 200 }} /></td>
                <td><span className="skel skel--pill" style={{ inlineSize: 72 }} /></td>
                <td className="num-col"><span className="skel" style={{ inlineSize: 96 }} /></td>
                <td className="cell-action"><span className="skel skel--pill" style={{ inlineSize: 56, blockSize: 28 }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sales-loading" role="status" tabIndex={-1}>{t("sales.loading")}</p>
    </>
  );
}
