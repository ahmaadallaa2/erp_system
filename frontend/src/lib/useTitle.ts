import { useEffect } from "react";
import { useI18n } from "./i18n";

/** The title of the browser tab: the page, then the product in the language of the page. */
export function useTitle(title: string) {
  const { t } = useI18n();
  const product = t("app.name");
  useEffect(() => {
    document.title = `${title} · ${product}`;
  }, [title, product]);
}
