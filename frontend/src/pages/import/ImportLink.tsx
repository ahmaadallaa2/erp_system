import { Link } from "react-router";
import { useI18n } from "../../lib/i18n";

export type ImportKind = "products" | "partners" | "stock";

/** The way to the import page, beside the button that adds one record. */
export function ImportLink({ kind }: { kind: ImportKind }) {
  const { t } = useI18n();
  return <Link className="btn btn--outline btn--new" to={"/import?kind=" + kind}>{t("imp.link")}</Link>;
}
